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

/// <summary>보호 대상 목록 공통 화면 (엑셀·문서·파일/폴더·프로그램·드라이브).</summary>
public abstract class ItemsPageBase : PageBase
{
    protected readonly DataGrid Grid = U.Table(("경로", "Path", 0), ("종류", "KindText", 130), ("분류", "CategoryText", 110), ("접근 정책", "PolicyText", 110), ("상태", "StateText", 120), ("안내·오류", "Error", 220));
    protected readonly StackPanel Extra = new();
    protected GuardSettings? Settings;
    protected readonly ComboBox PolicyCombo = U.Combo(new (AccessPolicy, string)[] { (AccessPolicy.BlockAll, "모든 접근 차단"), (AccessPolicy.ReadOnly, "열람만 허용 (수정·삭제 차단)") }, AccessPolicy.BlockAll, null, 230);

    protected abstract string PageTitle { get; }
    protected abstract string Description { get; }
    protected abstract bool Filter(ProtectedItem i);
    protected abstract IEnumerable<UIElement> AddButtons();
    protected virtual bool ShowPolicy => true;

    protected void Build()
    {
        var actions = U.Wrap(
            U.Btn(Loc.T("새로고침"), LoadAsync),
            U.Btn("선택 항목 정책 변경", ChangePolicy),
            U.Btn("선택 항목 임시 해제", TempUnlockSelected),
            U.Btn("범위 다시 검색", Rescan),
            U.Btn("하위 파일 보기", ShowChildren),
            U.Btn(Loc.T("삭제") + " (원래 권한 복원)", RemoveSelected, danger: true));
        var add = U.Wrap(AddButtons().ToArray());
        if (ShowPolicy) add.Children.Insert(0, U.Row(U.Label("새 항목 접근 정책"), PolicyCombo));
        Grid.Height = 360;
        Content = U.Page(U.Stack(
            U.H1(PageTitle), U.P(Description),
            U.Card(U.Stack(U.H2("보호 대상 추가"), add)),
            U.Card(U.Stack(U.H2("등록된 보호 대상"), Grid, actions)),
            Extra));
    }

    public override async Task LoadAsync()
    {
        Settings = await Api.Settings();
        var items = await Api.Get<List<ItemsResponse>>("items") ?? new();
        Grid.ItemsSource = items.Where(x => Filter(x.Item)).Select(x => ItemRow.From(x.Item, x.Children, x.AppliedChildren, x.ErrorChildren)).ToList();
        await LoadExtra();
    }

    protected virtual Task LoadExtra() => Task.CompletedTask;

    protected AccessPolicy NewPolicy => U.Selected<AccessPolicy>(PolicyCombo);

    protected async Task AddPaths(IEnumerable<string> paths, ItemKind kind, string? category)
    {
        var list = paths.ToList();
        if (list.Count == 0) return;
        var res = await Api.Get<List<AddResultDto>>("addItems", new { paths = list, kind, category, policy = kind == ItemKind.Program ? AccessPolicy.BlockAll : NewPolicy });
        if (res == null) return;
        var bad = res.Where(r => !r.Ok).ToList();
        var msg = $"{res.Count(r => r.Ok)}개 등록" + string.Concat(res.Where(r => r.Ok && r.Message != "등록 완료").Select(r => $"\n• {Path.GetFileName(r.Path.TrimEnd('\\'))}: {r.Message}"));
        if (bad.Count > 0) msg += "\n\n등록하지 못한 항목:\n" + string.Join("\n", bad.Select(b => $"• {b.Path}\n   {b.Message}"));
        Dialogs.Info(msg);
        await LoadAsync();
    }

    protected Task PickFiles(ItemKind kind, string? category, string filter = "모든 파일|*.*")
    {
        var d = new OpenFileDialog { Multiselect = true, Filter = filter, Title = "보호할 파일 선택" };
        return d.ShowDialog() == true ? AddPaths(d.FileNames, kind, category) : Task.CompletedTask;
    }

    protected Task PickFolder(ItemKind kind, string? category, string title)
    {
        var d = new OpenFolderDialog { Multiselect = true, Title = title };
        return d.ShowDialog() == true ? AddPaths(d.FolderNames, kind, category) : Task.CompletedTask;
    }

    List<ItemRow> SelectedRows() => Grid.SelectedItems.OfType<ItemRow>().ToList();

