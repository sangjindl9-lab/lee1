using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Guard.Audit;
using Guard.Core;
using Microsoft.Win32;

namespace Guard.Desktop.Pages;

public sealed class UsbPage : PageBase
{
    readonly StackPanel _body = new();
    public UsbPage() { Content = U.Page(_body); }

    sealed class DevDto { public string Root { get; set; } = ""; public string Label { get; set; } = ""; public string Serial { get; set; } = ""; public string FileSystem { get; set; } = ""; public long SizeBytes { get; set; } }
    sealed class DevResp { public List<DevDto> Connected { get; set; } = new(); public UsbMode Mode { get; set; } }

    public override async Task LoadAsync()
    {
        var s = await Api.Settings(); if (s == null) return;
        var dev = await Api.Get<DevResp>("devices") ?? new DevResp();
        _body.Children.Clear();
        _body.Children.Add(U.H1(Loc.T("USB 및 외부장치 보호")));
        _body.Children.Add(U.P("Windows 공식 '이동식 저장소 액세스' 정책으로 USB 메모리·휴대폰(MTP)·카드리더 접근을 제한합니다. 키보드·마우스 같은 입력장치는 저장장치가 아니므로 영향이 없습니다. 이미 꽂혀 있던 장치는 다시 연결해야 정책이 적용될 수 있습니다."));
        _body.Children.Add(U.Card(U.Stack(
            U.H2("보호 중 USB 정책"),
            U.Switch("USB 보호 사용 (대시보드 스위치와 같음)", s.IsOn(GuardSettings.FeatUsb), v => s.Features[GuardSettings.FeatUsb] = v),
            U.FormGrid(("접근 방식", U.Combo(new (UsbMode, string)[] { (UsbMode.Block, "읽기·쓰기 모두 차단"), (UsbMode.ReadOnly, "읽기만 허용 (보호 문서 외부 복사 차단)"), (UsbMode.Allow, "허용") }, s.Device.Mode, v => s.Device.Mode = v, 300))),
            U.Switch("USB 연결·분리 기록", s.Device.LogDevices, v => s.Device.LogDevices = v),
            U.P($"현재 Windows 정책 상태: {dev.Mode switch { UsbMode.Block => "차단", UsbMode.ReadOnly => "읽기 전용", _ => "허용" }}", Theme.Text),
            U.Btn(Loc.T("저장"), async () => { await Api.SaveSettings(s, "USB 설정을 저장했습니다."); await LoadAsync(); }, primary: true))));

        var g = U.Table(("드라이브", "Root", 80), ("이름", "Label", 160), ("일련번호", "Serial", 110), ("형식", "FileSystem", 80), ("용량(GB)", "Gb", 90));
        g.ItemsSource = dev.Connected.Select(d => new { d.Root, d.Label, d.Serial, d.FileSystem, Gb = (d.SizeBytes / 1e9).ToString("0.#") }).ToList();
        g.Height = 160;
        var allowed = U.Table(("일련번호", "VolumeSerial", 120), ("이름", "Label", 200), ("메모", "Note", 0));
        allowed.ItemsSource = s.Device.Allowed.ToList(); allowed.Height = 140;
        _body.Children.Add(U.Card(U.Stack(
            U.H2("연결된 저장장치"), g,
            U.Btn("선택 장치를 허용 USB로 등록", async () =>
            {
                foreach (dynamic d in g.SelectedItems)
                {
                    string serial = d.Serial; string label = d.Label;
                    if (!s.Device.Allowed.Any(a => a.VolumeSerial == serial)) s.Device.Allowed.Add(new AllowedDevice { VolumeSerial = serial, Label = label, Note = DateTime.Now.ToString("yyyy-MM-dd 등록") });
                }
                await Api.SaveSettings(s); await LoadAsync();
            }),
            U.H2("허용 USB 장치"), allowed,
            U.Btn("선택 허용 장치 삭제", async () =>
            {
                foreach (var a in allowed.SelectedItems.OfType<AllowedDevice>().ToList()) s.Device.Allowed.RemoveAll(x => x.VolumeSerial == a.VolumeSerial);
                await Api.SaveSettings(s); await LoadAsync();
            }, danger: true),
            U.P("주의: Windows 정책은 장치 종류 단위라, 허용 USB가 연결돼 있는 동안에는 USB 정책 전체가 잠시 풀립니다(다른 USB도 사용 가능). 허용 장치를 뽑으면 즉시 다시 적용됩니다. 장치별 구분은 볼륨 일련번호 기준이며 포맷하면 바뀝니다.", Theme.Warn),
            U.P("USB 버스로 연결된 외장하드가 '고정 디스크'로 인식되면 이 정책 대상이 아닙니다. NTFS 외장하드는 '드라이브 보호'에 등록하세요."))));
    }
}

