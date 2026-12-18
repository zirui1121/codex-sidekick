using System;
using System.Linq;
using System.Windows;
using System.Windows.Media;
using System.Windows.Controls;
using System.Windows.Input;
using System.Text.Json;
using static CodexLumi.Ui;
namespace CodexLumi;
internal sealed class Home:Window{
    readonly Grid cards=new();
    readonly TextBlock[] values=new TextBlock[3];
    readonly Border[] cells=new Border[35];
    double total=-1;
    public Home(Action detail,Action dismiss){
        WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.NoResize;ShowActivated=false;ShowInTaskbar=false;Topmost=true;
        AllowsTransparency=true;Background=Brushes.Transparent;UseLayoutRounding=true;
        SourceInitialized+=(_,_)=>Native.NoFocus(this);
        var layout=new DockPanel();var head=new DockPanel();
        Add(head,Btn("×",dismiss,Dim,null,14),Dock.Right);Add(head,Btn("打开深海蓝工作台 ↗",detail,Accent),Dock.Right);
        var label=Row();label.Children.Add(Mark(20));label.Children.Add(Text("Lumi    /    近 7 天",13,Ink,true));head.Children.Add(label);Add(layout,head,Dock.Top);
        var chart=new System.Windows.Controls.Primitives.UniformGrid{Columns=35,Rows=1,Height=12,Margin=new Thickness(0,9,0,0)};
        for(int i=0;i<cells.Length;i++){cells[i]=new Border{CornerRadius=new CornerRadius(2),Margin=new Thickness(1,0,1,0)};chart.Children.Add(cells[i]);}
        Add(layout,chart,Dock.Bottom);
        var names=new[]{"Token 总量","缓存命中率","对话数"};
        for(int i=0;i<3;i++){
            cards.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(i==0?1.3:1,GridUnitType.Star)});
            var card=new StackPanel{VerticalAlignment=VerticalAlignment.Center};
            card.Children.Add(Text(names[i],11,Dim));values[i]=Text("—",19,i==0?Accent:Ink,true);card.Children.Add(values[i]);
            var pad=new Border{Child=card,CornerRadius=new CornerRadius(11),BorderBrush=Color("#409EE0FF"),BorderThickness=new Thickness(.7),Background=Color("#690B294D"),Margin=new Thickness(2,0,2,0),Padding=new Thickness(10,4,3,5),Cursor=Cursors.Hand};
            Grid.SetColumn(pad,i);cards.Children.Add(pad);pad.MouseLeftButtonUp+=(_,_)=>detail();
        }
        layout.Children.Add(cards);
        Content=new Border{Background=Ocean,BorderBrush=Bevel,BorderThickness=new Thickness(1),CornerRadius=new CornerRadius(19),Padding=new Thickness(12,5,12,12),Child=layout};
        Width=500;Height=128;
    }
    public void SetData(JsonElement usage){
        var wk=usage.Prop("periods").Prop("7");
        if(total==wk.N("total"))return;total=wk.N("total");
        values[0].Text=Compact(total);values[1].Text=Ratio(wk.N("cached"),wk.N("input"));values[2].Text=wk.N("sessions").ToString("N0");
        if(usage.Prop("daily").ValueKind!=JsonValueKind.Array)return;
        var d=usage.Prop("daily").EnumerateArray().ToDictionary(j=>j.Str("date"),j=>j.N("total"));
        var days=Enumerable.Range(-34,35).Select(i=>DateTime.Today.AddDays(i).ToString("yyyy-MM-dd")).ToArray();
        var peak=days.Max(s=>d.TryGetValue(s,out var x)?x:0);
        for(int i=0;i<35;i++){
            double val=d.TryGetValue(days[i],out var used)?used:0;
            cells[i].Background=val==0?Raised:Accent;
            cells[i].Opacity=val==0?1:.25+.75*Math.Sqrt(val/Math.Max(1,peak));cells[i].ToolTip=$"{days[i]}    {val:N0} Token";
        }
    }
    public void Display(Target t,JsonElement usage,double width){
        SetData(usage);Width=width;
        if(!IsVisible)Show();
        Native.Position(this,t.Box.Left+(t.Box.Width-width*t.Dpi)/2,t.Box.Top-198*t.Dpi,width,128,t.Dpi,true);
    }
}
