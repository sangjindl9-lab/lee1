using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Xml.Linq;
using Guard.Core;
using Guard.Database;

namespace Guard.Audit;

/// <summary>접근 기록 저장소. 기록 실패가 보호 동작을 막지 않도록 모든 예외를 삼킨다.</summary>
public sealed class AuditLog
{
    readonly GuardStore _store;
    public AuditLog(GuardStore store) { _store = store; }

    public void Write(AuditEntry e)
    {
        try { _store.AddAudit(e); }
        catch (Exception ex) { try { File.AppendAllText(Path.Combine(GuardPaths.LogDir, "audit-fallback.log"), $"{DateTime.Now:O} {e.Type} {e.Result} {e.Path} {e.Detail} ({ex.Message}){Environment.NewLine}"); } catch { } }
    }

    public void Info(string type, string detail, string? user = null, string result = "정보", string? path = null, string? category = null) =>
        Write(new AuditEntry { Type = type, Detail = detail, User = user, Result = result, Path = path, Category = category });

    public List<AuditEntry> Query(AuditQuery q) => _store.QueryAudit(q);
    public int Purge(int retentionDays) => _store.PurgeAudit(DateTime.Now.AddDays(-Math.Max(7, retentionDays)));
}

/// <summary>
/// Windows 개체 접근 감사 설정 (auditpol). 보호 파일 SACL과 함께 쓰면 차단된 접근이 보안 로그 4656 으로 남는다.
/// </summary>
public static class AuditPolicy
{
    const string FileSystemSubcategory = "{0CCE921D-69AE-11D9-BED3-505054503030}";

    public static (bool ok, string output) EnableFileSystemFailureAudit() => Run($"/set /subcategory:{FileSystemSubcategory} /failure:enable");

    public static bool IsFileSystemFailureAuditEnabled()
    {
        var (ok, output) = Run($"/get /subcategory:{FileSystemSubcategory} /r");
        if (!ok) return false;
        // CSV: Machine Name,Policy Target,Subcategory,Subcategory GUID,Inclusion Setting,Exclusion Setting
        var line = output.Split('\n').Skip(1).FirstOrDefault(l => l.Contains(FileSystemSubcategory, StringComparison.OrdinalIgnoreCase));
        return line != null && (line.Contains("Failure", StringComparison.OrdinalIgnoreCase) || line.Contains("실패"));
    }

    static (bool, string) Run(string args)
    {
        try
        {
            var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "auditpol.exe"), args)
            { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
            using var p = Process.Start(psi)!;
            var o = p.StandardOutput.ReadToEnd() + p.StandardError.ReadToEnd();
            p.WaitForExit(15000);
            return (p.ExitCode == 0, o);
        }
        catch (Exception ex) { return (false, ex.Message); }
    }
}

