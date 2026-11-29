using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Guard.Core;
using Microsoft.Win32;

namespace Guard.Desktop.Pages;

/// <summary>
/// 설정 관리자 — 관리자 아이디·비밀번호, 기능별 동작 ON/OFF, 자동 보호, 인증·보안, 단축키·화면, 엑셀·문서 상세, 기록, 설정 파일을 한곳에서 관리.
/// </summary>
public sealed class SettingsManagerPage : PageBase
{
    public const int TabAccount = 0, TabFeatures = 1, TabAuto = 2, TabSecurity = 3, TabHotkey = 4, TabDetail = 5, TabAudit = 6, TabFile = 7;

    readonly MainWindow _main;
    readonly int _startTab;
    readonly TabControl _tabs = new() { Background = Theme.Panel, BorderBrush = Theme.Line, Padding = new Thickness(16) };
    GuardSettings? _s;
    GuardSettings? _original;

    public SettingsManagerPage(MainWindow main, int tab)
    {
        _main = main; _startTab = tab;
        var save = U.Btn("💾 설정 저장 및 적용", SaveAll, primary: true);
        var revert = U.Btn("변경 취소", LoadAsync);
        Content = new DockPanel
        {
            Margin = new Thickness(24, 20, 24, 20),
            LastChildFill = true,
            Children =
            {
                Dock(U.Stack(U.H1(Loc.T("설정 관리자")), U.P("관리자 비밀번호, 각 보호 기능의 동작 ON/OFF, 자동 보호 조건과 상세 설정을 바꿉니다. 비밀번호를 제외한 변경은 아래 [설정 저장 및 적용]을 눌러야 반영됩니다.")), System.Windows.Controls.Dock.Top),
                Dock(U.Row(save, revert), System.Windows.Controls.Dock.Bottom),
                _tabs,
            },
        };
    }

    static UIElement Dock(UIElement e, System.Windows.Controls.Dock d) { DockPanel.SetDock(e, d); return e; }

    public override async Task LoadAsync()
    {
        _s = await Api.Settings();
        if (_s == null) return;
        _original = _s.Clone();
        _tabs.Items.Clear();
        _tabs.Items.Add(Tab("계정·비밀번호", AccountTab()));
        _tabs.Items.Add(Tab("기능 ON/OFF", FeaturesTab()));
        _tabs.Items.Add(Tab("자동 보호", AutoTab()));
        _tabs.Items.Add(Tab("인증·보안", SecurityTab()));
        _tabs.Items.Add(Tab("단축키·화면", HotkeyTab()));
        _tabs.Items.Add(Tab("엑셀·문서 상세", DetailTab()));
        _tabs.Items.Add(Tab("기록", AuditTab()));
        _tabs.Items.Add(Tab("설정 파일", FileTab()));
        _tabs.SelectedIndex = Math.Clamp(_startTab, 0, _tabs.Items.Count - 1);
    }

    static TabItem Tab(string header, UIElement content) => new()
    {
        Header = new TextBlock { Text = header, Padding = new Thickness(6, 2, 6, 2) },
        Content = new ScrollViewer { Content = content, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Padding = new Thickness(4, 8, 4, 8) },
    };

    async Task SaveAll()
    {
        if (_s == null) return;
        if (!Hotkey.TryParse(_s.Auth.Hotkey, out _, out _)) { Dialogs.Error("단축키 형식이 올바르지 않습니다. 예: Ctrl+Alt+Shift+F12 (보조키 2개 이상 + 키 1개)"); return; }
        bool uiChanged = _original != null && (_original.Ui.Theme != _s.Ui.Theme || _original.Ui.Language != _s.Ui.Language);
        if (!await Api.SaveSettings(_s)) return;
        _original = _s.Clone();
        if (uiChanged)
        {
            Theme.Dark = _s.Ui.Theme == "Dark"; Loc.Lang = _s.Ui.Language;
            Program.Agent?.RebuildMain(_main.Current);
            return;
        }
        Dialogs.Info("설정을 저장하고 적용했습니다.");
    }

