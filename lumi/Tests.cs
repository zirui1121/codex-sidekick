#if DEBUG
using System;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Controls;
using System.Windows.Threading;
using System.IO;
using System.Text.Json;
using System.Linq;
using System.Diagnostics;
using System.Threading.Tasks;
namespace CodexLumi;
internal static class Tests{
    static string dir="";
    static void Export(FrameworkElement el,string name,int w,int h){
        el.Measure(new Size(w,h));el.Arrange(new Rect(0,0,w,h));el.UpdateLayout();
        var target=new RenderTargetBitmap(w*2,h*2,192,192,PixelFormats.Pbgra32);
        target.Render(el);var encoder=new PngBitmapEncoder();encoder.Frames.Add(BitmapFrame.Create(target));
        using var f=File.Create(Path.Combine(dir,name+".png"));encoder.Save(f);
    }
    public static int Run(string[] args){
        dir=args[1];Directory.CreateDirectory(dir);
        var app=new Application(){ShutdownMode=ShutdownMode.OnExplicitShutdown};
        app.Startup+=async (_,_)=>{
            try{
                var raw=JsonDocument.Parse(File.ReadAllBytes(args[2])).RootElement.Clone();
                var h=Process.GetProcessesByName("ChatGPT").FirstOrDefault(x=>x.MainWindowHandle!=IntPtr.Zero)?.MainWindowHandle??IntPtr.Zero;
                var timer=Stopwatch.StartNew();
                var t=await Task.Run(()=>Native.Find(h,true));long first=timer.ElapsedMilliseconds;
                for(int i=0;i<7;i++)await Task.Run(()=>Native.Find(h));
                File.WriteAllText(Path.Combine(dir,"uia.txt"),$"App={Native.IsApp(h)} found={t!=null} box={t?.Box} thread={t?.Thread} chat={t?.Chat} dpi={t?.Dpi} titleMatched={raw.GetProperty("threads").EnumerateArray().Any(j=>t!=null&&t.Title!=""&&t.Title==j.Str("name"))} first={first}ms cached={(timer.ElapsedMilliseconds-first)/7}ms");
                var board=new Board(s=>{},()=>{},()=>{});board.Update(raw);
                Export((FrameworkElement)board.Content,"board",710,532);
                t??=new Target(IntPtr.Zero,System.Windows.Automation.AutomationElement.RootElement,new Rect(0,0,900,65),"",true,false,"",1);
                var writer=new Writer(t,"请帮我优化这段代码的性能，并保留原有接口。\r\n\r\n先找出最耗时的步骤，再用相同的数据验证改动。",685,242);
                Export((FrameworkElement)writer.Content,"writer",685,242);
                var mark=writer.ProbeCaret(true);
                Export((FrameworkElement)writer.Content,"writer",685,242);
                await Task.Delay(750);
                var fade=writer.ProbeCaret(false);
                writer.box.CaretIndex--;
                var moved=writer.ProbeCaret(true);
                await Task.Delay(130);
                var final=writer.ProbeCaret(false);
                File.AppendAllText(Path.Combine(dir,"uia.txt"),$" caret={mark} fade={fade} move={moved} end={final}");
                if(!mark.active||fade.alpha>=.98||Math.Abs(mark.x-final.x)<1)throw new Exception("Caret test failed");
                if(args.Length>3&&args[3]=="demo"){
                    const string promptStart="先找出最耗时的步骤，";
                    const string second="再用相同的数据验证改动。";
                    writer.box.Text="请帮我优化这段代码的性能，并保留原有接口。\r\n\r\n"+promptStart;
                    var body=(FrameworkElement)writer.Content;
                    int typed=0;var start=Stopwatch.StartNew();
                    var samples=new System.Collections.Generic.List<string>();
                    Directory.CreateDirectory(Path.Combine(dir,"frames"));
                    for(int i=0;i<192;i++){
                        var wait=(int)(i*1000.0/48-start.Elapsed.TotalMilliseconds);
                        await Task.Delay(Math.Max(1,wait));
                        bool change=i==0;
                        if(i>=15&&(i-15)%6==0&&typed<second.Length){
                            writer.box.AppendText(second[typed++].ToString());
                            change=true;
                        }
                        if(change){
                            writer.box.CaretIndex=writer.box.Text.Length;body.UpdateLayout();
                            writer.ProbeCaret(true);
                        }
                        await Dispatcher.Yield(DispatcherPriority.Background);
                        var p=writer.ProbeCaret(false);
                        samples.Add($"{i},{start.ElapsedMilliseconds},{p.x:F2},{p.alpha:F3}");
                        Export(body,"frames/frame"+i.ToString("D3"),685,242);
                    }
                    File.WriteAllLines(Path.Combine(dir,"samples.csv"),samples);
                }
                var strip=new Strip(()=>{},()=>{},()=>{},_=>{},()=>{});
                var mini=new Home(()=>{},()=>{});mini.SetData(raw);Export((FrameworkElement)mini.Content,"home",538,128);
                var data=raw.GetProperty("threads").EnumerateArray().FirstOrDefault(x=>x.Str("id")==Environment.GetEnvironmentVariable("CODEX_THREAD_ID"));
                if(t!=null){
                    var test=t with {Box=new Rect(100,-500,900,60)};
                    var label=$"缓存 {Ui.Ratio(data.N("cached"),data.N("input"))}    上下文 {Ui.Ratio(data.N("context"),data.N("window"))}    ≈{data.N("tps"):0.0} tok/s";
                    strip.Display(test,label,"",false,false);
                    Export((FrameworkElement)strip.Content,"strip",(int)strip.Width,31);
                }
                File.AppendAllText(Path.Combine(dir,"uia.txt")," render ok");
                app.Shutdown(0);
            }catch(Exception e){File.WriteAllText(Path.Combine(dir,"exception.txt"),e.ToString());app.Shutdown(3);}
        };
        return app.Run();
    }
}
#endif

