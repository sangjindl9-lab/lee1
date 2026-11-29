using System.Diagnostics;
using System.Runtime.InteropServices;
using Guard.Core;
using Guard.FileProtection;
using Microsoft.Win32;

namespace Guard.ExcelProtection;

/// <summary>
/// 엑셀 문서 전용 보호 엔진. 업무문서 엔진과 별도로 켜고 끌 수 있으며, 실제 차단은 공통 ACL 엔진을 재사용한다.
/// 프로그램 감시가 아니라 파일 자체의 NTFS 읽기 권한을 막으므로 탐색기·엑셀·한셀·LibreOffice·WPS·PowerShell·Python·
/// 압축 프로그램·메일 첨부·네트워크 공유 등 접근 경로와 무관하게 동일하게 차단된다.
/// </summary>
public sealed class ExcelPolicy : IProtectionPolicy
{
    public string Name => "엑셀 보호 엔진";
    public string Group => "excel";
    public bool Handles(ProtectedItem item) => item.Category == Categories.Excel;
    public bool FeatureOn(ProtectedItem item, GuardSettings s)
    {
        if (!s.IsOn(Categories.Excel)) return false;
        if (item.Kind == ItemKind.Program) return s.Excel.BlockExcelExecutable;
        if (item.Kind == ItemKind.File && !s.Extensions[Categories.Excel].Contains(Path.GetExtension(item.Path), StringComparer.OrdinalIgnoreCase) && item.ParentId != null)
            return false; // 범위에서 확장된 파일인데 확장자 선택이 꺼진 경우 (예: CSV 끔)
        return true;
    }
    public AccessPolicy EffectivePolicy(ProtectedItem item, GuardSettings s) => item.Policy;
}

public static class ExcelLocator
{
    /// <summary>설치된 EXCEL.EXE 경로 (App Paths 레지스트리).</summary>
    public static string? FindExcelExe()
    {
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        {
            try
            {
                using var hk = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view).OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\excel.exe");
                var p = hk?.GetValue(null) as string;
                if (!string.IsNullOrEmpty(p) && File.Exists(p.Trim('"'))) return p.Trim('"');
            }
            catch { }
        }
        return null;
    }

    /// <summary>엑셀 호환 프로그램 (참고 표시용 — 차단은 파일 권한으로 하므로 이 목록에 의존하지 않음).</summary>
    public static readonly string[] CompatibleProcesses = { "excel", "hcell", "soffice", "scalc", "et", "wps", "wpscloudsvr" };

    public static List<string> RunningSpreadsheetApps() =>
        Process.GetProcesses().Where(p => CompatibleProcesses.Contains(p.ProcessName.ToLowerInvariant())).Select(p => $"{p.ProcessName} (PID {p.Id})").ToList();
}

/// <summary>보호 활성화 시 노출 경로 점검: 자동 복구 파일·임시/잠금 파일·최근 문서 목록.</summary>
public static class ExposureScanner
{
    public static List<CheckResult> Scan(IEnumerable<string> protectedPaths)
    {
        var results = new List<CheckResult>();
        var usersRoot = Path.Combine(Path.GetPathRoot(Environment.SystemDirectory) ?? @"C:\", "Users");
        var profiles = Directory.Exists(usersRoot) ? Directory.GetDirectories(usersRoot) : Array.Empty<string>();
        int autoRecover = 0, recent = 0;
        foreach (var prof in profiles)
        {
            foreach (var rel in new[] { @"AppData\Roaming\Microsoft\Excel", @"AppData\Local\Microsoft\Office\UnsavedFiles" })
            {
                var d = Path.Combine(prof, rel);
                try { if (Directory.Exists(d)) autoRecover += Directory.EnumerateFiles(d, "*", new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true }).Count(f => f.EndsWith(".xlsb") || f.EndsWith(".xar") || f.EndsWith(".tmp") || f.EndsWith(".xlsx")); } catch { }
            }
            var rec = Path.Combine(prof, @"AppData\Roaming\Microsoft\Windows\Recent");
            try { if (Directory.Exists(rec)) recent += Directory.EnumerateFiles(rec, "*.xls*.lnk").Count(); } catch { }
        }
        results.Add(new CheckResult
        {
            Name = "엑셀 자동 복구·저장 안 된 파일",
            Level = autoRecover > 0 ? "warn" : "ok",
            Detail = autoRecover > 0 ? $"자동 복구/임시 저장 파일 {autoRecover}개 발견 — 보호 문서의 사본일 수 있습니다. 엑셀 [파일 > 정보 > 통합 문서 관리]에서 정리하거나 해당 폴더를 확인하세요. (자동 삭제하지 않음)" : "발견되지 않음",
        });

        int lockFiles = 0;
        foreach (var p in protectedPaths)
        {
            try
            {
                var dir = Path.GetDirectoryName(p); if (dir == null) continue;
                var lockName = Path.Combine(dir, "~$" + Path.GetFileName(p)[Math.Min(2, Path.GetFileName(p).Length)..]);
                if (File.Exists(lockName) || File.Exists(Path.Combine(dir, "~$" + Path.GetFileName(p)))) lockFiles++;
            }
            catch { }
        }
        results.Add(new CheckResult
        {
            Name = "엑셀 잠금(~$) 파일",
            Level = lockFiles > 0 ? "warn" : "ok",
            Detail = lockFiles > 0 ? $"{lockFiles}개 문서에 잠금 파일이 있습니다 — 해당 문서가 아직 열려 있거나 비정상 종료되었습니다." : "없음",
        });
        results.Add(new CheckResult
        {
            Name = "최근 사용 문서 목록",
            Level = recent > 0 ? "info" : "ok",
            Detail = recent > 0 ? $"최근 문서 바로가기 {recent}개 — 파일 이름은 보일 수 있으나, 열기는 파일 권한으로 차단됩니다." : "없음",
        });
        results.Add(new CheckResult
        {
            Name = "탐색기 미리보기·썸네일",
            Level = "info",
            Detail = "미리보기 처리기는 파일 내용을 읽어야 하므로 보호 중에는 표시되지 않습니다. 보호 이전에 만들어진 썸네일 캐시에 이미지 형식 문서 미리보기가 남아 있을 수 있습니다.",
        });
        return results;
    }
}

