using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Markup;
using System.Windows.Media;

namespace Guard.Desktop;

/// <summary>라이트·다크 테마 색상.</summary>
public static class Theme
{
    public static bool Dark { get; set; }
    static Brush B(string hex) { var b = (SolidColorBrush)new BrushConverter().ConvertFromString(hex)!; b.Freeze(); return b; }

    public static Brush Bg => Dark ? B("#16191D") : B("#F4F5F7");
    public static Brush Panel => Dark ? B("#1F2328") : B("#FFFFFF");
    public static Brush Nav => Dark ? B("#111417") : B("#1E2A38");
    public static Brush NavText => B("#C9D3DD");
    public static Brush NavActive => B("#2F81F7");
    public static Brush Text => Dark ? B("#E6EAEE") : B("#1B1F24");
    public static Brush Sub => Dark ? B("#9AA4AE") : B("#5B6570");
    public static Brush Line => Dark ? B("#30363D") : B("#DDE1E6");
    public static Brush Accent => B("#2F6FDB");
    public static Brush Ok => B("#1F883D");
    public static Brush Warn => B("#BF8700");
    public static Brush Bad => B("#CF222E");
    public static Brush InputBg => Dark ? B("#0D1117") : B("#FFFFFF");

    public static ResourceDictionary Resources()
    {
        var rd = new ResourceDictionary();
        // 스위치 모양 토글 (런타임 XAML — 실패하면 기본 체크박스 모양으로 동작)
        try
        {
            var xaml = $@"<Style xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml' TargetType='CheckBox'>
  <Setter Property='Cursor' Value='Hand'/>
  <Setter Property='Template'>
    <Setter.Value>
      <ControlTemplate TargetType='CheckBox'>
        <StackPanel Orientation='Horizontal' Background='Transparent'>
          <Border x:Name='track' Width='38' Height='20' CornerRadius='10' Background='#8C959F' VerticalAlignment='Center'>
            <Ellipse x:Name='knob' Width='14' Height='14' Fill='White' HorizontalAlignment='Left' Margin='3,0,0,0'/>
          </Border>
          <ContentPresenter Margin='10,0,0,0' VerticalAlignment='Center'/>
        </StackPanel>
        <ControlTemplate.Triggers>
          <Trigger Property='IsChecked' Value='True'>
            <Setter TargetName='track' Property='Background' Value='#2F6FDB'/>
            <Setter TargetName='knob' Property='HorizontalAlignment' Value='Right'/>
            <Setter TargetName='knob' Property='Margin' Value='0,0,3,0'/>
          </Trigger>
          <Trigger Property='IsEnabled' Value='False'>
            <Setter Property='Opacity' Value='0.5'/>
          </Trigger>
        </ControlTemplate.Triggers>
      </ControlTemplate>
    </Setter.Value>
  </Setter>
</Style>";
            rd["Switch"] = (Style)XamlReader.Parse(xaml);
        }
        catch { }
        return rd;
    }
}

