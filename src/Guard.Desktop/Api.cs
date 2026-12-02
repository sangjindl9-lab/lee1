using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Guard.Core;

namespace Guard.Desktop;

/// <summary>서비스 호출 래퍼. 세션 만료(AUTH_REQUIRED)를 받으면 로그인 화면으로 되돌린다.</summary>
public static class Api
{
    static readonly GuardClient Client = new();
    public static string? Token { get => Client.Token; set => Client.Token = value; }
    public static event Action? SessionExpired;

    public static async Task<IpcResponse> Call(string cmd, object? args = null, int timeoutMs = 300_000)
    {
        var r = await Client.SendAsync(cmd, args, timeoutMs);
        if (!r.Ok && r.Error == "AUTH_REQUIRED")
        {
            Token = null;
            SessionExpired?.Invoke();
            r.Error = "관리자 인증 세션이 만료되었습니다. 다시 로그인하세요.";
        }
        return r;
    }

    /// <summary>실패하면 오류 창을 띄우고 default 반환.</summary>
    public static async Task<T?> Get<T>(string cmd, object? args = null)
    {
        var r = await Call(cmd, args);
        if (!r.Ok) { Dialogs.Error(r.Error ?? "알 수 없는 오류"); return default; }
        return r.As<T>();
    }

    public static async Task<bool> Do(string cmd, object? args = null, string? successMessage = null)
    {
        var r = await Call(cmd, args);
        if (!r.Ok) { Dialogs.Error(r.Error ?? "알 수 없는 오류"); return false; }
        if (successMessage != null) Dialogs.Info(successMessage);
        return true;
    }

    public static Task<StatusInfo?> Status() => Client.SendAsync("status", null, 10_000).ContinueWith(t => t.Result.Ok ? t.Result.As<StatusInfo>() : null);

    public static async Task<GuardSettings?> Settings() => await Get<GuardSettings>("getSettings");
    public static async Task<bool> SaveSettings(GuardSettings s, string? msg = null) => await Do("saveSettings", new { settings = s }, msg);
}

/// <summary>화면에 표시할 항목 행.</summary>
public sealed class ItemRow
{
    public long Id { get; set; }
    public string Path { get; set; } = "";
    public string KindText { get; set; } = "";
    public string CategoryText { get; set; } = "";
    public string PolicyText { get; set; } = "";
    public string StateText { get; set; } = "";
    public string Error { get; set; } = "";
    public string Added { get; set; } = "";
    public ProtectedItem Item { get; set; } = new();

    public static ItemRow From(ProtectedItem i, int children = 0, int appliedChildren = 0, int errorChildren = 0) => new()
    {
        Id = i.Id, Path = i.Path, Item = i,
        KindText = i.Kind switch { ItemKind.File => "파일", ItemKind.Folder => "폴더 전체", ItemKind.Drive => "드라이브 전체", ItemKind.Program => "프로그램", ItemKind.ExtensionScope => $"확장자 범위 ({children}개)", _ => "" },
        CategoryText = Categories.DisplayName(i.Category),
        PolicyText = i.Kind == ItemKind.Program ? "실행 차단" : i.Policy == AccessPolicy.ReadOnly ? "열람만 허용" : "모든 접근 차단",
        StateText = i.Kind == ItemKind.ExtensionScope ? $"적용 {appliedChildren}/{children}" + (errorChildren > 0 ? $" · 대기 {errorChildren}" : "") : i.Applied ? "보호 중" : "대기(해제 상태)",
        Error = i.LastError ?? "",
        Added = i.AddedAt.ToString("yyyy-MM-dd HH:mm"),
    };
}

public sealed class ItemsResponse
{
    public ProtectedItem Item { get; set; } = new();
    public int Children { get; set; }
    public int AppliedChildren { get; set; }
    public int ErrorChildren { get; set; }
}

public sealed class AuditRow
{
    public string Time { get; set; } = "";
    public string Type { get; set; } = "";
    public string User { get; set; } = "";
    public string File { get; set; } = "";
    public string Path { get; set; } = "";
    public string Process { get; set; } = "";
    public string Ext { get; set; } = "";
    public string Access { get; set; } = "";
    public string Result { get; set; } = "";
    public string Detail { get; set; } = "";
    public string Source { get; set; } = "";

    public static AuditRow From(AuditEntry e) => new()
    {
        Time = e.Time.ToString("yyyy-MM-dd HH:mm:ss"), Type = Guard.Audit.AuditExporter.TypeName(e.Type), User = e.User ?? "", File = e.Path == null ? "" : System.IO.Path.GetFileName(e.Path),
        Path = e.Path ?? "", Process = e.Process ?? "", Ext = e.Extension ?? "", Access = e.Access ?? "", Result = e.Result, Detail = e.Detail ?? "",
        Source = e.Source == "os" ? "Windows 보안 로그" : "PC가드",
    };
}

public sealed class LoginResponse
{
    public bool Ok { get; set; }
    public string? Token { get; set; }
    public string? Error { get; set; }
    public DateTime? LockedUntil { get; set; }
    public string? RecoveryKeyToShow { get; set; }
    public bool MustChangePassword { get; set; }
}

public sealed class AddResultDto
{
    public string Path { get; set; } = "";
    public bool Ok { get; set; }
    public string Message { get; set; } = "";
    public long Id { get; set; }
}

public sealed class RestoreReportDto
{
    public int Restored { get; set; }
    public int Failed { get; set; }
    public List<string> Errors { get; set; } = new();
}