public sealed class AccountsPage : PageBase
{
    readonly StackPanel _body = new();
    public AccountsPage() { Content = U.Page(_body); }

    public override async Task LoadAsync()
    {
        var s = await Api.Settings(); if (s == null) return;
        var accounts = await Api.Get<List<LocalAccount>>("accounts") ?? new();
        _body.Children.Clear();
        _body.Children.Add(U.H1(Loc.T("사용자 계정별 권한")));
        _body.Children.Add(U.P("보호 차단을 어떤 Windows 계정에 적용할지 정합니다. 기본값은 '모든 사용자'로, PC를 쓰는 모든 계정(같은 계정을 함께 쓰는 경우 포함)과 네트워크 공유 접근이 차단됩니다."));
        var all = new RadioButton { Content = "모든 사용자 (권장 — 같은 계정 공유 환경 포함)", IsChecked = s.Accounts.AllUsers, Foreground = Theme.Text, Margin = new Thickness(0, 4, 0, 4) };
        var sel = new RadioButton { Content = "선택한 계정만 차단 (예: 직원·손님 계정)", IsChecked = !s.Accounts.AllUsers, Foreground = Theme.Text, Margin = new Thickness(0, 4, 0, 4) };
        var list = new StackPanel { Margin = new Thickness(24, 4, 0, 8) };
        foreach (var a in accounts)
        {
            var acc = a;
            list.Children.Add(U.Check($"{acc.Name}  ({acc.Sid})", s.Accounts.Sids.Contains(acc.Sid), on => { if (on) { if (!s.Accounts.Sids.Contains(acc.Sid)) s.Accounts.Sids.Add(acc.Sid); } else s.Accounts.Sids.Remove(acc.Sid); }));
        }
        if (accounts.Count == 0) list.Children.Add(U.P("계정 목록을 불러오지 못했습니다."));
        _body.Children.Add(U.Card(U.Stack(all, sel, list,
            U.Switch("네트워크 공유로 들어오는 접근은 항상 차단", s.Accounts.AlwaysBlockNetwork, v => s.Accounts.AlwaysBlockNetwork = v),
            U.P("'선택한 계정만'을 쓰면 선택하지 않은 계정(PC 주인 계정)은 보호 중에도 파일을 열 수 있습니다. 계정을 따로 쓰지 않고 한 계정을 함께 쓴다면 반드시 '모든 사용자'를 쓰고, 중요한 파일은 암호화 저장소에도 보관하세요.", Theme.Warn),
            U.Btn(Loc.T("저장") + " 및 다시 적용", async () =>
            {
                s.Accounts.AllUsers = all.IsChecked == true;
                if (!s.Accounts.AllUsers && s.Accounts.Sids.Count == 0) { Dialogs.Error("차단할 계정을 한 개 이상 선택하세요."); return; }
                await Api.SaveSettings(s);
                Dialogs.Info("저장했습니다. 이미 적용된 항목은 다음 보호 시작(또는 항목 정책 변경) 때 새 계정 설정으로 적용됩니다.");
            }, primary: true))));
    }
}

public sealed class LogsPage : PageBase
{
    readonly bool _excel;
    readonly DataGrid _grid = U.Table(("시간", "Time", 140), ("유형", "Type", 110), ("계정", "User", 130), ("파일명", "File", 150), ("접근 프로그램", "Process", 160), ("확장자", "Ext", 60), ("접근 유형", "Access", 100), ("결과", "Result", 60), ("상세", "Detail", 0), ("수집", "Source", 100));
    readonly TextBox _text = U.Input("", 200);
    readonly ComboBox _type;
    readonly DatePicker _from = new() { SelectedDate = DateTime.Today.AddDays(-30), Width = 130 };
    readonly DatePicker _to = new() { SelectedDate = DateTime.Today, Width = 130 };
    List<AuditEntry> _rows = new();

