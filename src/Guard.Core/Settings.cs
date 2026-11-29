using System.Text.Json;
using System.Text.Json.Serialization;

namespace Guard.Core;

/// <summary>보호 대상 분류. 대시보드 ON/OFF 스위치와 1:1로 연결된다.</summary>
public static class Categories
{
    public const string Excel = "excel";
    public const string Hwp = "hwp";
    public const string Word = "word";
    public const string Ppt = "ppt";
    public const string Pdf = "pdf";
    public const string Cad = "cad";
    public const string Archive = "archive";
    public const string Image = "image";
    public const string Video = "video";
    public const string Db = "db";
    public const string Custom = "custom";   // 사용자 지정 확장자·파일·폴더
    public const string Program = "program"; // 실행 제한 프로그램
    public const string Folder = "folder";   // 폴더 통째 보호
    public const string Drive = "drive";     // 드라이브 통째 보호

    public static readonly string[] Documents = { Hwp, Word, Ppt, Pdf, Cad, Archive, Image, Video, Db };
    public static readonly string[] All = { Excel, Hwp, Word, Ppt, Pdf, Cad, Archive, Image, Video, Db, Custom, Program, Folder, Drive };

    public static string DisplayName(string c) => c switch
    {
        Excel => "엑셀 문서", Hwp => "한글 문서", Word => "워드 문서", Ppt => "파워포인트", Pdf => "PDF 문서",
        Cad => "CAD 도면", Archive => "압축파일", Image => "이미지", Video => "동영상", Db => "데이터베이스",
        Custom => "사용자 지정", Program => "프로그램 실행 제한", Folder => "폴더 보호", Drive => "드라이브 보호",
        _ => c
    };
}

public static class FileTypes
{
    public static readonly Dictionary<string, string[]> Defaults = new()
    {
        [Categories.Excel] = new[] { ".xls", ".xlsx", ".xlsm", ".xlsb", ".xlt", ".xltx", ".xltm", ".xla", ".xlam", ".csv", ".tsv", ".ods" },
        [Categories.Hwp] = new[] { ".hwp", ".hwpx", ".hwt", ".cell", ".show" },
        [Categories.Word] = new[] { ".doc", ".docx", ".docm", ".dot", ".dotx", ".rtf", ".odt" },
        [Categories.Ppt] = new[] { ".ppt", ".pptx", ".pptm", ".pps", ".ppsx", ".odp" },
        [Categories.Pdf] = new[] { ".pdf" },
        [Categories.Cad] = new[] { ".dwg", ".dxf", ".dwf", ".dgn" },
        [Categories.Archive] = new[] { ".zip", ".rar", ".7z", ".alz", ".egg", ".tar", ".gz" },
        [Categories.Image] = new[] { ".jpg", ".jpeg", ".png", ".bmp", ".gif", ".tif", ".tiff", ".heic" },
        [Categories.Video] = new[] { ".mp4", ".avi", ".mov", ".mkv", ".wmv" },
        [Categories.Db] = new[] { ".db", ".sqlite", ".sqlite3", ".mdb", ".accdb" },
        [Categories.Custom] = Array.Empty<string>(),
    };

    /// <summary>다른 용도로도 흔히 쓰여 기본값을 꺼 두는 확장자 (사용자가 개별 선택).</summary>
    public static readonly HashSet<string> OptInByDefault = new(StringComparer.OrdinalIgnoreCase) { ".csv", ".tsv", ".db", ".gz", ".tar" };
}

public enum AccessPolicy
{
    /// <summary>열기·읽기·복사·수정·삭제 모두 차단</summary>
    BlockAll = 0,
    /// <summary>열람만 허용, 수정·삭제·이름변경 차단</summary>
    ReadOnly = 1,
}

public sealed class GuardSettings
{
    public int SchemaVersion { get; set; } = 2;

