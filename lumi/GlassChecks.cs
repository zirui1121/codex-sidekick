#if DEBUG
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Windows;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
namespace CodexLumi;
internal sealed partial class GlassWindow {
    string? testFolder;
    static bool Isolated(string dir){
        string config=Path.Combine(dir,"profile","config.toml");
        return Directory.Exists(Path.Combine(dir,"workspace"))&&File.Exists(config)&&
            Environment.GetEnvironmentVariable("CODEX_HOME")==Path.Combine(dir,"profile")&&
            File.ReadAllText(config).Contains("base_url = \"http://127.0.0.1:")&&
            File.ReadAllText(config).Contains("model_provider = \"lumi_qa\"");
    }
    static readonly List<string> results=new();
    internal static int Test(string dir){
        Directory.CreateDirectory(dir);
        var app=new Application{ShutdownMode=ShutdownMode.OnExplicitShutdown};
        void Record(string s){results.Add(s);File.WriteAllLines(Path.Combine(dir,"result.txt"),results);}
        app.DispatcherUnhandledException+=(_,e)=>{Record("ERROR "+e.Exception.GetType().Name+" "+e.Exception.TargetSite?.Name);};
        app.Startup+=(_,_)=>{
            string log=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexLumi","data","usage.json");
            JsonElement usage=!Isolated(dir)&&File.Exists(log)?JsonSerializer.Deserialize<JsonElement>(File.ReadAllBytes(log)):default;
            var win=new GlassWindow(dir,usage,"home","",_=>{},Record,()=>app.Shutdown(2)){
                testFolder=dir,ShowInTaskbar=false,ShowActivated=false,
                WindowStartupLocation=WindowStartupLocation.Manual,Left=-5500,Top=-4500,Width=1350,Height=840
            };
            Record("startup");win.Show();
        };
        return app.Run();
    }
    async void RunChecks(){
        var path=Path.Combine(testFolder!,"result.txt");
        void Record(string s){results.Add(s);File.WriteAllLines(path,results);}
        async Task<string> Js(string s)=>await web.CoreWebView2.ExecuteScriptAsync("(()=>{"+s+"})()");
        async Task Expect(string s,string label,int ms=30000){
            var sw=Stopwatch.StartNew();
            while(sw.ElapsedMilliseconds<ms){
                if(await Js("return !!("+s+");")=="true"){Record("ok "+label);return;}
                await Task.Delay(160);
            }
            Record("FAIL "+label);throw new InvalidOperationException(label);
        }
        try{
            if(Isolated(testFolder!)){
                await Expect("state.network","connected to fixture");
                var dir=Path.Combine(testFolder!,"workspace");
                await Forward(77777,"folderFromPicker",new{path=dir});
                await Expect("requestTable.size===0","model negotiation");
                string folder=JsonSerializer.Serialize(dir);
                await Js("state.folder="+folder+";state.options.readOnly=true;draft.value='整窗测试 · local first';draft.dispatchEvent(new Event('input'));$('#send').click()");
                await Expect("!running()&&state.id&&!!$('.assistant .message')&&$('.assistant .message').innerText.includes('深海蓝')","submit + render");
                await Js("window.__testId=state.id;home();openThread(window.__testId)");
                await Expect("!state.loadPending&&!!$('.assistant .message')&&$('.assistant .message').innerText.includes('深海蓝')","reopen");
                await Js("draft.value='HOLD_TEST';draft.dispatchEvent(new Event('input'));$('#send').click()");
                await Expect("!!$('#liveMessage')&&!!$('#send.stop')&&$('#liveMessage').innerText.includes('深海蓝')","live updates");
                await Js("$('#send').click()");
                await Expect("!running()&&!!$('.bubble.note')&&timeline.textContent.includes('本轮已停止')","stop");
                Record(await Js("return {busy:running(),draft:state.dirty,sameThread:state.id===window.__testId,webgl:Optics.ready,controls:Lenses.count,history:document.querySelectorAll('.bubble').length}"));
                Record("PASS isolated full UI");
                shutting=true;Close();Application.Current.Shutdown(0);
                return;
            }
            await Expect("state.network&&state.threads.length>0","connected");
            await Expect("state.models.length>0","models");
            Record(await Js("return {count:state.threads.length,models:state.models.length,pane:[innerWidth,innerHeight],scale:devicePixelRatio,webgl:Optics.ready,frames:Optics.frames,origin:location.origin,active:!document.hidden,drag:state.native.drag,usage:!!state.usage.complete,home:!$('#home').hidden}"));
            string id=Environment.GetEnvironmentVariable("CODEX_THREAD_ID")??"";
            if(Guid.TryParse(id,out _)){
                await Js($"openThread({JsonSerializer.Serialize(id)});");
                await Expect("state.page==='chat'&&!state.loadPending&&document.querySelector('.bubble.user')","history");
                Record(await Js("return {messages:document.querySelectorAll('.bubble').length,external:!!document.querySelector('.notify'),markdown:!!window.markdownKit}"));
            }
            await Js("statsPage();");
            await Expect("$('#heatmap')&&$('#stats').clientHeight>0","stats");
            await Js("settings('local');");
            await Expect("$('#themeAction').textContent!=='请稍候'||$('#themeAction').hidden","settings");
            Record(await Js("return {active:$('#themeAction').textContent==='还原原主题',linked:!$('#themeAction').hidden}"));
            await Js("modal.close();home();state.options.brightness=96;prefs();draft.value='A';sendState();");
            await Expect("state.dirty","draft");
            await Task.Delay(520);
            if(!dirty||!File.Exists(PrefFile))throw new InvalidOperationException("prefs or draft");
            await Js("draft.value='';sendState();");
            await Task.Delay(130);
            if(!CanUpgrade)throw new InvalidOperationException("guard");
            await Js("draft.value='draft to keep';sendState();");
            MemoryTarget(true);
            if(!lowMemory||web.CoreWebView2.MemoryUsageTargetLevel!=CoreWebView2MemoryUsageTargetLevel.Low)throw new InvalidOperationException("memory low");
            await Task.Delay(310);
            MemoryTarget(false);
            if(lowMemory||web.CoreWebView2.MemoryUsageTargetLevel!=CoreWebView2MemoryUsageTargetLevel.Normal)throw new InvalidOperationException("memory restore");
            await Expect("draft.value==='draft to keep'&&state.network&&state.threads.length>0","background/foreground preserves draft and threads");
            await Js("draft.value='';sendState();");
            Record("PASS");
            shutting=true;Close();Application.Current.Shutdown(0);
        }catch(Exception ex){
            Record(ex.GetType().Name+" "+ex.TargetSite?.Name);
            shutting=true;Close();Application.Current.Shutdown(3);
        }
    }
}
#endif