/// <summary>코드로 화면을 구성하는 도우미.</summary>
public static class U
{
    public static TextBlock H1(string t) => new() { Text = t, FontSize = 22, FontWeight = FontWeights.SemiBold, Foreground = Theme.Text, Margin = new Thickness(0, 0, 0, 4) };
    public static TextBlock H2(string t) => new() { Text = t, FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = Theme.Text, Margin = new Thickness(0, 14, 0, 6) };
    public static TextBlock P(string t, Brush? color = null, double size = 13) => new() { Text = t, TextWrapping = TextWrapping.Wrap, Foreground = color ?? Theme.Sub, FontSize = size, Margin = new Thickness(0, 2, 0, 2) };
    public static TextBlock Label(string t) => new() { Text = t, Foreground = Theme.Text, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 8, 0) };

    public static Button Btn(string text, Func<Task> onClick, bool primary = false, bool danger = false)
    {
        var b = new Button
        {
            Content = text, Padding = new Thickness(14, 6, 14, 6), Margin = new Thickness(0, 0, 8, 8), MinWidth = 80,
            Background = primary ? Theme.Accent : danger ? Theme.Bad : Theme.Panel, Foreground = primary || danger ? Brushes.White : Theme.Text,
            BorderBrush = primary ? Theme.Accent : danger ? Theme.Bad : Theme.Line, Cursor = System.Windows.Input.Cursors.Hand,
        };
        b.Click += async (_, _) =>
        {
            b.IsEnabled = false;
            try { await onClick(); }
            catch (Exception ex) { Dialogs.Error(ex.Message); }
            finally { b.IsEnabled = true; }
        };
        return b;
    }

    public static Button Btn(string text, Action onClick, bool primary = false, bool danger = false) => Btn(text, () => { onClick(); return Task.CompletedTask; }, primary, danger);

    public static CheckBox Switch(string label, bool value, Action<bool>? changed = null, string? tip = null)
    {
        var cb = new CheckBox { Content = new TextBlock { Text = label, Foreground = Theme.Text, TextWrapping = TextWrapping.Wrap }, IsChecked = value, Margin = new Thickness(0, 4, 16, 4), ToolTip = tip };
        if (Application.Current?.Resources["Switch"] is Style st) cb.Style = st;
        if (changed != null) { cb.Checked += (_, _) => changed(true); cb.Unchecked += (_, _) => changed(false); }
        return cb;
    }

    public static CheckBox Check(string label, bool value, Action<bool>? changed = null)
    {
        var cb = new CheckBox { Content = label, IsChecked = value, Foreground = Theme.Text, Margin = new Thickness(0, 3, 14, 3) };
        if (changed != null) { cb.Checked += (_, _) => changed(true); cb.Unchecked += (_, _) => changed(false); }
        return cb;
    }

    public static TextBox Input(string text = "", double width = 220) => new() { Text = text, Width = width, Padding = new Thickness(6, 4, 6, 4), Background = Theme.InputBg, Foreground = Theme.Text, BorderBrush = Theme.Line, CaretBrush = Theme.Text };
    public static PasswordBox Password(double width = 220) => new() { Width = width, Padding = new Thickness(6, 4, 6, 4), Background = Theme.InputBg, Foreground = Theme.Text, BorderBrush = Theme.Line };

    public static ComboBox Combo<T>(IEnumerable<(T value, string label)> items, T selected, Action<T>? changed = null, double width = 220)
    {
        var list = items.ToList();
        var c = new ComboBox { Width = width, Margin = new Thickness(0, 2, 8, 2) };
        foreach (var (v, l) in list) c.Items.Add(new ComboBoxItem { Content = l, Tag = v });
        c.SelectedIndex = Math.Max(0, list.FindIndex(x => EqualityComparer<T>.Default.Equals(x.value, selected)));
        if (changed != null) c.SelectionChanged += (_, _) => { if (c.SelectedItem is ComboBoxItem i && i.Tag is T t) changed(t); };
        return c;
    }

    public static T? Selected<T>(ComboBox c) => c.SelectedItem is ComboBoxItem i && i.Tag is T t ? t : default;

    public static StackPanel Row(params UIElement[] children)
    {
        var sp = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 4, 0, 4) };
        foreach (var c in children) sp.Children.Add(c);
        return sp;
    }

    public static WrapPanel Wrap(params UIElement[] children)
    {
        var wp = new WrapPanel { Margin = new Thickness(0, 4, 0, 4) };
        foreach (var c in children) wp.Children.Add(c);
        return wp;
    }

    public static Border Card(UIElement content, double pad = 16) => new()
    {
        Child = content, Background = Theme.Panel, BorderBrush = Theme.Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(8),
        Padding = new Thickness(pad), Margin = new Thickness(0, 0, 0, 12),
    };

    public static StackPanel Stack(params UIElement[] children)
    {
        var sp = new StackPanel();
        foreach (var c in children) sp.Children.Add(c);
        return sp;
    }

    public static Grid FormGrid(params (string label, UIElement field)[] rows)
    {
        var g = new Grid { Margin = new Thickness(0, 4, 0, 4) };
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(190) });
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        for (int i = 0; i < rows.Length; i++)
        {
            g.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            var l = Label(rows[i].label); l.Margin = new Thickness(0, 6, 8, 6);
            Grid.SetRow(l, i); g.Children.Add(l);
            if (rows[i].field is FrameworkElement fe) { fe.Margin = new Thickness(0, 4, 0, 4); fe.HorizontalAlignment = HorizontalAlignment.Left; }
            Grid.SetRow(rows[i].field, i); Grid.SetColumn(rows[i].field, 1); g.Children.Add(rows[i].field);
        }
        return g;
    }

    public static DataGrid Table(params (string header, string binding, double width)[] cols)
    {
        var dg = new DataGrid
        {
            AutoGenerateColumns = false, IsReadOnly = true, HeadersVisibility = DataGridHeadersVisibility.Column, GridLinesVisibility = DataGridGridLinesVisibility.Horizontal,
            Background = Theme.Panel, RowBackground = Theme.Panel, AlternatingRowBackground = Theme.Bg, Foreground = Theme.Text, BorderBrush = Theme.Line,
            HorizontalGridLinesBrush = Theme.Line, SelectionMode = DataGridSelectionMode.Extended, MinHeight = 160, CanUserAddRows = false,
        };
        var hs = new Style(typeof(System.Windows.Controls.Primitives.DataGridColumnHeader));
        hs.Setters.Add(new Setter(Control.BackgroundProperty, Theme.Bg));
        hs.Setters.Add(new Setter(Control.ForegroundProperty, Theme.Text));
        hs.Setters.Add(new Setter(Control.PaddingProperty, new Thickness(6, 4, 6, 4)));
        hs.Setters.Add(new Setter(Control.FontWeightProperty, FontWeights.SemiBold));
        dg.ColumnHeaderStyle = hs;
        foreach (var (h, b, w) in cols)
            dg.Columns.Add(new DataGridTextColumn { Header = h, Binding = new System.Windows.Data.Binding(b), Width = w > 0 ? new DataGridLength(w) : new DataGridLength(1, DataGridLengthUnitType.Star) });
        return dg;
    }

    public static ScrollViewer Page(UIElement content) => new()
    {
        Content = new Border { Child = content, Padding = new Thickness(24, 20, 24, 24) },
        VerticalScrollBarVisibility = ScrollBarVisibility.Auto, HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
    };

    public static TextBlock Badge(string text, Brush color) => new()
    {
        Text = text, Foreground = Brushes.White, Background = color, Padding = new Thickness(8, 2, 8, 2), Margin = new Thickness(0, 0, 8, 0), FontWeight = FontWeights.SemiBold,
    };

    public static Brush LevelBrush(string level) => level switch { "ok" => Theme.Ok, "warn" => Theme.Warn, "fail" => Theme.Bad, _ => Theme.Sub };
}