    async Task RemoveSelected()
    {
        var rows = SelectedRows();
        if (rows.Count == 0) { Dialogs.Info("목록에서 항목을 선택하세요."); return; }
        if (!Dialogs.Confirm($"{rows.Count}개 항목을 보호 목록에서 빼고 원래 파일 권한으로 복원할까요?\n(파일 내용은 변경되지 않습니다)")) return;
        foreach (var r in rows) await Api.Do("removeItem", new { id = r.Id });
        await LoadAsync();
    }

    async Task ChangePolicy()
    {
        var rows = SelectedRows().Where(r => r.Item.Kind != ItemKind.Program).ToList();
        if (rows.Count == 0) { Dialogs.Info("목록에서 항목을 선택하세요. (프로그램 항목은 실행 차단 고정)"); return; }
        foreach (var r in rows) await Api.Do("setPolicy", new { id = r.Id, policy = NewPolicy });
        Dialogs.Info($"{rows.Count}개 항목 정책을 '{(NewPolicy == AccessPolicy.ReadOnly ? "열람만 허용" : "모든 접근 차단")}'으로 바꿨습니다.");
        await LoadAsync();
    }

    async Task TempUnlockSelected()
    {
        var rows = SelectedRows();
        if (rows.Count == 0) { Dialogs.Info("임시로 풀 항목을 선택하세요."); return; }
        var v = Dialogs.Prompt("특정 파일만 임시 해제", "해제할 시간(분) — 0 은 수동으로 다시 켤 때까지", "10");
        if (!int.TryParse(v, out var minutes) || minutes < 0) return;
        await Api.Do("tempUnlock", new { minutes, scope = rows.Select(r => "item:" + r.Id).ToList() }, $"{rows.Count}개 항목을 임시 해제했습니다.");
        await LoadAsync();
    }

    async Task Rescan()
    {
        var rows = SelectedRows().Where(r => r.Item.Kind == ItemKind.ExtensionScope).ToList();
        if (rows.Count == 0) { Dialogs.Info("'확장자 범위' 항목을 선택하세요."); return; }
        int total = 0;
        foreach (var r in rows) total += await Api.Get<int>("rescan", new { id = r.Id });
        Dialogs.Info($"새로 찾은 파일 {total}개를 보호 목록에 추가했습니다.");
        await LoadAsync();
    }

    async Task ShowChildren()
    {
        var row = SelectedRows().FirstOrDefault(r => r.Item.Kind == ItemKind.ExtensionScope);
        if (row == null) { Dialogs.Info("'확장자 범위' 항목을 선택하세요."); return; }
        var kids = await Api.Get<List<ProtectedItem>>("children", new { id = row.Id }) ?? new();
        var g = U.Table(("파일", "Path", 0), ("상태", "StateText", 100), ("안내·오류", "Error", 260));
        g.ItemsSource = kids.Select(k => ItemRow.From(k)).ToList();
        var w = new Window { Title = row.Path + " — 보호 파일", Width = 900, Height = 560, Owner = Window.GetWindow(this), WindowStartupLocation = WindowStartupLocation.CenterOwner, Background = Theme.Bg, Content = new Border { Padding = new Thickness(12), Child = g } };
        w.ShowDialog();
    }
}

public sealed class ExcelPage : ItemsPageBase
{
    readonly StackPanel _options = new();
    readonly StackPanel _open = new();

    public ExcelPage() { Build(); Extra.Children.Add(U.Card(_options)); Extra.Children.Add(U.Card(_open)); }
    protected override string PageTitle => Loc.T("엑셀 문서 보호");
    protected override string Description => "엑셀 프로그램은 정상 실행되고, 등록한 엑셀 문서만 운영체제 파일 권한으로 막습니다. 탐색기 더블클릭·엑셀 [열기]·최근 문서·바로가기·미리보기·한셀·LibreOffice·WPS·PowerShell·Python·압축 프로그램·메일 첨부·네트워크 공유 등 어떤 경로로도 내용을 읽을 수 없습니다. 이름이나 확장자를 바꿔도 권한은 파일에 그대로 붙어 있습니다.";
    protected override bool Filter(ProtectedItem i) => i.Category == Categories.Excel;
    const string ExcelFilter = "엑셀 문서|*.xls;*.xlsx;*.xlsm;*.xlsb;*.xlt;*.xltx;*.xltm;*.xla;*.xlam;*.csv;*.tsv;*.ods|모든 파일|*.*";
    protected override IEnumerable<UIElement> AddButtons() => new UIElement[]
    {
        U.Btn("PC 전체 엑셀 자동 등록", async () => { await AutoRegister(); await LoadAsync(); }, primary: true),
        U.Btn("특정 엑셀 문서 선택", () => PickFiles(ItemKind.File, Categories.Excel, ExcelFilter)),
        U.Btn("폴더 안 엑셀 전체", () => PickFolder(ItemKind.ExtensionScope, Categories.Excel, "이 폴더(하위 포함)의 엑셀 문서를 모두 보호")),
        U.Btn("드라이브 안 엑셀 전체", async () =>
        {
            var d = Dialogs.Prompt("드라이브 선택", "드라이브 문자 (예: D:)", "D:");
            if (string.IsNullOrWhiteSpace(d)) return;
            d = d.Trim().TrimEnd('\\'); if (!d.EndsWith(":")) d += ":";
            await AddPaths(new[] { d + "\\" }, ItemKind.ExtensionScope, Categories.Excel);
        }),
    };