    public LogsPage(bool excelOnly)
    {
        _excel = excelOnly;
        _type = U.Combo(new (string, string)[] { ("", "전체 유형"), ("access", "파일 접근"), ("auth", "관리자 인증"), ("mode", "보호 모드 변경"), ("device", "USB·외부장치"), ("session", "로그인·로그오프·잠금"), ("system", "시스템·재부팅"), ("policy", "정책 변경"), ("vault", "암호화 저장소") }, "", null, 170);
        _grid.Height = 440;
        Content = U.Page(U.Stack(
            U.H1(Loc.T(excelOnly ? "엑셀 접근 기록" : "전체 접근 기록")),
            U.P("수집 출처 'Windows 보안 로그'는 운영체제가 실제로 거부한 접근(계정·프로그램·접근 유형 포함)이고, 'PC가드'는 이 프로그램이 직접 남긴 기록(인증·모드 변경·USB·로그인/로그오프·부팅)입니다."),
            U.P("운영체제에서 수집할 수 없는 정보: 차단되지 않은 정상 열람의 상세 내용, 화면에 무엇을 봤는지, 입력한 키. (키로깅·비밀번호 수집·카메라 촬영·화면 녹화는 하지 않습니다)"),
            U.Card(U.Stack(
                U.Wrap(U.Label("기간"), _from, U.Label("~"), _to, excelOnly ? new TextBlock() : _type, U.Label("검색"), _text, U.Btn("조회", LoadAsync, primary: true)),
                _grid,
                U.Wrap(U.Btn("Excel 로 내보내기", () => Export("xlsx")), U.Btn("CSV 로 내보내기", () => Export("csv")), U.Btn("PDF 로 내보내기", () => Export("pdf")))))));
    }

    public override async Task LoadAsync()
    {
        var q = new AuditQuery
        {
            From = _from.SelectedDate, To = _to.SelectedDate?.AddDays(1), Text = string.IsNullOrWhiteSpace(_text.Text) ? null : _text.Text.Trim(),
            Category = _excel ? Categories.Excel : null, Type = _excel ? null : U.Selected<string>(_type), Limit = 20000,
        };
        if (string.IsNullOrEmpty(q.Type)) q.Type = null;
        _rows = await Api.Get<List<AuditEntry>>("audit", new { query = q }) ?? new();
        _grid.ItemsSource = _rows.Select(AuditRow.From).ToList();
    }

    async Task Export(string kind)
    {
        var d = new SaveFileDialog { FileName = $"이음PC가드_{(_excel ? "엑셀" : "전체")}접근기록_{DateTime.Now:yyyyMMdd}.{kind}", Filter = kind switch { "xlsx" => "Excel|*.xlsx", "csv" => "CSV|*.csv", _ => "PDF|*.pdf" } };
        if (d.ShowDialog() != true) return;
        var title = _excel ? "엑셀 문서 접근 기록" : "전체 접근 기록";
        string? err = null;
        await Task.Run(() =>
        {
            if (kind == "xlsx") AuditExporter.ToXlsx(_rows, d.FileName);
            else if (kind == "csv") AuditExporter.ToCsv(_rows, d.FileName);
            else err = AuditExporter.ToPdf(_rows, title, d.FileName);
        });
        if (err != null) Dialogs.Error(err); else Dialogs.Info($"{_rows.Count}건을 저장했습니다:\n{d.FileName}");
    }
}