/// <summary>
/// 사용자 세션에서 실행 중인 Microsoft Excel 의 열린 통합문서 확인 (COM). 관리자 UI(사용자 계정)에서 호출한다.
/// 저장되지 않은 문서를 강제로 닫거나 삭제하지 않는다 — 사용자가 고른 작업만 수행.
/// </summary>
public static class OpenWorkbookInspector
{
    public sealed class WorkbookInfo
    {
        public string Name { get; set; } = "";
        public string FullName { get; set; } = "";
        public bool Saved { get; set; }
        public bool HasPath { get; set; }
        public bool ReadOnly { get; set; }
    }

    [DllImport("oleaut32.dll", PreserveSig = false)]
    static extern void GetActiveObject(ref Guid rclsid, IntPtr reserved, [MarshalAs(UnmanagedType.IUnknown)] out object ppunk);
    [DllImport("ole32.dll")] static extern int CLSIDFromProgID([MarshalAs(UnmanagedType.LPWStr)] string progId, out Guid clsid);

    static object? GetExcel()
    {
        if (CLSIDFromProgID("Excel.Application", out var clsid) != 0) return null;
        try { GetActiveObject(ref clsid, IntPtr.Zero, out var o); return o; } catch { return null; }
    }

    public static (List<WorkbookInfo> books, string? note) List()
    {
        var list = new List<WorkbookInfo>();
        int excelProcs = Process.GetProcessesByName("EXCEL").Length;
        dynamic? app = GetExcel();
        if (app == null)
            return (list, excelProcs > 0 ? $"EXCEL 프로세스 {excelProcs}개가 실행 중이지만 통합문서 정보를 가져올 수 없습니다 (다른 권한으로 실행되었거나 대화상자가 열려 있음). 직접 저장 후 닫아 주세요." : null);
        try
        {
            foreach (dynamic wb in app.Workbooks)
            {
                string path = wb.Path;
                list.Add(new WorkbookInfo { Name = wb.Name, FullName = wb.FullName, Saved = wb.Saved, HasPath = !string.IsNullOrEmpty(path), ReadOnly = wb.ReadOnly });
                Marshal.ReleaseComObject(wb);
            }
        }
        catch (Exception ex) { return (list, "통합문서 목록 확인 중 오류: " + ex.Message); }
        finally { Marshal.ReleaseComObject(app); }
        string? note = excelProcs > 1 ? $"EXCEL 프로세스가 {excelProcs}개입니다. 첫 번째 인스턴스만 확인되었으니 다른 창도 확인하세요." : null;
        return (list, note);
    }

    /// <summary>경로가 있는 통합문서를 저장 후 닫기. 새 문서(경로 없음)는 사용자에게 엑셀에서 직접 저장하도록 안내.</summary>
    public static string? SaveAndClose(string fullName)
    {
        dynamic? app = GetExcel();
        if (app == null) return "Excel에 연결할 수 없습니다.";
        try
        {
            foreach (dynamic wb in app.Workbooks)
            {
                if (!string.Equals((string)wb.FullName, fullName, StringComparison.OrdinalIgnoreCase)) continue;
                if (string.IsNullOrEmpty((string)wb.Path)) return "아직 한 번도 저장하지 않은 새 문서입니다. 엑셀에서 '다른 이름으로 저장'을 먼저 해 주세요.";
                if (!(bool)wb.Saved)
                {
                    if ((bool)wb.ReadOnly) return "읽기 전용으로 열린 문서라 저장할 수 없습니다. 엑셀에서 다른 이름으로 저장해 주세요.";
                    wb.Save();
                }
                wb.Close(false);
                return null;
            }
            return "문서를 찾을 수 없습니다 (이미 닫혔을 수 있음).";
        }
        catch (Exception ex) { return "저장·닫기 실패: " + ex.Message + " — 문서는 그대로 열려 있습니다."; }
        finally { Marshal.ReleaseComObject(app); }
    }
}