    /// <summary>모든 사용자의 바탕화면·문서·다운로드·OneDrive + 데이터 드라이브(D: 등)의 엑셀 문서를 한 번에 등록.</summary>
    public static async Task AutoRegister()
    {
        if (!Dialogs.Confirm("이 PC 모든 사용자의 바탕화면·문서·다운로드·OneDrive 폴더와 D: 같은 데이터 드라이브 전체에서 엑셀 문서를 찾아 보호 대상으로 등록합니다.\n(Windows·Program Files 폴더는 제외, 파일이 많으면 1~2분 걸릴 수 있습니다)\n\n진행할까요?")) return;
        var res = await Api.Get<List<AddResultDto>>("autoRegisterExcel");
        if (res == null) return;
        Dialogs.Info(string.Join("\n", res.Select(r => (r.Ok ? "✔ " : "• ") + r.Path + " — " + r.Message)) + "\n\n보호 모드가 켜져 있으면 바로 적용됩니다. 지금 열려 있는 엑셀 문서는 저장 후 닫으면 자동으로 보호됩니다.");
    }

    protected override async Task LoadExtra()
    {
        _options.Children.Clear();
        if (Settings == null) return;
        var s = Settings;
        _options.Children.Add(U.H2("엑셀 보호 방식"));
        _options.Children.Add(U.FormGrid(
            ("기본 접근 정책", U.Combo(new (AccessPolicy, string)[] { (AccessPolicy.BlockAll, "모든 등록 문서 열기 차단"), (AccessPolicy.ReadOnly, "열람만 허용, 수정·삭제 차단") }, s.Excel.DefaultPolicy, v => s.Excel.DefaultPolicy = v, 280)),
            ("엑셀 실행 자체 차단", U.Switch("EXCEL.EXE 실행 차단", s.Excel.BlockExcelExecutable, v => s.Excel.BlockExcelExecutable = v, "보호 중에는 Microsoft Excel 프로그램 자체를 실행할 수 없게 합니다.")),
            ("새 문서", U.Switch("보호 중 범위 안에 새로 생긴 엑셀도 자동 보호", s.Excel.ProtectNewFiles, v => s.Excel.ProtectNewFiles = v, "끄면 '기존 문서만 차단하고 새 문서 작성 허용' 방식입니다.")),
            ("열린 문서 확인", U.Switch("보호 시작 전 열린 엑셀 문서 확인", s.Excel.CheckOpenWorkbooks, v => s.Excel.CheckOpenWorkbooks = v))));
        _options.Children.Add(U.H2("보호 대상 확장자"));
        var exts = s.Extensions[Categories.Excel];
        var wrap = new WrapPanel();
        foreach (var e in FileTypes.Defaults[Categories.Excel])
        {
            var ext = e;
            wrap.Children.Add(U.Check(ext + (FileTypes.OptInByDefault.Contains(ext) ? " (선택)" : ""), exts.Contains(ext), on => { if (on) { if (!exts.Contains(ext)) exts.Add(ext); } else exts.Remove(ext); }));
        }
        _options.Children.Add(wrap);
        _options.Children.Add(U.P("CSV·TSV 는 다른 프로그램도 많이 쓰는 형식이라 기본으로 꺼져 있습니다. 확장자 선택은 '폴더·드라이브 범위' 검색에 쓰이며, 차단 자체는 확장자가 아닌 파일 권한으로 합니다."));
        _options.Children.Add(U.Btn(Loc.T("저장"), async () => { await Api.SaveSettings(s, "엑셀 보호 설정을 저장했습니다."); await LoadAsync(); }, primary: true));

        _open.Children.Clear();
        _open.Children.Add(U.H2("열려 있는 엑셀 문서 처리"));
        _open.Children.Add(U.P("보호를 켜기 전에 열린 문서를 확인합니다. 저장하지 않은 문서는 절대 강제로 닫거나 지우지 않습니다. 보호 대상 문서가 열려 있으면 '보호 미완료'로 표시되고, 닫히는 즉시 자동으로 보호됩니다."));
        _open.Children.Add(U.Wrap(
            U.Btn("열린 엑셀 문서 확인", CheckOpen, primary: true),
            U.Btn("자동 복구·임시 파일·노출 점검", Exposure),
            U.Btn("열린 보호 문서 (모든 프로그램)", InUse)));
    }