public sealed class VaultPage : PageBase
{
    readonly DataGrid _grid = U.Table(("파일명", "FileName", 220), ("원래 위치", "OriginalPath", 0), ("크기", "SizeText", 90), ("보관 일시", "StoredText", 140), ("SHA-256", "ShortHash", 120));
    public VaultPage()
    {
        _grid.Height = 360;
        var removeOriginal = U.Check("암호화·검증이 끝나면 원본 파일 삭제 (선택)", false);
        Content = U.Page(U.Stack(
            U.H1(Loc.T("암호화 저장소")),
            U.P("파일을 AES-256-GCM 으로 암호화해 이 PC의 보호 폴더(SYSTEM·관리자만 접근)에 보관합니다. 키는 관리자 비밀번호(Argon2id)와 비상 복구키로만 풀리므로, 같은 Windows 계정을 함께 쓰거나 디스크를 떼어 가도 내용을 볼 수 없습니다."),
            U.Card(U.Stack(
                U.Wrap(U.Btn("파일 보관 (암호화)", async () =>
                {
                    var d = new OpenFileDialog { Multiselect = true, Title = "암호화 저장소에 보관할 파일" };
                    if (d.ShowDialog() != true) return;
                    foreach (var f in d.FileNames) await Api.Do("vaultAdd", new { path = f, removeOriginal = removeOriginal.IsChecked == true });
                    await LoadAsync();
                }, primary: true), removeOriginal),
                U.P("원본 삭제는 암호화 → 복호화 시험 → SHA-256 일치 확인이 모두 끝난 뒤에만, 선택했을 때만 수행합니다."),
                _grid,
                U.Wrap(
                    U.Btn("선택 파일 꺼내기 (복호화)", async () =>
                    {
                        var rows = _grid.SelectedItems.Cast<VaultRow>().ToList();
                        if (rows.Count == 0) return;
                        var fd = new OpenFolderDialog { Title = "꺼낼 위치" };
                        if (fd.ShowDialog() != true) return;
                        foreach (var r in rows)
                        {
                            var path = await Api.Get<string>("vaultExtract", new { id = r.Id, destDir = fd.FolderName });
                            if (path != null) Dialogs.Info("복원 완료 (SHA-256 일치):\n" + path);
                        }
                    }),
                    U.Btn("선택 항목 영구 삭제", async () =>
                    {
                        var rows = _grid.SelectedItems.Cast<VaultRow>().ToList();
                        if (rows.Count == 0 || !Dialogs.Confirm($"{rows.Count}개 암호화 파일을 영구 삭제할까요? 되돌릴 수 없습니다.")) return;
                        foreach (var r in rows) await Api.Do("vaultDelete", new { id = r.Id });
                        await LoadAsync();
                    }, danger: true))))));
    }

    sealed class VaultRow
    {
        public string Id { get; set; } = ""; public string FileName { get; set; } = ""; public string OriginalPath { get; set; } = "";
        public string SizeText { get; set; } = ""; public string StoredText { get; set; } = ""; public string ShortHash { get; set; } = "";
    }

    public override async Task LoadAsync()
    {
        var list = await Api.Get<List<VaultEntry>>("vaultList") ?? new();
        _grid.ItemsSource = list.Select(v => new VaultRow { Id = v.Id, FileName = v.FileName, OriginalPath = v.OriginalPath, SizeText = v.Size < 1 << 20 ? $"{v.Size / 1024.0:0.#} KB" : $"{v.Size / 1048576.0:0.#} MB", StoredText = v.StoredAt.ToString("yyyy-MM-dd HH:mm"), ShortHash = v.Sha256[..12] + "…" }).ToList();
    }
}

public sealed class BackupPage : PageBase
{
    public BackupPage()
    {
        var replace = U.Check("가져올 때 현재 설정을 백업 설정으로 바꾸기", true);
        Content = U.Page(U.Stack(
            U.H1(Loc.T("백업 및 복구")),
            U.Card(U.Stack(U.H2("설정 백업"),
                U.P("보호 정책·설정·보호 목록·원래 파일 권한 백업을 하나의 파일로 저장합니다. 관리자 비밀번호와 암호화 키는 포함하지 않습니다."),
                U.Wrap(
                    U.Btn("백업 파일 만들기", async () =>
                    {
                        var d = new SaveFileDialog { FileName = $"이음PC가드_백업_{DateTime.Now:yyyyMMdd_HHmm}.eumguard", Filter = "이음 PC가드 백업|*.eumguard" };
                        if (d.ShowDialog() != true) return;
                        var tmp = Path.Combine(Path.GetTempPath(), Path.GetRandomFileName());
                        // 서비스(SYSTEM)가 임시 경로에 쓰고, 사용자 권한으로 원하는 위치에 복사
                        var pub = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EumPcGuardExport");
                        Directory.CreateDirectory(pub);
                        var target = Path.Combine(pub, Path.GetFileName(tmp));
                        if (await Api.Do("backupExport", new { path = target }))
                        {
                            File.Copy(target, d.FileName, true); try { File.Delete(target); } catch { }
                            Dialogs.Info("백업했습니다:\n" + d.FileName);
                        }
                    }, primary: true),
                    U.Btn("백업 파일 가져오기", async () =>
                    {
                        var d = new OpenFileDialog { Filter = "이음 PC가드 백업|*.eumguard" };
                        if (d.ShowDialog() != true) return;
                        var n = await Api.Get<int>("backupImport", new { path = d.FileName, replaceSettings = replace.IsChecked == true });
                        Dialogs.Info($"가져오기 완료 — 보호 목록 {n}개 추가");
                    }), replace))),
            U.Card(U.Stack(U.H2("모든 보호 해제 · 원래 권한 복원"),
                U.P("등록된 모든 파일·폴더·드라이브·프로그램의 권한을 보호 이전 상태로 되돌리고 USB·MSI 정책도 원래대로 돌립니다. 보호 목록은 남아 있어 나중에 다시 켤 수 있습니다."),
                U.Btn("전체 원상 복구 실행", async () =>
                {
                    if (!Dialogs.Confirm("모든 보호를 풀고 원래 권한으로 복원할까요?")) return;
                    var r = await Api.Get<RestoreReportDto>("restoreAll");
                    if (r != null) Dialogs.Info($"복원 {r.Restored}건, 실패 {r.Failed}건" + (r.Errors.Count > 0 ? "\n\n" + string.Join("\n", r.Errors.Take(10)) : ""));
                }, danger: true))),
            U.Card(U.Stack(U.H2("비상 복구 (관리자 화면을 쓸 수 없을 때)"),
                U.P("① 로그인 창의 '비밀번호를 잊었나요?'에서 비상 복구키로 새 비밀번호를 설정할 수 있습니다.\n② 서비스나 화면이 동작하지 않으면 관리자 명령 프롬프트에서:\n    \"C:\\Program Files\\EumPcGuard\\EumPcGuard.Service.exe\" --restore-all --key 복구키\n③ 프로그램 제거(설정 > 앱)를 하면 모든 파일 권한이 자동으로 원래대로 복원됩니다.\n자세한 절차는 설치 폴더의 '비상복구설명서'를 참고하세요.", Theme.Text)))));
    }
}

