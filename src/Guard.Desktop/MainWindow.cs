using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using Guard.Core;
using Guard.Desktop.Pages;

namespace Guard.Desktop;

public abstract class PageBase : ContentControl
{
    public virtual Task LoadAsync() => Task.CompletedTask;
}

/// <summary>관리자 프로그램 메인 창 — 왼쪽 메뉴 17개 + 설정 관리자.</summary>
public sealed class MainWindow : Window
{
    public bool KeepSession { get; set; }
    readonly ContentControl _host = new();
    readonly List<Border> _navItems = new();
    readonly TextBlock _sessionText = new() { Foreground = Theme.NavText, FontSize = 11, Margin = new Thickness(16, 4, 16, 12), TextWrapping = TextWrapping.Wrap };

    public static readonly (string title, string icon)[] Menu =
    {
        ("메인 대시보드", "▣"), ("엑셀 문서 보호", "▦"), ("전체 업무 문서 보호", "▤"), ("파일 및 폴더 보호", "▧"), ("프로그램 실행 제한", "▶"),
        ("USB 및 외부장치 보호", "⇆"), ("드라이브 보호", "◫"), ("사용자 계정별 권한", "☺"), ("자동 보호 설정", "⟳"), ("엑셀 접근 기록", "▥"),
        ("전체 접근 기록", "☰"), ("관리자 비밀번호 설정", "✱"), ("단축키 설정", "⌨"), ("암호화 저장소", "▩"), ("백업 및 복구", "⤓"),
        ("시스템 상태 점검", "✓"), ("프로그램 업데이트", "↻"), ("설정 관리자", "⚙"),
    };

    public MainWindow(int startPage = 0)
    {
        Title = $"이음 PC가드 {GuardInfo.Version} — 관리자";
        Width = 1200; Height = 800; MinWidth = 960; MinHeight = 600;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = Theme.Bg;
        FontFamily = new FontFamily("Malgun Gothic, Segoe UI");

        var nav = new StackPanel();
        nav.Children.Add(new TextBlock { Text = "🛡 이음 PC가드", Foreground = Brushes.White, FontSize = 18, FontWeight = FontWeights.SemiBold, Margin = new Thickness(16, 18, 16, 2) });
        nav.Children.Add(new TextBlock { Text = "EUM PC GUARD", Foreground = Theme.NavText, FontSize = 11, Margin = new Thickness(16, 0, 16, 12) });
        for (int i = 0; i < Menu.Length; i++)
        {
            int idx = i;
            var tb = new TextBlock { Text = $"{Menu[i].icon}  {Loc.T(Menu[i].title)}", Foreground = Theme.NavText, FontSize = 13 };
            var b = new Border { Child = tb, Padding = new Thickness(16, 8, 12, 8), Cursor = Cursors.Hand, Background = Brushes.Transparent };
            b.MouseLeftButtonUp += async (_, _) => await Navigate(idx);
            if (i == 17) b.Margin = new Thickness(0, 8, 0, 0);
            _navItems.Add(b); nav.Children.Add(b);
        }
        var logout = new TextBlock { Text = "⎋  " + Loc.T("로그아웃"), Foreground = Theme.NavText, Margin = new Thickness(16, 16, 16, 4), Cursor = Cursors.Hand };
        logout.MouseLeftButtonUp += (_, _) => Close();
        nav.Children.Add(logout);
        nav.Children.Add(_sessionText);
        _sessionText.Text = "관리자 인증 세션은 일정 시간 사용하지 않으면 자동으로 만료됩니다.";

        var navScroll = new ScrollViewer { Content = nav, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Background = Theme.Nav };
        var grid = new Grid();
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(230) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        grid.Children.Add(navScroll);
        Grid.SetColumn(_host, 1); grid.Children.Add(_host);
        Content = grid;
        Loaded += async (_, _) => await Navigate(startPage);
    }

    public int Current { get; private set; }

    public async Task Navigate(int index)
    {
        Current = index;
        for (int i = 0; i < _navItems.Count; i++) _navItems[i].Background = i == index ? Theme.NavActive : Brushes.Transparent;
        PageBase page = index switch
        {
            0 => new DashboardPage(this),
            1 => new ExcelPage(),
            2 => new DocumentsPage(),
            3 => new FilesFoldersPage(),
            4 => new ProgramsPage(),
            5 => new UsbPage(),
            6 => new DrivesPage(),
            7 => new AccountsPage(),
            8 => new SettingsManagerPage(this, SettingsManagerPage.TabAuto),
            9 => new LogsPage(excelOnly: true),
            10 => new LogsPage(excelOnly: false),
            11 => new SettingsManagerPage(this, SettingsManagerPage.TabAccount),
            12 => new SettingsManagerPage(this, SettingsManagerPage.TabHotkey),
            13 => new VaultPage(),
            14 => new BackupPage(),
            15 => new SystemCheckPage(),
            16 => new UpdatePage(),
            _ => new SettingsManagerPage(this, SettingsManagerPage.TabFeatures),
        };
        _host.Content = page;
        try { await page.LoadAsync(); }
        catch (Exception ex) { Dialogs.Error("화면을 불러오지 못했습니다: " + ex.Message); }
    }
}