    // ---------------- 계정·비밀번호 ----------------
    UIElement AccountTab()
    {
        var user = U.Input(_s!.Auth.AdminUserName, 240);
        var cur = U.Password(240); var pw1 = U.Password(240); var pw2 = U.Password(240);
        var change = U.Btn("아이디·비밀번호 변경", async () =>
        {
            if (pw1.Password != pw2.Password) { Dialogs.Error("새 비밀번호가 서로 다릅니다."); return; }
            var err = PasswordRules.Check(pw1.Password);
            if (err != null) { Dialogs.Error(err); return; }
            if (await Api.Do("changePassword", new { current = cur.Password, newUser = user.Text.Trim(), newPassword = pw1.Password }, "관리자 아이디·비밀번호를 변경했습니다.\n비밀번호는 Argon2id 해시로만 저장되며 평문은 어디에도 남지 않습니다."))
            { cur.Clear(); pw1.Clear(); pw2.Clear(); _s.Auth.AdminUserName = user.Text.Trim(); _original!.Auth.AdminUserName = _s.Auth.AdminUserName; }
        }, primary: true);
        var regen = U.Btn("비상 복구키 재발급", async () =>
        {
            if (!Dialogs.Confirm("새 복구키를 발급하면 이전 복구키는 더 이상 쓸 수 없습니다. 계속할까요?")) return;
            var key = await Api.Get<string>("regenRecovery");
            if (key != null) Dialogs.ShowSecret("새 비상 복구키", "새 복구키입니다. 반드시 기록해 PC와 떨어진 곳에 보관하세요. 이 창을 닫으면 다시 볼 수 없습니다.", key);
        });
        return U.Stack(
            U.H2("관리자 계정"),
            U.FormGrid(("관리자 아이디", user), ("현재 비밀번호", cur), ("새 비밀번호", pw1), ("새 비밀번호 확인", pw2)),
            U.P("비밀번호 규칙: 8자 이상, 영문·숫자·특수문자 중 2종류 이상. 최초 설치 기본 계정은 admin 입니다."),
            change,
            U.H2("비상 복구키"),
            U.P("비밀번호를 잊었을 때 새 비밀번호를 설정하고 암호화 저장소를 열 수 있는 30자리 키입니다. 최초 로그인 때 한 번 표시되었습니다."),
            regen);
    }

