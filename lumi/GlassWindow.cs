using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Shell;
using System.Windows.Media.Imaging;
using System.Windows.Controls;
using System.Windows.Threading;
using System.Text;
using System.Text.Json;
using System.Text.Encodings.Web;
using System.Threading;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Microsoft.Win32;
using static CodexLumi.Ui;
namespace CodexLumi;

internal sealed partial class GlassWindow:Window {
    const string Origin="https://lumi.test/", Entry=Origin+"index.html";
    readonly WebView2 web=new();
    readonly string data,home=AppContext.BaseDirectory;
    readonly Action<string> pickThread,report;
    readonly Action fallback;
    readonly SemaphoreSlim writes=new(1,1);
    static readonly JsonSerializerOptions codec=new(){ Encoder=JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    readonly List<string> pasted=new();
    readonly Border frame;
    Process? backend;
    JsonElement usage;
    string view,thread;
    bool ready,closed,failed,nativeDrag,shutting,dirty,bootstrapped,lowMemory;
    readonly DispatcherTimer lowerMemory=new(){Interval=TimeSpan.FromSeconds(18)};
    public bool Busy{get;private set;}
    public bool CanUpgrade=>!Busy&&!dirty;
    public bool Active=>IsVisible&&WindowState!=WindowState.Minimized;
    public GlassWindow(string folder,JsonElement snapshot,string page,string id,Action<string> pick,Action<string> log,Action fail){
        data=folder;usage=snapshot;pickThread=pick;report=log;fallback=fail;view=page;thread=id;
        var area=SystemParameters.WorkArea;
        Title="Lumi 流光  ·  Codex";WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.CanResize;
        WindowStartupLocation=WindowStartupLocation.CenterScreen;
        Background=Color("#091932");
        Width=Math.Min(1376,area.Width*.94);Height=Math.Min(884,area.Height*.934);
        MinWidth=Math.Min(area.Width-8,610);MinHeight=Math.Min(area.Height-8,530);
        UseLayoutRounding=SnapsToDevicePixels=true;
        WindowChrome.SetWindowChrome(this,new WindowChrome{ResizeBorderThickness=new Thickness(5),CaptionHeight=0,
            GlassFrameThickness=new Thickness(0),CornerRadius=new CornerRadius(9),UseAeroCaptionButtons=false});
        web.DefaultBackgroundColor=System.Drawing.Color.FromArgb(255,8,20,43);
        frame=new Border{Child=web,Padding=new Thickness(4),Background=Background};Content=frame;
        lowerMemory.Tick+=(_,_)=>{lowerMemory.Stop();if(!IsActive&&!Busy)MemoryTarget(true);};
        Activated+=(_,_)=>RefreshMemory();
        Deactivated+=(_,_)=>RefreshMemory();
        StateChanged+=(_,_)=>{
            RefreshMemory();
            frame.Padding=WindowState==WindowState.Maximized?new Thickness(0):new Thickness(4);
            Publish("maximized",new{yes=WindowState==WindowState.Maximized});
            Publish("visibility",new{active=Active});
        };
        Native.Round(this);
        Loaded+=async(_,_)=>await Initialize();
        Closing+=BeforeClose;
        Closed+=(_,_)=>{closed=true;lowerMemory.Stop();ShutdownWorker();web.Dispose();};
    }
    void MemoryTarget(bool low){
        if(closed||!ready||lowMemory==low||web.CoreWebView2==null)return;
        try{
            web.CoreWebView2.MemoryUsageTargetLevel=low?CoreWebView2MemoryUsageTargetLevel.Low:CoreWebView2MemoryUsageTargetLevel.Normal;
            lowMemory=low;
            if(!low&&usage.ValueKind==JsonValueKind.Object)Publish("usage",usage);
        }catch(Exception e)when(e is NotImplementedException or InvalidOperationException or COMException){ }
    }
    void RefreshMemory(){
        lowerMemory.Stop();
        if(!ready||closed)return;
        if(Busy||(IsActive&&WindowState!=WindowState.Minimized))MemoryTarget(false);
        else if(WindowState==WindowState.Minimized)MemoryTarget(true);
        else if(!lowMemory)lowerMemory.Start();
    }
    public void ShowPage(string page,string id=""){
        if(closed)return;
        if(WindowState==WindowState.Minimized)WindowState=WindowState.Normal;
        Show();Activate();
        if(page!="resume"&&!Busy){
            view=page;thread=id;
            if(ready)Publish("open",new{view,id});
        }
        if(ready)web.Focus();
    }
    public void Update(JsonElement value){usage=value;if(!lowMemory)Publish("usage",value);}
    void BeforeClose(object? _, CancelEventArgs e){
        if(shutting)return;
        if(Busy){
            e.Cancel=true;
            if(MessageBox.Show(this,"任务仍在运行。最小化窗口可让它继续。要结束任务，请先点输入框旁的停止按钮。","Lumi 流光",MessageBoxButton.OKCancel,MessageBoxImage.Information)==MessageBoxResult.OK)
                WindowState=WindowState.Minimized;
            return;
        }
        if(dirty&&MessageBox.Show(this,"还有未发送的草稿。关闭工作台会丢弃这些内容，确定关闭？","Lumi 流光",MessageBoxButton.OKCancel,MessageBoxImage.Question,MessageBoxResult.Cancel)!=MessageBoxResult.OK)e.Cancel=true;
        if(!e.Cancel)shutting=true;
    }
    static bool Local(string address)=>address.StartsWith(Origin,StringComparison.Ordinal)&&Uri.TryCreate(address,UriKind.Absolute,out var u)&&u.Host=="lumi.test"&&u.IsDefaultPort;
    async Task Initialize(){
        try{
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"webview"));
            if(closed)return;
            await web.EnsureCoreWebView2Async(env);
            if(closed)return;
            var core=web.CoreWebView2;
            var cfg=core.Settings;
            cfg.IsStatusBarEnabled=false;cfg.AreDevToolsEnabled=false;cfg.IsZoomControlEnabled=false;
            cfg.AreDefaultScriptDialogsEnabled=false;cfg.AreHostObjectsAllowed=false;
            cfg.AreBrowserAcceleratorKeysEnabled=false;cfg.AreDefaultContextMenusEnabled=false;
            cfg.IsPasswordAutosaveEnabled=false;cfg.IsGeneralAutofillEnabled=false;
            try{cfg.IsNonClientRegionSupportEnabled=true;nativeDrag=true;}catch(NotImplementedException){}
            web.AllowExternalDrop=false;
            core.SetVirtualHostNameToFolderMapping("lumi.test",Path.Combine(home,"ui"),CoreWebView2HostResourceAccessKind.Deny);
            core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            core.WebResourceRequested+=(_,e)=>{
                string url=e.Request.Uri;
                if(!Local(url)&&!url.StartsWith("data:",StringComparison.Ordinal)&&!url.StartsWith("blob:"+Origin,StringComparison.Ordinal))
                    e.Response=env.CreateWebResourceResponse(null,403,"Denied","");
            };
            core.NewWindowRequested+=(_,e)=>e.Handled=true;
            core.NavigationStarting+=(_,e)=>e.Cancel=e.Uri!=Entry||bootstrapped;
            core.DownloadStarting+=(_,e)=>e.Cancel=true;
            core.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
            core.WebMessageReceived+=Handle;
            core.NavigationCompleted+=(_,e)=>{if(!e.IsSuccess&&!bootstrapped)Fail("navigate "+e.WebErrorStatus);};
            core.ProcessFailed+=(_,e)=>{
                if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited||e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited)
                    Fail("web "+e.ProcessFailedKind);
            };
            core.Navigate(Entry);
            await Task.Delay(18000);
            if(!closed&&!ready)Fail("boot timeout");
        }catch(Exception ex){if(!closed)Fail("init "+ex.GetType().Name+" "+ex.HResult);}
    }
    void Fail(string message){
        if(closed||failed)return;
        failed=true;report("工作台 "+message);
        Dispatcher.InvokeAsync(()=>{
            if(closed)return;
            if(Busy)MessageBox.Show(this,"显示进程意外停止。请在原生窗口检查任务状态。","Lumi 流光");
            shutting=true;Close();fallback();
        });
    }
    void Post(string json){
        if(closed||web.CoreWebView2==null)return;
        try{web.CoreWebView2.PostWebMessageAsJson(json);}catch(InvalidOperationException){}
    }
    void Publish(string name,object value){
        if(ready&&!closed)Post(JsonSerializer.Serialize(new{@event=name,data=value},codec));
    }
    void Reply(int rid,object? value=null,string? error=null){
        if(rid>0)Post(JsonSerializer.Serialize(new{rid,data=value,error},codec));
    }
    static readonly HashSet<string> choices=new(){
        "refraction","brightness","font","simple","still","enter","fold","homePeriod","model","effort","readOnly","width","height","pins"
    };
    static Dictionary<string,object> Options(JsonElement j){
        var result=new Dictionary<string,object>();
        if(j.ValueKind!=JsonValueKind.Object)return result;
        foreach(var x in j.EnumerateObject()){
            if(!choices.Contains(x.Name))continue;
            var v=x.Value;
            switch(x.Name){
                case "pins":
                    if(v.ValueKind==JsonValueKind.Array)result[x.Name]=v.EnumerateArray().Where(i=>i.ValueKind==JsonValueKind.String&&Guid.TryParse(i.GetString(),out _)).Take(180).Select(i=>i.GetString()!).ToArray();
                    break;
                case "simple":case "still":case "enter":case "fold":case "readOnly":
                    if(v.ValueKind is JsonValueKind.True or JsonValueKind.False)result[x.Name]=v.GetBoolean();
                    break;
                case "model":case "effort":case "homePeriod":
                    if(v.ValueKind==JsonValueKind.String&&v.GetString()!.Length<150)result[x.Name]=v.GetString()!;
                    break;
                default:
                    if(v.ValueKind==JsonValueKind.Number&&v.TryGetDouble(out var d)&&double.IsFinite(d)&&d>=0&&d<=10000)result[x.Name]=d;
                    break;
            }
        }
        return result;
    }
    string PrefFile=>Path.Combine(data,"glass-options.json");
    object LoadOptions(){
        try{using var j=JsonDocument.Parse(File.ReadAllBytes(PrefFile));return Options(j.RootElement);}catch{return new{};}
    }
    void SaveOptions(JsonElement p){
        var tmp=PrefFile+".part";
        File.WriteAllText(tmp,JsonSerializer.Serialize(Options(p),codec));File.Move(tmp,PrefFile,true);
    }
    async void Handle(object? sender,CoreWebView2WebMessageReceivedEventArgs e){
        int rid=0;
        if(closed||e.Source!=Entry)return;
        try{
            var json=e.WebMessageAsJson;
            if(json.Length>3000000)return;
            using var doc=JsonDocument.Parse(json);
            var root=doc.RootElement;rid=(int)root.N("rid");
            var payload=root.Prop("payload");var action=root.Str("action");
            switch(action){
                case "bootstrap":
                    if(bootstrapped)return;
                    bootstrapped=true;
                    object? snapshot=usage.ValueKind==JsonValueKind.Object?usage:null;
                    Reply(rid,new{usage=snapshot,options=LoadOptions(),view,id=thread,native=new{drag=nativeDrag}});
                    return;
                case "ready":
                    ready=true;RefreshMemory();Publish("visibility",new{active=Active});Publish("maximized",new{yes=WindowState==WindowState.Maximized});
                    if(IsActive)web.Focus();
#if DEBUG
                    if(testFolder!=null)RunChecks();
#endif
                    return;
                case "options":SaveOptions(payload);return;
                case "draftState":dirty=payload.Yes("changed");return;
                case "busy":Busy=payload.Yes("value");RefreshMemory();return;
                case "window":WindowAction(payload.Str("cmd"));return;
                case "lock":if(Guid.TryParse(payload.Str("id"),out _))pickThread(payload.Str("id"));return;
                case "original":Original();Reply(rid,new{});return;
                case "copy":Clipboard.SetText(payload.Str("text"));Reply(rid,new{});return;
                case "link":
                    var link=payload.Str("url");
                    if(!Uri.TryCreate(link,UriKind.Absolute,out var uri)||uri.Scheme is not ("http" or "https")||uri.UserInfo!=""||link.Length>4096){Reply(rid,null,"此链接无法安全打开。");return;}
                    if(MessageBox.Show(this,"在默认浏览器中打开 "+uri.IdnHost+" 的链接？\n\n"+uri.AbsoluteUri[..Math.Min(350,uri.AbsoluteUri.Length)],"Lumi 流光",MessageBoxButton.OKCancel,MessageBoxImage.Question)==MessageBoxResult.OK)
                        Process.Start(new ProcessStartInfo(uri.AbsoluteUri){UseShellExecute=true});
                    Reply(rid,new{});return;
                case "chooseFolder":
                    var picker=new OpenFolderDialog{Title="选择 Codex 工作区"};
                    if(picker.ShowDialog(this)!=true){Reply(rid,new{path=""});return;}
                    await Forward(rid,"folderFromPicker",new{path=picker.FolderName});return;
                case "attach":
                    var op=new OpenFileDialog{Title="添加文件或图片",CheckFileExists=true,Multiselect=true};
                    if(op.ShowDialog(this)!=true){Reply(rid,new{files=Array.Empty<string>()});return;}
                    await Forward(rid,"filesFromPicker",new{paths=op.FileNames.Take(Math.Clamp((int)payload.N("limit"),1,12)).ToArray()});return;
                case "pasteImage":
                    var img=Clipboard.GetImage();
                    if(img==null||((long)img.PixelWidth)*img.PixelHeight>50000000){Reply(rid,null,"没有可读取的图片，或分辨率过大。");return;}
                    var tmp=Path.Combine(data,"paste");Directory.CreateDirectory(tmp);
                    var png=Path.Combine(tmp,Guid.NewGuid().ToString("N")+".png");
                    var enc=new PngBitmapEncoder();enc.Frames.Add(BitmapFrame.Create(img));
                    pasted.Add(png);
                    using(var fs=new FileStream(png,FileMode.CreateNew,FileAccess.Write,FileShare.None))enc.Save(fs);
                    await Forward(rid,"filesFromPicker",new{paths=new[]{png}});return;
                case "connect":case "list":case "history":case "models":case "start":case "stop":case "decide":case "theme":case "handoff":case "release":
                    await Forward(rid,action,payload.Clone());return;
                default:Reply(rid,null,"未知操作");return;
            }
        }catch(Exception ex){report("控制台 "+ex.GetType().Name+" "+ex.TargetSite?.Name);Reply(rid,null,"本机操作未完成，请稍后重试。");}
    }
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hwnd,int msg,IntPtr wp,IntPtr lp);
    void WindowAction(string cmd){
        switch(cmd){
            case "min":SystemCommands.MinimizeWindow(this);break;
            case "max":
                if(WindowState==WindowState.Maximized)SystemCommands.RestoreWindow(this);
                else SystemCommands.MaximizeWindow(this);
                break;
            case "close":Dispatcher.InvokeAsync(Close);break;
            case "drag":
                if(!nativeDrag&&GetAsyncKeyState(1)<0){
                    ReleaseCapture();SendMessage(new WindowInteropHelper(this).Handle,0xA1,(IntPtr)2,IntPtr.Zero);
                }break;
        }
    }
    static void Original(){
        foreach(var name in new[]{"ChatGPT","Codex"})foreach(var p in Process.GetProcessesByName(name))using(p){
            try{
                var h=p.MainWindowHandle;
                if(h==IntPtr.Zero||p.MainModule?.FileName is not string path||!path.Contains(@"\OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)||!path.EndsWith(@"\app\"+name+".exe",StringComparison.OrdinalIgnoreCase))continue;
                if(Native.IsIconic(h))Native.ShowWindowAsync(h,9);
                Native.SetForegroundWindow(h);return;
            }catch{}
        }
        Process.Start(new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe"),@"shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App"){UseShellExecute=true});
    }
    Process StartWorker(){
        var py=File.ReadAllText(Path.Combine(home,"python.txt")).Trim();
        var info=new ProcessStartInfo(py){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=home,RedirectStandardInput=true,RedirectStandardOutput=true,
            StandardInputEncoding=new UTF8Encoding(false),StandardOutputEncoding=new UTF8Encoding(false)};
        foreach(string s in new[]{"-I","-B",Path.Combine(home,"service.py"),data})info.ArgumentList.Add(s);
        var p=Process.Start(info)??throw new IOException("无法启动服务");
        backend=p;
        _=ReadWorker(p);
        return p;
    }
    async Task ReadWorker(Process p){
        try{
            while(!closed&&await p.StandardOutput.ReadLineAsync().ConfigureAwait(false) is string line){
                if(line.Length>12500000)continue;
                await Dispatcher.InvokeAsync(()=>{if(p==backend&&!closed)Post(line);});
            }
        }catch(Exception){ }
        if(!closed)await Dispatcher.InvokeAsync(()=>{
            if(!closed&&backend==p){backend=null;Busy=false;Publish("disconnected",new{});p.Dispose();}
        });
    }
    async Task Forward(int rid,string action,object payload){
        if(rid<1||closed)return;
        await writes.WaitAsync();
        try{
            if(closed)return;
            var p=backend is { HasExited:false }?backend:StartWorker();
            await p.StandardInput.WriteLineAsync(JsonSerializer.Serialize(new{rid,action,payload},codec));
            await p.StandardInput.FlushAsync();
        }finally{writes.Release();}
    }
    void ShutdownWorker(){
        var p=backend;backend=null;
        if(p!=null){
            try{p.StandardInput.Close();}catch{}
            Task.Run(()=>{
                try{if(!p.WaitForExit(7000))p.Kill(true);}catch{}finally{p.Dispose();}
            });
        }
        foreach(var f in pasted){try{File.Delete(f);}catch{}}
    }
}
