using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

namespace Guard.Database;

/// <summary>
/// Windows 10/11에 내장된 winsqlite3.dll 을 직접 사용하는 최소 SQLite 래퍼.
/// 외부 패키지·추가 DLL 없이 동작한다. (리눅스 테스트 환경에서는 libsqlite3 사용)
/// </summary>
internal static unsafe class Native
{
    const string Lib = "guard_sqlite3";

    static Native()
    {
        NativeLibrary.SetDllImportResolver(typeof(Native).Assembly, (name, asm, path) =>
        {
            if (name != Lib) return IntPtr.Zero;
            string[] candidates = OperatingSystem.IsWindows()
                ? new[] { "winsqlite3.dll", "sqlite3.dll" }
                : new[] { "libsqlite3.so.0", "libsqlite3.so", "libsqlite3.dylib" };
            foreach (var c in candidates)
                if (NativeLibrary.TryLoad(c, asm, DllImportSearchPath.System32 | DllImportSearchPath.SafeDirectories, out var h)) return h;
            return IntPtr.Zero;
        });
    }

    public const int SQLITE_OK = 0, SQLITE_ROW = 100, SQLITE_DONE = 101;
    public const int OPEN_READWRITE = 0x2, OPEN_CREATE = 0x4, OPEN_FULLMUTEX = 0x10000;

    [DllImport(Lib)] public static extern int sqlite3_open_v2(byte[] filename, out IntPtr db, int flags, IntPtr vfs);
    [DllImport(Lib)] public static extern int sqlite3_close_v2(IntPtr db);
    [DllImport(Lib)] public static extern int sqlite3_prepare_v2(IntPtr db, byte[] sql, int nByte, out IntPtr stmt, IntPtr tail);
    [DllImport(Lib)] public static extern int sqlite3_step(IntPtr stmt);
    [DllImport(Lib)] public static extern int sqlite3_finalize(IntPtr stmt);
    [DllImport(Lib)] public static extern int sqlite3_reset(IntPtr stmt);
    [DllImport(Lib)] public static extern int sqlite3_bind_text(IntPtr stmt, int i, byte[] val, int n, IntPtr destructor);
    [DllImport(Lib)] public static extern int sqlite3_bind_int64(IntPtr stmt, int i, long val);
    [DllImport(Lib)] public static extern int sqlite3_bind_double(IntPtr stmt, int i, double val);
    [DllImport(Lib)] public static extern int sqlite3_bind_null(IntPtr stmt, int i);
    [DllImport(Lib)] public static extern int sqlite3_bind_blob(IntPtr stmt, int i, byte[] val, int n, IntPtr destructor);
    [DllImport(Lib)] public static extern int sqlite3_bind_parameter_index(IntPtr stmt, byte[] name);
    [DllImport(Lib)] public static extern int sqlite3_column_count(IntPtr stmt);
    [DllImport(Lib)] public static extern IntPtr sqlite3_column_name(IntPtr stmt, int i);
    [DllImport(Lib)] public static extern int sqlite3_column_type(IntPtr stmt, int i);
    [DllImport(Lib)] public static extern long sqlite3_column_int64(IntPtr stmt, int i);
    [DllImport(Lib)] public static extern double sqlite3_column_double(IntPtr stmt, int i);
    [DllImport(Lib)] public static extern IntPtr sqlite3_column_text(IntPtr stmt, int i);
    [DllImport(Lib)] public static extern IntPtr sqlite3_column_blob(IntPtr stmt, int i);
    [DllImport(Lib)] public static extern int sqlite3_column_bytes(IntPtr stmt, int i);
    [DllImport(Lib)] public static extern IntPtr sqlite3_errmsg(IntPtr db);
    [DllImport(Lib)] public static extern long sqlite3_last_insert_rowid(IntPtr db);
    [DllImport(Lib)] public static extern int sqlite3_changes(IntPtr db);
    [DllImport(Lib)] public static extern int sqlite3_busy_timeout(IntPtr db, int ms);

    public static readonly IntPtr TRANSIENT = new(-1);
    public static byte[] U8(string s) { var b = Encoding.UTF8.GetBytes(s); Array.Resize(ref b, b.Length + 1); return b; }
    public static string? Str(IntPtr p) => p == IntPtr.Zero ? null : Marshal.PtrToStringUTF8(p);
}

public sealed class SqliteException : Exception { public SqliteException(string m) : base(m) { } }

public sealed class SqliteDb : IDisposable
{
    IntPtr _db;
    readonly object _lock = new();

    public SqliteDb(string path)
    {
        int rc = Native.sqlite3_open_v2(Native.U8(path), out _db, Native.OPEN_READWRITE | Native.OPEN_CREATE | Native.OPEN_FULLMUTEX, IntPtr.Zero);
        if (rc != Native.SQLITE_OK) throw new SqliteException($"DB 열기 실패 ({rc}): {path}");
        Native.sqlite3_busy_timeout(_db, 5000);
        Execute("PRAGMA journal_mode=WAL;");
        Execute("PRAGMA synchronous=FULL;");
        Execute("PRAGMA foreign_keys=ON;");
    }

    public object Sync => _lock;

    string Err() => Native.Str(Native.sqlite3_errmsg(_db)) ?? "unknown";

