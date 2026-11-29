namespace Guard.Core;

public static class GuardInfo
{
    public const string ProductName = "이음 PC가드";
    public const string ServiceName = "EumPcGuard";
    public const string PipeName = "EumPcGuard.v2";
    public static string Version => typeof(GuardInfo).Assembly.GetName().Version?.ToString(3) ?? "2.0.0";
}

public static class GuardPaths
{
    public static string DataDir
    {
        get
        {
            var env = Environment.GetEnvironmentVariable("EUMGUARD_DATA");
            if (!string.IsNullOrEmpty(env)) return env;
            var pd = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
            if (string.IsNullOrEmpty(pd)) pd = Path.GetTempPath();
            return Path.Combine(pd, "EumPcGuard");
        }
    }
    public static string Database => Path.Combine(DataDir, "guard.db");
    public static string VaultDir => Path.Combine(DataDir, "Vault");
    public static string AclBackupDir => Path.Combine(DataDir, "AclBackup");
    public static string LogDir => Path.Combine(DataDir, "Logs");

    public static void Ensure()
    {
        Directory.CreateDirectory(DataDir);
        Directory.CreateDirectory(VaultDir);
        Directory.CreateDirectory(AclBackupDir);
        Directory.CreateDirectory(LogDir);
    }
}

/// <summary>
/// Windows 필수 경로 보호 제외 규칙. 부팅·로그인 장애를 막기 위해 이 경로들은 등록 자체를 거부한다.
/// </summary>
public static class SystemPathGuard
{
    public static string? Reject(string path, ItemKind kind)
    {
        string full;
        try { full = Path.GetFullPath(path).TrimEnd('\\', '/'); }
        catch { return "경로 형식이 올바르지 않습니다."; }

        var sysRoot = (Environment.GetEnvironmentVariable("SystemRoot") ?? @"C:\Windows").TrimEnd('\\');
        var sysDrive = (Environment.GetEnvironmentVariable("SystemDrive") ?? "C:").TrimEnd('\\');
        var deny = new List<string>
        {
            sysRoot,
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Microsoft"),
            GuardPaths.DataDir,
            sysDrive + @"\Boot", sysDrive + @"\Recovery", sysDrive + @"\System Volume Information", sysDrive + @"\$Recycle.Bin",
        };

        foreach (var d in deny.Where(s => !string.IsNullOrEmpty(s)))
        {
            var dd = d.TrimEnd('\\');
            if (full.Equals(dd, StringComparison.OrdinalIgnoreCase) ||
                full.StartsWith(dd + "\\", StringComparison.OrdinalIgnoreCase))
            {
                // 실행 차단(Program)만은 Program Files 아래 exe 허용 (예: EXCEL.EXE)
                if (kind == ItemKind.Program && !dd.Equals(sysRoot, StringComparison.OrdinalIgnoreCase) && !dd.Equals(GuardPaths.DataDir.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
                    continue;
                return $"Windows 필수 경로는 보호할 수 없습니다: {dd}";
            }
        }

        if (kind is ItemKind.Drive or ItemKind.Folder or ItemKind.ExtensionScope)
        {
            if (full.Length <= 3 && full.StartsWith(sysDrive, StringComparison.OrdinalIgnoreCase) && kind != ItemKind.ExtensionScope)
                return "시스템 드라이브 전체는 보호할 수 없습니다. 폴더 단위 또는 확장자 범위로 등록하세요.";
            // 사용자 프로필 루트·AppData 통째 보호 금지 (로그인 장애 방지)
            var users = Path.Combine(sysDrive + "\\", "Users");
            if (full.Equals(users, StringComparison.OrdinalIgnoreCase)) return "사용자 폴더 전체는 보호할 수 없습니다.";
            if (full.StartsWith(users + "\\", StringComparison.OrdinalIgnoreCase))
            {
                var rest = full.Substring(users.Length + 1).Split('\\');
                if (rest.Length == 1 && kind != ItemKind.ExtensionScope) return "사용자 프로필 폴더 전체는 보호할 수 없습니다. 문서·바탕화면 등 하위 폴더를 지정하세요.";
                if (rest.Length >= 2 && rest[1].Equals("AppData", StringComparison.OrdinalIgnoreCase)) return "AppData 폴더는 보호할 수 없습니다.";
                if (rest.Length >= 2 && rest[1].StartsWith("NTUSER", StringComparison.OrdinalIgnoreCase)) return "사용자 레지스트리 파일은 보호할 수 없습니다.";
            }
        }

        if (kind == ItemKind.File || kind == ItemKind.Program)
        {
            var name = Path.GetFileName(full).ToLowerInvariant();
            if (name is "pagefile.sys" or "hiberfil.sys" or "swapfile.sys" or "bootmgr" or "ntuser.dat")
                return "Windows 필수 파일은 보호할 수 없습니다.";
            if (kind == ItemKind.Program && name is "explorer.exe" or "winlogon.exe" or "csrss.exe" or "lsass.exe" or "services.exe" or "svchost.exe" or "dwm.exe" or "logonui.exe" or "eumpcguard.exe" or "eumpcguard.service.exe")
                return "Windows 필수 프로세스 또는 보호 프로그램 자신은 실행 차단할 수 없습니다.";
        }
        return null;
    }
}

public static class PasswordRules
{
    public static string? Check(string pw)
    {
        if (string.IsNullOrEmpty(pw) || pw.Length < 8) return "비밀번호는 8자 이상이어야 합니다.";
        int kinds = (pw.Any(char.IsLetter) ? 1 : 0) + (pw.Any(char.IsDigit) ? 1 : 0) + (pw.Any(ch => !char.IsLetterOrDigit(ch)) ? 1 : 0);
        if (kinds < 2) return "비밀번호는 영문·숫자·특수문자 중 2종류 이상을 섞어야 합니다.";
        return null;
    }
}
