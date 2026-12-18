using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Codex 流光 · 原生美化")]
[assembly: AssemblyProduct("Lumi for Codex")]
[assembly: AssemblyVersion("3.0.0.0")]

internal sealed class Lumi : ApplicationContext {
    const string Prefix=@"Local\CodexLumi.Native.3.";
    const string Product="Codex 流光";
    static readonly string Home=AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Alias=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        @"Microsoft\WindowsApps\OpenAI.Codex_2p2nqsd0c76g0\chatgpt-desktop.exe");
    static readonly Dictionary<string,string> Actions=new Dictionary<string,string> {
        {"--show","show"},{"--dashboard","dashboard"},{"--editor","editor"},{"--quit","quit"}
    };
    readonly List<EventWaitHandle> signals=new List<EventWaitHandle>();
    readonly List<RegisteredWaitHandle> registrations=new List<RegisteredWaitHandle>();
    readonly Control dispatch=new Control();
    readonly NotifyIcon tray=new NotifyIcon();
    readonly ContextMenuStrip menu=new ContextMenuStrip();
    readonly System.Windows.Forms.Timer poll=new System.Windows.Forms.Timer();
    readonly ToolStripMenuItem toggle=new ToolStripMenuItem("暂停本次美化");
    readonly ToolStripMenuItem state=new ToolStripMenuItem("正在等待原生界面");
    readonly ToolStripMenuItem cancel=new ToolStripMenuItem("取消等待");
    Process node;
    string command;
    bool waiting,paused,closed,ready,noticeSent;
    DateTime started;

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr w);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr w,int op);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(uint pid);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr handle,ref uint length,System.Text.StringBuilder name);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    static bool IsOfficial(Process p){
        try {
            uint n=256;
            var name=new System.Text.StringBuilder(256);
            if(GetPackageFamilyName(p.Handle, ref n, name)==0)
                return name.ToString().Equals("OpenAI.Codex_2p2nqsd0c76g0",StringComparison.OrdinalIgnoreCase);
            var f=p.MainModule.FileName;
            return f.IndexOf(@"\OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)>0 &&
                   f.EndsWith(@"\app\ChatGPT.exe",StringComparison.OrdinalIgnoreCase);
        }catch{return false;}
    }
    static bool Opened(bool focus){
        bool found=false;
        foreach(var p in Process.GetProcessesByName("ChatGPT"))using(p){
            try{
                if(!IsOfficial(p)||p.HasExited)continue;
                found=true;
                if(!focus)return true;
                var h=p.MainWindowHandle;
                if(h==IntPtr.Zero)continue;
                if(IsIconic(h))ShowWindowAsync(h,9);
                SetForegroundWindow(h);
                return true;
            }catch{}
        }
        if(found&&focus&&File.Exists(Alias)){
            // The native single-instance handler restores its own hidden tray window.
            try{Process.Start(new ProcessStartInfo(Alias){UseShellExecute=false}).Dispose();}catch{}
        }
        return found;
    }
    static void Notice(string text){
        MessageBox.Show(text,Product,MessageBoxButtons.OK,MessageBoxIcon.Information);
    }
    static bool Request(string key){
        for(int i=0;i<14;i++){
            EventWaitHandle ev;
            if(EventWaitHandle.TryOpenExisting(Prefix+key,out ev)){
                using(ev)ev.Set();
                return true;
            }
            Thread.Sleep(70);
        }
        return false;
    }
    [STAThread] static int Main(string[] args) {
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string arg=args.Length==0?"--show":args[0];
        if(arg=="--background")return 0;
        if(arg=="--check")return File.Exists(Alias)&&File.Exists(Path.Combine(Home,@"client\desktop.cjs"))?0:2;
        if(!Actions.ContainsKey(arg))return 64;
        bool first;
        using(var gate=new Mutex(true,Prefix+"Host",out first)){
            if(!first){
                if(arg!="--quit")Opened(true);
                Request(Actions[arg]);
                return 0;
            }
            try{
                if(arg=="--quit")return 0;
                if(!File.Exists(Alias)){Notice("找不到微软商店注册的 Codex 入口。请在 Windows 的「应用执行别名」中检查 chatgpt-desktop.exe。");return 2;}
                bool pending=Opened(false);
                if(pending){
                    var choice=MessageBox.Show("Codex 已经启动。美化包需要从启动时连接原窗口。"
                      +"\n\n选「是」后，请保存工作，在 Codex 的文件菜单或系统托盘中完全退出。流光会等到退出后打开一次原程序。"
                      +"\n\n选「否」可直接回到现有窗口。流光不会结束进程或发送消息。",Product,
                      MessageBoxButtons.YesNo,MessageBoxIcon.Information,MessageBoxDefaultButton.Button2);
                    if(choice!=DialogResult.Yes){Opened(true);return 0;}
                }
                using(var app=new Lumi(Actions[arg],pending))Application.Run(app);
                return 0;
            } catch(Exception ex) {
                Notice("流光启动失败。你仍可从开始菜单打开原版 Codex。\n"+ex.GetType().Name);
                return 2;
            } finally {gate.ReleaseMutex();}
        }
    }
    void Callback(Action f){
        if(closed)return;
        try{dispatch.BeginInvoke(f);}catch{}
    }
    void Bind(string key){
        var signal=new EventWaitHandle(false,EventResetMode.AutoReset,Prefix+key);
        signals.Add(signal);
        registrations.Add(ThreadPool.RegisterWaitForSingleObject(signal,delegate(object o,bool timeout){
            Callback(delegate{Perform(key);});
        },null,Timeout.Infinite,false));
    }
    Lumi(string requested,bool pending){
        command=requested;waiting=pending;
        var h=dispatch.Handle;
        foreach(var key in Actions.Values)Bind(key);
        tray.Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        state.Enabled=false;menu.Items.Add(state);menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("回到 Codex",null,delegate{FocusApp("show");});
        menu.Items.Add("查看本机用量",null,delegate{FocusApp("dashboard");});
        menu.Items.Add("定位原输入框",null,delegate{FocusApp("editor");});
        menu.Items.Add(new ToolStripSeparator());
        toggle.Click+=delegate{Perform(paused?"show":"pause");};
        menu.Items.Add(toggle);cancel.Click+=delegate{if(waiting)ExitThread();};menu.Items.Add(cancel);
        tray.ContextMenuStrip=menu;tray.DoubleClick+=delegate{FocusApp("show");};tray.Visible=true;
        cancel.Visible=waiting;toggle.Visible=!waiting;
        poll.Interval=900;
        poll.Tick+=delegate{
            if(waiting){
                if(!Opened(false))StartHost();
            }else if(node!=null&&node.HasExited)ExitThread();
            else if(!ready&&DateTime.UtcNow-started>TimeSpan.FromSeconds(38)&&!paused&&!noticeSent){
                noticeSent=true;
                Display("等待 Codex 主界面");
                tray.ShowBalloonTip(5000,Product,"尚未检测到支持的原生界面。请确认已进入 Codex 主页。可以继续使用原版。",ToolTipIcon.Info);
            }
        };
        poll.Start();
        if(waiting){Display("等待你从 Codex 完全退出");tray.ShowBalloonTip(4500,Product,"已开始等待。右键流光托盘图标可取消。",ToolTipIcon.Info);}
        else Callback(StartHost);
    }
    void Display(string title){state.Text=title;tray.Text="流光 · "+title;}
    void FocusApp(string key){Opened(true);Perform(key);}
    void Perform(string key){
        if(key=="quit"){
            // Never interrupt an active native window or its inherited pipe during upgrades.
            if(waiting||node==null||node.HasExited)ExitThread();
            return;
        }
        if(waiting){command=key;return;}
        if(node==null||node.HasExited)return;
        try{
            node.StandardInput.WriteLine(key);node.StandardInput.Flush();
            paused=key=="pause";
            toggle.Text=paused?"恢复本次美化":"暂停本次美化";
            if(paused)Display("已暂停，保留原生界面");
        }catch{}
    }
    void StartHost(){
        waiting=false;cancel.Visible=false;toggle.Visible=true;
        started=DateTime.UtcNow;Display("正在打开原版 Codex");
        try{
            var path=File.ReadAllText(Path.Combine(Home,"node.txt")).Trim();
            if(!Path.IsPathRooted(path)||!File.Exists(path))throw new FileNotFoundException();
            var info=new ProcessStartInfo(path,"\""+Path.Combine(Home,@"client\desktop.cjs")+"\""){
                UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Home,
                RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
            };
            info.EnvironmentVariables.Remove("NODE_OPTIONS");
            info.EnvironmentVariables.Remove("NODE_PATH");
            node=new Process();node.StartInfo=info;
            node.OutputDataReceived+=delegate(object s,DataReceivedEventArgs ev){
                if(ev.Data!=null)Callback(delegate{Report(ev.Data);});
            };
            node.ErrorDataReceived+=delegate{};
            node.Start();
            AllowSetForegroundWindow((uint)node.Id);
            node.BeginOutputReadLine();node.BeginErrorReadLine();
            if(command!="show")Perform(command);
        }catch{
            Notice("没有找到可用的本地组件。请重新运行流光安装器，或从开始菜单正常打开 Codex。");
            ExitThread();
        }
    }
    void Report(string status){
        switch(status){
            case "glass": ready=true; Display("深海蓝 · 原生界面");break;
            case "eco": ready=true; Display("轻量模式 · 原生界面");break;
            case "ready": ready=true; Display("原生界面已连接");break;
            case "paused": Display("已暂停，保留原生界面");break;
            case "waiting": Display("等待 Codex 主界面");break;
            case "retry": Display("正在重新连接原生界面");break;
            case "paused-error":case "disconnected":Display("连接中断，保留原生窗口");break;
            case "missing":case "launch-error":Notice("Windows 未能通过微软商店别名启动 Codex。可从开始菜单正常打开。");break;
        }
    }
    protected override void Dispose(bool disposing){
        closed=true;
        if(disposing){
            poll.Stop();poll.Dispose();
            foreach(var r in registrations)r.Unregister(null);
            foreach(var s in signals)s.Dispose();
            if(node!=null)node.Dispose();
            tray.Visible=false;tray.Dispose();menu.Dispose();dispatch.Dispose();
        }
        base.Dispose(disposing);
    }
}
