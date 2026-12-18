using System;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Automation;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Linq;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;
namespace CodexLumi;
internal sealed record Target(IntPtr Handle,AutomationElement Edit,Rect Box,string Title,bool Thread,bool Chat,string Key, double Dpi);
internal static class Native {
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h,int key,ref int value,int size);
    internal static void Round(Window w){
        if(!OperatingSystem.IsWindowsVersionAtLeast(10,0,22000))return;
        w.SourceInitialized+=(_,_)=>{
            var hwnd=new WindowInteropHelper(w).Handle;int round=2,dark=1;
            DwmSetWindowAttribute(hwnd,33,ref round,sizeof(int));
            DwmSetWindowAttribute(hwnd,20,ref dark,sizeof(int));
        };
    }
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr handle);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr handle,int cmd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr handle);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr handle);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h,int index);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h,int index,int val);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int cx,int cy,int flags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out RECT r);
    [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern uint SendInput(uint n,INPUT[] inputs,int size);
    [StructLayout(LayoutKind.Sequential)] struct INPUT{public uint type;public ushort vk,scan;public uint flags,time;public IntPtr extra;public long pad;}
    [StructLayout(LayoutKind.Sequential)] struct RECT{public int L,T,R,B;}
    public static Rect Bounds(IntPtr h){return GetWindowRect(h,out var r)?new Rect(r.L,r.T,Math.Max(0,r.R-r.L),Math.Max(0,r.B-r.T)):Rect.Empty;}
    public static void Position(Window w,double x,double y,double width,double height,double scale,bool top=false){
        var h=new WindowInteropHelper(w).EnsureHandle();
        SetWindowPos(h,top?(IntPtr)(-1):IntPtr.Zero,(int)Math.Round(x),(int)Math.Round(y),(int)Math.Round(width*scale),(int)Math.Round(height*scale),top?0x10:0x14);
    }
    public static void NoFocus(Window w){
        var h=new WindowInteropHelper(w).EnsureHandle();SetWindowLong(h,-20,GetWindowLong(h,-20)|0x08000000|0x80);
    }
    static IntPtr lastApp,skipWindow;static int lastPid,skipPid;
    public static bool IsApp(IntPtr h) {
        if(h==IntPtr.Zero || IsIconic(h))return false;
        GetWindowThreadProcessId(h,out int pid);
        if(pid==Environment.ProcessId)return false;
        if(h==lastApp && pid==lastPid)return true;
        if(h==skipWindow && pid==skipPid)return false;
        try{
            using var p=Process.GetProcessById(pid);
            if(!p.ProcessName.Equals("ChatGPT",StringComparison.OrdinalIgnoreCase)&&!p.ProcessName.Equals("Codex",StringComparison.OrdinalIgnoreCase)){skipWindow=h;skipPid=pid;return false;}
            var path=p.MainModule?.FileName;
            if(path==null||!path.Contains(@"\OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)|| !path.EndsWith(@"\app\"+p.ProcessName+".exe",StringComparison.OrdinalIgnoreCase))return false;
            lastApp=h; lastPid=pid;return true;
        } catch{return false;}
    }
    static AutomationElement? edit,head;
    static IntPtr cacheWindow;static bool thread,chat;static long lastFull;
    static PropertyCondition TypeIs(ControlType t)=>new(AutomationElement.ControlTypeProperty,t);
    static bool IsEditor(AutomationElement e)=>e.Current.ClassName.StartsWith("ProseMirror",StringComparison.Ordinal)&&e.Current.IsEnabled&&!e.Current.IsOffscreen&&!e.Current.IsPassword;
    public static Target? Find(IntPtr h,bool force=false){
        try{
            if(!IsApp(h))return null;
            if(!force&&edit!=null&&h==cacheWindow&&Environment.TickCount64-lastFull<30000){
                try{
                    if(IsEditor(edit)){
                        var rect=edit.Current.BoundingRectangle;
                        if(!rect.IsEmpty&&rect.Width>130&&Bounds(h).Contains(new Point(rect.Left+2,rect.Top+2)))
                            return new(h,edit,rect,head?.Current.Name??"",thread,chat,string.Join(".",edit.GetRuntimeId()),GetDpiForWindow(h)/96d);
                    }
                }catch{}
            }
            edit=null;head=null;
            var root=AutomationElement.FromHandle(h);
            var focus=AutomationElement.FocusedElement;
            if(focus!=null && focus.Current.ProcessId==root.Current.ProcessId && focus.Current.ControlType==ControlType.Edit && IsEditor(focus)){
                var fr=focus.Current.BoundingRectangle;
                if(!fr.IsEmpty && Bounds(h).Contains(new Point(fr.Left,fr.Top)))edit=focus;
            }
            if(edit==null){
                var options=root.FindAll(TreeScope.Descendants,TypeIs(ControlType.Edit)).Cast<AutomationElement>()
                  .Where(IsEditor).Where(e=>e.Current.BoundingRectangle.Width>130).ToList();
                if(options.Count!=1)return null;
                edit=options[0];
            }
            var box=edit.Current.BoundingRectangle;
            if(box.IsEmpty||box.Width<130||!Bounds(h).Contains(new Point(box.Left+1,box.Top+1)))return null;
            var walk=TreeWalker.RawViewWalker;
            AutomationElement? par=edit;thread=chat=false;bool composer=false;
            for(int i=0;i<19 && par!=null;i++){
                par=walk.GetParent(par); if(par==null)break;
                var cls=par.Current.ClassName??"";
                if(i<4&&cls.Contains("ComposerLayoutBody")){
                    composer=true;
                    foreach(AutomationElement button in par.FindAll(TreeScope.Descendants,TypeIs(ControlType.Button))){
                        var n=button.Current.Name??"";
                        if(n.Contains("ChatGPT 模型")||n.Contains("ChatGPT model",StringComparison.OrdinalIgnoreCase))chat=true;
                    }
                }
                if(cls.Contains("thread-scroll-container")||cls.Contains("thread-scroll-layout")||cls.Contains("thread-composer-bottom")){thread=true;break;}
            }
            if(!composer){edit=null;return null;}
            if(thread){
                foreach(AutomationElement b in root.FindAll(TreeScope.Descendants,TypeIs(ControlType.Button))){
                    var c=b.Current.ClassName??"";
                    if(c.Contains("px-conversation-title") && !b.Current.IsOffscreen && b.Current.BoundingRectangle.X<box.Right){head=b;break;}
                }
            }
            cacheWindow=h;lastFull=Environment.TickCount64;
            return new(h,edit,box,head?.Current.Name??"",thread,chat,string.Join(".",edit.GetRuntimeId()),GetDpiForWindow(h)/96d);
        }catch{edit=null;return null;}
    }
    public static bool Same(Target a,Target b)=>a.Handle==b.Handle && a.Key==b.Key&&a.Title==b.Title && a.Thread==b.Thread && a.Chat==b.Chat;
    static bool SensitiveKeys()=>new int[]{0x10,0x11,0x12,0x5B,0x5C,13}.Any(k=>GetAsyncKeyState(k)<0);
    public static async Task<string?> Fill(Target t,string draft){
        if(!IsApp(t.Handle))return "请切回原对话后再试";
        var fresh=await Task.Run(()=>Find(t.Handle,true));
        if(fresh==null||!Same(t,fresh))return "原对话已切换，草稿已保留";
        if(!SetForegroundWindow(t.Handle)&&GetForegroundWindow()!=t.Handle)return "无法激活原窗口，请使用复制";
        try{
            await Task.Run(()=>fresh.Edit.SetFocus());
            await Task.Delay(120);
            for(int i=0;i<15&&SensitiveKeys();i++)await Task.Delay(40);
            bool Check(){
                if(GetForegroundWindow()!=t.Handle||SensitiveKeys())return false;
                var e=AutomationElement.FocusedElement;
                return e!=null && e.GetRuntimeId().SequenceEqual(fresh.Edit.GetRuntimeId())&&IsEditor(e) && e.Current.HasKeyboardFocus;
            }
            string Existing(){
                if(fresh.Edit.TryGetCurrentPattern(ValuePattern.Pattern,out var p))return ((ValuePattern)p).Current.Value;
                if(fresh.Edit.TryGetCurrentPattern(TextPattern.Pattern,out var q))return ((TextPattern)q).DocumentRange.GetText(-1);
                throw new InvalidOperationException();
            }
            if(!await Task.Run(Check))return "未能确认原输入框，请改用复制";
            if(!string.IsNullOrWhiteSpace(await Task.Run(Existing)))return "原框已有内容，请手动复制追加";
            uint before=GetClipboardSequenceNumber();
            var prev=Clipboard.GetDataObject();
            var formats=prev?.GetFormats(false)??Array.Empty<string>();
            if(formats.Any(f=>f is not ("Text" or "UnicodeText" or "OEMText" or "Locale" or "System.String" or "CanIncludeInClipboardHistory" or "CanUploadToCloudClipboard" or "ExcludeClipboardContentFromMonitorProcessing")))
                return "剪贴板有富内容，请用复制按钮";
            string old=Clipboard.GetText();
            if(!await Task.Run(Check)||before!=GetClipboardSequenceNumber())return "焦点或剪贴板变化，未写入";
            void Place(string txt){
                var d=new DataObject();d.SetText(txt,TextDataFormat.UnicodeText);
                d.SetData("ExcludeClipboardContentFromMonitorProcessing",new MemoryStream(new byte[4]));
                Clipboard.SetDataObject(d,true);
            }
            Place(draft);
            var token=GetClipboardSequenceNumber();
            try{
                if(!await Task.Run(Check)||!string.IsNullOrWhiteSpace(await Task.Run(Existing))||GetClipboardSequenceNumber()!=token || GetForegroundWindow()!=t.Handle)return "焦点已变化，未写入";
                INPUT Key(ushort k,bool up)=>new(){type=1,vk=k,flags=up?2u:0u};
                var keys=new[]{Key(17,false),Key(86,false),Key(86,true),Key(17,true)};
                if(SendInput(4,keys,Marshal.SizeOf<INPUT>())!=4)return "粘贴不可用，请手动复制";
                string Norm(string s)=>s.Replace("\r","").TrimEnd('\n');
                for(int i=0;i<9;i++){
                    await Task.Delay(i==0?210:110);
                    if(Norm(await Task.Run(Existing))==Norm(draft))return null;
                }
                return "请核对原框，草稿已保留";
            }finally{
                if(GetClipboardSequenceNumber()==token){
                    if(old.Length==0)Clipboard.Clear();else Place(old);
                }
            }
        }catch{return "无法回填，请手动复制";}
    }
}
