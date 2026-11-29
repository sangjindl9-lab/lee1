using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Guard.FileProtection;

/// <summary>Win32 보안·파일 API (외부 패키지 없이 P/Invoke).</summary>
public static class Win32
{
    public const uint READ_CONTROL = 0x20000, WRITE_DAC = 0x40000, WRITE_OWNER = 0x80000, ACCESS_SYSTEM_SECURITY = 0x1000000;
    public const uint GENERIC_READ = 0x80000000, FILE_READ_ATTRIBUTES = 0x80, SYNCHRONIZE = 0x100000;
    public const uint FILE_SHARE_ALL = 0x7;
    public const uint OPEN_EXISTING = 3;
    public const uint FILE_FLAG_BACKUP_SEMANTICS = 0x02000000, FILE_FLAG_OPEN_REPARSE_POINT = 0x00200000, FILE_FLAG_SEQUENTIAL_SCAN = 0x08000000;

    public const uint OWNER_SECURITY_INFORMATION = 0x1, GROUP_SECURITY_INFORMATION = 0x2, DACL_SECURITY_INFORMATION = 0x4, SACL_SECURITY_INFORMATION = 0x8;
    public const uint PROTECTED_DACL_SECURITY_INFORMATION = 0x80000000, UNPROTECTED_DACL_SECURITY_INFORMATION = 0x20000000;
    public const uint PROTECTED_SACL_SECURITY_INFORMATION = 0x40000000, UNPROTECTED_SACL_SECURITY_INFORMATION = 0x10000000;
    public const int SE_FILE_OBJECT = 1;
    public const ushort SE_DACL_PROTECTED = 0x1000;

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr sa, uint disposition, uint flags, IntPtr template);

    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern int GetSecurityInfo(SafeFileHandle h, int type, uint info, out IntPtr owner, out IntPtr group, out IntPtr dacl, out IntPtr sacl, out IntPtr sd);
    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern int SetSecurityInfo(SafeFileHandle h, int type, uint info, IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern int SetNamedSecurityInfoW(string name, int type, uint info, IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl);

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool ConvertSecurityDescriptorToStringSecurityDescriptorW(IntPtr sd, uint rev, uint info, out IntPtr str, out uint len);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string str, uint rev, out IntPtr sd, out uint len);
    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern bool GetSecurityDescriptorOwner(IntPtr sd, out IntPtr owner, out bool defaulted);
    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern bool GetSecurityDescriptorGroup(IntPtr sd, out IntPtr group, out bool defaulted);
    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern bool GetSecurityDescriptorDacl(IntPtr sd, out bool present, out IntPtr dacl, out bool defaulted);
    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern bool GetSecurityDescriptorSacl(IntPtr sd, out bool present, out IntPtr sacl, out bool defaulted);
    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern bool GetSecurityDescriptorControl(IntPtr sd, out ushort control, out uint revision);
    [DllImport("kernel32.dll")] public static extern IntPtr LocalFree(IntPtr h);

    [StructLayout(LayoutKind.Sequential)]
    public struct BY_HANDLE_FILE_INFORMATION
    {
        public uint FileAttributes; public uint CreationLow, CreationHigh, AccessLow, AccessHigh, WriteLow, WriteHigh; // FILETIME = DWORD 2개 (4바이트 정렬)
        public uint VolumeSerialNumber, FileSizeHigh, FileSizeLow, NumberOfLinks, FileIndexHigh, FileIndexLow;
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool GetFileInformationByHandle(SafeFileHandle h, out BY_HANDLE_FILE_INFORMATION info);

    [StructLayout(LayoutKind.Sequential)]
    public struct FILE_ID_DESCRIPTOR { public uint dwSize; public int Type; public long FileId; public long Pad; }
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern SafeFileHandle OpenFileById(SafeFileHandle volumeHint, ref FILE_ID_DESCRIPTOR id, uint access, uint share, IntPtr sa, uint flags);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern uint GetFinalPathNameByHandleW(SafeFileHandle h, StringBuilder path, uint len, uint flags);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool GetVolumeInformationW(string root, StringBuilder? name, int nameLen, out uint serial, out uint maxComp, out uint flags, StringBuilder fs, int fsLen);

    // ---------- 특권 ----------
    [StructLayout(LayoutKind.Sequential)] struct LUID { public uint Low; public int High; }
    [StructLayout(LayoutKind.Sequential)] struct TOKEN_PRIVILEGES { public int Count; public LUID Luid; public int Attr; }
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr proc, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool LookupPrivilegeValueW(string? sys, string name, out LUID luid);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool AdjustTokenPrivileges(IntPtr token, bool disableAll, ref TOKEN_PRIVILEGES p, int len, IntPtr prev, IntPtr retLen);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);

    /// <summary>프로세스 토큰의 특권 활성화. 서비스(LocalSystem)는 백업·복원·보안·소유권 특권을 갖고 있지만 기본 비활성 상태다.</summary>
    public static List<string> EnablePrivileges(params string[] names) => SetPrivileges(true, names);

    /// <summary>특권 켜기/끄기. 켜진 특권은 자식 프로세스에도 상속되므로, 외부 프로그램을 실행하기 전에는 꺼야 한다.</summary>
    public static List<string> SetPrivileges(bool enable, params string[] names)
    {
        var failed = new List<string>();
        if (!OpenProcessToken(GetCurrentProcess(), 0x20 | 0x8, out var tok)) { failed.AddRange(names); return failed; }
        try
        {
            foreach (var n in names)
            {
                if (!LookupPrivilegeValueW(null, n, out var luid)) { failed.Add(n); continue; }
                var tp = new TOKEN_PRIVILEGES { Count = 1, Luid = luid, Attr = enable ? 0x2 : 0 };
                if (!AdjustTokenPrivileges(tok, false, ref tp, 0, IntPtr.Zero, IntPtr.Zero) || Marshal.GetLastWin32Error() == 1300) failed.Add(n);
            }
        }
        finally { CloseHandle(tok); }
        return failed;
    }

    public static Win32Exception Error(string what) => new(Marshal.GetLastWin32Error(), what);
}