/// <summary>
/// 보안 이벤트 로그(4656 = 개체 핸들 요청 실패)를 주기적으로 읽어 보호 대상 접근 시도를 기록한다.
/// wevtapi.dll 직접 호출 — 외부 패키지 불필요.
/// </summary>
public sealed class OsAccessAuditReader
{
    [DllImport("wevtapi.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr EvtQuery(IntPtr session, string path, string query, int flags);
    [DllImport("wevtapi.dll", SetLastError = true)] static extern bool EvtNext(IntPtr resultSet, int count, [Out] IntPtr[] events, int timeout, int flags, out int returned);
    [DllImport("wevtapi.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool EvtRender(IntPtr ctx, IntPtr evt, int flags, int bufSize, IntPtr buffer, out int used, out int props);
    [DllImport("wevtapi.dll")] static extern bool EvtClose(IntPtr h);

    const int EvtQueryChannelPath = 1, EvtQueryForwardDirection = 0x100, EvtRenderEventXml = 1;

    long _lastRecordId;
    public long LastRecordId { get => _lastRecordId; set => _lastRecordId = value; }

    /// <summary>프로그램 자신·검색 색인·백신 등 시스템 프로세스의 접근은 사람의 시도가 아니므로 별도 표기.</summary>
    static readonly string[] SystemProcesses = { "eumpcguard", "searchprotocolhost", "searchindexer", "searchfilterhost", "msmpeng", "mssense", "system" };

    public sealed record OsAccessEvent(long RecordId, DateTime Time, string User, string ObjectName, string Process, string AccessMask, bool SystemNoise);

    public List<OsAccessEvent> ReadNew(int max = 500)
    {
        var list = new List<OsAccessEvent>();
        if (!OperatingSystem.IsWindows()) return list;
        string xpath = _lastRecordId > 0
            ? $"*[System[(EventID=4656 or EventID=4663) and EventRecordID>{_lastRecordId}]]"
            : $"*[System[(EventID=4656 or EventID=4663) and TimeCreated[timediff(@SystemTime) <= 600000]]]";
        var q = EvtQuery(IntPtr.Zero, "Security", xpath, EvtQueryChannelPath | EvtQueryForwardDirection);
        if (q == IntPtr.Zero) return list;
        try
        {
            var handles = new IntPtr[64];
            while (list.Count < max && EvtNext(q, handles.Length, handles, 1000, 0, out int n) && n > 0)
            {
                for (int i = 0; i < n; i++)
                {
                    try { if (Parse(Render(handles[i])) is { } e) { list.Add(e); _lastRecordId = Math.Max(_lastRecordId, e.RecordId); } }
                    catch { }
                    finally { EvtClose(handles[i]); }
                }
            }
        }
        finally { EvtClose(q); }
        return list;
    }

    static string Render(IntPtr evt)
    {
        EvtRender(IntPtr.Zero, evt, EvtRenderEventXml, 0, IntPtr.Zero, out int used, out _);
        var buf = Marshal.AllocHGlobal(used);
        try
        {
            if (!EvtRender(IntPtr.Zero, evt, EvtRenderEventXml, used, buf, out used, out _)) return "";
            return Marshal.PtrToStringUni(buf) ?? "";
        }
        finally { Marshal.FreeHGlobal(buf); }
    }

    static OsAccessEvent? Parse(string xml)
    {
        if (string.IsNullOrEmpty(xml)) return null;
        var doc = XDocument.Parse(xml);
        XNamespace ns = "http://schemas.microsoft.com/win/2004/08/events/event";
        var sys = doc.Root!.Element(ns + "System")!;
        long rid = long.Parse(sys.Element(ns + "EventRecordID")!.Value);
        var keywords = sys.Element(ns + "Keywords")?.Value ?? "";
        // 0x8010000000000000 = Audit Failure
        bool failure = keywords.StartsWith("0x801", StringComparison.OrdinalIgnoreCase);
        var time = DateTime.Parse(sys.Element(ns + "TimeCreated")!.Attribute("SystemTime")!.Value).ToLocalTime();
        var data = doc.Root.Element(ns + "EventData")!.Elements(ns + "Data").ToDictionary(d => (string)d.Attribute("Name")!, d => d.Value);
        if (!failure) return null;
        string obj = data.GetValueOrDefault("ObjectName", "");
        string proc = data.GetValueOrDefault("ProcessName", "");
        string user = (data.GetValueOrDefault("SubjectDomainName", "") + "\\" + data.GetValueOrDefault("SubjectUserName", "")).Trim('\\');
        string mask = data.GetValueOrDefault("AccessMask", "");
        var pn = Path.GetFileNameWithoutExtension(proc).ToLowerInvariant();
        bool noise = SystemProcesses.Any(s => pn.StartsWith(s));
        return new OsAccessEvent(rid, time, user, obj, proc, DescribeMask(mask), noise);
    }

    public static string DescribeMask(string hex)
    {
        if (!uint.TryParse(hex.Replace("0x", ""), System.Globalization.NumberStyles.HexNumber, null, out var m)) return hex;
        var parts = new List<string>();
        if ((m & 0x1) != 0) parts.Add("읽기");
        if ((m & 0x2) != 0) parts.Add("쓰기");
        if ((m & 0x4) != 0) parts.Add("추가");
        if ((m & 0x20) != 0) parts.Add("실행");
        if ((m & 0x10000) != 0) parts.Add("삭제·이름변경");
        if ((m & 0x40000) != 0) parts.Add("권한변경");
        if ((m & 0x80000) != 0) parts.Add("소유권변경");
        if ((m & 0x80000000) != 0) parts.Add("읽기");
        if ((m & 0x40000000) != 0) parts.Add("쓰기");
        return parts.Count == 0 ? hex : string.Join("·", parts.Distinct());
    }
}

/// <summary>접근 기록 내보내기: CSV · Excel(xlsx) · PDF용 HTML.</summary>
public static class AuditExporter
{
    static readonly string[] Headers = { "날짜", "시간", "유형", "Windows 계정", "파일명", "전체 경로", "접근 프로그램", "확장자", "접근 유형", "결과", "분류", "상세", "수집 출처" };

    static string[] Cells(AuditEntry e) => new[]
    {
        e.Time.ToString("yyyy-MM-dd"), e.Time.ToString("HH:mm:ss"), TypeName(e.Type), e.User ?? "", e.Path == null ? "" : Path.GetFileName(e.Path), e.Path ?? "",
        e.Process ?? "", e.Extension ?? "", e.Access ?? "", e.Result, e.Category == null ? "" : Categories.DisplayName(e.Category), e.Detail ?? "",
        e.Source == "os" ? "Windows 보안 로그" : "PC가드 기록",
    };

    public static string TypeName(string t) => t switch
    {
        "access" => "파일 접근", "auth" => "관리자 인증", "mode" => "보호 모드 변경", "device" => "USB·외부장치", "session" => "로그인·로그오프·잠금",
        "system" => "시스템", "vault" => "암호화 저장소", "policy" => "정책 변경", _ => t,
    };

    public static void ToCsv(IEnumerable<AuditEntry> rows, string path)
    {
        var sb = new StringBuilder();
        sb.AppendLine(string.Join(",", Headers.Select(Csv)));
        foreach (var r in rows) sb.AppendLine(string.Join(",", Cells(r).Select(Csv)));
        File.WriteAllText(path, sb.ToString(), new UTF8Encoding(true));
    }

    static string Csv(string s) => s.IndexOfAny(new[] { ',', '"', '\n', '\r' }) >= 0 ? "\"" + s.Replace("\"", "\"\"") + "\"" : s;

    /// <summary>최소 Office Open XML 통합문서 작성 (외부 라이브러리 없이 Excel에서 정상 열림).</summary>
    public static void ToXlsx(IEnumerable<AuditEntry> rows, string path)
    {
        var data = new List<string[]> { Headers };
        data.AddRange(rows.Select(Cells));
        using var fs = new FileStream(path, FileMode.Create);
        using var zip = new System.IO.Compression.ZipArchive(fs, System.IO.Compression.ZipArchiveMode.Create);
        void Add(string name, string content)
        {
            var e = zip.CreateEntry(name, System.IO.Compression.CompressionLevel.Optimal);
            using var w = new StreamWriter(e.Open(), new UTF8Encoding(false));
            w.Write(content);
        }
        Add("[Content_Types].xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/></Types>");
        Add("_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>");
        Add("xl/workbook.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"접근기록\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>");
        Add("xl/_rels/workbook.xml.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>");
        Add("xl/styles.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"2\"><font><sz val=\"10\"/><name val=\"맑은 고딕\"/></font><font><b/><sz val=\"10\"/><name val=\"맑은 고딕\"/></font></fonts><fills count=\"3\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FFDDE6F0\"/></patternFill></fill></fills><borders count=\"1\"><border/></borders><cellStyleXfs count=\"1\"><xf/></cellStyleXfs><cellXfs count=\"2\"><xf fontId=\"0\"/><xf fontId=\"1\" fillId=\"2\" applyFont=\"1\" applyFill=\"1\"/></cellXfs></styleSheet>");
        var sb = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetViews><sheetView workbookViewId=\"0\"><pane ySplit=\"1\" topLeftCell=\"A2\" state=\"frozen\"/></sheetView></sheetViews><cols>");
        int[] widths = { 11, 9, 14, 20, 26, 50, 30, 8, 14, 8, 12, 40, 16 };
        for (int i = 0; i < widths.Length; i++) sb.Append($"<col min=\"{i + 1}\" max=\"{i + 1}\" width=\"{widths[i]}\" customWidth=\"1\"/>");
        sb.Append("</cols><sheetData>");
        for (int r = 0; r < data.Count; r++)
        {
            sb.Append($"<row r=\"{r + 1}\">");
            for (int c = 0; c < data[r].Length; c++)
                sb.Append($"<c r=\"{Col(c)}{r + 1}\" t=\"inlineStr\"{(r == 0 ? " s=\"1\"" : "")}><is><t xml:space=\"preserve\">{System.Security.SecurityElement.Escape(data[r][c])}</t></is></c>");
            sb.Append("</row>");
        }
        sb.Append($"</sheetData><autoFilter ref=\"A1:{Col(Headers.Length - 1)}{data.Count}\"/></worksheet>");
        Add("xl/worksheets/sheet1.xml", sb.ToString());
    }

    static string Col(int i) { var s = ""; i++; while (i > 0) { int m = (i - 1) % 26; s = (char)('A' + m) + s; i = (i - 1) / 26; } return s; }

    public static string ToHtml(IEnumerable<AuditEntry> rows, string title)
    {
        var sb = new StringBuilder();
        sb.Append("<!DOCTYPE html><html lang=\"ko\"><head><meta charset=\"utf-8\"><title>").Append(System.Net.WebUtility.HtmlEncode(title)).Append("</title><style>")
          .Append("@page{size:A4 landscape;margin:12mm}body{font-family:'Malgun Gothic',sans-serif;font-size:9pt;color:#111}h1{font-size:14pt;margin:0 0 4px}p{margin:0 0 10px;color:#555}")
          .Append("table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:3px 4px;text-align:left;vertical-align:top;word-break:break-all}th{background:#e4e9ef}tr:nth-child(even) td{background:#fafafa}")
          .Append("</style></head><body><h1>").Append(System.Net.WebUtility.HtmlEncode(title)).Append("</h1><p>출력: ").Append(DateTime.Now.ToString("yyyy-MM-dd HH:mm")).Append(" · 이음 PC가드 ").Append(GuardInfo.Version).Append("</p><table><thead><tr>");
        foreach (var h in Headers.Where((_, i) => i != 4)) sb.Append("<th>").Append(h).Append("</th>");
        sb.Append("</tr></thead><tbody>");
        foreach (var r in rows)
        {
            sb.Append("<tr>");
            foreach (var c in Cells(r).Where((_, i) => i != 4)) sb.Append("<td>").Append(System.Net.WebUtility.HtmlEncode(c)).Append("</td>");
            sb.Append("</tr>");
        }
        sb.Append("</tbody></table></body></html>");
        return sb.ToString();
    }

    /// <summary>Windows 기본 탑재 Microsoft Edge 의 헤드리스 인쇄로 PDF 생성.</summary>
    public static string? ToPdf(IEnumerable<AuditEntry> rows, string title, string pdfPath)
    {
        var html = Path.Combine(Path.GetTempPath(), $"eumguard-report-{Guid.NewGuid():N}.html");
        File.WriteAllText(html, ToHtml(rows, title), new UTF8Encoding(false));
        try
        {
            var edge = new[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
            }.FirstOrDefault(File.Exists);
            if (edge == null) return "Microsoft Edge 를 찾을 수 없어 PDF를 만들 수 없습니다. CSV 또는 Excel 로 내보내세요.";
            var psi = new ProcessStartInfo(edge, $"--headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf=\"{pdfPath}\" \"{new Uri(html).AbsoluteUri}\"")
            { UseShellExecute = false, CreateNoWindow = true };
            using var p = Process.Start(psi)!;
            if (!p.WaitForExit(60000)) { try { p.Kill(true); } catch { } return "PDF 생성 시간이 초과되었습니다."; }
            return File.Exists(pdfPath) ? null : "PDF 파일이 생성되지 않았습니다.";
        }
        finally { try { File.Delete(html); } catch { } }
    }
}