    // ---------------- 기능 ON/OFF ----------------
    UIElement FeaturesTab()
    {
        var s = _s!;
        var sp = new StackPanel();
        sp.Children.Add(U.H2("보호 모드 프리셋"));
        sp.Children.Add(U.P("프리셋을 누르면 아래 스위치가 그 모드에 맞게 바뀝니다. [설정 저장 및 적용]을 눌러야 반영됩니다."));
        void Preset(params string[] on)
        {
            foreach (var k in s.Features.Keys.ToList()) if (k != GuardSettings.FeatAuto) s.Features[k] = on.Contains(k);
            _tabs.SelectedIndex = TabFeatures;
            ((TabItem)_tabs.Items[TabFeatures]).Content = new ScrollViewer { Content = FeaturesTab(), VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        }
        sp.Children.Add(U.Wrap(
            U.Btn("MODE 02 엑셀 전용", () => Preset(Categories.Excel, GuardSettings.FeatCopy)),
            U.Btn("MODE 03 전체 업무 문서", () => Preset(new[] { Categories.Excel, Categories.Custom, GuardSettings.FeatCopy }.Concat(Categories.Documents).ToArray())),
            U.Btn("MODE 04 프로그램 실행", () => Preset(Categories.Program)),
            U.Btn("MODE 05 폴더·드라이브", () => Preset(Categories.Folder, Categories.Drive, GuardSettings.FeatUsb)),
            U.Btn("MODE 06 전체 보호", () => Preset(s.Features.Keys.Where(k => k != GuardSettings.FeatAuto).ToArray())),
            U.Btn("MODE 07 사용자 지정 (현재 유지)", () => { })));

        sp.Children.Add(U.H2("기능별 동작"));
        var groups = new (string title, (string key, string label, string desc)[] items)[]
        {
            ("문서 보호", new[]
            {
                (Categories.Excel, "엑셀 문서 보호", "엑셀 보호 엔진 — 등록된 엑셀 문서 차단"),
                (Categories.Hwp, "한글 문서 보호", "HWP·HWPX"), (Categories.Word, "워드 문서 보호", "DOC·DOCX"), (Categories.Ppt, "파워포인트 보호", "PPT·PPTX"),
                (Categories.Pdf, "PDF 문서 보호", "PDF"), (Categories.Cad, "CAD 문서 보호", "DWG·DXF"), (Categories.Archive, "압축파일 보호", "ZIP·RAR·7Z"),
                (Categories.Image, "이미지 보호", "JPG·PNG·BMP"), (Categories.Video, "동영상 보호", "MP4·AVI·MOV"), (Categories.Db, "데이터베이스 보호", "DB·SQLITE"),
                (Categories.Custom, "사용자 지정 파일 보호", "사용자 지정 확장자·개별 파일"),
            }),
            ("폴더·드라이브·프로그램·장치", new[]
            {
                (Categories.Folder, "폴더 보호", "폴더 통째 보호"), (Categories.Drive, "드라이브 보호", "데이터 드라이브 전체"),
                (Categories.Program, "프로그램 실행 제한", "등록 실행 파일·MSI 설치 차단"), (GuardSettings.FeatUsb, "USB 보호", "이동식 저장장치 정책"),
            }),
            ("동작 방식", new[]
            {
                (GuardSettings.FeatCopy, "파일 복사 제한", "보호 중 USB 쓰기 금지 (외부 복사 차단)"),
                (GuardSettings.FeatDelete, "파일 삭제·이름변경 강력 제한", "보호 파일이 있는 폴더의 하위 삭제 권한까지 제한"),
                (GuardSettings.FeatAuto, "자동 보호", "자동 보호 탭의 조건 사용"),
            }),
        };
        foreach (var (title, items) in groups)
        {
            var wrap = new WrapPanel();
            foreach (var (key, label, desc) in items)
            {
                var k = key;
                var sw = U.Switch($"{label}\n", s.IsOn(k), v => s.Features[k] = v);
                if (sw.Content is TextBlock tb) { tb.Inlines.Clear(); tb.Inlines.Add(new System.Windows.Documents.Run(label) { FontWeight = FontWeights.SemiBold }); tb.Inlines.Add(new System.Windows.Documents.LineBreak()); tb.Inlines.Add(new System.Windows.Documents.Run(desc) { Foreground = Theme.Sub, FontSize = 11 }); }
                sw.Width = 290;
                wrap.Children.Add(sw);
            }
            sp.Children.Add(U.Card(U.Stack(new TextBlock { Text = title, Foreground = Theme.Text, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 0, 0, 6) }, wrap), 12));
        }
        return sp;
    }

    // ---------------- 자동 보호 ----------------
    UIElement AutoTab()
    {
        var a = _s!.AutoProtect;
        var idle = U.Input(a.IdleMinutes.ToString(), 80);
        idle.LostFocus += (_, _) => { if (int.TryParse(idle.Text, out var v) && v >= 0 && v <= 1440) a.IdleMinutes = v; else idle.Text = a.IdleMinutes.ToString(); };
        var schedules = new StackPanel();
        void Render()
        {
            schedules.Children.Clear();
            for (int i = 0; i < a.Schedules.Count; i++)
            {
                var w = a.Schedules[i]; int idx = i;
                var days = new WrapPanel();
                string[] names = { "일", "월", "화", "수", "목", "금", "토" };
                for (int d = 0; d < 7; d++) { int dd = d; days.Children.Add(U.Check(names[d], w.Days.Contains(d), on => { if (on) { if (!w.Days.Contains(dd)) w.Days.Add(dd); } else w.Days.Remove(dd); })); }
                var start = U.Input(w.Start, 70); start.LostFocus += (_, _) => { if (TimeSpan.TryParse(start.Text, out _)) w.Start = start.Text; else start.Text = w.Start; };
                var end = U.Input(w.End, 70); end.LostFocus += (_, _) => { if (TimeSpan.TryParse(end.Text, out _)) w.End = end.Text; else end.Text = w.End; };
                schedules.Children.Add(U.Card(U.Stack(
                    U.Row(U.Switch("사용", w.Enabled, v => w.Enabled = v), U.Label("시작"), start, U.Label("종료"), end, U.Btn("삭제", () => { a.Schedules.RemoveAt(idx); Render(); }, danger: true)),
                    days), 10));
            }
        }
        Render();
        return U.Stack(
            U.P(_s.IsOn(GuardSettings.FeatAuto) ? "자동 보호 기능이 켜져 있습니다." : "⚠ 자동 보호 기능이 꺼져 있습니다 — '기능 ON/OFF' 탭에서 켜야 아래 조건이 동작합니다.", _s.IsOn(GuardSettings.FeatAuto) ? Theme.Ok : Theme.Warn),
            U.H2("자동 보호 조건"),
            U.Switch("Windows 부팅 시", a.OnBoot, v => a.OnBoot = v, "끄면 부팅 후 마지막으로 저장된 보호 상태를 그대로 복원합니다."),
            U.Switch("Windows 로그인 시", a.OnLogon, v => a.OnLogon = v),
            U.Switch("화면 잠금 시 (Win+L)", a.OnLock, v => a.OnLock = v),
            U.Switch("절전 모드 진입 시", a.OnSuspend, v => a.OnSuspend = v),
            U.Switch("절전 모드 복귀 시", a.OnResume, v => a.OnResume = v),
            U.Row(U.Label("PC 미사용"), idle, U.Label("분 후 자동 보호 (0 = 사용 안 함)")),
            U.P("임시 해제 중에도 위 조건이 발생하면 즉시 다시 보호합니다. 관리자 단축키 입력 시 인증 창이 뜨고, 인증 창의 [지금 보호 켜기]로 비밀번호 없이 즉시 보호할 수 있습니다."),
            U.H2("지정 시간대 자동 보호"),
            U.P("예: 평일 18:00~09:00 — 시간대가 시작되면 보호를 켭니다. (종료 시각에 자동 해제되지는 않음)"),
            schedules,
            U.Btn("시간대 추가", () => { a.Schedules.Add(new ScheduleWindow()); Render(); }));
    }

