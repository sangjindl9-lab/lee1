using Guard.Core;

namespace Guard.Database;

public sealed class CredentialRecord
{
    public string UserName { get; set; } = "admin";
    public string PasswordHash { get; set; } = "";
    public string RecoveryHash { get; set; } = "";
    public byte[]? MasterKeyByPassword { get; set; }
    public byte[]? MasterKeyByRecovery { get; set; }
    public int Failed { get; set; }
    public DateTime? LockedUntil { get; set; }
    public DateTime? ChangedAt { get; set; }
    public bool MustShowRecovery { get; set; }
}

public sealed class AclBackup
{
    public string Path { get; set; } = "";
    public long ItemId { get; set; }
    public string Sddl { get; set; } = "";
    public bool IsDirectory { get; set; }
    public DateTime TakenAt { get; set; }
}

/// <summary>모든 영구 데이터(설정·보호 목록·권한 백업·접근 기록·암호화 저장소 색인).</summary>
public sealed class GuardStore : IDisposable
{
    public SqliteDb Db { get; }

    public GuardStore(string path)
    {
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(path)!);
        Db = new SqliteDb(path);
        Migrate();
    }

    void Migrate()
    {
        Db.Execute("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
        Db.Execute(@"CREATE TABLE IF NOT EXISTS credentials (
            id INTEGER PRIMARY KEY CHECK (id = 1), username TEXT NOT NULL, pw_hash TEXT NOT NULL, recovery_hash TEXT NOT NULL,
            mk_pw BLOB, mk_rk BLOB, failed INTEGER NOT NULL DEFAULT 0, locked_until TEXT, changed_at TEXT, must_show_rk INTEGER NOT NULL DEFAULT 0)");
        Db.Execute(@"CREATE TABLE IF NOT EXISTS items (
            id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL, kind INTEGER NOT NULL, category TEXT NOT NULL,
            policy INTEGER NOT NULL DEFAULT 0, parent_id INTEGER REFERENCES items(id) ON DELETE CASCADE, file_id TEXT, sha256 TEXT,
            size INTEGER NOT NULL DEFAULT 0, added_at TEXT NOT NULL, applied INTEGER NOT NULL DEFAULT 0, last_error TEXT, note TEXT)");
        Db.Execute("CREATE UNIQUE INDEX IF NOT EXISTS ix_items_path ON items(path COLLATE NOCASE, kind)");
        Db.Execute("CREATE INDEX IF NOT EXISTS ix_items_fileid ON items(file_id)");
        Db.Execute(@"CREATE TABLE IF NOT EXISTS acl_backup (
            path TEXT PRIMARY KEY COLLATE NOCASE, item_id INTEGER NOT NULL, sddl TEXT NOT NULL, is_dir INTEGER NOT NULL, taken_at TEXT NOT NULL)");
        Db.Execute(@"CREATE TABLE IF NOT EXISTS audit (
            id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, type TEXT NOT NULL, user TEXT, path TEXT, process TEXT,
            ext TEXT, access TEXT, result TEXT NOT NULL, category TEXT, detail TEXT, source TEXT NOT NULL DEFAULT 'guard')");
        Db.Execute("CREATE INDEX IF NOT EXISTS ix_audit_ts ON audit(ts)");
        Db.Execute("CREATE INDEX IF NOT EXISTS ix_audit_cat ON audit(category, ts)");
        Db.Execute(@"CREATE TABLE IF NOT EXISTS vault (
            id TEXT PRIMARY KEY, original_path TEXT NOT NULL, file_name TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, stored_at TEXT NOT NULL)");
    }

    // ---------- key/value ----------
    public string? GetValue(string key) => Db.Scalar<string>("SELECT value FROM kv WHERE key=?", key);
    public void SetValue(string key, string value) => Db.Execute("INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", key, value);

    public GuardSettings LoadSettings()
    {
        var j = GetValue("settings");
        var s = j == null ? null : Json.Deserialize<GuardSettings>(j);
        if (s == null) return new GuardSettings();
        // 새 버전에서 추가된 키 보강
        foreach (var (k, v) in GuardSettings.DefaultFeatures()) s.Features.TryAdd(k, v);
        foreach (var (k, v) in GuardSettings.DefaultExtensions()) s.Extensions.TryAdd(k, v);
        return s;
    }
    public void SaveSettings(GuardSettings s) => SetValue("settings", Json.Serialize(s));

    public ProtectionState LoadState() => GetValue("state") is { } j ? Json.Deserialize<ProtectionState>(j) ?? new() : new();
    public void SaveState(ProtectionState s) => SetValue("state", Json.Serialize(s));

    // ---------- credentials ----------
    public CredentialRecord? GetCredential()
    {
        var r = Db.Query("SELECT * FROM credentials WHERE id=1");
        if (r.Count == 0) return null;
        var x = r[0];
        return new CredentialRecord
        {
            UserName = x.S("username")!, PasswordHash = x.S("pw_hash")!, RecoveryHash = x.S("recovery_hash")!,
            MasterKeyByPassword = x.Blob("mk_pw"), MasterKeyByRecovery = x.Blob("mk_rk"),
            Failed = (int)x.L("failed"), LockedUntil = x.ND("locked_until"), ChangedAt = x.ND("changed_at"), MustShowRecovery = x.B("must_show_rk"),
        };
    }

    public void SaveCredential(CredentialRecord c) => Db.Execute(@"INSERT INTO credentials(id,username,pw_hash,recovery_hash,mk_pw,mk_rk,failed,locked_until,changed_at,must_show_rk)
        VALUES(1,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET username=excluded.username, pw_hash=excluded.pw_hash, recovery_hash=excluded.recovery_hash,
        mk_pw=excluded.mk_pw, mk_rk=excluded.mk_rk, failed=excluded.failed, locked_until=excluded.locked_until, changed_at=excluded.changed_at, must_show_rk=excluded.must_show_rk",
        c.UserName, c.PasswordHash, c.RecoveryHash, c.MasterKeyByPassword, c.MasterKeyByRecovery, c.Failed, c.LockedUntil, c.ChangedAt, c.MustShowRecovery);

    // ---------- items ----------
    static ProtectedItem MapItem(Row r) => new()
    {
        Id = r.L("id"), Path = r.S("path")!, Kind = (ItemKind)r.L("kind"), Category = r.S("category")!, Policy = (AccessPolicy)r.L("policy"),
        ParentId = r.NL("parent_id"), FileId = r.S("file_id"), Sha256 = r.S("sha256"), Size = r.L("size"), AddedAt = r.D("added_at"),
        Applied = r.B("applied"), LastError = r.S("last_error"), Note = r.S("note"),
    };

    public List<ProtectedItem> Items(bool includeChildren = true) =>
        Db.Query(includeChildren ? "SELECT * FROM items ORDER BY id" : "SELECT * FROM items WHERE parent_id IS NULL ORDER BY id").Select(MapItem).ToList();
    public List<ProtectedItem> Children(long parentId) => Db.Query("SELECT * FROM items WHERE parent_id=? ORDER BY id", parentId).Select(MapItem).ToList();
    public ProtectedItem? Item(long id) => Db.Query("SELECT * FROM items WHERE id=?", id).Select(MapItem).FirstOrDefault();
    public ProtectedItem? ItemByPath(string path, ItemKind kind) => Db.Query("SELECT * FROM items WHERE path=? COLLATE NOCASE AND kind=?", path, (int)kind).Select(MapItem).FirstOrDefault();
    public ProtectedItem? ItemByFileId(string fileId) => Db.Query("SELECT * FROM items WHERE file_id=?", fileId).Select(MapItem).FirstOrDefault();

    public long AddItem(ProtectedItem i)
    {
        i.Id = Db.Insert(@"INSERT INTO items(path,kind,category,policy,parent_id,file_id,sha256,size,added_at,applied,last_error,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
            i.Path, (int)i.Kind, i.Category, (int)i.Policy, i.ParentId, i.FileId, i.Sha256, i.Size, i.AddedAt, i.Applied, i.LastError, i.Note);
        return i.Id;
    }

    public void UpdateItem(ProtectedItem i) => Db.Execute(@"UPDATE items SET path=?, category=?, policy=?, file_id=?, sha256=?, size=?, applied=?, last_error=?, note=? WHERE id=?",
        i.Path, i.Category, (int)i.Policy, i.FileId, i.Sha256, i.Size, i.Applied, i.LastError, i.Note, i.Id);

    public void DeleteItem(long id) => Db.Execute("DELETE FROM items WHERE id=?", id);

    // ---------- ACL backup ----------
    public AclBackup? GetBackup(string path)
    {
        var r = Db.Query("SELECT * FROM acl_backup WHERE path=? COLLATE NOCASE", path).FirstOrDefault();
        return r == null ? null : new AclBackup { Path = r.S("path")!, ItemId = r.L("item_id"), Sddl = r.S("sddl")!, IsDirectory = r.B("is_dir"), TakenAt = r.D("taken_at") };
    }
    public List<AclBackup> AllBackups() => Db.Query("SELECT * FROM acl_backup").Select(r => new AclBackup { Path = r.S("path")!, ItemId = r.L("item_id"), Sddl = r.S("sddl")!, IsDirectory = r.B("is_dir"), TakenAt = r.D("taken_at") }).ToList();
    public void SaveBackup(AclBackup b) => Db.Execute("INSERT INTO acl_backup(path,item_id,sddl,is_dir,taken_at) VALUES(?,?,?,?,?) ON CONFLICT(path) DO NOTHING", b.Path, b.ItemId, b.Sddl, b.IsDirectory, b.TakenAt);
    public void DeleteBackup(string path) => Db.Execute("DELETE FROM acl_backup WHERE path=? COLLATE NOCASE", path);
    public void RenameBackup(string oldPath, string newPath) => Db.Execute("UPDATE acl_backup SET path=? WHERE path=? COLLATE NOCASE", newPath, oldPath);

    // ---------- audit ----------
    public void AddAudit(AuditEntry e) => Db.Execute("INSERT INTO audit(ts,type,user,path,process,ext,access,result,category,detail,source) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        e.Time, e.Type, e.User, e.Path, e.Process, e.Extension, e.Access, e.Result, e.Category, e.Detail, e.Source);

    public List<AuditEntry> QueryAudit(AuditQuery q)
    {
        var where = new List<string>(); var args = new List<object?>();
        if (q.From is { } f) { where.Add("ts >= ?"); args.Add(f); }
        if (q.To is { } t) { where.Add("ts <= ?"); args.Add(t); }
        if (!string.IsNullOrEmpty(q.Type)) { where.Add("type = ?"); args.Add(q.Type); }
        if (!string.IsNullOrEmpty(q.Category)) { where.Add("category = ?"); args.Add(q.Category); }
        if (!string.IsNullOrEmpty(q.Text)) { where.Add("(path LIKE ? OR process LIKE ? OR user LIKE ? OR detail LIKE ?)"); var like = "%" + q.Text + "%"; args.AddRange(new object?[] { like, like, like, like }); }
        var sql = "SELECT * FROM audit" + (where.Count > 0 ? " WHERE " + string.Join(" AND ", where) : "") + " ORDER BY id DESC LIMIT " + Math.Clamp(q.Limit, 1, 100000);
        return Db.Query(sql, args.ToArray()).Select(r => new AuditEntry
        {
            Id = r.L("id"), Time = r.D("ts"), Type = r.S("type")!, User = r.S("user"), Path = r.S("path"), Process = r.S("process"),
            Extension = r.S("ext"), Access = r.S("access"), Result = r.S("result")!, Category = r.S("category"), Detail = r.S("detail"), Source = r.S("source")!,
        }).ToList();
    }

    public int PurgeAudit(DateTime before) => Db.Execute("DELETE FROM audit WHERE ts < ?", before);

    // ---------- vault ----------
    public void AddVault(VaultEntry v) => Db.Execute("INSERT INTO vault(id,original_path,file_name,size,sha256,stored_at) VALUES(?,?,?,?,?,?)", v.Id, v.OriginalPath, v.FileName, v.Size, v.Sha256, v.StoredAt);
    public List<VaultEntry> VaultEntries() => Db.Query("SELECT * FROM vault ORDER BY stored_at DESC").Select(r => new VaultEntry { Id = r.S("id")!, OriginalPath = r.S("original_path")!, FileName = r.S("file_name")!, Size = r.L("size"), Sha256 = r.S("sha256")!, StoredAt = r.D("stored_at") }).ToList();
    public VaultEntry? Vault(string id) => VaultEntries().FirstOrDefault(v => v.Id == id);
    public void DeleteVault(string id) => Db.Execute("DELETE FROM vault WHERE id=?", id);

    public void Dispose() => Db.Dispose();
}
