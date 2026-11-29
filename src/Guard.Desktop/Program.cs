using System;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;
using Guard.Core;

namespace Guard.Desktop;

/// <summary>
/// 관리자 프로그램 + 사용자 세션 에이전트.
/// 에이전트는 로그인 시 자동 실행되어 (1) 관리자 단축키 감지 (2) 미사용 시간 보고 (3) 선택 시 트레이 아이콘 표시를 맡는다.
/// 프로세스는 작업 관리자에 정상 표시되며 숨기지 않는다. 보호 활성화 알림 팝업은 띄우지 않는다.
/// </summary>
public static class Program
{
    static Mutex? _mutex;
    static EventWaitHandle? _showSignal;
    public static Agent? Agent { get; private set; }

    [STAThread]
    public static int Main(string[] args)
    {
        bool agentMode = args.Contains("--agent");
        _mutex = new Mutex(true, @"Local\EumPcGuard.Agent", out bool first);
        _showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\EumPcGuard.ShowLogin");
        if (!first)
        {
            // 이미 에이전트가 실행 중 → 로그인 창을 띄우라고 알리고 종료
            if (!agentMode) _showSignal.Set();
            return 0;
        }

        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        app.Resources.MergedDictionaries.Add(Theme.Resources());
        app.DispatcherUnhandledException += (_, e) => { Dialogs.Error("오류: " + e.Exception.Message); e.Handled = true; };

        Agent = new Agent(app);
        app.Startup += async (_, _) =>
        {
            await Agent.StartAsync();
            if (!agentMode) Agent.ShowLogin();
            var t = new Thread(() =>
            {
                while (true)
                {
                    _showSignal!.WaitOne();
                    app.Dispatcher.BeginInvoke(() => Agent.ShowLogin());
                }
            }) { IsBackground = true };
            t.Start();
        };
        app.Run();
        return 0;
    }
}

