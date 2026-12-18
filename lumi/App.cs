using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;
using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;
using Forms=System.Windows.Forms;
using static CodexLumi.Ui;
namespace CodexLumi;
internal sealed class Lumi:Application{
    const string Signal=@"Local\CodexLumi.";
    static readonly string home=AppContext.BaseDirectory;
    static readonly string data=Path.GetFullPath(Path.Combine(home,"..","data"));
    static string FileAt(string f)=>Path.Combine(data,f);
    static void Flag(string name,bool on){
        try{if(on){if(!File.Exists(FileAt(name)))File.WriteAllText(FileAt(name),"");}else File.Delete(FileAt(name));}catch{}
    }
    static JsonElement Json(string file){
        try{using var j=JsonDocument.Parse(File.ReadAllBytes(file));return j.RootElement.Clone();}catch{return default;}
    }
    readonly List<EventWaitHandle> events=new();
    readonly List<RegisteredWaitHandle> subs=new();
    readonly Dictionary<string,string> drafts=new();
    readonly DispatcherTimer loop=new(){Interval=TimeSpan.FromMilliseconds(280)};
    readonly Stopwatch clock=Stopwatch.StartNew();
    readonly Forms.NotifyIcon tray=new();
    GlassWindow? glass; Process? reader; Board? board;Writer? writer;Strip? strip;Home? mini;
    bool? routeOff;
    bool compact,disabled,suspended,busy,autoBoard,homeDismissed,shuttingDown,noHome,wasSleeping;
    string locked="",identity="",lastHome="",status="";
    long lastRead,check,nextProbe,lastApp=0,retry=0;double draftWidth=675,draftHeight=320;
    IntPtr host;Rect prev;Target? current;
    JsonElement usage,route;
    [STAThread]public static int Main(string[] args){
#if DEBUG
        if(args.Length>1&&args[0]=="--glass-test")return GlassWindow.Test(args[1]);
        if(args.Length>0&&args[0]=="--render")return Tests.Run(args);
#endif
        string arg=args.FirstOrDefault()??"--show";
        using var mutex=new Mutex(true,Signal+"Instance.v1",out bool first);
        if(!first||arg=="--quit"){
            var action=arg switch{"--quit"=>"Quit","--editor"=>"Editor","--show"=>"Show","--dashboard"=>"Dashboard",_=>""};
            if(action!=""){
                for(int i=0;i<12;i++){
                    if(EventWaitHandle.TryOpenExisting(Signal+action+".v1",out var ev)){ev.Set();ev.Dispose();break;}
                    if(first)break;Thread.Sleep(70);
                }
            }
            return 0;
        }
        Directory.CreateDirectory(data);
        if(arg!="--background")Flag("manual",false);
        var app=new Lumi{ShutdownMode=ShutdownMode.OnExplicitShutdown};
        app.Startup+=(_,_)=>app.Start(arg);
        app.Exit+=(_,_)=>app.Cleanup();
        app.DispatcherUnhandledException+=(_,e)=>{app.Report("UI "+e.Exception.GetType().Name+" "+e.Exception.TargetSite?.Name);};
        try{return app.Run();}finally{mutex.ReleaseMutex();}
    }
    void Report(string msg){try{File.WriteAllText(FileAt("health.txt"),DateTime.Now.ToString("s")+" "+msg);}catch{}}
    void Bind(string name,Action a){
        var ev=new EventWaitHandle(false,EventResetMode.AutoReset,Signal+name+".v1");
        events.Add(ev);subs.Add(ThreadPool.RegisterWaitForSingleObject(ev,(_,_)=>Dispatcher.InvokeAsync(a),null,-1,false));
    }
    void Start(string arg){
        Bind("Show",Open);Bind("Editor",Compose);Bind("Dashboard",Dashboard);Bind("Quit",()=>{
            if((glass==null||glass.CanUpgrade)&&drafts.Count==0&&(writer==null||writer.Draft.Length==0))Shutdown();
            else Report("存在任务或未保存的草稿，暂缓退出。");
        });
        var pref=Json(FileAt("ui.json"));compact=pref.Yes("compact");disabled=pref.Yes("disabled");noHome=pref.Yes("noHome");
        if(pref.N("width")>0){draftWidth=Math.Clamp(pref.N("width"),440,1440);draftHeight=Math.Clamp(pref.N("height"),204,1150);}
        tray.Icon=System.Drawing.Icon.ExtractAssociatedIcon(Environment.ProcessPath!);tray.Text="Lumi 流光  ·  双击打开深海蓝工作台";
        tray.DoubleClick+=(_,_)=>Dispatcher.InvokeAsync(Open);
        var menu=new Forms.ContextMenuStrip();
        void Item(string title,Action act){menu.Items.Add(title,null,(_,_)=>Dispatcher.InvokeAsync(act));}
        void Toggle(string title,bool start,Action<bool> change){
            var item=new Forms.ToolStripMenuItem(title){Checked=start,CheckOnClick=true};
            item.Click+=(_,_)=>Dispatcher.InvokeAsync(()=>{change(item.Checked);Save();});menu.Items.Add(item);
        }
        Item("打开深海蓝工作台",Open);Item("用量分析",Dashboard);Item("打开写作面板",Compose);
        Item("取消对话锁定",()=>{locked="";nextProbe=0;});
        menu.Items.Add(new Forms.ToolStripSeparator());
        Toggle("在 Codex 输入框旁显示",!disabled,b=>{disabled=!b;nextProbe=0;if(!b)HideAll();});
        Toggle("主页自动展开看板",!noHome,b=>{noHome=!b;homeDismissed=false;if(!b)CloseAuto();});
        Toggle("暂停本地统计",false,b=>{suspended=b;Throttle();});
        Toggle("随插件启动",!File.Exists(FileAt("manual")),b=>Flag("manual",!b));
        Item("退出流光",()=>{if(glass!=null){glass.Close();if(glass!=null)return;}if(drafts.Count==0&&(writer==null||writer.Draft.Length==0)||MessageBox.Show("退出将清除本次运行中尚未回填的草稿。确定退出？","Lumi",MessageBoxButton.OKCancel,MessageBoxImage.Question)==MessageBoxResult.OK)Shutdown();});
        tray.ContextMenuStrip=menu;tray.Visible=true;
        strip=new Strip(Dashboard,Compose,()=>{compact=!compact;Save();nextProbe=0;},dy=>{draftHeight=Math.Clamp(220-dy,204,1000);Compose();},OpenCurrent);
        Flag("pause",false);Flag("sleep",false);Flag("route-off",false);
        Load();Reader();loop.Tick+=async (_,_)=>await Tick();loop.Start();
        if(arg=="--show")Open();else if(arg=="--editor")Compose();else if(arg=="--dashboard")Dashboard();
    }
    void Reader(){
        if(reader!=null&&!reader.HasExited)return;
        if(clock.ElapsedMilliseconds<retry)return;retry=clock.ElapsedMilliseconds+45000;
        try{
            var py=File.ReadAllText(Path.Combine(home,"python.txt")).Trim();
            var info=new ProcessStartInfo(py){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=home};
            foreach(var s in new[]{"-I","-B",Path.Combine(home,"host.py"),Environment.ProcessId.ToString(),data})info.ArgumentList.Add(s);
            reader=Process.Start(info);if(reader!=null)reader.PriorityClass=ProcessPriorityClass.BelowNormal;
        }catch(Exception e){Report("Reader "+e.GetType().Name);}
    }
    void Save(){
        try{File.WriteAllText(FileAt("ui.json"),JsonSerializer.Serialize(new{compact,disabled,noHome,width=draftWidth,height=draftHeight}));}catch{}
    }
    void Throttle(){
        bool sleep=writer!=null||wasSleeping;
        Flag("sleep",sleep);Flag("pause",sleep||suspended);
    }
    void Cleanup(){
        shuttingDown=true;loop.Stop();tray.Visible=false;tray.Dispose();
        foreach(var s in subs)s.Unregister(null);foreach(var e in events)e.Dispose();
        try{if(reader!=null&&!reader.HasExited){reader.Kill();reader.WaitForExit(1300);}reader?.Dispose();}catch{}
        Flag("pause",false);Flag("sleep",false);Flag("route-off",false);
    }
    void Open()=>OpenWork("resume");
    void Dashboard()=>OpenWork("dashboard");
    void OpenCurrent(){
        var id=current!=null&&current.Thread?Match(current).Str("id"):"";
        OpenWork(id==""?"home":"thread",id);
    }
    void OpenWork(string view,string id=""){
        if(shuttingDown)return;
        HideAll();
        if(glass!=null){glass.ShowPage(view,id);return;}
        try{
            glass=new GlassWindow(data,usage,view,id,k=>{locked=k;nextProbe=0;},Report,OpenBackup);
            glass.Closed+=(_,_)=>{glass=null;nextProbe=0;};
            glass.ShowPage(view,id);
        }catch(Exception ex){glass=null;Report("WebView2 "+ex.GetType().Name);OpenBackup();}
    }
    void OpenBackup(){
        if(shuttingDown)return;
        MessageBox.Show("深海蓝工作台未能启动，已切换到轻量看板。请检查 Microsoft Edge WebView2 运行时。","Lumi 流光");
        mini?.Hide();
        if(shuttingDown)return;
        if(board!=null){autoBoard=false;board.Topmost=false;board.ShowInTaskbar=true;board.ShowActivated=true;board.WindowState=WindowState.Normal;board.Activate();return;}
        ShowBoard(null);
    }
    void ShowBoard(Target? loc){
        if(board!=null)return;
        autoBoard=loc!=null;
        board=new Board(id=>{locked=id;board?.Close();nextProbe=0;},()=>{board?.Close();Compose();},()=>{locked="";board?.Close();nextProbe=0;});
        board.Closed+=(_,_)=>{if(current?.Thread==false)homeDismissed=true;board=null;autoBoard=false;};
        board.Activated+=(_,_)=>{if(autoBoard&&board!=null){autoBoard=false;board.Topmost=false;board.ShowInTaskbar=true;}};
        if(loc!=null){
            board.WindowStartupLocation=WindowStartupLocation.Manual;
            board.ShowInTaskbar=false;board.ShowActivated=false;board.Topmost=true;
            board.Width=460;board.Height=350;
        }
        board.Update(usage);board.Show();
        if(loc!=null)PlaceHome(loc);else board.Activate();
    }
    void PlaceHome(Target t){
        var b=Native.Bounds(t.Handle);var d=t.Dpi;var w=Math.Min(630,t.Box.Width/d+14);
        var height=(t.Box.Top-b.Top)/d-148;
        if(w>=330&&height>=128&&!homeDismissed&&board==null){
            mini??=new Home(Open,()=>{homeDismissed=true;mini?.Hide();});
            mini.Display(t,usage,w);
        }else mini?.Hide();
    }
    void CloseAuto(){mini?.Hide();if(autoBoard){board?.Close();homeDismissed=false;}}
    void HideAll(){strip?.Hide();CloseAuto();}
    void Compose(){
        if(writer!=null){writer.Activate();return;}
        var t=current;
        if(t!=null&&(!Native.IsApp(t.Handle)||t.Chat))t=null;
        var key=t!=null?identity:"standalone";HideAll();
        var area=SystemParameters.WorkArea;
        double w=Math.Min(draftWidth,Math.Max(440,area.Width-22)),h=Math.Min(draftHeight,Math.Max(204,area.Height-22));
        var edit=new Writer(t,drafts.GetValueOrDefault(key,""),w,h);
        writer=edit;Throttle();
        if(t!=null){
            var a=Forms.Screen.FromHandle(t.Handle).WorkingArea;
            var x=Math.Max(a.Left,Math.Min(a.Right-w*t.Dpi,t.Box.Left+t.Box.Width/2-w*t.Dpi/2));
            var y=Math.Max(a.Top,Math.Min(a.Bottom-h*t.Dpi,t.Box.Bottom+37*t.Dpi-h*t.Dpi));
            edit.WindowStartupLocation=WindowStartupLocation.Manual;edit.Left=x/t.Dpi;edit.Top=y/t.Dpi;
            edit.SourceInitialized+=(_,_)=>Native.Position(edit,x,y,w,h,t.Dpi);
        }
        edit.Closed+=(_,_)=>{
            if(edit.Submitted||edit.Draft.Length==0)drafts.Remove(key);else drafts[key]=edit.Draft;
            draftWidth=edit.ActualWidth;draftHeight=edit.ActualHeight;Save();writer=null;nextProbe=0;Throttle();
        };
        edit.Show();edit.Activate();
    }
    void Load(){
        long stamp=File.GetLastWriteTimeUtc(FileAt("usage.json")).Ticks;
        if(lastRead==stamp)return;
        var j=Json(FileAt("usage.json"));if(j.ValueKind!=JsonValueKind.Object||j.Prop("threads").ValueKind!=JsonValueKind.Array)return;
        lastRead=stamp;usage=j;board?.Update(j);glass?.Update(j);nextProbe=0;
    }
    JsonElement Match(Target t){
        var list=usage.Prop("threads");if(list.ValueKind!=JsonValueKind.Array)return default;
        var all=list.EnumerateArray();var id=locked!=""?locked:route.Str("id");
        if(id!=""){
            var match=all.FirstOrDefault(j=>j.Str("id")==id);
            if(match.ValueKind!=JsonValueKind.Undefined&&(locked!=""||t.Title==""||match.Str("name")==""||match.Str("name")==t.Title))return match;
            if(locked!="")return default;
        }
        if(t.Title!=""){
            var found=all.Where(j=>j.Str("name")==t.Title&&!j.Yes("sub")).Take(2).ToList();
            if(found.Count==1)return found[0];
        }
        return default;
    }
    void Display(Target t){
        var seven=usage.Prop("periods").Prop("7");var j=Match(t);
        bool home=!t.Thread;
        string mark=locked==""?"":"已锁定  ·  ";
        string label,tip;
        if(usage.ValueKind!=JsonValueKind.Object){label="正在建立本地索引…";tip="点击打开用量看板";}
        else if(home){
            label=$"近 7 天   {Compact(seven.N("total"))} Token     {seven.N("sessions")} 对话     缓存 {Ratio(seven.N("cached"),seven.N("input"))}";
            tip="打开概览、模型统计和对话列表";
        }
        else if(j.ValueKind!=JsonValueKind.Object){label="本地用量  ·  选择对话";tip="此对话暂无可确定的记录，点此手动选择。";}
        else{
            string speed=j.Prop("tps").ValueKind==JsonValueKind.Number?$"≈{j.N("tps"):0.0}":"—";
            string ratio=Ratio(j.N("cached"),j.N("input"));
            string ctx=j.N("context")>0?Ratio(j.N("context"),j.N("window")):"—";
            label=$"{mark}缓存 {ratio}    上下文 {ctx}    {speed} tok/s";
            tip=$"{j.Str("name")}  ·  {j.Str("model")}\n缓存输入 {j.N("cached"):N0} / {j.N("input"):N0}\n最近上下文估算 {j.N("context"):N0} / {j.N("window"):N0}\n本轮均速含工具与等待，点击查看明细";
        }
        if(suspended)label="暂停   "+label;
        status=(!home&&locked!=""?"locked":home?"home":j.ValueKind==JsonValueKind.Object?"matched":"unknown");
        strip?.Display(t,label,tip,compact,home);
        if(home&&!compact&&!noHome&&usage.Yes("complete"))PlaceHome(t);else CloseAuto();
    }
    async Task Tick(){
        if(busy||shuttingDown||writer!=null)return;
        long now=clock.ElapsedMilliseconds;
        IntPtr h=Native.GetForegroundWindow();
        var own=board!=null&&!autoBoard||glass?.IsActive==true||glass?.Busy==true;
        bool active=Native.IsApp(h);
        if(active||own)lastApp=now;
        bool skipRoute=!active||disabled;
        if(routeOff!=skipRoute){routeOff=skipRoute;Flag("route-off",skipRoute);}
        if(!active||disabled){HideAll();if(!active)nextProbe=0;}
        bool shouldSleep=!active&&!own&&now-lastApp>45000;
        if(shouldSleep!=wasSleeping){wasSleeping=shouldSleep;loop.Interval=TimeSpan.FromMilliseconds(shouldSleep?950:280);Throttle();}
        if(shouldSleep)return;
        if(now>=check){Reader();Load();check=now+1300;}
        if(!active||disabled)return;
        var rect=Native.Bounds(h);
        if(host!=h||prev!=rect){HideAll();host=h;prev=rect;nextProbe=now+250;return;}
        if(now<nextProbe)return;
        nextProbe=now+1400;busy=true;
        try{
            var r=Json(FileAt("route.json"));bool change=r.Str("id")!=route.Str("id")||r.Yes("other")!=route.Yes("other")||r.Yes("home")!=route.Yes("home");route=r;
            if(change)HideAll();
            var t=await Task.Run(()=>Native.Find(h,change));
            if(shuttingDown||writer!=null||disabled||Native.GetForegroundWindow()!=h||t==null||t.Chat||(r.Yes("other")&&t.Thread&&t.Title=="")){
                HideAll();current=null;if(t==null||t.Chat)nextProbe=now+3200;return;
            }
            current=t;
            identity=t.Thread?(r.Str("id")==""?t.Key+t.Title:r.Str("id")):"home/"+t.Handle;
            if(identity!=lastHome){homeDismissed=false;lastHome=identity;}
            string old=status;Display(t);
            if(status!=old)Report("dock="+status+" visible="+strip?.IsVisible+" dpi="+t.Dpi);
        }catch(Exception e){HideAll();Report("dock "+e.GetType().Name);}
        finally{busy=false;}
    }
}