    // ---------------- 인증·보안 ----------------
    UIElement SecurityTab()
    {
        var auth = _s!.Auth;
        TextBox Num(int value, Action<int> set, int min, int max)
        {
            var tb = U.Input(value.ToString(), 80);
            tb.LostFocus += (_, _) => { if (int.TryParse(tb.Text, out var v) && v >= min && v <= max) set(v); else tb.Text = value.ToString(); };
            return tb;
        }
        return U.Stack(
            U.H2("인증 실패 제한"),
            U.FormGrid(
                ("연속 실패 허용 횟수", Num(auth.MaxFailures, v => auth.MaxFailures = v, 3, 20)),
                ("잠금 시간(분)", Num(auth.LockoutMinutes, v => auth.LockoutMinutes = v, 1, 1440)),
                ("관리자 세션 자동 만료(분)", Num(auth.SessionMinutes, v => auth.SessionMinutes = v, 1, 240))),
            U.P("기본값: 5회 실패 시 5분간 재시도 제한, 10분간 조작이 없으면 관리자 화면 세션 만료."),
            U.H2("Windows Hello"),
            U.Switch("관리자 로그인 때 Windows Hello(얼굴·지문·PIN) 확인을 추가로 요구", auth.RequireWindowsHello, v => auth.RequireWindowsHello = v),
            U.P("Hello 는 비밀번호를 대신하지 않고 2단계로 추가됩니다. Hello 가 설정되지 않은 PC에서 켜면 로그인할 수 없으니, 먼저 Windows 설정 > 계정 > 로그인 옵션에서 Hello 를 설정하세요. Hello 확인은 관리자 화면에서 수행됩니다."),
            U.H2("보호 한계 안내"),
            U.P("Windows 관리자 권한을 가진 사용자는 소유권 가져오기·서비스 중지·프로그램 제거로 보호 정책을 바꿀 수 있습니다. 다른 사람이 쓰는 계정은 '표준 사용자'로 만들고, Windows 관리자 비밀번호는 PC 주인만 알도록 하세요.", Theme.Warn));
    }

