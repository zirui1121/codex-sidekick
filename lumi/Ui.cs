using System;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using System.Windows.Shell;
using Rectangle = System.Windows.Shapes.Rectangle;
using System.Text.Json;
using System.IO;
using System.Threading.Tasks;
using System.Collections.Generic;
using static CodexLumi.Ui;
namespace CodexLumi;
internal static class Ui{
    public static SolidColorBrush Color(string s){var b=new SolidColorBrush((Color)ColorConverter.ConvertFromString(s));b.Freeze();return b;}
    public static readonly Brush Base=Color("#09172D"),Ink=Color("#EFF6FF"),Dim=Color("#A7BFD9"),Mint=Color("#72D6FF"),Accent=Color("#9FCBFF"),Line=Color("#345270"),Raised=Color("#182F4C");
    public static readonly Brush Glacier=new LinearGradientBrush(new GradientStopCollection{
        new GradientStop(System.Windows.Media.Color.FromArgb(248,22,54,90),0),
        new GradientStop(System.Windows.Media.Color.FromArgb(248,12,28,53),.56),
        new GradientStop(System.Windows.Media.Color.FromArgb(246,18,42,78),1)},42);
    public static readonly Brush Bevel=new LinearGradientBrush(new GradientStopCollection{
        new GradientStop(System.Windows.Media.Color.FromArgb(222,163,208,255),0),
        new GradientStop(System.Windows.Media.Color.FromArgb(115,111,162,220),.45),
        new GradientStop(System.Windows.Media.Color.FromArgb(92,72,110,181),.79),
        new GradientStop(System.Windows.Media.Color.FromArgb(166,168,218,255),1)},84);
    static BitmapImage? Art(string name,int width){
        try{
            using var stream=File.OpenRead(Path.Combine(AppContext.BaseDirectory,"ui",name));
            var b=new BitmapImage();b.BeginInit();b.CacheOption=BitmapCacheOption.OnLoad;b.DecodePixelWidth=width;
            b.StreamSource=stream;b.EndInit();b.Freeze();return b;
        }catch{return null;}
    }
    static readonly Lazy<BitmapImage?> mark=new(()=>Art("lumi.png",96));
    static readonly Lazy<Brush> plate=new(()=>{
        var art=Art("panel.jpg",1280);if(art==null)return Glacier;
        var drawing=new DrawingGroup();
        using(var ctx=drawing.Open()){
            var box=new Rect(0,0,1280,600);
            ctx.DrawRectangle(Glacier,null,box);
            ctx.PushOpacity(.67);ctx.DrawImage(art,box);ctx.Pop();
            ctx.DrawRectangle(new LinearGradientBrush(System.Windows.Media.Color.FromArgb(65,69,147,235),
                System.Windows.Media.Color.FromArgb(26,4,22,49),86),null,box);
        }
        var brush=new DrawingBrush(drawing){Stretch=Stretch.UniformToFill};brush.Freeze();return brush;
    });
    public static Brush Ocean=>plate.Value;
    public static Image Mark(double size){
        var icon=new Image{Source=mark.Value,Width=size,Height=size,VerticalAlignment=VerticalAlignment.Center,Margin=new Thickness(0,0,6,0)};
        RenderOptions.SetBitmapScalingMode(icon,BitmapScalingMode.HighQuality);return icon;
    }
    public static readonly FontFamily Face=new("Segoe UI Variable Text, Microsoft YaHei UI");
    public static TextBlock Text(string s,double size=13,Brush? color=null,bool bold=false)=>new(){Text=s,FontSize=size,Foreground=color??Ink,VerticalAlignment=VerticalAlignment.Center,FontFamily=Face,FontWeight=bold?FontWeights.SemiBold:FontWeights.Normal,TextTrimming=TextTrimming.CharacterEllipsis};
    public static Button Btn(string label,Action f,Brush? fg=null,Brush? bg=null,double size=12){
        var b=new Button{Content=Text(label,size,fg??Ink,true),Background=bg??Brushes.Transparent,Cursor=Cursors.Hand,Padding=new Thickness(10,5,10,5),BorderThickness=new Thickness(0),VerticalAlignment=VerticalAlignment.Center,FocusVisualStyle=null};
        var wrap=new FrameworkElementFactory(typeof(Border));wrap.SetValue(Border.CornerRadiusProperty,new CornerRadius(14));
        wrap.SetValue(Border.BackgroundProperty,new TemplateBindingExtension(Control.BackgroundProperty));
        wrap.SetValue(Border.PaddingProperty,new TemplateBindingExtension(Control.PaddingProperty));
        if(bg!=null){
            wrap.SetValue(Border.BorderThicknessProperty,new Thickness(.65));
            wrap.SetValue(Border.BorderBrushProperty,Color("#40D7EFFF"));
        }
        var cp=new FrameworkElementFactory(typeof(ContentPresenter));cp.SetValue(FrameworkElement.HorizontalAlignmentProperty,HorizontalAlignment.Center);wrap.AppendChild(cp);
        b.Template=new ControlTemplate(typeof(Button)){VisualTree=wrap};
        b.Click+=(_,_)=>f();b.MouseEnter+=(_,_)=>b.Background=bg==Accent?Color("#C4D7FF"):Color("#2A486B");
        b.MouseLeave+=(_,_)=>b.Background=bg??Brushes.Transparent;
        b.GotKeyboardFocus+=(_,_)=>b.Opacity=.72;b.LostKeyboardFocus+=(_,_)=>b.Opacity=1;
        return b;
    }
    public static StackPanel Row()=>new(){Orientation=Orientation.Horizontal,VerticalAlignment=VerticalAlignment.Center};
    public static void Add(DockPanel p,UIElement c,Dock d){DockPanel.SetDock(c,d);p.Children.Add(c);}
    public static void Frame(Window w,string title,double width,double height,UIElement body,bool resize=true){
        w.Title=title;w.WindowStyle=WindowStyle.None;w.ResizeMode=resize?ResizeMode.CanResize:ResizeMode.NoResize;w.Background=Base;
        w.UseLayoutRounding=true;w.SnapsToDevicePixels=true;w.FontFamily=Face;
        w.Width=width;w.Height=height;w.WindowStartupLocation=WindowStartupLocation.CenterScreen;
        if(resize)WindowChrome.SetWindowChrome(w,new WindowChrome{ResizeBorderThickness=new Thickness(6),CaptionHeight=0,GlassFrameThickness=new Thickness(0),UseAeroCaptionButtons=false,CornerRadius=new CornerRadius(12)});
        Native.Round(w);w.Content=new Border{BorderThickness=new Thickness(1),BorderBrush=Bevel,Background=Ocean,Child=body};
    }
    public static void MoveBar(Window w,UIElement el){el.MouseLeftButtonDown+=(_,e)=>{if(e.ButtonState==MouseButtonState.Pressed){try{w.DragMove();}catch{}}};}
    public static string Compact(double n)=>n>=1e9?$"{n/1e9:0.#}B":n>=1e6?$"{n/1e6:0.#}M":n>=1e3?$"{n/1e3:0.#}K":$"{n:0}";
    public static JsonElement Prop(this JsonElement j,string k)=>j.ValueKind==JsonValueKind.Object&&j.TryGetProperty(k,out var r)?r:default;
    public static string Str(this JsonElement j,string k)=>j.Prop(k).ValueKind==JsonValueKind.String?j.Prop(k).GetString()??"":"";
    public static double N(this JsonElement j,string k)=>j.Prop(k).ValueKind==JsonValueKind.Number?j.Prop(k).GetDouble():0;
    public static bool Yes(this JsonElement j,string k)=>j.Prop(k).ValueKind==JsonValueKind.True;
    public static string Ratio(double a,double b)=>b>0?$"{a/b:P1}".Replace(" ",""):"—";
}
internal sealed class Board:Window {
    readonly Dashboard dash=new();
    readonly TextBlock state=Text("正在读取本机记录",11,Dim);
    public Board(Action<string> select,Action compose,Action unlock){
        var body=new DockPanel();var bar=new DockPanel{Background=Brushes.Transparent,Margin=new Thickness(16,8,10,0),Height=32};
        var close=Btn("×",Close,Dim,null,16);var pen=Btn("写作",compose,Accent,Raised);
        Add(bar,close,Dock.Right);Add(bar,pen,Dock.Right);
        var auto=Btn("自动跟随",unlock,Dim);auto.ToolTip="取消手动锁定，跟随当前 Codex 对话";Add(bar,auto,Dock.Right);
        var left=Row();left.Children.Add(Mark(23));left.Children.Add(Text("Lumi",15,Accent,true));left.Children.Add(Text("   用量",13,Ink,true));state.Margin=new Thickness(12,1,0,0);left.Children.Add(state);
        bar.Children.Add(left);MoveBar(this,bar);
        Add(body,bar,Dock.Top);dash.Margin=new Thickness(5,2,5,6);body.Children.Add(dash);
        Frame(this,"Lumi  ·  本机用量",720,550,body);MinWidth=448;MinHeight=350;
        dash.ThreadSelected+=select;PreviewKeyDown+=(_,e)=>{if(e.Key==Key.Escape)Close();};
    }
    public void Update(JsonElement j){
        if(j.ValueKind!=JsonValueKind.Object)return;
        dash.UpdateData(j);
        state.Text=(!j.Yes("complete")?"索引中":j.N("issues")+j.N("recordErrors")>0?"部分记录缺失":DateTimeOffset.FromUnixTimeSeconds((long)j.N("updated")).LocalDateTime.ToString("HH:mm")+"  更新");
    }
}
internal sealed class Strip:Window{
    readonly TextBlock info=Text("",12,Ink,true);
    readonly Button main; readonly StackPanel row=Row();
    public Strip(Action open,Action edit,Action shrink,Action<double>? resize=null,Action? workspace=null){
        WindowStyle=WindowStyle.None;AllowsTransparency=true;ShowInTaskbar=false;ShowActivated=false;ResizeMode=ResizeMode.NoResize;Background=Brushes.Transparent;Topmost=true;
        Width=360;Height=31;UseLayoutRounding=true;
        if(workspace!=null){
            var launch=Btn("Lumi ↗",workspace,Mint,Color("#331A60C7"),12);
            var word=Row();word.Children.Add(Mark(17));word.Children.Add(Text("Lumi",12,Ink,true));launch.Content=word;
            launch.Padding=new Thickness(6,2,8,2);launch.ToolTip="在深海蓝工作台中打开";row.Children.Add(launch);
        }
        var dot=Btn("◈",shrink,Mint,null,14);dot.Padding=new Thickness(7,1,6,2);dot.ToolTip="折叠 / 展开指标";row.Children.Add(dot);
        main=Btn("",open);main.Padding=new Thickness(3,2,6,3);main.Content=info;row.Children.Add(main);
        if(resize!=null){
            var grip=new Thumb{Width=21,Height=24,Background=Brushes.Transparent,Cursor=Cursors.SizeNS,ToolTip="上下拖动，展开写作面板并调节高度"};
            var icon=new FrameworkElementFactory(typeof(TextBlock));icon.SetValue(TextBlock.TextProperty,"≡");icon.SetValue(TextBlock.ForegroundProperty,Dim);
            icon.SetValue(TextBlock.VerticalAlignmentProperty,VerticalAlignment.Center);icon.SetValue(TextBlock.HorizontalAlignmentProperty,HorizontalAlignment.Center);
            icon.SetValue(TextBlock.FontSizeProperty,15d);
            grip.Template=new ControlTemplate(typeof(Thumb)){VisualTree=icon};
            grip.DragCompleted+=(_,e)=>{if(!e.Canceled)resize(e.VerticalChange);};
            row.Children.Add(grip);
        }
        var pen=Btn("写作 ↗",edit,Accent,Raised);pen.Padding=new Thickness(9,3,9,4);pen.ToolTip="打开可拖动、可调大小的编辑器";row.Children.Add(pen);
        Content=new Border{Child=row,CornerRadius=new CornerRadius(12),Padding=new Thickness(2,1,4,1),Background=Ocean,BorderBrush=Bevel,BorderThickness=new Thickness(1)};
        SourceInitialized+=(_,_)=>Native.NoFocus(this);
    }
    public void Display(Target t,string label,string tip,bool compact,bool home){
        var sc=t.Dpi;main.Visibility=compact?Visibility.Collapsed:Visibility.Visible;info.Text=label;main.ToolTip=tip;info.MaxWidth=Math.Max(55,t.Box.Width/sc-206);
        row.Measure(new Size(double.PositiveInfinity,32));double w=Math.Ceiling(row.DesiredSize.Width)+10;
        Width=w;var bounds=Native.Bounds(t.Handle);double x=home?t.Box.Left+(t.Box.Width-w*sc)/2:t.Box.Right-w*sc;
        double y=t.Box.Top-(home?58:39)*sc;
        if(y<bounds.Top+25*sc||w*sc>t.Box.Width+20){Hide();return;}
        if(!IsVisible)Show();
        Native.Position(this,x,y,w,31,sc,true);
    }
}
internal sealed class Writer:Window{
    internal readonly TextBox box=new();
    readonly Canvas layer=new(){IsHitTestVisible=false,ClipToBounds=true};
    readonly Rectangle caret=new(){Width=2,RadiusX=1,RadiusY=1,Fill=Mint};
    readonly TextBlock count=Text("",11,Dim),hint=Text("",11,Dim),empty=Text("写下要交给 Codex 的任务…",16,Dim);
    readonly Target? original;readonly Button focus,send;
    bool composing,quiet,busy,drawQueued;
    int length;
    double lastX=double.NaN,lastY=double.NaN;
    public string Draft=>box.Text;
    public bool Submitted{get;private set;}
    public bool IsBusy=>busy;
    public Writer(Target? target,string initial,double width,double height){
        original=target;
        var body=new DockPanel{Margin=new Thickness(16,10,16,12)};
        var bar=new DockPanel{Height=34,Background=Brushes.Transparent};
        var close=Btn("×",Close,Dim,null,17);close.ToolTip="收起，草稿在本次运行中保留";
        Add(bar,close,Dock.Right);
        focus=Btn("专注",ToggleFocus,Mint);focus.ToolTip="写作期间最小化原窗口，收起编辑器时恢复";focus.IsEnabled=target!=null;
        focus.Visibility=target!=null?Visibility.Visible:Visibility.Collapsed;Add(bar,focus,Dock.Right);
        var l=Row();l.Children.Add(Mark(26));l.Children.Add(Text("Lumi",16,Accent,true));l.Children.Add(Text("   /   写作",13,Ink,true));
        l.Children.Add(Text("      拖动边框调整大小",11,Dim));bar.Children.Add(l);MoveBar(this,bar);Add(body,bar,Dock.Top);
        var foot=new DockPanel{Height=34};
        send=Btn("回填到原框",async ()=>await Submit(),Base,Accent,12);send.ToolTip="Ctrl + Enter · 仅回填至空白的原输入框，不发送";
        if(target==null){send.Visibility=Visibility.Collapsed;}
        Add(foot,send,Dock.Right);
        var copy=Btn("复制",()=>{try{if(Draft.Length>0){Clipboard.SetText(Draft);Status("已复制，未发送");}}catch{Status("剪贴板忙，请重试");}},Ink,Raised);copy.Margin=new Thickness(0,0,8,0);Add(foot,copy,Dock.Right);
        count.Margin=new Thickness(2,0,12,0);Add(foot,count,Dock.Left);foot.Children.Add(hint);Add(body,foot,Dock.Bottom);
        var core=new Grid{ClipToBounds=true};
        box.Background=Brushes.Transparent;box.Foreground=Ink;box.BorderThickness=new Thickness(0);box.AcceptsReturn=true;box.TextWrapping=TextWrapping.Wrap;
        box.VerticalScrollBarVisibility=ScrollBarVisibility.Auto;box.Padding=new Thickness(0,2,0,0);box.FontSize=16;box.FontFamily=Face;box.CaretBrush=Mint;
        box.SelectionBrush=Color("#4870AE");box.SelectionOpacity=.6;box.FocusVisualStyle=null;box.IsUndoEnabled=true;box.UndoLimit=128;
        TextBlock.SetLineHeight(box,27);TextBlock.SetLineStackingStrategy(box,LineStackingStrategy.BlockLineHeight);
        empty.VerticalAlignment=VerticalAlignment.Top;empty.Margin=new Thickness(3,5,0,0);empty.IsHitTestVisible=false;
        core.Children.Add(box);core.Children.Add(empty);core.Children.Add(layer);layer.Children.Add(caret);
        body.Children.Add(new Border{Child=core,Background=Color("#B6081C36"),BorderBrush=Color("#4CA9D9FF"),BorderThickness=new Thickness(1),CornerRadius=new CornerRadius(16),Padding=new Thickness(13,10,10,10),Margin=new Thickness(0,9,0,11)});
        Frame(this,"Lumi  ·  写作",width,height,body);MinWidth=440;MinHeight=204;
        box.TextChanged+=(_,e)=>{foreach(var change in e.Changes)length+=change.AddedLength-change.RemovedLength;count.Text=$"{length:N0} 字符";empty.Visibility=length==0&&!composing?Visibility.Visible:Visibility.Collapsed;QueueDraw();};
        box.SelectionChanged+=(_,_)=>QueueDraw();box.GotKeyboardFocus+=(_,_)=>QueueDraw();box.LostKeyboardFocus+=(_,_)=>{composing=false;QueueDraw();};
        box.AddHandler(ScrollViewer.ScrollChangedEvent,new ScrollChangedEventHandler((_,_)=>QueueDraw()));
        SizeChanged+=(_,_)=>QueueDraw();
        TextCompositionManager.AddPreviewTextInputStartHandler(box,(_,_)=>{composing=true;empty.Visibility=Visibility.Collapsed;QueueDraw();});
        TextCompositionManager.AddPreviewTextInputHandler(box,(_,_)=>{composing=false;QueueDraw();});
        PreviewKeyDown+=async (_,e)=>{
            if(e.Key==Key.Escape&&composing){composing=false;QueueDraw();}
            else if(e.Key==Key.Escape&&!busy){e.Handled=true;Close();}
            else if(e.Key==Key.Enter&&Keyboard.Modifiers==ModifierKeys.Control&&!composing){e.Handled=true;if(original!=null)await Submit();}
        };
        Loaded+=(_,_)=>{box.Focus();Keyboard.Focus(box);QueueDraw();};
        Closing+=(_,e)=>{if(busy){e.Cancel=true;return;}Restore();};
        box.Text=initial;box.CaretIndex=initial.Length;count.Text=$"{initial.Length:N0} 字符";
        Status(target==null?"独立草稿 · 复制后粘贴":"Ctrl + Enter 回填 · 不发送");
    }
    void ToggleFocus(){
        if(original==null)return;
        if(quiet){Restore();Activate();return;}
        if(!Native.IsIconic(original.Handle)){Native.ShowWindowAsync(original.Handle,6);quiet=true;focus.Content=Text("恢复窗口",12,Mint,true);}
    }
    void Restore(){
        if(quiet&&original!=null&&Native.IsIconic(original.Handle))Native.ShowWindowAsync(original.Handle,9);
        quiet=false;focus.Content=Text("专注",12,Mint,true);
    }
    void Status(string text){hint.Text=text;hint.ToolTip=text;}
    async Task Submit(){
        if(busy||original==null||string.IsNullOrWhiteSpace(Draft))return;
        busy=true;send.IsEnabled=false;box.IsReadOnly=true;Restore();
        string? msg;
        try{await Task.Delay(180);msg=await Native.Fill(original,Draft);}catch{msg="请手动复制，未自动发送";}
        busy=false;box.IsReadOnly=false;send.IsEnabled=true;
        if(msg==null){Submitted=true;Close();}else{Activate();Status(msg);box.Focus();}
    }
    void QueueDraw(){
        if(drawQueued)return;drawQueued=true;Dispatcher.BeginInvoke(DispatcherPriority.Loaded,new Action(()=>{drawQueued=false;Draw();}));
    }
    void Normal(){box.CaretBrush=Mint;caret.Visibility=Visibility.Hidden;caret.BeginAnimation(OpacityProperty,null);lastX=double.NaN;}
    void Draw(){
        if(!IsLoaded)return;
        empty.Visibility=length==0&&!composing?Visibility.Visible:Visibility.Collapsed;

        if(!box.IsKeyboardFocused||box.SelectionLength!=0||composing||!SystemParameters.ClientAreaAnimation){Normal();return;}
        PlaceCaret();
    }
#if DEBUG
    internal (double x,double y,double alpha,bool active) ProbeCaret(bool update){
        if(update)PlaceCaret();
        return (Canvas.GetLeft(caret),Canvas.GetTop(caret),caret.Opacity,caret.HasAnimatedProperties && caret.Visibility==Visibility.Visible);
    }
#endif
    void PlaceCaret(){
        Rect r;
        try{r=box.GetRectFromCharacterIndex(box.CaretIndex,false);}catch{Normal();return;}
        if(r.IsEmpty||r.Height<=0||r.Y>layer.ActualHeight||r.Bottom<0){Normal();return;}
        var x=Math.Max(0,r.X);var y=Math.Max(0,r.Y+(r.Height-Math.Min(22,r.Height))*.5);
        box.CaretBrush=Brushes.Transparent;caret.Visibility=Visibility.Visible;caret.Height=Math.Min(22,r.Height);
        bool ease=double.IsFinite(lastX)&&Math.Abs(x-lastX)<180&&Math.Abs(y-lastY)<30;
        void Animate(DependencyProperty p,double dest){
            var start=(double)caret.GetValue(p);caret.BeginAnimation(p,null);caret.SetValue(p,dest);
            if(ease&&double.IsFinite(start)&&Math.Abs(start-dest)>.4)
                caret.BeginAnimation(p,new DoubleAnimation(start,dest,TimeSpan.FromMilliseconds(85)){EasingFunction=new CubicEase{EasingMode=EasingMode.EaseOut},FillBehavior=FillBehavior.Stop});
        }
        Animate(Canvas.LeftProperty,x);Animate(Canvas.TopProperty,y);lastX=x;lastY=y;
        caret.BeginAnimation(OpacityProperty,null);caret.Opacity=1;
        caret.BeginAnimation(OpacityProperty,new DoubleAnimation(1,.20,TimeSpan.FromMilliseconds(660)){BeginTime=TimeSpan.FromMilliseconds(310),EasingFunction=new SineEase{EasingMode=EasingMode.EaseInOut},AutoReverse=true,RepeatBehavior=RepeatBehavior.Forever});
    }
}


