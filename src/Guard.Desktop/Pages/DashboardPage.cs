using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using Guard.Core;

namespace Guard.Desktop.Pages;

/// <summary>메인 대시보드 — 보호 상태, 보호 켜기/해제/임시 해제, 기능별 ON/OFF 스위치.</summary>
public sealed class DashboardPage : PageBase
{
    readonly MainWindow _main;
    readonly StackPanel _status = new();
    readonly WrapPanel _switches = new();
    readonly StackPanel _pending = new();
    readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(5) };
    GuardSettings? _settings;
    bool _loading;

    public DashboardPage(MainWindow main)
    {
        _main = main;
        var unlockCombo = U.Combo(new (int, string)[] { (1, "1분"), (5, "5분"), (10, "10분"), (30, "30분"), (60, "60분"), (-1, "사용자 지정…"), (0, "수동으로 다시 켤 때까지") }, 10, null, 200);
        var scopeCombo = U.Combo(new (string, string)[] { ("all", "전체"), ("excel", "엑셀 문서만"), ("docs", "업무 문서만"), ("programs", "프로그램만"), ("usb", "USB만") }, "all", null, 160);

        Content = U.Page(U.Stack(
            U.H1(Loc.T("메인 대시보드")),
            U.P("보호 모드가 켜져 있어도 바탕화면과 허용된 프로그램은 평소처럼 동작하며, 보호 문서에 접근하면 Windows 표준 '액세스 거부'로 처리됩니다."),
            U.Card(_status),
            U.Card(U.Stack(
                U.H2("보호 제어"),
                U.Wrap(
                    U.Btn("🛡 " + Loc.T("보호 켜기"), async () => { await Api.Do("activate", new { reason = "관리자 화면에서 보호 켜기" }); await Refresh(); }, primary: true),
                    U.Btn(Loc.T("보호 해제") + " (정상 모드)", async () =>
                    {
                        if (!Dialogs.Confirm("모든 보호를 해제하고 정상 모드로 전환할까요?\n(임시 해제가 필요하면 아래 '임시 해제'를 쓰세요)")) return;
                        await Api.Do("deactivate"); await Refresh();
                    }, danger: true)),
                U.Wrap(U.Label("임시 해제"), scopeCombo, unlockCombo,
                    U.Btn("임시 해제 시작", async () =>
                    {
                        int minutes = U.Selected<int>(unlockCombo);
                        if (minutes == -1)
                        {
                            var v = Dialogs.Prompt("사용자 지정 시간", "임시 해제할 시간(분)을 입력하세요 (1~1440)", "15");
                            if (!int.TryParse(v, out minutes) || minutes < 1 || minutes > 1440) return;
                        }
                        var scope = U.Selected<string>(scopeCombo) ?? "all";
                        await Api.Do("tempUnlock", new { minutes, scope = new List<string> { scope } });
                        await Refresh();
                    }),
                    U.Btn("즉시 다시 보호", async () => { await Api.Do("endTempUnlock"); await Refresh(); })),
                U.P("임시 해제 시간이 끝나면 기존 보호 정책이 자동으로 복원됩니다. 그때 열려 있는 문서는 저장 후 닫는 즉시 보호됩니다 (강제로 닫지 않음).")
            )),
            U.Card(U.Stack(U.H2("기능별 ON/OFF"), U.P("스위치를 바꾸면 즉시 저장·적용됩니다. 보호 모드가 켜져 있을 때 켜진 기능만 차단합니다."), _switches)),
            U.Card(U.Stack(U.H2("보호 대기·오류"), _pending))
        ));
        _timer.Tick += async (_, _) => await RefreshStatus();
        Unloaded += (_, _) => _timer.Stop();
    }

    public override async Task LoadAsync()
    {
        await Refresh();
        _timer.Start();
    }

    async Task Refresh()
    {
        _settings = await Api.Settings();
        BuildSwitches();
        await RefreshStatus();
    }

    async Task RefreshStatus()
    {
        var s = await Api.Status();
        _status.Children.Clear();
        if (s == null) { _status.Children.Add(U.P("보호 서비스에 연결할 수 없습니다.", Theme.Bad)); return; }
        bool temp = s.TempUnlockManual || s.TempUnlockUntil > DateTime.Now;
        var (label, brush) = s.ItemCount == 0 ? ("보호 대상 없음", Theme.Bad) : !s.Active ? (Loc.T("정상 모드"), Theme.Sub) : temp ? (Loc.T("임시 해제 중"), Theme.Warn) : s.Complete ? (Loc.T("보호 중"), Theme.Ok) : (Loc.T("보호 미완료"), Theme.Warn);
        _status.Children.Add(U.Row(U.Badge(label, brush), new TextBlock { Text = $"보호 대상 {s.AppliedCount}/{s.ItemCount}개 적용", Foreground = Theme.Text, FontSize = 15, VerticalAlignment = VerticalAlignment.Center }));
        if (temp)
        {
            var scope = string.Join(", ", s.TempUnlockScope.Select(x => x switch { "all" => "전체", "excel" => "엑셀", "docs" => "업무 문서", "programs" => "프로그램", "usb" => "USB", _ => x }));
            _status.Children.Add(U.P(s.TempUnlockManual ? $"임시 해제({scope}) — 수동으로 다시 켤 때까지" : $"임시 해제({scope}) — {(s.TempUnlockUntil!.Value - DateTime.Now):mm\\:ss} 후 자동 복원", Theme.Warn));
        }
        if (s.ItemCount == 0)
        {
            _status.Children.Add(U.P("⚠ 등록된 보호 대상이 없어 보호를 켜도 아무 파일도 막히지 않습니다. 아래 버튼으로 PC 전체 엑셀 문서를 등록하거나, '엑셀 문서 보호' 화면에서 파일·폴더를 등록하세요.", Theme.Bad));
            _status.Children.Add(U.Btn("PC 전체 엑셀 문서 자동 등록", async () => { await ExcelPage.AutoRegister(); await Refresh(); }, primary: true));
        }
        if (s.Active && !s.Complete && !temp && s.ItemCount > 0) _status.Children.Add(U.P("열려 있는 문서나 적용 오류가 있어 '보호 완료' 상태가 아닙니다. 아래 목록을 확인하세요.", Theme.Warn));
        _status.Children.Add(U.P($"마지막 변경: {s.LastChange:yyyy-MM-dd HH:mm:ss} · {s.LastReason}"));
        _status.Children.Add(U.P($"관리자 단축키: {s.Hotkey}  ·  미사용 자동 보호: {(s.IdleMinutes > 0 ? s.IdleMinutes + "분" : "사용 안 함")}"));

        _pending.Children.Clear();
        if (s.Pending.Count == 0) _pending.Children.Add(U.P("없음", Theme.Ok));
        foreach (var p in s.Pending) _pending.Children.Add(U.P("• " + p, Theme.Text));
    }

    void BuildSwitches()
    {
        _switches.Children.Clear();
        if (_settings == null) return;
        _loading = true;
        var items = new (string key, string label, string? tip)[]
        {
            ("__all", "전체 보호 (모든 기능)", "모든 보호 기능을 한 번에 켜거나 끕니다 (MODE 06)"),
            (Categories.Excel, "엑셀 문서 보호", null), (Categories.Hwp, "한글 문서 보호", null), (Categories.Word, "워드 문서 보호", null),
            (Categories.Pdf, "PDF 문서 보호", null), (Categories.Cad, "CAD 문서 보호", null), (Categories.Ppt, "파워포인트 보호", null),
            (Categories.Archive, "압축파일 보호", null), (Categories.Image, "이미지 보호", null), (Categories.Video, "동영상 보호", null), (Categories.Db, "데이터베이스 파일 보호", null),
            (Categories.Custom, "사용자 지정 파일 보호", null), (Categories.Folder, "폴더 보호", null), (Categories.Drive, "드라이브 보호", null),
            (Categories.Program, "프로그램 실행 제한", null), (GuardSettings.FeatUsb, "USB 보호", null),
            (GuardSettings.FeatCopy, "파일 복사 제한", "보호 중 USB 쓰기를 막아 외부 복사를 차단합니다. '모든 접근 차단' 파일은 읽을 수 없어 복사도 불가능합니다."),
            (GuardSettings.FeatDelete, "파일 삭제 제한 (강력)", "보호 파일이 있는 폴더에 '하위 항목 삭제' 거부를 추가해 이름변경·이동·삭제까지 막습니다. 같은 폴더의 다른 파일 삭제도 제한됩니다."),
            (GuardSettings.FeatAuto, "자동 보호", "부팅·로그인·화면 잠금·절전·미사용·지정 시간대 자동 보호"),
        };
        foreach (var (key, label, tip) in items)
        {
            bool val = key == "__all" ? items.Where(x => x.key != "__all").All(x => _settings.IsOn(x.key)) : _settings.IsOn(key);
            var sw = U.Switch(label, val, async on =>
            {
                if (_loading || _settings == null) return;
                if (key == "__all") foreach (var x in items.Where(x => x.key != "__all")) _settings.Features[x.key] = on;
                else _settings.Features[key] = on;
                await Api.SaveSettings(_settings);
                await Refresh();
            }, tip);
            sw.Width = 250;
            _switches.Children.Add(sw);
        }
        _loading = false;
    }
}