public sealed class Agent
{
    readonly Application _app;
    HwndSource? _hotkeyWindow;
    System.Windows.Forms.NotifyIcon? _tray;
    readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(30) };
    MainWindow? _main;
    LoginWindow? _login;
    public StatusInfo? LastStatus { get; private set; }
    string _hotkey = "";

    public Agent(Application app) { _app = app; }

    public async Task StartAsync()
    {
        LastStatus = await Api.Status();
        Theme.Dark = LastStatus?.Theme == "Dark";
        Loc.Lang = LastStatus?.Language ?? "ko";
        Api.SessionExpired += OnSessionExpired;
        RegisterHotkey(LastStatus?.Hotkey ?? "Ctrl+Alt+Shift+F12");
        UpdateTray();
        _timer.Tick += async (_, _) => await Tick();
        _timer.Start();
    }

    async Task Tick()
    {
        var idle = IdleSeconds();
        var r = await new GuardClient().SendAsync("heartbeat", new { idleSeconds = idle }, 10_000);
        if (r.Ok) LastStatus = r.As<StatusInfo>();
        if (LastStatus != null)
        {
            if (LastStatus.Hotkey != _hotkey) RegisterHotkey(LastStatus.Hotkey);
            UpdateTray();
        }
    }

    public void ShowLogin()
    {
        if (_main != null && Api.Token != null) { _main.Activate(); if (_main.WindowState == WindowState.Minimized) _main.WindowState = WindowState.Normal; return; }
        if (_login != null) { _login.Activate(); return; }
        _login = new LoginWindow();
        _login.Closed += (_, _) =>
        {
            var ok = _login.Success;
            _login = null;
            if (ok) OpenMain();
        };
        _login.Show();
        _login.Activate();
    }

    void OpenMain(int page = 0)
    {
        if (_main != null) { _main.Activate(); return; }
        _main = new MainWindow(page);
        Attach(_main);
        _main.Show();
        _main.Activate();
    }

    void Attach(MainWindow w)
    {
        w.Closed += async (_, _) =>
        {
            if (_main == w) _main = null;
            if (w.KeepSession) return;
            await Api.Call("logout");
            Api.Token = null;
        };
    }

    /// <summary>테마·언어 변경 시 화면 다시 그리기 (세션 유지).</summary>
    public void RebuildMain(int pageIndex)
    {
        if (_main == null) return;
        var old = _main;
        var nw = new MainWindow(pageIndex) { Left = old.Left, Top = old.Top, Width = old.Width, Height = old.Height };
        Attach(nw);
        _main = nw;
        nw.Show();
        old.KeepSession = true;
        old.Close();
    }

    public void OnSessionExpired()
    {
        _app.Dispatcher.BeginInvoke(() =>
        {
            if (_main != null) { var m = _main; _main = null; m.KeepSession = true; m.Close(); }
            ShowLogin();
        });
    }

    // ---------- 트레이 (설정으로 표시/숨김) ----------
    void UpdateTray()
    {
        bool show = LastStatus?.ShowTray ?? true;
        if (!show) { if (_tray != null) { _tray.Visible = false; _tray.Dispose(); _tray = null; } return; }
        if (_tray == null)
        {
            _tray = new System.Windows.Forms.NotifyIcon { Icon = System.Drawing.SystemIcons.Shield, Visible = true };
            var menu = new System.Windows.Forms.ContextMenuStrip();
            menu.Items.Add("관리자 화면 열기", null, (_, _) => _app.Dispatcher.BeginInvoke(ShowLogin));
            menu.Items.Add("지금 보호 켜기", null, async (_, _) => await new GuardClient().SendAsync("activate", new { reason = "트레이 메뉴" }));
            _tray.ContextMenuStrip = menu;
            _tray.DoubleClick += (_, _) => _app.Dispatcher.BeginInvoke(ShowLogin);
        }
        var s = LastStatus;
        // 툴팁만 갱신 (보호 상태 알림 팝업은 띄우지 않음)
        _tray.Text = s == null ? "이음 PC가드 — 서비스 연결 안 됨" : "이음 PC가드";
    }

    // ---------- 관리자 단축키 ----------
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hWnd, int id, uint mods, uint vk);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hWnd, int id);
    const int HotkeyId = 0xE47;

    void RegisterHotkey(string spec)
    {
        if (_hotkeyWindow == null)
        {
            _hotkeyWindow = new HwndSource(new HwndSourceParameters("EumPcGuardHotkey") { Width = 0, Height = 0, WindowStyle = 0 });
            _hotkeyWindow.AddHook((IntPtr h, int msg, IntPtr w, IntPtr l, ref bool handled) =>
            {
                if (msg == 0x0312 && w.ToInt32() == HotkeyId) { handled = true; ShowLogin(); }
                return IntPtr.Zero;
            });
        }
        UnregisterHotKey(_hotkeyWindow.Handle, HotkeyId);
        if (!Hotkey.TryParse(spec, out var mods, out var vk)) { Hotkey.TryParse("Ctrl+Alt+Shift+F12", out mods, out vk); }
        // MOD_NOREPEAT 0x4000
        if (RegisterHotKey(_hotkeyWindow.Handle, HotkeyId, mods | 0x4000, vk)) _hotkey = spec;
        else _hotkey = spec; // 다른 프로그램이 같은 단축키를 쓰는 경우 — 설정 화면에서 안내
        HotkeyRegistered = _hotkey == spec;
    }

    public bool HotkeyRegistered { get; private set; }

    // ---------- 미사용 시간 ----------
    [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
    public static int IdleSeconds()
    {
        var li = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf<LASTINPUTINFO>() };
        if (!GetLastInputInfo(ref li)) return 0;
        return (int)((uint)Environment.TickCount - li.dwTime) / 1000;
    }
}

public static class Hotkey
{
    public static bool TryParse(string spec, out uint mods, out uint vk)
    {
        mods = 0; vk = 0;
        foreach (var raw in spec.Split('+', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var p = raw.ToUpperInvariant();
            switch (p)
            {
                case "CTRL": case "CONTROL": mods |= 0x2; break;
                case "ALT": mods |= 0x1; break;
                case "SHIFT": mods |= 0x4; break;
                case "WIN": mods |= 0x8; break;
                default:
                    if (p.Length >= 2 && p[0] == 'F' && int.TryParse(p[1..], out var f) && f is >= 1 and <= 24) vk = (uint)(0x70 + f - 1);
                    else if (p.Length == 1 && char.IsLetterOrDigit(p[0])) vk = p[0];
                    else return false;
                    break;
            }
        }
        // 실수로 일반 키 하나만 지정하는 것을 막기 위해 보조키 2개 이상 요구
        return vk != 0 && System.Numerics.BitOperations.PopCount(mods) >= 2;
    }
}

/// <summary>Windows Hello (추가 2단계 확인).</summary>
public static class Hello
{
    public static async Task<bool?> VerifyAsync(string message)
    {
        try
        {
            var avail = await Windows.Security.Credentials.UI.UserConsentVerifier.CheckAvailabilityAsync();
            if (avail != Windows.Security.Credentials.UI.UserConsentVerifierAvailability.Available) return null;
            var r = await Windows.Security.Credentials.UI.UserConsentVerifier.RequestVerificationAsync(message);
            return r == Windows.Security.Credentials.UI.UserConsentVerificationResult.Verified;
        }
        catch { return null; }
    }
}
