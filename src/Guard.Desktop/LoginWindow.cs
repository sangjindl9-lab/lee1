using System;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using Guard.Core;

namespace Guard.Desktop;

/// <summary>관리자 비밀번호 인증 창 (단축키로 호출).</summary>
public sealed class LoginWindow : Window
{
    public bool Success { get; private set; }
    readonly TextBox _user = U.Input("", 260);
    readonly PasswordBox _pw = U.Password(260);
    readonly TextBlock _msg = U.P("", Theme.Bad);

    public LoginWindow()
    {
        Title = "이음 PC가드 — 관리자 인증";
        Width = 420; SizeToContent = SizeToContent.Height; ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterScreen; Topmost = true; Background = Theme.Bg;
        ShowInTaskbar = true;

        var login = U.Btn(Loc.T("로그인"), DoLogin, primary: true);
        login.IsDefault = true;
        var protect = U.Btn("지금 보호 켜기", async () =>
        {
            var r = await new GuardClient().SendAsync("activate", new { reason = "인증 창에서 즉시 보호" });
            if (r.Ok) Close(); else _msg.Text = r.Error;
        });
        var forgot = new TextBlock { Text = "비밀번호를 잊었나요? (비상 복구키)", Foreground = Theme.Accent, Cursor = Cursors.Hand, Margin = new Thickness(0, 6, 0, 0), TextDecorations = TextDecorations.Underline };
        forgot.MouseLeftButtonUp += (_, _) => Recover();

        Content = new Border
        {
            Padding = new Thickness(24),
            Child = U.Stack(
                new TextBlock { Text = "🛡 이음 PC가드", FontSize = 20, FontWeight = FontWeights.SemiBold, Foreground = Theme.Text },
                U.P("관리자 아이디와 비밀번호를 입력하세요."),
                U.FormGrid(("아이디", _user), ("비밀번호", _pw)),
                _msg,
                U.Row(login, protect),
                forgot)
        };
        Loaded += async (_, _) =>
        {
            var s = await Api.Status();
            _user.Text = "admin";
            if (s == null) _msg.Text = "보호 서비스에 연결할 수 없습니다. 서비스(EumPcGuard)가 실행 중인지 확인하세요.";
            else if (s.LockedUntil is { } lu) _msg.Text = $"인증 실패 횟수 초과 — {lu:HH:mm:ss} 이후 다시 시도하세요.";
            _pw.Focus();
        };
        PreviewKeyDown += (_, e) => { if (e.Key == Key.Escape) Close(); };
    }

    async Task DoLogin()
    {
        _msg.Text = "확인 중…";
        var status = await Api.Status();
        if (status?.RequireHello == true)
        {
            var ok = await Hello.VerifyAsync("이음 PC가드 관리자 확인");
            if (ok == false) { _msg.Text = "Windows Hello 확인에 실패했습니다."; return; }
            if (ok == null) { _msg.Text = "Windows Hello 를 사용할 수 없는 PC입니다. 설정 관리자에서 Hello 요구를 끄거나 Hello 를 설정하세요."; return; }
        }
        var r = await new GuardClient().SendAsync("login", new { user = _user.Text, password = _pw.Password }, 60_000);
        _pw.Clear();
        var lr = r.As<LoginResponse>();
        if (!r.Ok || lr?.Token == null) { _msg.Text = r.Error ?? lr?.Error ?? "인증 실패"; return; }
        Api.Token = lr.Token;
        if (!string.IsNullOrEmpty(lr.RecoveryKeyToShow))
            Dialogs.ShowSecret("비상 복구키 — 반드시 기록하세요",
                "관리자 비밀번호를 잊었을 때 보호를 해제할 수 있는 유일한 수단입니다.\n이 창을 닫으면 다시 볼 수 없습니다 (설정 관리자에서 재발급 가능). 종이에 적어 PC와 떨어진 곳에 보관하세요.",
                lr.RecoveryKeyToShow);
        Success = true;
        Close();
    }

    void Recover()
    {
        var key = Dialogs.Prompt("비상 복구", "비상 복구키를 입력하세요 (XXXXX-XXXXX-…)");
        if (string.IsNullOrWhiteSpace(key)) return;
        var pw = Dialogs.Prompt("새 비밀번호", "새 관리자 비밀번호 (8자 이상, 영문·숫자·특수문자 중 2종 이상)");
        if (string.IsNullOrWhiteSpace(pw)) return;
        _ = Task.Run(async () =>
        {
            var r = await new GuardClient().SendAsync("recover", new { key, newPassword = pw }, 60_000);
            await Dispatcher.InvokeAsync(() => { if (r.Ok) { _msg.Foreground = Theme.Ok; _msg.Text = "비밀번호를 재설정했습니다. 새 비밀번호로 로그인하세요."; } else { _msg.Foreground = Theme.Bad; _msg.Text = r.Error; } });
        });
    }
}
