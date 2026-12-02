namespace Guard.Core;

public enum ItemKind
{
    /// <summary>개별 파일</summary>
    File = 0,
    /// <summary>폴더 전체 (하위 상속 차단)</summary>
    Folder = 1,
    /// <summary>드라이브 루트 전체 (시스템 드라이브 제외)</summary>
    Drive = 2,
    /// <summary>실행 파일 (.exe) 실행 차단</summary>
    Program = 3,
    /// <summary>폴더·드라이브 안의 해당 분류 확장자 파일만 개별 보호 (범위 등록)</summary>
    ExtensionScope = 4,
}

public sealed class ProtectedItem
{
    public long Id { get; set; }
    public string Path { get; set; } = "";
    public ItemKind Kind { get; set; }
    public string Category { get; set; } = Categories.Custom;
    public AccessPolicy Policy { get; set; } = AccessPolicy.BlockAll;
    /// <summary>ExtensionScope 에서 확장되어 생긴 파일이면 부모 범위 ID.</summary>
    public long? ParentId { get; set; }
    /// <summary>NTFS 파일 식별자 (볼륨 일련번호:파일 인덱스). 이름·확장자 변경 후에도 같은 파일 추적.</summary>
    public string? FileId { get; set; }
    public string? Sha256 { get; set; }
    public long Size { get; set; }
    public DateTime AddedAt { get; set; } = DateTime.Now;
    /// <summary>현재 디스크에 차단 ACL이 적용돼 있는지.</summary>
    public bool Applied { get; set; }
    public string? LastError { get; set; }
    public string? Note { get; set; }
}

public sealed class AuditEntry
{
    public long Id { get; set; }
    public DateTime Time { get; set; } = DateTime.Now;
    /// <summary>access / auth / mode / device / session / system</summary>
    public string Type { get; set; } = "system";
    public string? User { get; set; }
    public string? Path { get; set; }
    public string? Process { get; set; }
    public string? Extension { get; set; }
    public string? Access { get; set; }
    /// <summary>허용 / 차단 / 성공 / 실패 / 정보</summary>
    public string Result { get; set; } = "정보";
    public string? Category { get; set; }
    public string? Detail { get; set; }
    /// <summary>OS 수집 여부: os = Windows 감사 로그에서 수집, guard = 프로그램 자체 기록</summary>
    public string Source { get; set; } = "guard";
}

public sealed class AuditQuery
{
    public DateTime? From { get; set; }
    public DateTime? To { get; set; }
    public string? Type { get; set; }
    public string? Category { get; set; }
    public string? Text { get; set; }
    public int Limit { get; set; } = 2000;
}

public sealed class VaultEntry
{
    public string Id { get; set; } = "";
    public string OriginalPath { get; set; } = "";
    public string FileName { get; set; } = "";
    public long Size { get; set; }
    public string Sha256 { get; set; } = "";
    public DateTime StoredAt { get; set; }
}

public sealed class ApplyReport
{
    public int Total { get; set; }
    public int Applied { get; set; }
    public int Removed { get; set; }
    public int Skipped { get; set; }
    public List<string> Errors { get; set; } = new();
    public List<string> InUse { get; set; } = new();
    /// <summary>모든 대상이 의도한 상태에 도달했을 때만 true. 열린 문서가 있으면 false.</summary>
    public bool Complete => Errors.Count == 0 && InUse.Count == 0;
}

public sealed class StatusInfo
{
    public string Version { get; set; } = "";
    public bool Active { get; set; }
    public bool Complete { get; set; }
    public DateTime? TempUnlockUntil { get; set; }
    public bool TempUnlockManual { get; set; }
    public List<string> TempUnlockScope { get; set; } = new();
    public int ItemCount { get; set; }
    public int AppliedCount { get; set; }
    public List<string> Pending { get; set; } = new();
    public string LastReason { get; set; } = "";
    public DateTime? LastChange { get; set; }
    public bool SessionValid { get; set; }
    public DateTime? LockedUntil { get; set; }
    public bool FirstRun { get; set; }
    /// <summary>관리자 계정이 없어 최초 설정(아이디·비밀번호 직접 지정)이 필요함.</summary>
    public bool NeedsSetup { get; set; }
    public string Hotkey { get; set; } = "";
    public bool ShowTray { get; set; } = true;
    public string Theme { get; set; } = "Light";
    public string Language { get; set; } = "ko";
    public int IdleMinutes { get; set; }
    public bool RequireHello { get; set; }
}

public sealed class CheckResult
{
    public string Name { get; set; } = "";
    /// <summary>ok / warn / fail / info</summary>
    public string Level { get; set; } = "info";
    public string Detail { get; set; } = "";
}

public sealed class InUseFile
{
    public string Path { get; set; } = "";
    public List<string> Processes { get; set; } = new();
}

public sealed class LocalAccount
{
    public string Name { get; set; } = "";
    public string Sid { get; set; } = "";
}
