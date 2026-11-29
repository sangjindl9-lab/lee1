using Guard.ApplicationControl;
using Guard.Audit;
using Guard.Core;
using Guard.DeviceControl;
using Guard.ExcelProtection;
using Guard.FileProtection;

namespace Guard.Service;

/// <summary>
/// 시스템 상태 점검: Windows 버전·에디션별 기능 지원, 특권, 감사 정책, 드라이브 파일 시스템, 보호 한계를 있는 그대로 표시.
/// 지원하지 않는 기능을 정상이라고 표시하지 않는다.
/// </summary>
public static class SystemChecks
{
    public static List<CheckResult> Run(GuardEngine e)
    {
        var r = new List<CheckResult>();
        r.Add(new() { Name = "운영체제", Level = "info", Detail = EditionInfo.ProductName() + $" / {System.Runtime.InteropServices.RuntimeInformation.OSArchitecture}" });
        var build = Environment.OSVersion.Version.Build;
        r.Add(new() { Name = "지원 버전", Level = build >= 17763 ? "ok" : "fail", Detail = build >= 17763 ? "Windows 10 1809 이상 — 지원" : "Windows 10 1809 미만은 지원하지 않습니다." });
        r.Add(new() { Name = "보호 서비스", Level = "ok", Detail = $"실행 중 (버전 {GuardInfo.Version}, 계정 {Environment.UserName})" });

        var missing = AclProtector.MissingPrivileges;
        r.Add(new() { Name = "파일 보호 특권 (백업·복원·소유권·보안)", Level = missing.Count == 0 ? "ok" : "fail", Detail = missing.Count == 0 ? "모두 활성화" : "활성화 실패: " + string.Join(", ", missing) + " — 서비스가 LocalSystem 계정으로 실행 중인지 확인하세요." });

        bool audit = AuditPolicy.IsFileSystemFailureAuditEnabled();
        r.Add(new() { Name = "Windows 파일 접근 감사 (실패)", Level = audit ? "ok" : "warn", Detail = audit ? "사용 중 — 차단된 접근의 계정·프로그램이 기록됩니다." : "꺼져 있음 — 차단은 정상 동작하지만, 어떤 프로그램이 접근을 시도했는지 기록되지 않습니다. (설정 관리자 > 기록에서 사용)" });

        foreach (var d in DriveInfo.GetDrives().Where(d => d.IsReady && d.DriveType is DriveType.Fixed or DriveType.Removable))
        {
            bool ntfs = d.DriveFormat.Equals("NTFS", StringComparison.OrdinalIgnoreCase) || d.DriveFormat.Equals("ReFS", StringComparison.OrdinalIgnoreCase);
            r.Add(new() { Name = $"드라이브 {d.Name} ({d.DriveFormat})", Level = ntfs ? "ok" : "warn", Detail = ntfs ? "파일 권한 보호 지원" : "FAT/exFAT 은 파일 권한이 없어 파일·폴더 보호 불가 — USB 보호(장치 차단) 또는 암호화 저장소를 사용하세요." });
        }

        var excel = ExcelLocator.FindExcelExe();
        r.Add(new() { Name = "Microsoft Excel", Level = "info", Detail = excel ?? "설치되지 않음 (엑셀 문서 보호는 프로그램 설치 여부와 무관하게 동작)" });

        r.Add(new() { Name = "프로그램 실행 제한 방식", Level = "info", Detail = EditionInfo.AppLockerCapable()
            ? $"{EditionInfo.EditionId()} 에디션 — 파일 권한 방식 사용 (AppLocker 사용 가능 에디션이지만 이 버전은 모든 에디션 공통인 파일 권한 방식을 사용)"
            : $"{EditionInfo.EditionId()} 에디션 — AppLocker 미지원 에디션, 파일 권한(실행 거부) 방식으로 동작" });
        r.Add(new() { Name = "설치 프로그램(MSI) 차단", Level = "info", Detail = (InstallerPolicy.IsBlocked() ? "현재 차단 중" : "현재 허용") + " — Windows Installer 정책. setup.exe 형태의 독자 설치 프로그램은 '프로그램 실행 제한'에 개별 등록해야 합니다." });
        r.Add(new() { Name = "USB 저장장치 정책", Level = "info", Detail = $"현재 {UsbPolicy.Current() switch { UsbMode.Block => "차단", UsbMode.ReadOnly => "읽기 전용", _ => "허용" }} — 이미 연결된 장치는 다시 꽂아야 적용될 수 있습니다. USB 버스 외장하드가 '고정 디스크'로 잡히면 이 정책 대상이 아니므로 드라이브 보호로 등록하세요." });

        var st = e.Status(false);
        r.Add(new() { Name = "보호 상태", Level = !st.Active ? "info" : st.Complete ? "ok" : "warn", Detail = !st.Active ? "정상 모드(보호 꺼짐)" : st.Complete ? $"보호 완료 — {st.AppliedCount}/{st.ItemCount}개 적용" : $"보호 미완료 — {st.AppliedCount}/{st.ItemCount}개 적용, 대기 {st.Pending.Count}건 (열린 문서 등)" });

        r.Add(new() { Name = "보호 한계 (반드시 확인)", Level = "warn", Detail =
            "① Windows 관리자 권한을 가진 사람은 소유권 가져오기·서비스 중지·프로그램 제거 등으로 보호 정책을 바꿀 수 있습니다. 평소 사용 계정은 '표준 사용자'로 쓰고 Windows 관리자 비밀번호를 따로 관리하세요.\n" +
            "② 같은 Windows 계정을 함께 쓰면 계정 단위 구분이 불가능합니다 — 보호 모드(모든 사용자 차단)와 암호화 저장소를 함께 사용하세요.\n" +
            "③ '열람만 허용' 문서는 읽을 수 있으므로 화면 캡처·다른 이름 저장으로 내용을 옮기는 것은 막을 수 없습니다. 완전 차단이 필요하면 '모든 접근 차단'을 쓰세요.\n" +
            "④ 서비스가 중지돼도 이미 걸린 파일 권한은 유지됩니다(보호 지속). 대신 자동 보호·임시 해제 만료 복원은 서비스가 다시 시작될 때 처리됩니다.\n" +
            "⑤ 디스크를 떼어 다른 PC에 연결하면 그 PC의 관리자가 권한을 무시할 수 있습니다 — BitLocker 와 함께 사용하세요." });
        return r;
    }
}