public static class Dialogs
{
    public static Window? Owner => Application.Current?.Windows.OfType<Window>().FirstOrDefault(w => w.IsActive) ?? Application.Current?.MainWindow;

    public static void Info(string m) => MessageBox.Show(Owner!, m, "이음 PC가드", MessageBoxButton.OK, MessageBoxImage.Information);
    public static void Error(string m) => MessageBox.Show(Owner!, m, "이음 PC가드", MessageBoxButton.OK, MessageBoxImage.Warning);
    public static bool Confirm(string m) => MessageBox.Show(Owner!, m, "이음 PC가드", MessageBoxButton.YesNo, MessageBoxImage.Question) == MessageBoxResult.Yes;

    public static string? Prompt(string title, string message, string initial = "")
    {
        var w = new Window { Title = title, Width = 420, SizeToContent = SizeToContent.Height, WindowStartupLocation = WindowStartupLocation.CenterOwner, Owner = Owner, ResizeMode = ResizeMode.NoResize, Background = Theme.Bg };
        var tb = U.Input(initial, 360);
        string? result = null;
        var ok = U.Btn("확인", () => { result = tb.Text; w.DialogResult = true; }, primary: true);
        var cancel = U.Btn("취소", () => { w.DialogResult = false; });
        w.Content = new Border { Padding = new Thickness(20), Child = U.Stack(U.P(message, Theme.Text), tb, U.Row(ok, cancel)) };
        tb.Focus();
        return w.ShowDialog() == true ? result : null;
    }

    /// <summary>복구키처럼 반드시 기록해야 하는 값을 보여주는 창 (복사 가능).</summary>
    public static void ShowSecret(string title, string message, string secret)
    {
        var w = new Window { Title = title, Width = 520, SizeToContent = SizeToContent.Height, WindowStartupLocation = WindowStartupLocation.CenterOwner, Owner = Owner, ResizeMode = ResizeMode.NoResize, Background = Theme.Bg };
        var tb = new TextBox { Text = secret, IsReadOnly = true, FontFamily = new FontFamily("Consolas"), FontSize = 20, Padding = new Thickness(8), Background = Theme.InputBg, Foreground = Theme.Text, Margin = new Thickness(0, 10, 0, 10) };
        var copy = U.Btn("복사", () => { Clipboard.SetText(secret); }, primary: false);
        var ok = U.Btn("기록했습니다", () => { w.Close(); }, primary: true);
        w.Content = new Border { Padding = new Thickness(20), Child = U.Stack(U.P(message, Theme.Text), tb, U.Row(copy, ok)) };
        w.ShowDialog();
    }
}