public sealed class SystemCheckPage : PageBase
{
    readonly StackPanel _list = new();
    public SystemCheckPage()
    {
        Content = U.Page(U.Stack(U.H1(Loc.T("시스템 상태 점검")), U.P("Windows 버전·에디션별 기능 지원 여부와 보호 한계를 있는 그대로 보여 줍니다. 지원하지 않는 기능은 정상으로 표시하지 않습니다."),
            U.Btn("다시 점검", LoadAsync, primary: true), _list));
    }
    public override async Task LoadAsync()
    {
        var res = await Api.Get<List<CheckResult>>("systemCheck") ?? new();
        var hk = Program.Agent?.HotkeyRegistered == true;
        res.Insert(2, new CheckResult { Name = "관리자 단축키 등록", Level = hk ? "ok" : "warn", Detail = hk ? "정상" : "다른 프로그램이 같은 단축키를 쓰고 있어 등록하지 못했습니다. 단축키 설정에서 바꾸세요." });
        _list.Children.Clear();
        foreach (var r in res)
            _list.Children.Add(U.Card(U.Stack(U.Row(U.Badge(r.Level switch { "ok" => "정상", "warn" => "주의", "fail" => "실패", _ => "정보" }, U.LevelBrush(r.Level)), new TextBlock { Text = r.Name, Foreground = Theme.Text, FontWeight = FontWeights.SemiBold }), U.P(r.Detail)), 12));
    }
}

public sealed class UpdatePage : PageBase
{
    public UpdatePage()
    {
        Content = U.Page(U.Stack(
            U.H1(Loc.T("프로그램 업데이트")),
            U.Card(U.Stack(
                U.P($"현재 버전: {GuardInfo.Version}", Theme.Text, 15),
                U.P("이 프로그램은 인터넷 없이 동작하며, 자동으로 외부 서버에 접속하지 않습니다. 새 버전 설치 파일(EumPcGuard-x64.msi 또는 EumPcGuard-arm64.msi)을 받아 아래에서 선택하면 설정·보호 목록·암호화 저장소를 유지한 채 업그레이드합니다."),
                U.Btn("업데이트 설치 파일 선택", () =>
                {
                    var d = new OpenFileDialog { Filter = "Windows Installer|*.msi" };
                    if (d.ShowDialog() != true) return;
                    if (!Dialogs.Confirm("업데이트를 설치할까요? 설치 중 보호 서비스가 잠시 다시 시작되며, 이미 걸린 파일 권한은 그대로 유지됩니다.")) return;
                    Process.Start(new ProcessStartInfo("msiexec.exe", $"/i \"{d.FileName}\"") { UseShellExecute = true, Verb = "runas" });
                }, primary: true)))));
    }
}