/// <summary>보안 설명자 읽기·쓰기 (백업 의미 체계 핸들 사용 → 차단 ACL이 걸린 파일도 서비스가 복원 가능).</summary>
public static class SecurityIo
{
    public const uint InfoOwnerGroupDacl = Win32.OWNER_SECURITY_INFORMATION | Win32.GROUP_SECURITY_INFORMATION | Win32.DACL_SECURITY_INFORMATION;

    public static SafeFileHandle OpenForSecurity(string path, bool write, bool sacl = false)
    {
        uint access = Win32.READ_CONTROL | (write ? Win32.WRITE_DAC | Win32.WRITE_OWNER : 0) | (sacl ? Win32.ACCESS_SYSTEM_SECURITY : 0);
        var h = Win32.CreateFileW(LongPath(path), access, Win32.FILE_SHARE_ALL, IntPtr.Zero, Win32.OPEN_EXISTING,
            Win32.FILE_FLAG_BACKUP_SEMANTICS | Win32.FILE_FLAG_OPEN_REPARSE_POINT, IntPtr.Zero);
        if (h.IsInvalid) throw Win32.Error("보안 정보 열기 실패: " + path);
        return h;
    }

    public static string ReadSddl(string path, bool includeSacl = false)
    {
        using var h = OpenForSecurity(path, false, includeSacl);
        uint info = InfoOwnerGroupDacl | (includeSacl ? Win32.SACL_SECURITY_INFORMATION : 0);
        int rc = Win32.GetSecurityInfo(h, Win32.SE_FILE_OBJECT, info, out _, out _, out _, out _, out var sd);
        if (rc != 0) throw new Win32Exception(rc, "GetSecurityInfo 실패: " + path);
        try
        {
            if (!Win32.ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, 1, info, out var str, out _)) throw Win32.Error("SDDL 변환 실패");
            try { return Marshal.PtrToStringUni(str)!; } finally { Win32.LocalFree(str); }
        }
        finally { Win32.LocalFree(sd); }
    }

    /// <summary>SDDL 의 소유자·그룹·DACL 을 핸들로 기록. DACL 보호 플래그(상속 차단)도 그대로 반영.</summary>
    public static void WriteSddl(string path, string sddl, bool includeOwner = true)
    {
        if (!Win32.ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, 1, out var sd, out _)) throw Win32.Error("SDDL 해석 실패");
        try
        {
            Win32.GetSecurityDescriptorOwner(sd, out var owner, out _);
            Win32.GetSecurityDescriptorGroup(sd, out var group, out _);
            Win32.GetSecurityDescriptorDacl(sd, out var present, out var dacl, out _);
            Win32.GetSecurityDescriptorControl(sd, out var control, out _);
            uint info = 0;
            if (includeOwner && owner != IntPtr.Zero) info |= Win32.OWNER_SECURITY_INFORMATION;
            if (group != IntPtr.Zero) info |= Win32.GROUP_SECURITY_INFORMATION;
            if (present)
            {
                info |= Win32.DACL_SECURITY_INFORMATION;
                info |= (control & Win32.SE_DACL_PROTECTED) != 0 ? Win32.PROTECTED_DACL_SECURITY_INFORMATION : Win32.UNPROTECTED_DACL_SECURITY_INFORMATION;
            }
            using var h = OpenForSecurity(path, true);
            int rc = Win32.SetSecurityInfo(h, Win32.SE_FILE_OBJECT, info, owner, group, dacl, IntPtr.Zero);
            if (rc != 0) throw new Win32Exception(rc, "SetSecurityInfo 실패: " + path);
        }
        finally { Win32.LocalFree(sd); }
    }

    /// <summary>폴더 DACL 을 이름 기반 API로 다시 기록해 하위 항목에 상속을 전파시킨다.</summary>
    public static int PropagateDacl(string dir, string sddl)
    {
        if (!Win32.ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, 1, out var sd, out _)) return Marshal.GetLastWin32Error();
        try
        {
            Win32.GetSecurityDescriptorDacl(sd, out var present, out var dacl, out _);
            Win32.GetSecurityDescriptorControl(sd, out var control, out _);
            if (!present) return 0;
            uint info = Win32.DACL_SECURITY_INFORMATION | ((control & Win32.SE_DACL_PROTECTED) != 0 ? Win32.PROTECTED_DACL_SECURITY_INFORMATION : Win32.UNPROTECTED_DACL_SECURITY_INFORMATION);
            return Win32.SetNamedSecurityInfoW(LongPath(dir), Win32.SE_FILE_OBJECT, info, IntPtr.Zero, IntPtr.Zero, dacl, IntPtr.Zero);
        }
        finally { Win32.LocalFree(sd); }
    }

    public static void WriteSacl(string path, string sddl)
    {
        if (!Win32.ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, 1, out var sd, out _)) throw Win32.Error("SDDL 해석 실패");
        try
        {
            Win32.GetSecurityDescriptorSacl(sd, out var present, out var sacl, out _);
            using var h = OpenForSecurity(path, false, true);
            int rc = Win32.SetSecurityInfo(h, Win32.SE_FILE_OBJECT, Win32.SACL_SECURITY_INFORMATION | Win32.UNPROTECTED_SACL_SECURITY_INFORMATION, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, present ? sacl : IntPtr.Zero);
            if (rc != 0) throw new Win32Exception(rc, "SACL 기록 실패");
        }
        finally { Win32.LocalFree(sd); }
    }

    /// <summary>보호 중인 파일도 내용을 읽을 수 있는 백업 의미 체계 스트림 (무결성 해시 계산용, 읽기 전용).</summary>
    public static FileStream OpenBackupRead(string path)
    {
        var h = Win32.CreateFileW(LongPath(path), Win32.GENERIC_READ, Win32.FILE_SHARE_ALL, IntPtr.Zero, Win32.OPEN_EXISTING,
            Win32.FILE_FLAG_BACKUP_SEMANTICS | Win32.FILE_FLAG_SEQUENTIAL_SCAN, IntPtr.Zero);
        if (h.IsInvalid) throw Win32.Error("읽기 실패: " + path);
        return new FileStream(h, FileAccess.Read, 1 << 16, false);
    }

    /// <summary>NTFS 파일 식별자 "볼륨일련번호:파일인덱스" — 이름·확장자를 바꾸거나 같은 볼륨 안에서 옮겨도 변하지 않는다.</summary>
    public static string? GetFileId(string path)
    {
        var h = Win32.CreateFileW(LongPath(path), Win32.FILE_READ_ATTRIBUTES, Win32.FILE_SHARE_ALL, IntPtr.Zero, Win32.OPEN_EXISTING, Win32.FILE_FLAG_BACKUP_SEMANTICS, IntPtr.Zero);
        using (h)
        {
            if (h.IsInvalid || !Win32.GetFileInformationByHandle(h, out var info)) return null;
            return $"{info.VolumeSerialNumber:X8}:{((ulong)info.FileIndexHigh << 32 | info.FileIndexLow):X16}";
        }
    }

    /// <summary>파일 식별자로 현재 경로 찾기 (보호 중 이름이 바뀐 경우 추적).</summary>
    public static string? FindPathById(string fileId, string hintPath) => FindPathByIdDetailed(fileId, hintPath).path;

    public static (string? path, string? error) FindPathByIdDetailed(string fileId, string hintPath)
    {
        try
        {
            var parts = fileId.Split(':');
            if (parts.Length != 2) return (null, "식별자 형식");
            var root = Path.GetPathRoot(Path.GetFullPath(hintPath));
            if (string.IsNullOrEmpty(root)) return (null, "루트 없음");
            if (!root.EndsWith('\\')) root += "\\";
            using var vol = Win32.CreateFileW(root, Win32.FILE_READ_ATTRIBUTES, Win32.FILE_SHARE_ALL, IntPtr.Zero, Win32.OPEN_EXISTING, Win32.FILE_FLAG_BACKUP_SEMANTICS, IntPtr.Zero);
            if (vol.IsInvalid) return (null, $"볼륨 열기 실패 {Marshal.GetLastWin32Error()} ({root})");
            var desc = new Win32.FILE_ID_DESCRIPTOR { dwSize = (uint)Marshal.SizeOf<Win32.FILE_ID_DESCRIPTOR>(), Type = 0, FileId = unchecked((long)Convert.ToUInt64(parts[1], 16)) };
            using var h = Win32.OpenFileById(vol, ref desc, Win32.FILE_READ_ATTRIBUTES, Win32.FILE_SHARE_ALL, IntPtr.Zero, Win32.FILE_FLAG_BACKUP_SEMANTICS);
            if (h.IsInvalid) return (null, $"OpenFileById 실패 {Marshal.GetLastWin32Error()}");
            var sb = new StringBuilder(1024);
            uint n = Win32.GetFinalPathNameByHandleW(h, sb, 1024, 0);
            if (n == 0 || n > 1024) return (null, $"경로 조회 실패 {Marshal.GetLastWin32Error()}");
            var p = sb.ToString();
            if (p.StartsWith(@"\\?\UNC\")) return (@"\\" + p[8..], null);
            if (p.StartsWith(@"\\?\")) return (p[4..], null);
            return (p, null);
        }
        catch (Exception ex) { return (null, ex.Message); }
    }

    public static string? FileSystemName(string path)
    {
        var root = Path.GetPathRoot(Path.GetFullPath(path));
        if (string.IsNullOrEmpty(root)) return null;
        if (!root.EndsWith('\\')) root += "\\";
        var fs = new StringBuilder(64);
        return Win32.GetVolumeInformationW(root, null, 0, out _, out _, out _, fs, 64) ? fs.ToString() : null;
    }

    public static string LongPath(string p) => p.Length >= 240 && !p.StartsWith(@"\\?\") ? (p.StartsWith(@"\\") ? @"\\?\UNC\" + p[2..] : @"\\?\" + p) : p;
}

/// <summary>Restart Manager — 지금 이 파일을 열고 있는 프로세스 확인 (열린 엑셀 문서 판별).</summary>
public static class RestartManager
{
    [StructLayout(LayoutKind.Sequential)] struct RM_UNIQUE_PROCESS { public int ProcessId; public System.Runtime.InteropServices.ComTypes.FILETIME StartTime; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct RM_PROCESS_INFO
    {
        public RM_UNIQUE_PROCESS Process;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string AppName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string ServiceShortName;
        public int ApplicationType; public uint AppStatus; public uint TSSessionId; [MarshalAs(UnmanagedType.Bool)] public bool bRestartable;
    }
    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint handle, int flags, StringBuilder key);
    [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint handle);
    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint h, uint nFiles, string[] files, uint nApps, IntPtr apps, uint nSvc, IntPtr svc);
    [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint h, out uint needed, ref uint count, [In, Out] RM_PROCESS_INFO[]? info, ref uint reasons);

    /// <summary>파일별 사용 중 프로세스 이름 목록.</summary>
    public static Dictionary<string, List<string>> WhoHas(IReadOnlyList<string> files)
    {
        var result = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
        // 파일 단위로 질의해야 어떤 파일이 열려 있는지 구분할 수 있다 (64개씩 묶어 먼저 거른다)
        foreach (var batch in files.Chunk(64))
        {
            if (Query(batch).Count == 0) continue;
            foreach (var f in batch)
            {
                var procs = Query(new[] { f });
                if (procs.Count > 0) result[f] = procs;
            }
        }
        return result;
    }

    static List<string> Query(string[] files)
    {
        var names = new List<string>();
        if (RmStartSession(out var h, 0, new StringBuilder(64)) != 0) return names;
        try
        {
            if (RmRegisterResources(h, (uint)files.Length, files, 0, IntPtr.Zero, 0, IntPtr.Zero) != 0) return names;
            uint needed = 0, count = 0, reasons = 0;
            int rc = RmGetList(h, out needed, ref count, null, ref reasons);
            if (rc == 234 && needed > 0)
            {
                var arr = new RM_PROCESS_INFO[needed]; count = needed;
                if (RmGetList(h, out needed, ref count, arr, ref reasons) == 0)
                    for (int i = 0; i < count; i++) names.Add($"{arr[i].AppName} (PID {arr[i].Process.ProcessId})");
            }
        }
        finally { RmEndSession(h); }
        return names;
    }
}
