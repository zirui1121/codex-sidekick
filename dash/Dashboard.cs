#nullable enable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;

namespace CodexLumi;

/// <summary>Local usage view. The host supplies aggregate data and handles thread selection.</summary>
public sealed class Dashboard : UserControl
{
    public event Action<string>? ThreadSelected;

    static SolidColorBrush ColorOf(string value)
    {
        var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(value));
        brush.Freeze();
        return brush;
    }

    static readonly Brush BackgroundColor = ColorOf("#17191F"), Surface = ColorOf("#202329"),
        Stroke = ColorOf("#32363F"), Dim = ColorOf("#A4ACBB"), Ink = ColorOf("#F2F5FB"),
        Accent = ColorOf("#96C4FF"), SegmentBase = ColorOf("#0D0F14"), Selected = ColorOf("#313640"),
        Hover = ColorOf("#2B303A"), TrackColor = ColorOf("#343A47");
    static readonly Brush[] Palette = new[] { "#282D36", "#2C4260", "#3D6094", "#588ADA", "#8FC4FF" }
        .Select(s => (Brush)ColorOf(s)).ToArray();
    static readonly FontFamily Body = new("Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI");
    static readonly FontFamily Numeric = new("Segoe UI Variable Display, Segoe UI, Microsoft YaHei UI");
    static readonly GridLength Auto = GridLength.Auto;
    static readonly GridLength Star = new(1, GridUnitType.Star);
    static readonly CultureInfo Numbers = CultureInfo.InvariantCulture;
    static readonly ControlTemplate Flat = MakeButtonTemplate();

    readonly Grid surface = new();
    readonly ScrollViewer content = new() {
        HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
        VerticalScrollBarVisibility = ScrollBarVisibility.Hidden,
        Focusable = false, PanningMode = PanningMode.VerticalOnly, ClipToBounds = true
    };
    readonly Border scrollIndicator = new() {
        Background = TrackColor, Width = 3, CornerRadius = new CornerRadius(1.5),
        VerticalAlignment = VerticalAlignment.Top, HorizontalAlignment = HorizontalAlignment.Right,
        IsHitTestVisible = false, Visibility = Visibility.Collapsed
    };
    readonly TextBlock foot = Label("", 11, Dim);
    readonly TextBlock stamp = Label("", 11, Dim);
    readonly Button[] sections = new Button[3], periods = new Button[3];
    readonly FrameworkElement periodPicker;
    readonly TextBlock helper = Label("点选对话以锁定指标", 11.5, Dim);
    readonly TextBox search = new() {
        Background = Brushes.Transparent, Foreground = Ink, CaretBrush = Accent, SelectionBrush = Accent,
        FontSize = 13, BorderThickness = new Thickness(0), Padding = new Thickness(0), MaxLength = 160,
        VerticalContentAlignment = VerticalAlignment.Center
    };
    readonly TextBlock placeholder = Label("搜索对话或模型", 12, Dim);
    readonly StackPanel rows = new();
    readonly Grid searchLine;
    readonly Button includeOthers;
    readonly Dictionary<string, Button> threadButtons = new();
    string previousSummary = "";
    JsonElement data;
    int tab, range, showCount = 24;
    bool compact, narrow, showAgents;
    static readonly string[] PeriodKeys = { "all", "30", "7" };

    public Dashboard()
    {
        Background = BackgroundColor;
        FontFamily = Body;
        Foreground = Ink;
        Focusable = false;
        UseLayoutRounding = true;
        SnapsToDevicePixels = true;
        Content = surface;
        surface.Margin = new Thickness(13, 8, 13, 10);
        foreach (var h in new[] { Auto, Auto, Star, Auto }) surface.RowDefinitions.Add(new RowDefinition { Height = h });
        var nav = Columns(Star, Auto);
        var selector = Segments(new[] { "概览", "模型", "对话" }, sections, i => {
            if (tab == i) return;
            tab = i;
            Render(true);
        });
        selector.HorizontalAlignment = HorizontalAlignment.Left;
        Place(nav, selector);
        periodPicker = Segments(new[] { "全部", "30 天", "7 天" }, periods, i => {
            if (range == i) return;
            range = i;
            Render(true);
        });
        Place(nav, periodPicker, 1);
        Place(nav, helper, 1);
        Place(surface, nav);

        var input = new Grid();
        placeholder.IsHitTestVisible = false;
        Place(input, placeholder);
        Place(input, search);
        AutomationProperties.SetName(search, "搜索对话或模型");
        search.TextChanged += (_, _) => {
            placeholder.Visibility = search.Text.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
            showCount = 24;
            if (tab == 2) { content.ScrollToTop(); BuildThreads(); }
        };
        var inputFrame = Frame(input, SegmentBase, 7, Stroke, new Thickness(9, 3, 9, 3));
        inputFrame.Height = 32;
        search.GotKeyboardFocus += (_, _) => inputFrame.BorderBrush = Accent;
        search.LostKeyboardFocus += (_, _) => inputFrame.BorderBrush = Stroke;
        inputFrame.MouseLeftButtonDown += (_, _) => search.Focus();
        includeOthers = ActionButton("含子代理和审核", () => {
            showAgents = !showAgents;
            showCount = 24;
            content.ScrollToTop();
            BuildThreads();
        });
        includeOthers.Margin = new Thickness(8, 0, 0, 0);
        searchLine = Columns(Star, Auto);
        searchLine.Margin = new Thickness(0, 9, 0, 0);
        Place(searchLine, inputFrame);
        Place(searchLine, includeOthers, 1);
        Place(surface, searchLine, 0, 1);

        var viewport = new Grid { Margin = new Thickness(0, 9, 0, 0) };
        Place(viewport, content);
        Place(viewport, scrollIndicator);
        Place(surface, viewport, 0, 2);
        content.ScrollChanged += (_, _) => {
            var extent = content.ExtentHeight;
            var view = content.ViewportHeight;
            if (extent <= view + 1 || view < 24) { scrollIndicator.Visibility = Visibility.Collapsed; return; }
            scrollIndicator.Visibility = Visibility.Visible;
            scrollIndicator.Height = Math.Max(16, view * view / extent);
            scrollIndicator.Margin = new Thickness(0, (view - scrollIndicator.Height) * content.VerticalOffset / (extent - view), 0, 0);
        };
        // Leave the full width to the chart. The list pages reserve space for the thumb.
        var footer = Columns(Star, Auto);
        footer.Margin = new Thickness(0, 6, 0, 0);
        Place(footer, foot);
        Place(footer, stamp, 1);
        Place(surface, footer, 0, 3);
        SizeChanged += (_, _) => {
            bool small = ActualHeight < 365, thin = ActualWidth < 520;
            if (small == compact && thin == narrow) return;
            compact = small;
            narrow = thin;
            Render();
        };
        Render();
    }

    public void UpdateData(JsonElement root)
    {
        // The host may dispose the source JsonDocument immediately after this call.
        var snapshot = root.ValueKind == JsonValueKind.Object ? root.Clone() : default;
        if (!Dispatcher.CheckAccess()) { Dispatcher.BeginInvoke(() => UpdateData(snapshot)); return; }
        if (snapshot.Equals(data)) return;
        data = snapshot;
        Render();
    }

    void Render(bool reset = false)
    {
        Mark(sections, tab);
        Mark(periods, range);
        periodPicker.Visibility = tab == 2 ? Visibility.Collapsed : Visibility.Visible;
        helper.Visibility = searchLine.Visibility = tab == 2 ? Visibility.Visible : Visibility.Collapsed;
        if (reset) { showCount = 24; content.ScrollToTop(); }
        bool ready = Field(data, "complete").ValueKind == JsonValueKind.True;
        string t = Moment(N(data, "updated"), "HH:mm:ss");
        bool partial = N(data, "issues") > 0 || N(data, "recordErrors") > 0;
        stamp.Text = ready ? (partial ? "部分记录不可读" : t == "" ? "" : t + " 更新") : "正在汇总…";
        stamp.Foreground = ready && !partial ? Dim : Accent;
        if (partial)
            Tip(stamp, $"读取异常 {N(data, "issues")} 处，记录异常 {N(data, "recordErrors")} 条。\n仅汇总成功读取的数据。");
        else stamp.ToolTip = null;
        foot.Text = tab switch {
            1 => "本机可读日志 · 按 Token 用量排序",
            2 => "本机可读日志 · 速度含工具和等待时间",
            _ => "本机可读日志 · 含子代理和审核用量"
        };
        if (foot.ToolTip == null)
            Tip(foot, "仅统计本机仍有记录的活动，缺失的历史记录可能导致少计。\n时间按本机日历日划分，数据不代表账户剩余额度。");
        var p = Field(Field(data, "periods"), PeriodKeys[range]);
        if (tab == 2)
        {
            previousSummary = "";
            if (!ReferenceEquals(content.Content, rows)) content.Content = rows;
            BuildThreads();
        }
        else if (p.ValueKind != JsonValueKind.Object)
        {
            previousSummary = "";
            content.Content = Empty(ready ? "还没有本机用量记录" : "正在读取本机用量记录…");
        }
        else
        {
            // Transcript events arrive between token counters. Keep the chart and active
            // tooltips alive while their underlying values are unchanged.
            var daily = Field(data, "daily");
            string signature = $"{tab}:{range}:{compact}:{narrow}:{DateTime.Today.Ticks}:" + p.GetRawText()
                + (tab == 0 && daily.ValueKind == JsonValueKind.Array ? daily.GetRawText() : "");
            if (previousSummary == signature) return;
            previousSummary = signature;
            content.Content = tab == 0 ? Overview(p) : Models(p);
        }
    }

    FrameworkElement Overview(JsonElement p)
    {
        var board = new Grid { MinHeight = compact ? 200 : 264 };
        foreach (var h in new[] { new GridLength(compact ? 116 : 158), Auto, Star })
            board.RowDefinitions.Add(new RowDefinition { Height = h });
        var metrics = Columns(Star, Star, Star);
        metrics.RowDefinitions.Add(new RowDefinition());
        metrics.RowDefinitions.Add(new RowDefinition());
        var total = N(p, "total");
        var sub = N(p, "subTokens");
        var review = N(p, "reviewTokens");
        var main = Math.Max(0, total - sub - review);
        var best = Items(p, "models").OrderByDescending(m => N(m, "total")).FirstOrDefault();
        var model = S(best, "model");
        var active = N(p, "activeDays");
        string description = $"主对话  {Count(main)}    {Ratio(main, total)}\n子代理  {Count(sub)}    {Ratio(sub, total)}\n审核      {Count(review)}    {Ratio(review, total)}";
        int i = 0;
        void Cell(string name, string value, string detail, string help, bool accent = false, bool text = false)
        {
            var box = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            box.Children.Add(Label(name, narrow ? 11.5 : 12.5, Dim));
            var number = Label(value, text ? (narrow ? 14 : 16) : (compact ? 18 : 21), accent ? Accent : Ink, true);
            number.FontFamily = Numeric;
            number.Margin = new Thickness(0, compact ? 1 : 2, 0, 0);
            box.Children.Add(number);
            if (!compact) box.Children.Add(Label(detail, narrow ? 10.5 : 11.5, Dim));
            var card = Frame(box, accent ? ColorOf("#1D2837") : Surface, 8, accent ? ColorOf("#31455F") : Stroke,
                new Thickness(narrow ? 9 : 12, 0, narrow ? 8 : 12, 0));
            card.Margin = new Thickness(i % 3 == 0 ? 0 : 4, i < 3 ? 0 : 4, i % 3 == 2 ? 0 : 4, i < 3 ? 4 : 0);
            Tip(card, help);
            Place(metrics, card, i % 3, i / 3);
            i++;
        }
        Cell("会话数", Count(N(p, "sessions")), "主对话去重", "该时段内有活动的主对话数，按会话去重。");
        Cell("消息数", Count(N(p, "messages")), "用户与助手", "主对话中用户和助手的消息数，包含助手进度消息。");
        Cell("Token 总量", Short(total), "主对话 " + Ratio(main, total, 0),
            $"合计  {Count(total)}\n输入  {Count(N(p, "input"))}    输出  {Count(N(p, "output"))}\n" + description, true);
        Cell("活跃天数", Count(active), "活跃日均 " + (active == 0 ? "—" : Short(total / active)),
            "有活动的本地日历天数。日均用量按活跃天数计算。");
        Cell("缓存命中率", Ratio(N(p, "cached"), N(p, "input")), "缓存 " + Short(N(p, "cached")),
            $"缓存输入 ÷ 总输入\n{Count(N(p, "cached"))} ÷ {Count(N(p, "input"))}");
        Cell("最常用模型", model == "" ? "—" : model, "占用 " + Ratio(N(best, "total"), total, 0),
            model == "" ? "没有模型记录" : $"按 Token 总量排名第一\n{model}   {Count(N(best, "total"))} Token", false, true);
        Place(board, metrics);
        var caption = Columns(Star, Auto);
        caption.Margin = new Thickness(1, compact ? 7 : 11, 1, compact ? 4 : 6);
        string heading = range switch { 0 => "近 26 周", 1 => "近 30 天", _ => "近 7 天" };
        Place(caption, Label(heading + "的 Token 用量", 12, Ink, true));
        if (range == 0)
        {
            var legend = new StackPanel { Orientation = Orientation.Horizontal };
            legend.Children.Add(Label("少 ", 11, Dim));
            foreach (var b in Palette)
                legend.Children.Add(new Border { Background = b, Width = 10, Height = 10, Margin = new Thickness(1.5, 0, 1.5, 0), CornerRadius = new CornerRadius(2) });
            legend.Children.Add(Label(" 多", 11, Dim));
            Place(caption, legend, 1);
        }
        else
        {
            Place(caption, Label("日历日均 " + Short(total / (range == 1 ? 30 : 7)), 11, Dim), 1);
        }
        Place(board, caption, 0, 1);
        Place(board, new UsageChart(Items(data, "daily"), range), 0, 2);
        return board;
    }

    FrameworkElement Models(JsonElement p)
    {
        var models = Items(p, "models").OrderByDescending(m => N(m, "total")).ToArray();
        if (models.Length == 0) return Empty("这个时段还没有模型用量");
        var list = new StackPanel { Margin = new Thickness(0, 0, 6, 0) };
        var total = N(p, "total");
        foreach (var item in models)
        {
            long used = N(item, "total");
            var details = new StackPanel();
            var line = Columns(Star, Auto);
            string name = S(item, "model");
            Place(line, Label(name.Length > 0 ? name : "未记录模型", 14, Ink, true));
            Place(line, Label(Short(used) + "  ·  " + Ratio(used, total), 13, Accent, true), 1);
            details.Children.Add(line);
            var split = new Grid { Height = 4, Margin = new Thickness(0, 8, 0, 7) };
            double f = Math.Clamp((double)used / Math.Max(1L, total), 0, 1);
            split.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(f, GridUnitType.Star) });
            split.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1 - f, GridUnitType.Star) });
            var rail = new Border { Background = TrackColor, CornerRadius = new CornerRadius(2) };
            Grid.SetColumnSpan(rail, 2);
            Place(split, rail);
            Place(split, new Border { Background = Accent, CornerRadius = new CornerRadius(2) });
            details.Children.Add(split);
            string requests = Count(N(item, "requests"));
            var metrics = Columns(Star, Auto);
            Place(metrics, Label($"输入 {Short(N(item, "input"))}    输出 {Short(N(item, "output"))}    缓存 {Ratio(N(item, "cached"), N(item, "input"))}", 12, Dim));
            Place(metrics, Label(requests + " 次响应", 12, Dim), 1);
            details.Children.Add(metrics);
            var box = Frame(details, Surface, 8, Stroke, new Thickness(12, 9, 12, 10));
            box.Margin = new Thickness(0, 0, 0, 7);
            Tip(box, $"{name}   {Count(used)} Token\n输入 {Count(N(item, "input"))}，其中缓存 {Count(N(item, "cached"))}\n输出 {Count(N(item, "output"))}\n同一轮对话可能包含多次响应。");
            list.Children.Add(box);
        }
        return list;
    }

    void BuildThreads()
    {
        Mark(includeOthers, showAgents);
        rows.Margin = new Thickness(0, 0, 6, 0);
        var q = search.Text.Trim();
        var visible = new HashSet<string>();
        int position = 0;
        void Put(FrameworkElement row)
        {
            if (position >= rows.Children.Count || !ReferenceEquals(rows.Children[position], row))
            {
                if (row.Parent == rows) rows.Children.Remove(row);
                rows.Children.Insert(position, row);
            }
            position++;
        }
        int count = 0;
        foreach (var item in Items(data, "threads").OrderByDescending(t => N(t, "updated")))
        {
            string id = S(item, "id");
            if (id == "") continue;
            bool sub = Field(item, "sub").ValueKind == JsonValueKind.True;
            if (sub && !showAgents) continue;
            string name = S(item, "name").Replace('\n', ' ').Replace('\r', ' ').Trim();
            string model = S(item, "model");
            var kind = S(item, "role") switch { "review" => "审核", "sub" => "子代理", _ => "对话" };
            if (name.Length == 0) name = kind + " · " + id.Substring(Math.Max(0, id.Length - 8));
            else if (sub) name = kind + " · " + name;
            if (q != "" && !name.Contains(q, StringComparison.OrdinalIgnoreCase) &&
                !model.Contains(q, StringComparison.OrdinalIgnoreCase) && !id.Contains(q, StringComparison.OrdinalIgnoreCase)) continue;
            if (++count > showCount)
            {
                var more = ActionButton("显示更多", () => { showCount += 24; BuildThreads(); });
                more.HorizontalAlignment = HorizontalAlignment.Center;
                Put(more);
                break;
            }
            if (!visible.Add(id)) continue;
            var signature = item.GetRawText();
            if (threadButtons.TryGetValue(id, out var reusable) && signature == reusable.Tag as string)
            {
                Put(reusable);
                continue;
            }
            if (reusable?.Parent == rows) rows.Children.Remove(reusable);
            var group = new StackPanel();
            var title = Columns(Star, Auto);
            Place(title, Label(name, 13, Ink, true));
            Place(title, Label("   " + Moment(N(item, "updated"), "MM/dd HH:mm"), 11, Dim), 1);
            group.Children.Add(title);
            var stats = Columns(Star, Auto);
            stats.Margin = new Thickness(0, 5, 0, 0);
            long total = N(item, "total");
            string cache = Ratio(N(item, "cached"), N(item, "input"));
            long context = N(item, "context");
            var window = N(item, "window");
            string ctx = context > 0 && window > 0 ? Ratio(context, window, 0) : context > 0 ? Short(context) : "—";
            string speed = Field(item, "tps") is { ValueKind: JsonValueKind.Number } rate && rate.TryGetDouble(out double tps) ?
                "≈" + tps.ToString("0.0", Numbers) : "—";
            Place(stats, Label(Short(total) + " Token", 12, Accent, true));
            Place(stats, Label($"缓存 {cache}    上下文 {ctx}    {speed} tok/s", 11.5, Dim), 1);
            group.Children.Add(stats);
            var button = ActionButton("", () => ThreadSelected?.Invoke(id));
            button.Content = group;
            button.Padding = new Thickness(11, 9, 11, 9);
            button.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            button.Margin = new Thickness(0, 0, 0, 6);
            button.BorderBrush = Stroke;
            button.BorderThickness = new Thickness(1);
            AutomationProperties.SetName(button, "锁定 " + name);
            string used = context > 0 ? Count(context) + (window > 0 ? " / " + Count(window) : "") : "—";
            Tip(button, $"{name}\n{model}  ·  {Count(total)} Token\n缓存命中率 {cache}   上下文估算 {used}\n最近一轮输出速度 {speed} tok/s，含工具和等待时间。\n点击后锁定此对话的指标。");
            button.Tag = signature;
            threadButtons[id] = button;
            Put(button);
        }
        if (count == 0) Put(Empty(q.Length > 0 ? "没有匹配的对话" : "还没有本机对话记录"));
        if (position < rows.Children.Count) rows.Children.RemoveRange(position, rows.Children.Count - position);
        foreach (var id in threadButtons.Keys.Where(id => !visible.Contains(id)).ToArray()) threadButtons.Remove(id);
    }

    static void Mark(Button[] group, int index)
    {
        for (int i = 0; i < group.Length; ++i) Mark(group[i], i == index);
    }
    static void Mark(Button button, bool active)
    {
        button.Background = active ? Selected : SegmentBase;
        button.Foreground = active ? Ink : Dim;
        button.FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal;
        AutomationProperties.SetItemStatus(button, active ? "已选择" : "");
    }
    static FrameworkElement Segments(string[] captions, Button[] buttons, Action<int> click)
    {
        var stack = new StackPanel { Orientation = Orientation.Horizontal };
        for (int i = 0; i < captions.Length; i++)
        {
            int index = i;
            var button = ActionButton(captions[i], () => click(index));
            button.MinWidth = 47;
            button.Padding = new Thickness(10, 3, 10, 4);
            button.Height = 27;
            stack.Children.Add(buttons[i] = button);
        }
        return Frame(stack, SegmentBase, 10, Brushes.Transparent, new Thickness(2));
    }
    static ControlTemplate MakeButtonTemplate()
    {
        var template = new ControlTemplate(typeof(Button));
        var box = new FrameworkElementFactory(typeof(Border), "box");
        box.SetValue(Border.CornerRadiusProperty, new CornerRadius(7));
        box.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(BackgroundProperty));
        box.SetValue(Border.PaddingProperty, new TemplateBindingExtension(PaddingProperty));
        box.SetValue(Border.BorderBrushProperty, new TemplateBindingExtension(BorderBrushProperty));
        box.SetValue(Border.BorderThicknessProperty, new TemplateBindingExtension(BorderThicknessProperty));
        var presenter = new FrameworkElementFactory(typeof(ContentPresenter));
        presenter.SetValue(ContentPresenter.HorizontalAlignmentProperty, new TemplateBindingExtension(HorizontalContentAlignmentProperty));
        presenter.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
        box.AppendChild(presenter);
        template.VisualTree = box;
        void State(DependencyProperty property, Brush background)
        {
            var trigger = new Trigger { Property = property, Value = true };
            trigger.Setters.Add(new Setter(Border.BackgroundProperty, background, "box"));
            template.Triggers.Add(trigger);
        }
        State(IsMouseOverProperty, Hover);
        State(IsKeyboardFocusedProperty, TrackColor);
        State(ButtonBase.IsPressedProperty, Selected);
        return template;
    }
    static Button ActionButton(string text, Action onClick)
    {
        var b = new Button {
            Template = Flat, Content = text, Cursor = Cursors.Hand, HorizontalContentAlignment = HorizontalAlignment.Center,
            FontSize = 12.5, Foreground = Ink, Background = Surface, Padding = new Thickness(11, 6, 11, 6), BorderThickness = new Thickness(0)
        };
        b.Click += (_, _) => onClick();
        return b;
    }
    static Border Frame(UIElement child, Brush fill, double radius, Brush edge, Thickness padding) =>
        new() {
            Child = child, Background = fill, CornerRadius = new CornerRadius(radius), BorderBrush = edge,
            BorderThickness = new Thickness(edge == Brushes.Transparent ? 0 : 1), Padding = padding
        };
    static TextBlock Label(string text, double size, Brush color, bool emphasized = false) =>
        new() {
            Text = text, FontSize = size, Foreground = color, VerticalAlignment = VerticalAlignment.Center,
            TextTrimming = TextTrimming.CharacterEllipsis, FontWeight = emphasized ? FontWeights.SemiBold : FontWeights.Normal
        };
    static FrameworkElement Empty(string message)
    {
        var label = Label(message, 13, Dim);
        label.Margin = new Thickness(0, 30, 0, 0);
        label.HorizontalAlignment = HorizontalAlignment.Center;
        label.VerticalAlignment = VerticalAlignment.Top;
        return label;
    }
    static Grid Columns(params GridLength[] sizes)
    {
        var g = new Grid();
        foreach (var size in sizes) g.ColumnDefinitions.Add(new ColumnDefinition { Width = size });
        return g;
    }
    static void Place(Grid g, UIElement child, int column = 0, int row = 0)
    {
        Grid.SetColumn(child, column);
        Grid.SetRow(child, row);
        g.Children.Add(child);
    }
    static ToolTip Tip(FrameworkElement target, string message)
    {
        var text = new TextBlock {
            Text = message, FontSize = 12, FontFamily = Body, Foreground = Ink, TextWrapping = TextWrapping.Wrap, MaxWidth = 336
        };
        var tooltip = new ToolTip {
            Content = text, Background = SegmentBase, BorderBrush = Stroke, Foreground = Ink, Padding = new Thickness(10, 7, 10, 7)
        };
        target.ToolTip = tooltip;
        ToolTipService.SetInitialShowDelay(target, 250);
        ToolTipService.SetShowDuration(target, 15000);
        return tooltip;
    }
    static JsonElement Field(JsonElement v, string key) =>
        v.ValueKind == JsonValueKind.Object && v.TryGetProperty(key, out var f) ? f : default;
    static IEnumerable<JsonElement> Items(JsonElement v, string key) =>
        Field(v, key) is { ValueKind: JsonValueKind.Array } items ? items.EnumerateArray() : Array.Empty<JsonElement>();
    static long N(JsonElement v, string key) =>
        Field(v, key) is { ValueKind: JsonValueKind.Number } n && n.TryGetInt64(out long val) ? val : 0;
    static string S(JsonElement v, string key) =>
        Field(v, key) is { ValueKind: JsonValueKind.String } s ? s.GetString() ?? "" : "";
    static string Moment(long unix, string format) => unix is > 0 and <= 253402300799
        ? DateTimeOffset.FromUnixTimeSeconds(unix).ToLocalTime().ToString(format, Numbers) : "";
    static string Count(long number) => number.ToString("N0", Numbers);
    static string Ratio(long part, long whole, int digits = 1) => whole <= 0 ? "—" :
        ((double)part * 100 / whole).ToString("F" + digits, Numbers) + "%";
    static string Short(long value)
    {
        if (value < 1000) return Count(value);
        double scale = value;
        int unit = 0;
        while (scale >= 999.95 && unit < 4) { scale /= 1000; ++unit; }
        return scale.ToString("0.#", Numbers) + " KMBT"[unit];
    }

    // One drawing surface instead of a control per day, including for the 26-week view.
    sealed class UsageChart : FrameworkElement
    {
        readonly Dictionary<DateTime, JsonElement> days = new();
        readonly Dictionary<long, Brush> intensity = new();
        readonly int range;
        readonly DateTime today = DateTime.Today;
        readonly DateTime firstWeek;
        readonly List<(Rect area, DateTime date)> targets = new();
        readonly ToolTip tip;
        DateTime hovered;
        static readonly Typeface Typeface = new(Body, FontStyles.Normal, FontWeights.Normal, FontStretches.Normal);

        public UsageChart(IEnumerable<JsonElement> daily, int period)
        {
            range = period;
            foreach (var row in daily)
            {
                if (DateTime.TryParseExact(S(row, "date"), "yyyy-MM-dd", Numbers, DateTimeStyles.None, out var date))
                    days[date] = row;
            }
            firstWeek = today.AddDays(-7 * 25 - ((int)today.DayOfWeek + 6) % 7);
            if (range == 0)
            {
                // Calculate quartiles once, independent of pointer movement.
                var values = days.Keys.Where(d => d >= firstWeek && d <= today)
                    .Select(Total).Where(n => n > 0).Order().ToArray();
                for (int i = 0; i < values.Length; i++)
                    intensity[values[i]] = Palette[((i + 1) * 4 + values.Length - 1) / values.Length];
            }
            ClipToBounds = true;
            tip = Tip(this, "");
            tip.Placement = PlacementMode.Mouse;
            ToolTipService.SetInitialShowDelay(this, 95);
            AutomationProperties.SetName(this, period == 0 ? "近 26 周的用量热力图" : "每日用量柱状图");
            MouseLeave += (_, _) => Highlight(default);
            MouseMove += (_, e) => {
                var point = e.GetPosition(this);
                foreach (var target in targets)
                    if (target.area.Contains(point)) { Highlight(target.date); return; }
                Highlight(default);
            };
            ToolTipOpening += (_, e) => { if (hovered == default) e.Handled = true; };
        }
        long Total(DateTime date) => N(days.GetValueOrDefault(date), "total");
        void Highlight(DateTime day)
        {
            if (day == hovered) return;
            hovered = day;
            if (day == default) tip.IsOpen = false;
            else
            {
                var item = days.GetValueOrDefault(day);
                var when = day.ToString("yyyy 年 M 月 d 日  ddd", CultureInfo.GetCultureInfo("zh-CN"));
                ((TextBlock)tip.Content).Text = item.ValueKind == JsonValueKind.Object ?
                    $"{when}\n{Count(Total(day))} Token  ·  {Count(N(item, "sessions"))} 个主对话\n缓存命中率 {Ratio(N(item, "cached"), N(item, "input"))}" :
                    when + "\n这一天没有本机记录";
            }
            InvalidateVisual();
        }
        protected override void OnRender(DrawingContext dc)
        {
            double w = ActualWidth, h = ActualHeight;
            targets.Clear();
            if (w < 60 || h < 20) return;
            dc.DrawRectangle(Brushes.Transparent, null, new Rect(0, 0, w, h));
            if (range == 0) Heat(dc, w, h);
            else Bars(dc, w, h);
        }
        void Heat(DrawingContext dc, double w, double h)
        {
            const int weeks = 26;
            var start = firstWeek;
            double xStep = w / weeks, yStep = h / 7;
            double gx = Math.Max(1, Math.Min(4, xStep * 0.15)), gy = Math.Max(1, Math.Min(4, yStep * 0.16));
            var pen = new Pen(Ink, 1);
            for (int i = 0; i < weeks * 7; ++i)
            {
                var date = start.AddDays(i);
                if (date > today) break;
                var a = new Rect((i / 7) * xStep, (i % 7) * yStep, xStep, yStep);
                targets.Add((a, date));
                var fill = intensity.GetValueOrDefault(Total(date), Palette[0]);
                a.Inflate(-gx / 2, -gy / 2);
                dc.DrawRoundedRectangle(fill, date == hovered ? pen : null, a, 2.2, 2.2);
            }
        }
        void Bars(DrawingContext dc, double w, double h)
        {
            int count = range == 1 ? 30 : 7;
            var start = today.AddDays(1 - count);
            double dx = w / count, top = h - 19;
            long max = Enumerable.Range(0, count).Max(i => Total(start.AddDays(i)));
            var ppd = VisualTreeHelper.GetDpi(this).PixelsPerDip;
            for (int i = 0; i < count; ++i)
            {
                DateTime day = start.AddDays(i);
                targets.Add((new Rect(i * dx, 0, dx, h), day));
                double center = (i + .5) * dx;
                double width = Math.Min(46, dx * (count == 7 ? .66 : .76));
                var value = Total(day);
                double height = value == 0 ? 2 : Math.Max(3, top * value / Math.Max(1, max));
                var area = new Rect(center - width / 2, top - height, width, height);
                var brush = day == hovered ? Ink : value == 0 ? TrackColor : day == today ? Accent : Palette[3];
                dc.DrawRoundedRectangle(brush, null, area, 2.5, 2.5);
                if (count == 30 && i % 6 != 0 && day != today) continue;
                var text = new FormattedText(day == today ? "今天" : day.ToString("M/d", Numbers), Numbers, FlowDirection.LeftToRight,
                    Typeface, 11, day == today ? Accent : Dim, ppd);
                dc.DrawText(text, new Point(Math.Clamp(center - text.Width / 2, 0, w - text.Width), h - text.Height));
            }
        }
    }
}