    /// <summary>대시보드 기능 스위치. 키 = Categories.* 또는 아래 특수 키.</summary>
    public Dictionary<string, bool> Features { get; set; } = DefaultFeatures();

    public const string FeatUsb = "usb";
    public const string FeatCopy = "copy";       // 파일 복사 제한
    public const string FeatDelete = "delete";   // 파일 삭제·이름변경 강력 제한
    public const string FeatAuto = "auto";       // 자동 보호

    public ExcelSettings Excel { get; set; } = new();
    /// <summary>업무 문서 범위(폴더·드라이브) 안에 보호 중 새로 생긴 문서도 자동 보호.</summary>
    public bool ProtectNewDocuments { get; set; } = true;
    public Dictionary<string, List<string>> Extensions { get; set; } = DefaultExtensions();
    public AuthSettings Auth { get; set; } = new();
    public AutoProtectSettings AutoProtect { get; set; } = new();
    public DeviceSettings Device { get; set; } = new();
    public ProgramSettings Programs { get; set; } = new();
    public AccountScopeSettings Accounts { get; set; } = new();
    public AuditSettings Audit { get; set; } = new();
    public UiSettings Ui { get; set; } = new();

    public static Dictionary<string, bool> DefaultFeatures()
    {
        var d = new Dictionary<string, bool>();
        foreach (var c in Categories.All) d[c] = true;
        d[FeatUsb] = false; d[FeatCopy] = true; d[FeatDelete] = false; d[FeatAuto] = true;
        return d;
    }

    public static Dictionary<string, List<string>> DefaultExtensions()
    {
        var d = new Dictionary<string, List<string>>();
        foreach (var (k, v) in FileTypes.Defaults)
            d[k] = v.Where(e => !FileTypes.OptInByDefault.Contains(e)).ToList();
        return d;
    }

    public bool IsOn(string key) => Features.TryGetValue(key, out var v) && v;

    public string? CategoryForExtension(string ext)
    {
        foreach (var (cat, list) in Extensions)
            if (list.Any(e => string.Equals(e, ext, StringComparison.OrdinalIgnoreCase))) return cat;
        return null;
    }

    public GuardSettings Clone() => JsonSerializer.Deserialize<GuardSettings>(JsonSerializer.Serialize(this, Json.Options), Json.Options)!;
}

public sealed class ExcelSettings
{
    /// <summary>기본 접근 정책 (모든 열기 차단 / 열람만 허용).</summary>
    public AccessPolicy DefaultPolicy { get; set; } = AccessPolicy.BlockAll;
    /// <summary>엑셀 프로그램(EXCEL.EXE) 실행 자체 차단.</summary>
    public bool BlockExcelExecutable { get; set; } = false;
    /// <summary>보호 범위(폴더·드라이브) 안에 새로 생긴 엑셀 파일도 자동 등록. 끄면 "기존 문서만 차단, 새 문서 작성 허용".</summary>
    public bool ProtectNewFiles { get; set; } = false;
    /// <summary>보호 활성화 시 열린 엑셀 문서 확인 절차 수행.</summary>
    public bool CheckOpenWorkbooks { get; set; } = true;
}

public sealed class AuthSettings
{
    public string AdminUserName { get; set; } = "admin";
    public int MaxFailures { get; set; } = 5;
    public int LockoutMinutes { get; set; } = 5;
    public int SessionMinutes { get; set; } = 10;
    public string Hotkey { get; set; } = "Ctrl+Alt+Shift+F12";
    /// <summary>비밀번호에 더해 Windows Hello 확인을 추가로 요구 (2단계).</summary>
    public bool RequireWindowsHello { get; set; } = false;
}