    async Task CheckOpen()
    {
        var (books, note) = await Task.Run(() => Guard.ExcelProtection.OpenWorkbookInspector.List());
        var g = U.Table(("문서", "Name", 220), ("경로", "FullName", 0), ("저장됨", "SavedText", 80));
        g.ItemsSource = books.Select(b => new { b.Name, b.FullName, SavedText = !b.HasPath ? "새 문서(미저장)" : b.Saved ? "예" : "아니오 — 변경 있음" }).ToList();
        var w = new Window { Title = "열린 엑셀 문서", Width = 860, Height = 480, Owner = Window.GetWindow(this), WindowStartupLocation = WindowStartupLocation.CenterOwner, Background = Theme.Bg };
        var saveClose = U.Btn("선택 문서 저장 후 닫기", async () =>
        {
            foreach (var sel in g.SelectedItems.Cast<dynamic>().ToList())
            {
                string full = sel.FullName;
                var err = await Task.Run(() => Guard.ExcelProtection.OpenWorkbookInspector.SaveAndClose(full));
                if (err != null) Dialogs.Error($"{full}\n{err}");
            }
            var (b2, _) = await Task.Run(() => Guard.ExcelProtection.OpenWorkbookInspector.List());
            g.ItemsSource = b2.Select(b => new { b.Name, b.FullName, SavedText = !b.HasPath ? "새 문서(미저장)" : b.Saved ? "예" : "아니오 — 변경 있음" }).ToList();
        }, primary: true);
        var protect = U.Btn("확인 완료 — 보호 켜기", async () => { await Api.Do("activate", new { reason = "열린 문서 확인 후 보호" }); w.Close(); });
        w.Content = new Border
        {
            Padding = new Thickness(14),
            Child = U.Stack(U.P(books.Count == 0 ? "열린 엑셀 문서가 없습니다." : $"{books.Count}개 문서가 열려 있습니다. 저장하지 않은 새 문서는 엑셀에서 직접 '다른 이름으로 저장'하세요.", Theme.Text),
                U.P(note ?? "", Theme.Warn), g, U.Row(saveClose, protect))
        };
        w.ShowDialog();
    }

    async Task Exposure()
    {
        var res = await Api.Get<List<CheckResult>>("exposure") ?? new();
        ShowChecks("엑셀 노출 경로 점검", res);
    }

    async Task InUse()
    {
        var res = await Api.Get<List<InUseFile>>("inUse", new { category = Categories.Excel }) ?? new();
        Dialogs.Info(res.Count == 0 ? "지금 열려 있는 보호 대상 엑셀 문서가 없습니다." : string.Join("\n", res.Select(r => $"• {r.Path}\n   {string.Join(", ", r.Processes)}")));
    }

    internal static void ShowChecks(string title, List<CheckResult> res)
    {
        var sp = new StackPanel();
        foreach (var r in res) sp.Children.Add(U.Card(U.Stack(U.Row(U.Badge(r.Level switch { "ok" => "정상", "warn" => "주의", "fail" => "실패", _ => "정보" }, U.LevelBrush(r.Level)), new TextBlock { Text = r.Name, Foreground = Theme.Text, FontWeight = FontWeights.SemiBold }), U.P(r.Detail)), 10));
        var w = new Window { Title = title, Width = 760, Height = 560, Owner = Dialogs.Owner, WindowStartupLocation = WindowStartupLocation.CenterOwner, Background = Theme.Bg, Content = U.Page(sp) };
        w.ShowDialog();
    }
}

