using Guard.Core;

namespace Guard.FileProtection;

/// <summary>보호 엔진(엑셀·업무문서·프로그램)이 공통 ACL 엔진 위에서 "이 항목을 지금 막아야 하는가"를 판단하는 규칙.</summary>
public interface IProtectionPolicy
{
    string Name { get; }
    /// <summary>임시 해제 범위 이름 (excel / docs / programs)</summary>
    string Group { get; }
    bool Handles(ProtectedItem item);
    bool FeatureOn(ProtectedItem item, GuardSettings s);
    AccessPolicy EffectivePolicy(ProtectedItem item, GuardSettings s);
}

public static class PolicyEval
{
    public static bool IsTempUnlocked(ProtectedItem item, ProtectionState st, string group, DateTime now)
    {
        bool live = st.TempUnlockManual || (st.TempUnlockUntil is { } u && u > now);
        if (!live) return false;
        var scope = st.TempUnlockScope;
        if (scope.Count == 0 || scope.Contains("all")) return true;
        if (scope.Contains(group)) return true;
        if (scope.Contains("item:" + item.Id)) return true;
        if (item.ParentId is { } p && scope.Contains("item:" + p)) return true;
        return false;
    }

    public static bool ShouldApply(IProtectionPolicy p, ProtectedItem item, GuardSettings s, ProtectionState st, DateTime now) =>
        st.Active && p.FeatureOn(item, s) && !IsTempUnlocked(item, st, p.Group, now);

    /// <summary>범위(폴더·드라이브) 안에서 해당 확장자 파일 찾기. 시스템 경로·재분석 지점은 건너뜀.</summary>
    public static IEnumerable<string> ExpandScope(string root, IReadOnlyCollection<string> extensions)
    {
        var set = new HashSet<string>(extensions, StringComparer.OrdinalIgnoreCase);
        var opts = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint | FileAttributes.System, ReturnSpecialDirectories = false };
        IEnumerable<string> files;
        try { files = Directory.EnumerateFiles(root, "*", opts); } catch { yield break; }
        foreach (var f in files)
        {
            if (!set.Contains(Path.GetExtension(f))) continue;
            var name = Path.GetFileName(f);
            if (name.StartsWith("~$")) continue; // Office 잠금 파일
            if (SystemPathGuard.Reject(f, ItemKind.File) != null) continue;
            yield return f;
        }
    }
}
