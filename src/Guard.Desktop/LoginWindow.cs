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
    readonly PasswordBox _pw2 = U.Password(260);
    readonly TextBlock _msg = U.P("", Theme.Bad);
    readonly TextBlock _guide = U.P("관리자 아이디와 비밀번호를 입력하세요.");
    readonly Button _loginBtn;
    UIElement _form = new Grid();
    readonly StackPanel _formHost = new();
    readonly TextBlock _forgot;
    /// <summary>최초 설정 모드: 관리자 계정이 없어 설치한 사람이 아이디·비밀번호를 직접 정함.</summary>
    bool _setupMode;

    public LoginWindow()
    {
        Title = "이음 PC가드 — 관리자 인증";
        Width = 420; SizeToContent = SizeToContent.Height; ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterScreen; Topmost = true; Background = Theme.Bg;
        ShowInTaskbar = true;

        var login = _loginBtn = U.Btn(Loc.T("로그인"), () => _setupMode ? DoSetup() : DoLogin(), primary: true);
        login.IsDefault = true;
        var protect = U.Btn("지금 보호 켜기", async () =>
        {
            var r = await new GuardClient().SendAsync("activate", new { reason = "인증 창에서 즉시 보호" });
            if (r.Ok) Close(); else _msg.Text = r.Error;
        });
        var forgot = _forgot = new TextBlock { Text = "비밀번호를 잊었나요? (비상 복구키)", Foreground = Theme.Accent, Cursor = Cursors.Hand, Margin = new Thickness(0, 6, 0, 0), TextDecorations = TextDecorations.Underline };
        forgot.MouseLeftButtonUp += (_, _) => Recover();

        Content = new Border
        {
            Padding = new Thickness(24),
            Child = U.Stack(
                new TextBlock { Text = "🛡 이음 PC가드", FontSize = 20, FontWeight = FontWeights.SemiBold, Foreground = Theme.Text },
                _guide,
                _formHost,
                _msg,
                U.Row(login, protect),
                forgot)
        };
        _form = U.FormGrid(("아이디", _user), ("비밀번호", _pw));
        _formHost.Children.Add(_form);
        Loaded += async (_, _) =>
        {
            var s = await Api.Status();
            _user.Text = "admin";
            if (s?.NeedsSetup == true) EnterSetupMode();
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
        var typed = _pw.Password;
        var r = await new GuardClient().SendAsync("login", new { user = _user.Text, password = typed }, 60_000);
        _pw.Clear();
        var lr = r.As<LoginResponse>();
        if (!r.Ok || lr?.Token == null) { _msg.Text = r.Error ?? lr?.Error ?? "인증 실패"; return; }
        Api.Token = lr.Token;
        if (lr.MustChangePassword && !await ForceChangePassword(typed))
        {
            await Api.Call("logout");
            Api.Token = null;
            _msg.Text = "비밀번호를 바꿔야 관리자 화면을 열 수 있습니다.";
            return;
        }
        if (!string.IsNullOrEmpty(lr.RecoveryKeyToShow))
            Dialogs.ShowSecret("비상 복구키 — 반드시 기록하세요",
                "관리자 비밀번호를 잊었을 때 보호를 해제할 수 있는 유일한 수단입니다.\n이 창을 닫으면 다시 볼 수 없습니다 (설정 관리자에서 재발급 가능). 종이에 적어 PC와 떨어진 곳에 보관하세요.",
                lr.RecoveryKeyToShow);
        Success = true;
        Close();
    }

    void EnterSetupMode()
    {
        _setupMode = true;
        Title = "이음 PC가드 — 최초 설정";
        _guide.Text = "처음 사용하는 PC입니다. 관리자 아이디와 비밀번호를 직접 정하세요.\n(공용 기본 비밀번호는 없습니다. 8자 이상, 영문·숫자·특수문자 중 2종 이상)";
        _formHost.Children.Clear();
        if (_form is Panel old) old.Children.Clear(); // 같은 입력칸을 새 표에 다시 넣기 전에 기존 부모에서 분리
        _form = U.FormGrid(("아이디", _user), ("비밀번호", _pw), ("비밀번호 확인", _pw2));
        _formHost.Children.Add(_form);
        _loginBtn.Content = "관리자 계정 만들기";
        _forgot.Visibility = Visibility.Collapsed;
    }

    async Task DoSetup()
    {
        if (_pw.Password != _pw2.Password) { _msg.Text = "비밀번호가 서로 다릅니다."; return; }
        _msg.Text = "설정 중…";
        var r = await new GuardClient().SendAsync("setup", new { user = _user.Text, password = _pw.Password }, 60_000);
        _pw.Clear(); _pw2.Clear();
        var lr = r.As<LoginResponse>();
        if (!r.Ok || lr?.Token == null) { _msg.Text = r.Error ?? lr?.Error ?? "설정 실패"; return; }
        Api.Token = lr.Token;
        if (!string.IsNullOrEmpty(lr.RecoveryKeyToShow))
            Dialogs.ShowSecret("비상 복구키 — 반드시 기록하세요",
                "관리자 비밀번호를 잊었을 때 보호를 해제할 수 있는 유일한 수단입니다.\n이 창을 닫으면 다시 볼 수 없습니다 (설정 관리자에서 재발급 가능). 종이에 적어 PC와 떨어진 곳에 보관하세요.",
                lr.RecoveryKeyToShow);
        Success = true;
        Close();
    }

    /// <summary>예전 공용 초기 비밀번호로 로그인한 경우: 새 비밀번호를 정하기 전에는 관리자 화면을 열지 않음.</summary>
    async Task<bool> ForceChangePassword(string currentPassword)
    {
        while (true)
        {
            var w = new Window { Title = "비밀번호 변경 필요", Width = 440, SizeToContent = SizeToContent.Height, WindowStartupLocation = WindowStartupLocation.CenterOwner, Owner = this, ResizeMode = ResizeMode.NoResize, Background = Theme.Bg, Topmost = true };
            var p1 = U.Password(260); var p2 = U.Password(260);
            bool ok = false;
            var save = U.Btn("변경", () => { ok = true; w.DialogResult = true; }, primary: true);
            save.IsDefault = true;
            var cancel = U.Btn("취소", () => { w.DialogResult = false; });
            w.Content = new Border { Padding = new Thickness(20), Child = U.Stack(
                U.P("예전 버전의 공용 초기 비밀번호를 쓰고 있습니다.\n이 비밀번호는 외부에 알려져 있어 누구나 보호를 풀 수 있으니 지금 바꿔야 합니다.", Theme.Warn),
                U.FormGrid(("새 비밀번호", p1), ("새 비밀번호 확인", p2)), U.Row(save, cancel)) };
            p1.Focus();
            if (w.ShowDialog() != true || !ok) return false;
            if (p1.Password != p2.Password) { Dialogs.Error("새 비밀번호가 서로 다릅니다."); continue; }
            var r = await Api.Call("changePassword", new { current = currentPassword, newUser = _user.Text.Trim(), newPassword = p1.Password }, 60_000);
            if (r.Ok) { Dialogs.Info("비밀번호를 변경했습니다."); return true; }
            Dialogs.Error(r.Error ?? "변경 실패");
        }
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