public sealed class DocumentsPage : ItemsPageBase
{
    readonly ComboBox _cat;
    readonly StackPanel _exts = new();
    public DocumentsPage()
    {
        _cat = U.Combo(Categories.Documents.Concat(new[] { Categories.Custom }).Select(c => (c, Categories.DisplayName(c))), Categories.Hwp, null, 160);
        Build();
        Extra.Children.Add(U.Card(_exts));
    }
    protected override string PageTitle => Loc.T("전체 업무 문서 보호");
    protected override string Description => "한글·워드·파워포인트·PDF·CAD·압축·이미지·동영상·데이터베이스·사용자 지정 확장자 문서를 보호합니다. 엑셀 보호와 별도로 켜고 끌 수 있습니다. 파일마다 '모든 접근 차단(열기·읽기·복사·수정·이동·삭제)' 또는 '열람만 허용(수정·이동·삭제 차단)'을 고를 수 있습니다.";
    protected override bool Filter(ProtectedItem i) => Categories.Documents.Contains(i.Category) || (i.Category == Categories.Custom && i.Kind != ItemKind.Folder);
    protected override IEnumerable<UIElement> AddButtons() => new UIElement[]
    {
        U.Btn("문서 파일 선택 (자동 분류)", () => PickFiles(ItemKind.File, null), primary: true),
        U.Label("범위 분류"), _cat,
        U.Btn("폴더 안 해당 분류 전체", () => PickFolder(ItemKind.ExtensionScope, U.Selected<string>(_cat), "이 폴더(하위 포함)의 해당 분류 문서를 모두 보호")),
        U.Btn("드라이브 안 해당 분류 전체", async () =>
        {
            var d = Dialogs.Prompt("드라이브 선택", "드라이브 문자 (예: D:)", "D:");
            if (string.IsNullOrWhiteSpace(d)) return;
            d = d.Trim().TrimEnd('\\'); if (!d.EndsWith(":")) d += ":";
            await AddPaths(new[] { d + "\\" }, ItemKind.ExtensionScope, U.Selected<string>(_cat));
        }),
    };

    protected override Task LoadExtra()
    {
        _exts.Children.Clear();
        if (Settings == null) return Task.CompletedTask;
        var s = Settings;
        _exts.Children.Add(U.H2("분류별 확장자 (범위 검색용)"));
        foreach (var cat in Categories.Documents.Concat(new[] { Categories.Custom }))
        {
            var c = cat;
            var tb = U.Input(string.Join(" ", s.Extensions.TryGetValue(c, out var l) ? l : new List<string>()), 520);
            tb.LostFocus += (_, _) => s.Extensions[c] = tb.Text.Split(new[] { ' ', ',', ';' }, StringSplitOptions.RemoveEmptyEntries).Select(x => x.StartsWith(".") ? x.ToLowerInvariant() : "." + x.ToLowerInvariant()).Distinct().ToList();
            _exts.Children.Add(U.Row(new TextBlock { Text = Categories.DisplayName(c), Width = 130, Foreground = Theme.Text, VerticalAlignment = VerticalAlignment.Center }, tb));
        }
        _exts.Children.Add(U.P("예: 소스코드를 보호하려면 '사용자 지정'에 .cs .py .java 처럼 입력하세요. 기본 확장자: " + string.Join(" ", FileTypes.Defaults[Categories.Hwp])));
        _exts.Children.Add(U.Switch("보호 중 범위 안에 새로 생긴 문서도 자동 보호", s.ProtectNewDocuments, v => s.ProtectNewDocuments = v));
        _exts.Children.Add(U.Btn(Loc.T("저장"), async () => { await Api.SaveSettings(s, "확장자 설정을 저장했습니다."); }, primary: true));
        return Task.CompletedTask;
    }
}

public sealed class FilesFoldersPage : ItemsPageBase
{
    public FilesFoldersPage() { Build(); }
    protected override string PageTitle => Loc.T("파일 및 폴더 보호");
    protected override string Description => "확장자와 관계없이 지정한 파일 하나하나, 또는 폴더 전체(하위 폴더·파일 포함)를 보호합니다. 폴더 보호 중에는 폴더 내용 보기·파일 열기·새 파일 만들기·삭제가 모두 막힙니다. Windows 폴더·Program Files·사용자 프로필 루트·AppData 는 부팅·로그인 안전을 위해 등록할 수 없습니다.";
    protected override bool Filter(ProtectedItem i) => i.Category is Categories.Folder || (i.Category == Categories.Custom && i.Kind is ItemKind.Folder or ItemKind.File);
    protected override IEnumerable<UIElement> AddButtons() => new UIElement[]
    {
        U.Btn("파일 선택 (사용자 지정)", () => PickFiles(ItemKind.File, Categories.Custom), primary: true),
        U.Btn("폴더 전체 보호", () => PickFolder(ItemKind.Folder, Categories.Folder, "통째로 보호할 폴더 선택")),
    };
}