public sealed class AutoProtectSettings
{
    public bool OnBoot { get; set; } = true;
    public bool OnLogon { get; set; } = true;
    public bool OnLock { get; set; } = true;
    public bool OnSuspend { get; set; } = true;
    public bool OnResume { get; set; } = true;
    public bool OnHotkeyWithoutLogin { get; set; } = false; // 단축키 + Shift 길게 = 즉시 보호
    /// <summary>미사용 N분 후 보호 (0 = 사용 안 함).</summary>
    public int IdleMinutes { get; set; } = 10;
    public List<ScheduleWindow> Schedules { get; set; } = new();
}

public sealed class ScheduleWindow
{
    public bool Enabled { get; set; } = true;
    /// <summary>요일 (0=일 … 6=토)</summary>
    public List<int> Days { get; set; } = new() { 1, 2, 3, 4, 5 };
    public string Start { get; set; } = "18:00";
    public string End { get; set; } = "09:00";

    public bool Contains(DateTime now)
    {
        if (!Enabled || !TimeSpan.TryParse(Start, out var s) || !TimeSpan.TryParse(End, out var e)) return false;
        var t = now.TimeOfDay;
        if (s <= e) return Days.Contains((int)now.DayOfWeek) && t >= s && t < e;
        // 자정을 넘는 구간: 시작 요일 기준
        if (t >= s) return Days.Contains((int)now.DayOfWeek);
        return t < e && Days.Contains(((int)now.DayOfWeek + 6) % 7);
    }
}

public enum UsbMode { Allow = 0, ReadOnly = 1, Block = 2 }

public sealed class DeviceSettings
{
    public UsbMode Mode { get; set; } = UsbMode.Block;
    public bool LogDevices { get; set; } = true;
    /// <summary>허용 USB (볼륨 일련번호 16진수). 등록된 장치가 연결되면 보호 중에도 정책을 일시 해제한다.</summary>
    public List<AllowedDevice> Allowed { get; set; } = new();
}

public sealed class AllowedDevice
{
    public string VolumeSerial { get; set; } = "";
    public string Label { get; set; } = "";
    public string Note { get; set; } = "";
}

public sealed class ProgramSettings
{
    /// <summary>Windows Installer(MSI) 설치 차단 정책.</summary>
    public bool BlockMsiInstallers { get; set; } = false;
}

public sealed class AccountScopeSettings
{
    /// <summary>true = 모든 사용자(Everyone)에게 차단 적용. false = 아래 SID 목록에만 적용.</summary>
    public bool AllUsers { get; set; } = true;
    public List<string> Sids { get; set; } = new();
    /// <summary>네트워크 공유로 들어오는 접근(NETWORK)도 항상 차단.</summary>
    public bool AlwaysBlockNetwork { get; set; } = true;
}

public sealed class AuditSettings
{
    /// <summary>Windows 개체 접근 감사(보안 로그 4656) 사용 — 차단된 접근의 프로그램·계정 기록.</summary>
    public bool UseOsObjectAudit { get; set; } = true;
    public int RetentionDays { get; set; } = 365;
}

public sealed class UiSettings
{
    public bool ShowTrayIcon { get; set; } = true;
    public string Language { get; set; } = "ko";
    public string Theme { get; set; } = "Light";
    public bool StartAgentAtLogon { get; set; } = true;
}

/// <summary>서비스가 유지하는 보호 상태 (재부팅 후 복원).</summary>
public sealed class ProtectionState
{
    public bool Active { get; set; }
    public DateTime? TempUnlockUntil { get; set; }
    /// <summary>임시 해제 범위: "all", "excel", "docs", 또는 "item:{id}" 목록.</summary>
    public List<string> TempUnlockScope { get; set; } = new();
    public bool TempUnlockManual { get; set; }
    public DateTime? LastChange { get; set; }
    public string LastReason { get; set; } = "";
}

public static class Json
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = false,
        Converters = { new JsonStringEnumConverter() },
        PropertyNameCaseInsensitive = true,
    };
    public static string Serialize<T>(T v) => JsonSerializer.Serialize(v, Options);
    public static T? Deserialize<T>(string s) => JsonSerializer.Deserialize<T>(s, Options);
}