    IntPtr Prepare(string sql, object?[] args)
    {
        var bytes = Native.U8(sql);
        int rc = Native.sqlite3_prepare_v2(_db, bytes, bytes.Length, out var st, IntPtr.Zero);
        if (rc != Native.SQLITE_OK) throw new SqliteException($"SQL 오류: {Err()} — {sql}");
        for (int i = 0; i < args.Length; i++)
        {
            int idx = i + 1;
            switch (args[i])
            {
                case null: Native.sqlite3_bind_null(st, idx); break;
                case string s: { var b = Encoding.UTF8.GetBytes(s); Native.sqlite3_bind_text(st, idx, b, b.Length, Native.TRANSIENT); break; }
                case bool bo: Native.sqlite3_bind_int64(st, idx, bo ? 1 : 0); break;
                case int n: Native.sqlite3_bind_int64(st, idx, n); break;
                case long l: Native.sqlite3_bind_int64(st, idx, l); break;
                case double d: Native.sqlite3_bind_double(st, idx, d); break;
                case DateTime dt: { var b = Encoding.UTF8.GetBytes(dt.ToString("yyyy-MM-dd HH:mm:ss.fff")); Native.sqlite3_bind_text(st, idx, b, b.Length, Native.TRANSIENT); break; }
                case byte[] blob: Native.sqlite3_bind_blob(st, idx, blob, blob.Length, Native.TRANSIENT); break;
                case Enum e: Native.sqlite3_bind_int64(st, idx, Convert.ToInt64(e)); break;
                default: { var b = Encoding.UTF8.GetBytes(args[i]!.ToString()!); Native.sqlite3_bind_text(st, idx, b, b.Length, Native.TRANSIENT); break; }
            }
        }
        return st;
    }

    public int Execute(string sql, params object?[] args)
    {
        lock (_lock)
        {
            var st = Prepare(sql, args);
            try
            {
                int rc = Native.sqlite3_step(st);
                if (rc != Native.SQLITE_DONE && rc != Native.SQLITE_ROW) throw new SqliteException($"실행 오류: {Err()}");
                return Native.sqlite3_changes(_db);
            }
            finally { Native.sqlite3_finalize(st); }
        }
    }

    public long Insert(string sql, params object?[] args)
    {
        lock (_lock) { Execute(sql, args); return Native.sqlite3_last_insert_rowid(_db); }
    }

    public List<Row> Query(string sql, params object?[] args)
    {
        lock (_lock)
        {
            var st = Prepare(sql, args);
            var rows = new List<Row>();
            try
            {
                int n = Native.sqlite3_column_count(st);
                var names = new string[n];
                for (int i = 0; i < n; i++) names[i] = Native.Str(Native.sqlite3_column_name(st, i)) ?? $"c{i}";
                while (true)
                {
                    int rc = Native.sqlite3_step(st);
                    if (rc == Native.SQLITE_DONE) break;
                    if (rc != Native.SQLITE_ROW) throw new SqliteException($"조회 오류: {Err()}");
                    var vals = new object?[n];
                    for (int i = 0; i < n; i++)
                    {
                        vals[i] = Native.sqlite3_column_type(st, i) switch
                        {
                            1 => Native.sqlite3_column_int64(st, i),
                            2 => Native.sqlite3_column_double(st, i),
                            3 => Native.Str(Native.sqlite3_column_text(st, i)),
                            4 => Blob(st, i),
                            _ => null,
                        };
                    }
                    rows.Add(new Row(names, vals));
                }
            }
            finally { Native.sqlite3_finalize(st); }
            return rows;
        }
    }

    static byte[] Blob(IntPtr st, int i)
    {
        int len = Native.sqlite3_column_bytes(st, i);
        var p = Native.sqlite3_column_blob(st, i);
        var b = new byte[len];
        if (len > 0) Marshal.Copy(p, b, 0, len);
        return b;
    }

    public T? Scalar<T>(string sql, params object?[] args)
    {
        var r = Query(sql, args);
        if (r.Count == 0 || r[0].Values[0] == null) return default;
        var v = r[0].Values[0]!;
        if (typeof(T) == typeof(string)) return (T)(object)v.ToString()!;
        return (T)Convert.ChangeType(v, Nullable.GetUnderlyingType(typeof(T)) ?? typeof(T));
    }

    public void InTransaction(Action a)
    {
        lock (_lock)
        {
            Execute("BEGIN IMMEDIATE;");
            try { a(); Execute("COMMIT;"); }
            catch { try { Execute("ROLLBACK;"); } catch { } throw; }
        }
    }

    public void Dispose()
    {
        if (_db != IntPtr.Zero) { Native.sqlite3_close_v2(_db); _db = IntPtr.Zero; }
    }
}

public sealed class Row
{
    readonly string[] _names;
    public object?[] Values { get; }
    public Row(string[] names, object?[] values) { _names = names; Values = values; }
    object? Get(string col) { int i = Array.IndexOf(_names, col); return i < 0 ? throw new KeyNotFoundException(col) : Values[i]; }
    public string? S(string c) => Get(c)?.ToString();
    public long L(string c) => Get(c) is long l ? l : Convert.ToInt64(Get(c) ?? 0);
    public long? NL(string c) => Get(c) == null ? null : L(c);
    public bool B(string c) => L(c) != 0;
    public DateTime D(string c) => DateTime.TryParse(S(c), out var d) ? d : DateTime.MinValue;
    public DateTime? ND(string c) => DateTime.TryParse(S(c), out var d) ? d : null;
    public byte[]? Blob(string c) => Get(c) as byte[];
}