    // ---------------- 단축키·화면 ----------------
    UIElement HotkeyTab()
    {
        var s = _s!;
        var hk = U.Input(s.Auth.Hotkey, 240);
        var capture = U.Input("", 240);
        capture.IsReadOnly = true; capture.Text = "여기를 누르고 새 단축키를 입력";
        capture.PreviewKeyDown += (sender, e) =>
        {
            e.Handled = true;
            var key = e.Key == System.Windows.Input.Key.System ? e.SystemKey : e.Key;
            if (key is System.Windows.Input.Key.LeftCtrl or System.Windows.Input.Key.RightCtrl or System.Windows.Input.Key.LeftAlt or System.Windows.Input.Key.RightAlt or System.Windows.Input.Key.LeftShift or System.Windows.Input.Key.RightShift or System.Windows.Input.Key.LWin or System.Windows.Input.Key.RWin) return;
            var m = System.Windows.Input.Keyboard.Modifiers;
            var parts = new List<string>();
            if (m.HasFlag(System.Windows.Input.ModifierKeys.Control)) parts.Add("Ctrl");
            if (m.HasFlag(System.Windows.Input.ModifierKeys.Alt)) parts.Add("Alt");
            if (m.HasFlag(System.Windows.Input.ModifierKeys.Shift)) parts.Add("Shift");
            if (m.HasFlag(System.Windows.Input.ModifierKeys.Windows)) parts.Add("Win");
            var name = key.ToString();
            if (name.StartsWith("D") && name.Length == 2) name = name[1..];
            parts.Add(name);
            var spec = string.Join("+", parts);
            if (Hotkey.TryParse(spec, out _, out _)) { hk.Text = spec; s.Auth.Hotkey = spec; capture.Text = spec + " ✔"; }
            else capture.Text = spec + " — 보조키(Ctrl·Alt·Shift·Win) 2개 이상 + F1~F24/영문/숫자";
        };
        hk.LostFocus += (_, _) => s.Auth.Hotkey = hk.Text.Trim();
        return U.Stack(
            U.H2("관리자 호출 단축키"),
            U.FormGrid(("현재 단축키", hk), ("새 단축키 입력", capture)),
            U.P("기본값 Ctrl + Alt + Shift + F12. 단축키를 누르면 관리자 비밀번호 인증 창이 표시됩니다."),
            U.Btn("기본값으로", () => { hk.Text = "Ctrl+Alt+Shift+F12"; s.Auth.Hotkey = hk.Text; }),
            U.H2("화면"),
            U.Switch("시스템 트레이 아이콘 표시", s.Ui.ShowTrayIcon, v => s.Ui.ShowTrayIcon = v, "끄면 트레이 아이콘 없이 백그라운드로만 동작합니다 (프로세스는 작업 관리자에 표시됨)."),
            U.FormGrid(
                ("테마", U.Combo(new (string, string)[] { ("Light", "라이트 모드"), ("Dark", "다크 모드") }, s.Ui.Theme, v => s.Ui.Theme = v, 200)),
                ("언어", U.Combo(new (string, string)[] { ("ko", "한국어"), ("en", "English (메뉴·주요 버튼)") }, s.Ui.Language, v => s.Ui.Language = v, 200))),
            U.P("보호 모드가 켜져도 팝업·배너·작업표시줄 알림을 띄우지 않으며, 바탕화면은 그대로 유지됩니다."));
    }

    // ---------------- 엑셀·문서 상세 ----------------
    UIElement DetailTab()
    {
        var s = _s!;
        return U.Stack(
            U.H2("엑셀 보호 엔진"),
            U.FormGrid(
                ("기본 접근 정책", U.Combo(new (AccessPolicy, string)[] { (AccessPolicy.BlockAll, "모든 열기 차단"), (AccessPolicy.ReadOnly, "열람만 허용, 수정·삭제 차단") }, s.Excel.DefaultPolicy, v => s.Excel.DefaultPolicy = v, 260)),
                ("엑셀 실행 차단", U.Switch("보호 중 EXCEL.EXE 실행 자체 차단", s.Excel.BlockExcelExecutable, v => s.Excel.BlockExcelExecutable = v)),
                ("새 엑셀 문서", U.Switch("보호 범위 안에 새로 생긴 엑셀도 자동 보호", s.Excel.ProtectNewFiles, v => s.Excel.ProtectNewFiles = v)),
                ("열린 문서", U.Switch("보호 전 열린 엑셀 문서 확인", s.Excel.CheckOpenWorkbooks, v => s.Excel.CheckOpenWorkbooks = v))),
            U.Wrap(FileTypes.Defaults[Categories.Excel].Select(e =>
            {
                var ext = e; var list = s.Extensions[Categories.Excel];
                return (UIElement)U.Check(ext, list.Contains(ext), on => { if (on) { if (!list.Contains(ext)) list.Add(ext); } else list.Remove(ext); });
            }).ToArray()),
            U.H2("업무 문서 보호 엔진"),
            U.Switch("보호 범위 안에 새로 생긴 업무 문서도 자동 보호", s.ProtectNewDocuments, v => s.ProtectNewDocuments = v),
            U.P("분류별 확장자는 '전체 업무 문서 보호' 화면에서 편집합니다."),
            U.H2("프로그램·설치"),
            U.Switch("보호 중 MSI 설치 프로그램 차단", s.Programs.BlockMsiInstallers, v => s.Programs.BlockMsiInstallers = v),
            U.H2("USB"),
            U.FormGrid(("보호 중 USB", U.Combo(new (UsbMode, string)[] { (UsbMode.Block, "읽기·쓰기 차단"), (UsbMode.ReadOnly, "읽기만 허용"), (UsbMode.Allow, "허용") }, s.Device.Mode, v => s.Device.Mode = v, 220))),
            U.Switch("USB 연결·분리 기록", s.Device.LogDevices, v => s.Device.LogDevices = v),
            U.H2("적용 대상 계정"),
            U.P(s.Accounts.AllUsers ? "모든 사용자에게 적용 중 ('사용자 계정별 권한' 화면에서 변경)" : $"선택한 {s.Accounts.Sids.Count}개 계정에만 적용 중"));
    }

