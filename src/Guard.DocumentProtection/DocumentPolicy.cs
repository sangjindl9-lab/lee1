using Guard.Core;
using Guard.FileProtection;

namespace Guard.DocumentProtection;

/// <summary>
/// 전체 업무 문서 보호 엔진 (한글·워드·PPT·PDF·CAD·압축·이미지·동영상·DB·사용자 지정 확장자, 폴더·드라이브).
/// 엑셀 엔진과 독립적으로 켜고 끄며, 공통 ACL 엔진을 재사용한다.
/// </summary>
public sealed class DocumentPolicy : IProtectionPolicy
{
    public string Name => "업무 문서 보호 엔진";
    public string Group => "docs";

    public bool Handles(ProtectedItem item) => item.Category != Categories.Excel && item.Category != Categories.Program;

    public bool FeatureOn(ProtectedItem item, GuardSettings s)
    {
        if (!s.IsOn(item.Category)) return false;
        if (item.ParentId != null && item.Kind == ItemKind.File && s.Extensions.TryGetValue(item.Category, out var exts))
            return exts.Contains(Path.GetExtension(item.Path), StringComparer.OrdinalIgnoreCase);
        return true;
    }

    public AccessPolicy EffectivePolicy(ProtectedItem item, GuardSettings s) => item.Policy;

    /// <summary>파일 확장자로 분류 추정 (등록 시 자동 분류). 확장자는 분류용일 뿐 차단은 파일 권한으로 한다.</summary>
    public static string Classify(string path, GuardSettings s) =>
        s.CategoryForExtension(Path.GetExtension(path)) ?? FileTypes.Defaults.FirstOrDefault(kv => kv.Value.Contains(Path.GetExtension(path), StringComparer.OrdinalIgnoreCase)).Key ?? Categories.Custom;
}