public sealed class ProgramsPage : ItemsPageBase
{
    readonly StackPanel _opt = new();
    public ProgramsPage() { Build(); Extra.Children.Add(U.Card(_opt)); }
    protected override string PageTitle => Loc.T("프로그램 실행 제한");
    protected override string Description => "지정한 실행 파일(.exe)에 '실행·읽기' 거부 권한을 걸어 보호 중에는 바로가기·작업 표시줄·명령줄 어디서도 실행되지 않게 합니다. 실행 파일을 다른 곳에 복사해 실행하는 것도 읽기가 막혀 불가능합니다. Windows 필수 프로세스와 이 프로그램 자신은 등록할 수 없습니다.";
    protected override bool ShowPolicy => false;
    protected override bool Filter(ProtectedItem i) => i.Kind == ItemKind.Program;
    protected override IEnumerable<UIElement> AddButtons() => new UIElement[]
    {
        U.Btn("실행 파일 선택", () => PickFiles(ItemKind.Program, Categories.Program, "실행 파일|*.exe"), primary: true),
    };
    protected override Task LoadExtra()
    {
        _opt.Children.Clear();
        if (Settings == null) return Task.CompletedTask;
        var s = Settings;
        _opt.Children.Add(U.H2("설치 프로그램 실행 제한"));
        _opt.Children.Add(U.Switch("보호 중 Windows Installer(MSI) 설치 차단", s.Programs.BlockMsiInstallers, v => s.Programs.BlockMsiInstallers = v));
        _opt.Children.Add(U.P("MSI 형식 설치를 막습니다. setup.exe 형태의 개별 설치 프로그램은 위 목록에 실행 파일로 등록해야 합니다. 사용자 지정 '실행 허용 목록(화이트리스트)' 방식은 AppLocker/WDAC 가 필요해 이 버전에서는 제공하지 않습니다 — 시스템 상태 점검에서 에디션 지원 여부를 확인하세요."));
        _opt.Children.Add(U.Btn(Loc.T("저장"), async () => await Api.SaveSettings(s, "저장했습니다."), primary: true));
        return Task.CompletedTask;
    }
}

public sealed class DrivesPage : ItemsPageBase
{
    public DrivesPage() { Build(); }
    protected override string PageTitle => Loc.T("드라이브 보호");
    protected override string Description => "D:, E: 같은 데이터 드라이브(NTFS) 전체 접근을 막습니다. 시스템 드라이브(C:) 전체는 부팅 장애 방지를 위해 막을 수 없으니 폴더 또는 '드라이브 안 엑셀/문서 전체' 범위로 등록하세요. FAT·exFAT 형식 드라이브는 파일 권한이 없어 USB 보호 기능을 사용해야 합니다.";
    protected override bool Filter(ProtectedItem i) => i.Kind == ItemKind.Drive || (i.Kind == ItemKind.ExtensionScope && i.Path.Length <= 3);
    protected override IEnumerable<UIElement> AddButtons()
    {
        var list = new List<UIElement>();
        foreach (var d in DriveInfo.GetDrives().Where(d => d.IsReady && d.DriveType is DriveType.Fixed or DriveType.Removable))
        {
            var name = d.Name;
            bool sys = name.StartsWith(Path.GetPathRoot(Environment.SystemDirectory) ?? "C:", StringComparison.OrdinalIgnoreCase);
            var b = U.Btn($"{name} {d.VolumeLabel} ({d.DriveFormat}{(sys ? ", 시스템" : "")})", () => AddPaths(new[] { name }, ItemKind.Drive, Categories.Drive));
            b.IsEnabled = !sys && d.DriveFormat is "NTFS" or "ReFS";
            list.Add(b);
        }
        if (list.Count == 0) list.Add(U.P("보호할 수 있는 드라이브가 없습니다."));
        return list;
    }
}