    // ---------------- 기록 ----------------
    UIElement AuditTab()
    {
        var s = _s!;
        var days = U.Input(s.Audit.RetentionDays.ToString(), 80);
        days.LostFocus += (_, _) => { if (int.TryParse(days.Text, out var v) && v >= 7 && v <= 3650) s.Audit.RetentionDays = v; else days.Text = s.Audit.RetentionDays.ToString(); };
        return U.Stack(
            U.H2("접근 기록"),
            U.Switch("Windows 파일 접근 감사 사용 (차단된 접근의 계정·프로그램 기록)", s.Audit.UseOsObjectAudit, v => s.Audit.UseOsObjectAudit = v),
            U.P("켜면 Windows 감사 정책(파일 시스템 — 실패)을 켜고 보호 파일에 감사 규칙을 추가합니다. 보안 이벤트 로그 4656 에서 계정·프로그램·접근 유형을 읽어 옵니다."),
            U.Row(U.Label("기록 보관 기간"), days, U.Label("일 (7~3650)")));
    }

    // ---------------- 설정 파일 ----------------
    UIElement FileTab()
    {
        var s = _s!;
        return U.Stack(
            U.H2("설정 내보내기·가져오기"),
            U.P("이 PC의 보호 설정만 JSON 으로 저장·불러옵니다 (보호 목록·권한 백업까지 포함하려면 '백업 및 복구' 화면 사용)."),
            U.Wrap(
                U.Btn("설정 내보내기", () =>
                {
                    var d = new SaveFileDialog { FileName = $"이음PC가드_설정_{DateTime.Now:yyyyMMdd}.json", Filter = "JSON|*.json" };
                    if (d.ShowDialog() == true) { File.WriteAllText(d.FileName, System.Text.Json.JsonSerializer.Serialize(s, new System.Text.Json.JsonSerializerOptions(Json.Options) { WriteIndented = true })); Dialogs.Info("저장했습니다."); }
                }),
                U.Btn("설정 가져오기", async () =>
                {
                    var d = new OpenFileDialog { Filter = "JSON|*.json" };
                    if (d.ShowDialog() != true) return;
                    var imported = Json.Deserialize<GuardSettings>(File.ReadAllText(d.FileName));
                    if (imported == null) { Dialogs.Error("설정 파일을 읽을 수 없습니다."); return; }
                    if (await Api.SaveSettings(imported, "설정을 가져와 적용했습니다.")) await LoadAsync();
                })),
            U.H2("초기화"),
            U.Btn("모든 설정을 기본값으로", async () =>
            {
                if (!Dialogs.Confirm("기능 스위치·자동 보호·인증·화면 설정을 기본값으로 되돌릴까요? (관리자 비밀번호·보호 목록·접근 기록은 유지)")) return;
                var def = new GuardSettings();
                def.Auth.AdminUserName = s.Auth.AdminUserName;
                if (await Api.SaveSettings(def, "기본값으로 되돌렸습니다.")) await LoadAsync();
            }, danger: true));
    }
}
