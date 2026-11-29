using Guard.Core;
using Guard.FileProtection;
using Microsoft.Win32;

namespace Guard.ApplicationControl;

/// <summary>
/// 프로그램 실행 제한: 지정한 실행 파일(.exe)에 NTFS '실행·읽기' 거부를 걸어 어떤 방법으로도 실행·복사되지 않게 한다.
/// (AppLocker/WDAC 는 Enterprise·Education 에디션 정책이 필요해, 모든 에디션에서 동작하는 파일 권한 방식을 기본으로 사용)
/// </summary>
public sealed class ProgramPolicy : IProtectionPolicy
{
    public string Name => "프로그램 실행 제한";
    public string Group => "programs";
    public bool Handles(ProtectedItem item) => item.Category == Categories.Program;
    public bool FeatureOn(ProtectedItem item, GuardSettings s) => s.IsOn(Categories.Program);
    public AccessPolicy EffectivePolicy(ProtectedItem item, GuardSettings s) => AccessPolicy.BlockAll;
}

/// <summary>Windows Installer(MSI) 설치 차단 — 공식 정책 키 DisableMSI=2.</summary>
public static class InstallerPolicy
{
    const string Key = @"SOFTWARE\Policies\Microsoft\Windows\Installer";
    const string Marker = @"SOFTWARE\EumPcGuard";

    public static void Apply(bool block)
    {
        using var hk = Registry.LocalMachine.CreateSubKey(Key, true);
        using var mk = Registry.LocalMachine.CreateSubKey(Marker, true);
        if (block)
        {
            // 원래 값 백업 (최초 1회)
            if (mk.GetValue("OrigDisableMSI") == null) mk.SetValue("OrigDisableMSI", hk.GetValue("DisableMSI") is int v ? v : -1, RegistryValueKind.DWord);
            hk.SetValue("DisableMSI", 2, RegistryValueKind.DWord);
        }
        else Restore();
    }

    public static void Restore()
    {
        using var mk = Registry.LocalMachine.OpenSubKey(Marker, true);
        var orig = mk?.GetValue("OrigDisableMSI");
        if (orig == null) return;
        using var hk = Registry.LocalMachine.CreateSubKey(Key, true);
        if (orig is int o && o >= 0) hk.SetValue("DisableMSI", o, RegistryValueKind.DWord); else hk.DeleteValue("DisableMSI", false);
        mk!.DeleteValue("OrigDisableMSI", false);
    }

    public static bool IsBlocked()
    {
        using var hk = Registry.LocalMachine.OpenSubKey(Key);
        return hk?.GetValue("DisableMSI") is int v && v == 2;
    }
}

public static class EditionInfo
{
    public static string ProductName()
    {
        using var hk = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
        var name = hk?.GetValue("ProductName") as string ?? "Windows";
        var build = hk?.GetValue("CurrentBuildNumber") as string ?? "";
        if (int.TryParse(build, out var b) && b >= 22000) name = name.Replace("Windows 10", "Windows 11");
        return $"{name} (빌드 {build}, {hk?.GetValue("DisplayVersion")})";
    }

    public static string EditionId()
    {
        using var hk = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
        return hk?.GetValue("EditionID") as string ?? "";
    }

    public static bool AppLockerCapable() => EditionId() is "Enterprise" or "Education" or "EnterpriseS" or "ServerStandard" or "ServerDatacenter";
}
