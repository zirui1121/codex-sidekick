using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;
[assembly: AssemblyTitle("Codex 流光 安装程序")]
[assembly: AssemblyProduct("Codex 流光")]
[assembly: AssemblyVersion("3.6.0.0")]

internal static partial class Setup {
    const string Name = "Codex 流光";
    const string PluginId = "codex-lumi@lumi-local";
    const string MarkerId = "CodexLumi.setup.1";
    static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string Root = Path.Combine(Local, "CodexLumi");
    static readonly string App = Path.Combine(Root, "native");
    static readonly string Legacy = Path.Combine(Root,"app");
    static readonly string LegacyExe=Path.Combine(Legacy,"Lumi.exe");
    static readonly string LegacyMarket=Path.Combine(Legacy,"marketplace");
    static readonly string Alias=Path.Combine(Local,@"Microsoft\WindowsApps\OpenAI.Codex_2p2nqsd0c76g0\chatgpt-desktop.exe");
    static bool KeptDrafts;
    static readonly string Data = Path.Combine(Root, "data");
    static readonly string Marker = Path.Combine(Root, ".lumi-installed");
    static readonly string Exe = Path.Combine(App, "Lumi.exe");
    static readonly string Market = Path.Combine(App, "marketplace");
    static readonly string Desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
    static readonly string Programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
    static readonly string Links = Path.Combine(Root, "shortcuts");
    static readonly string Separate = Path.Combine(Links, "separate.txt");
    static readonly string LogFile = Path.Combine(Path.GetTempPath(), "CodexLumi-setup.log");
    static readonly Encoding Utf8 = new UTF8Encoding(false);
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8388608 };
    static string Cli;
    static bool Silent, Uninstall, ShortcutsOnly, RestoreShortcuts;
    static bool? DirectChoice;
    static int Result;
    static string Failure;
    static Action<string> Step = delegate(string s) { };
    static void Log(string line) {
        try { File.AppendAllText(LogFile, DateTime.Now.ToString("s") + "  " + line + Environment.NewLine, Utf8); }
        catch { }
    }
    static bool Same(string a, string b) {
        if(String.IsNullOrWhiteSpace(a)||String.IsNullOrWhiteSpace(b))return false;
        return String.Equals(Path.GetFullPath(a.StartsWith(@"\\?\") ? a.Substring(4) : a).TrimEnd('\\'),
                             Path.GetFullPath(b).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
    }
    static bool Owned() {
        return File.Exists(Marker) && File.ReadAllText(Marker, Utf8).Trim() == MarkerId;
    }
    static void CheckFolder(string dir) {
        if (File.Exists(dir) || (Directory.Exists(dir) && (File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0))
            throw new IOException("路径异常，已停止操作。\n" + dir);
    }
    static void CheckTree(string dir) {
        CheckFolder(dir);
        if (!Directory.Exists(dir)) return;
        foreach (var child in Directory.GetFileSystemEntries(dir)) {
            var attrs = File.GetAttributes(child);
            if ((attrs & FileAttributes.ReparsePoint) != 0) throw new IOException("检测到目录联接或符号链接，已停止操作。\n" + child);
            if ((attrs & FileAttributes.Directory) != 0) CheckTree(child);
        }
    }
    static void DeleteTree(string path) {
        if (!Directory.Exists(path)) return;
        string leaf = Path.GetFileName(path);
        if (!Same(Path.GetDirectoryName(path), Root) ||
            !(leaf == "native" || leaf == "app" || leaf == "data" || leaf.StartsWith("stage-") || leaf.StartsWith("old-")))
            throw new IOException("拒绝清理安装目录以外的路径。");
        CheckFolder(Root);
        if ((leaf == "native" || leaf == "app" || leaf == "data") && !Owned()) throw new IOException("安装标记丢失。");
        CheckTree(path);
        Directory.Delete(path, true);
    }
    static void BestEffort(Action action) {
        try { action(); } catch (Exception e) { Log("恢复或清理时出现问题 " + e.Message); }
    }
    static ProcessStartInfo StartInfo(string file, string args) {
        return new ProcessStartInfo(file,args) {
            UseShellExecute=false, CreateNoWindow=true, WorkingDirectory=Local,
            RedirectStandardOutput=true, RedirectStandardError=true,
            StandardOutputEncoding=Utf8, StandardErrorEncoding=Utf8
        };
    }
    static string Run(string file, string args, int wait=60000) {
        using (var p=Process.Start(StartInfo(file,args))) {
            var stdout = p.StandardOutput.ReadToEndAsync();
            var stderr = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(wait)) {
                BestEffort(delegate { p.Kill(); });
                throw new TimeoutException(Path.GetFileName(file) + " 超时。");
            }
            Task.WaitAll(new Task[]{stdout,stderr}, 2000);
            if (p.ExitCode != 0) {
                string err = stderr.IsCompleted ? stderr.Result.Trim() : "";
                // Omit CLI diagnostics after the first line, as these can contain configuration excerpts.
                err = err.Split('\r','\n')[0];
                var ex = new ApplicationException(Path.GetFileName(file) + " 返回 " + p.ExitCode + "。\n" + err.Substring(0,Math.Min(err.Length,280)));
                ex.Data["exit"] = p.ExitCode;
                throw ex;
            }
            if (!stdout.IsCompleted) throw new IOException("无法读取 " + Path.GetFileName(file) + " 输出。");
            return stdout.Result.Trim();
        }
    }
    static string GetCli() {
        string ps=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe");
        string install=Run(ps, "-NoProfile -NonInteractive -Command \"[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); (Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation\"");
        var path = Path.Combine(install,@"app\resources\codex.exe");
        if (String.IsNullOrEmpty(install) || !Path.IsPathRooted(install) || !File.Exists(path))
            throw new FileNotFoundException("没有找到 Windows 商店版 Codex 桌面客户端，请先安装或修复它。");
        return path;
    }
    static IEnumerable<string> Candidates() {
        // Use the current user's normal interpreter before the registered fallbacks.
        foreach(var d in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
            var dir = d.Trim().Trim('"');
            if (!String.IsNullOrWhiteSpace(dir) && dir.IndexOf(@"\WindowsApps", StringComparison.OrdinalIgnoreCase)<0 &&
                dir.Length>2 && dir[1]==':' && dir[2]=='\\') yield return Path.Combine(dir, "python.exe");
        }
        foreach (var h in new [] { Registry.CurrentUser, Registry.LocalMachine }) {
            using (var reg = h.OpenSubKey(@"SOFTWARE\Python\PythonCore")) {
                if (reg == null) continue;
                foreach (var k in reg.GetSubKeyNames().OrderByDescending(x=>x)) {
                    using (var ip = reg.OpenSubKey(k+@"\InstallPath")) {
                        if(ip == null) continue;
                        string root=ip.GetValue("") as string;
                        if(!String.IsNullOrEmpty(root)) yield return Path.Combine(root,"python.exe");
                    }
                }
            }
        }
    }
    static string GetPython() {
        foreach (var f in Candidates().Distinct(StringComparer.OrdinalIgnoreCase)) {
            if (!File.Exists(f)) continue;
            try {
                var python = Run(f,"-I -X utf8 -c \"import sys,sqlite3,json; assert sys.version_info >= (3,12); print(sys.executable)\"", 8000);
                if (Path.IsPathRooted(python) && File.Exists(python)) return Path.GetFullPath(python);
            } catch { }
        }
        throw new FileNotFoundException("未找到可用的 Python 3.12 或更高版本。请安装含 sqlite3 的 Python 后重试。");
    }
    static string GetNode(){
        // Only use a registered or machine-wide Node.js installation for the style helper.
        var dirs=new List<string>{Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs")};
        foreach(var hive in new[]{Registry.LocalMachine,Registry.CurrentUser}) {
            using(var reg=hive.OpenSubKey(@"SOFTWARE\Node.js")){
                var folder=reg==null?null:reg.GetValue("InstallPath") as string;
                if(!String.IsNullOrEmpty(folder))dirs.Add(folder);
            }
        }
        foreach(var d in dirs.Distinct(StringComparer.OrdinalIgnoreCase)){
            if(!Path.IsPathRooted(d))continue;
            var file=Path.Combine(d,"node.exe");
            if(!File.Exists(file))continue;
            try{
                var version=Run(file,"--version",5000).TrimStart('v');
                Version v;
                if(Version.TryParse(version,out v)&&v.Major>=20)return file;
            }catch{}
        }
        throw new IOException("请安装 Node.js 20 或更新版本（Windows x64 正式版）。");
    }
    static string Codex(string command) {
        Log("codex plugin " + command);
        return Run(Cli,"plugin " + command + " --json");
    }
    static IEnumerable<Dictionary<string,object>> Rows(string command,string key) {
        var rows = Json.Deserialize<Dictionary<string,object>>(Codex(command));
        object list;
        if (!rows.TryGetValue(key,out list) || !(list is System.Collections.IEnumerable)) throw new IOException("Codex 插件命令返回了未知格式。");
        foreach (var row in (System.Collections.IEnumerable)list) yield return (Dictionary<string,object>)row;
    }
    static string CheckMarket() {
        foreach (var r in Rows("marketplace list","marketplaces")) {
            if (Convert.ToString(r["name"]) != "lumi-local") continue;
            string folder=Convert.ToString(r["root"]);
            if (Same(folder,Market)) return Market;
            if (Owned() && File.Exists(LegacyExe) && Same(folder,LegacyMarket)) return LegacyMarket;
            throw new IOException("此电脑已有同名的 lumi-local 插件市场，已保留原配置。");
        }
        return null;
    }
    static bool HasPlugin() {
        return Rows("list --marketplace lumi-local","installed").Any(r=>Convert.ToString(r["pluginId"]) == PluginId);
    }
    static void AddMarket(string source) { Codex("marketplace add \"" + source + "\""); }
    static void AddPlugin() { Codex("add " + PluginId); }
    static void RemovePlugin() { Codex("remove " + PluginId); }
    static void RemoveMarket() { Codex("marketplace remove lumi-local"); }
    static void Extract(string target,string python,string node) {
        Directory.CreateDirectory(target);
        using (var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
        using (var zip=new ZipArchive(stream,ZipArchiveMode.Read)) {
            foreach (var entry in zip.Entries) {
                var relative = entry.FullName.Replace('/','\\');
                if (Path.IsPathRooted(relative) || relative.Contains(":") || relative.Split('\\').Any(s=>s==".." || s=="."))
                    throw new IOException("无效的包内路径。");
                var dest = Path.GetFullPath(Path.Combine(target,relative));
                if(!dest.StartsWith(target + "\\",StringComparison.OrdinalIgnoreCase)) throw new IOException("无效的包内路径。");
                if(relative.EndsWith("\\")) { Directory.CreateDirectory(dest); continue; }
                Directory.CreateDirectory(Path.GetDirectoryName(dest));
                using(var f=File.Open(dest,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                using(var input=entry.Open()) input.CopyTo(f);
            }
        }
        var mp=Path.Combine(target,@"marketplace\.agents\plugins\marketplace.json");
        var mcp=Path.Combine(target,@"marketplace\plugins\codex-lumi\.mcp.json");
        foreach(var name in Backgrounds)
            if(!File.Exists(Path.Combine(target,"skin",name)))throw new IOException("缺少背景文件。");
        if(!File.Exists(Path.Combine(target,"Lumi.exe")) || !File.Exists(mp) || !File.Exists(mcp) ||
           !File.Exists(Path.Combine(target,@"client\desktop.cjs")) || !File.Exists(Path.Combine(target,@"skin\bundle.cjs")) ||
           !File.Exists(Path.Combine(target,@"client\books.cjs")) || !File.Exists(Path.Combine(target,@"client\limits.cjs")) ||
           !File.Exists(Path.Combine(target,@"skin\clippings.css")) || !File.Exists(Path.Combine(target,@"skin\clippings.js")) ||
           !File.Exists(Path.Combine(target,@"skin\extract.js")) || !File.Exists(Path.Combine(target,@"skin\notation.js")) ||
           !File.Exists(Path.Combine(target,@"skin\katex.min.js")) ||
           !File.Exists(Path.Combine(target,@"client\turns.cjs")) ||
           !File.Exists(Path.Combine(target,@"skin\compare.js")) || !File.Exists(Path.Combine(target,@"skin\reference.js")) ||
           !File.Exists(Path.Combine(target,@"skin\figures.js")) || !File.Exists(Path.Combine(target,@"skin\figures.css")) ||
           !File.Exists(Path.Combine(target,@"skin\rounds.js")) || !File.Exists(Path.Combine(target,@"skin\rounds.css")) ||
           !File.Exists(Path.Combine(target,@"skin\dot.js")) || !File.Exists(Path.Combine(target,@"skin\dot.css")) ||
           !File.Exists(Path.Combine(target,@"skin\chat.js")) || !File.Exists(Path.Combine(target,@"skin\tokens.js")) ||
           !File.Exists(Path.Combine(target,@"skin\vocab.cjs")) ||
           !File.Exists(Path.Combine(target,@"skin\conversation.css")) || !File.Exists(Path.Combine(target,@"skin\desk.css")) ||
           !File.Exists(Path.Combine(target,@"skin\sidebar.js")) || !File.Exists(Path.Combine(target,@"skin\stream.js")) ||
           !File.Exists(Path.Combine(target,@"skin\desk.js")) || !File.Exists(Path.Combine(target,"stats.py")) ||
           !File.Exists(Path.Combine(target,@"skin\editor.js")) || !File.Exists(Path.Combine(target,"watch.py")) ||
           !File.Exists(Path.Combine(target,@"skin\edge.js")) || !File.Exists(Path.Combine(target,@"skin\reading.js")) ||
           !File.Exists(Path.Combine(target,@"skin\environments.js")) || !File.Exists(Path.Combine(target,@"skin\gallery.cjs")))
            throw new IOException("安装包缺少必要文件。");
        var config=File.ReadAllText(mcp,Utf8);
        if(!config.Contains("__PYTHON__") || !config.Contains("__APP__")) throw new IOException("安装包中的 MCP 配置缺少路径占位符。");
        config=config.Replace("__PYTHON__",python.Replace('\\','/')).Replace("__APP__",App.Replace('\\','/'));
        Json.DeserializeObject(config);
        File.WriteAllText(mcp,config,Utf8);
        File.WriteAllText(Path.Combine(target,"python.txt"),python,Utf8);
        File.WriteAllText(Path.Combine(target,"node.txt"),node,Utf8);
    }
    static bool Running(string exe){
        foreach(var p in Process.GetProcessesByName("Lumi"))using(p){
            try{if(!p.HasExited && Same(p.MainModule.FileName,exe))return true;}
            catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){}
        }
        return false;
    }
    static bool Stop(string exe,bool optional=false) {
        if (!File.Exists(exe)||!Running(exe))return true;
        Run(exe,"--quit",10000);
        var watch=Stopwatch.StartNew();
        while(Running(exe)&&watch.ElapsedMilliseconds<(optional?2200:5000))Thread.Sleep(115);
        if(!Running(exe))return true;
        if(optional)return false;
        if(exe==LegacyExe)throw new IOException("旧版流光还有未保存的草稿或任务。先保存并退出旧版，再卸载。");
        throw new IOException("请在 Codex 的文件菜单或系统托盘中完全退出后再操作。没有强行关闭任何窗口。");
    }
    static void WarmIndex(string python){
        string dir=Path.Combine(Data,"native");
        Directory.CreateDirectory(dir);
        string index=Path.Combine(dir,"usage-index.json"),prior=Path.Combine(Data,"usage-index.json");
        if(!File.Exists(index)&&File.Exists(prior))File.Copy(prior,index);
        Run(python,"-I -B \""+Path.Combine(App,"stats.py")+"\" --cache \""+dir+"\"",95000);
    }
    static readonly string DataMarker = Path.Combine(Data, ".lumi-data");
    static void Theme(string mode) {
        var themedir=File.Exists(Exe)?App:Legacy;
        var file=Path.Combine(themedir,"native_theme.py");
        if (!File.Exists(file)) return;
        string python=File.ReadAllText(Path.Combine(themedir,"python.txt"),Utf8).Trim();
        if(!File.Exists(python))python=GetPython();
        var line=Run(python,"-I -B \""+file+"\" "+mode+" \""+Data+"\"",40000);
        Log("Native dark palette " + mode + " " + line);
    }
    // The 3.x launcher reads the two view directories only at startup. When the
    // host and plugin are otherwise identical we can leave a running session
    // untouched and install only the new view for the next normal launch.
    static bool SameBytes(string a,string b){
        if(!File.Exists(a)||!File.Exists(b)||new FileInfo(a).Length!=new FileInfo(b).Length)return false;
        return File.ReadAllBytes(a).SequenceEqual(File.ReadAllBytes(b));
    }
    // stats is loaded at watcher startup. Only upgrade the known 3.2.x file,
    // with the same v3 index and an additive, optional field for completed turns.
    static bool KnownStats(string old){
        if(!File.Exists(old)||new FileInfo(old).Length>1000000)return false;
        using(var digest=System.Security.Cryptography.SHA256.Create())
            return BitConverter.ToString(digest.ComputeHash(File.ReadAllBytes(old))).Replace("-","")==
                "FA755D6E0FF1A20249BA6B30712540F21C7B9A0E75498EECD8BA0207C29122D1";
    }
    static readonly string[] Backgrounds = {"abyss.webp","ocean.webp","crystal.webp","tide.webp","aurora.webp"};
    static void UpdateView(string stage,string backup){
        if(!Owned() || !Same(Path.GetDirectoryName(stage),Root) || !Same(Path.GetDirectoryName(backup),Root)
           || !Path.GetFileName(stage).StartsWith("stage-") || !Path.GetFileName(backup).StartsWith("old-")
           || Directory.Exists(backup))throw new IOException("暂存路径无效。");
        CheckTree(stage);CheckTree(App);
        var scripts=new List<string>();
        var expected=FileVersionInfo.GetVersionInfo(Path.Combine(stage,"Lumi.exe")).FileVersion;
        if(expected!="3.0.0.0"||FileVersionInfo.GetVersionInfo(Exe).FileVersion!=expected)
            throw new IOException("启动器版本已变化。请保存工作，完全退出 Codex 后重试。");
        foreach(var file in Directory.EnumerateFiles(stage,"*",SearchOption.AllDirectories)){
            var rel=file.Substring(stage.Length+1);
            var to=Path.GetFullPath(Path.Combine(App,rel));
            if(!to.StartsWith(App+"\\",StringComparison.OrdinalIgnoreCase))throw new IOException("路径异常。");
            if(rel=="Lumi.exe"||SameBytes(file,to))continue;
            var dir=Path.GetDirectoryName(rel);
            var ext=Path.GetExtension(rel);
            bool background=dir=="skin"&&Backgrounds.Contains(Path.GetFileName(rel));
            if(!background&&!(rel=="stats.py"&&KnownStats(to))&&((dir!="skin"&&dir!="client")||(ext!=".css"&&ext!=".cjs"&&ext!=".js")))
                throw new IOException("本次更新还需要替换运行组件。请保存工作，完全退出 Codex 后重试。");
            if(!Directory.Exists(Path.GetDirectoryName(to)))throw new IOException("缺少外观目录，请先退出 Codex 再重新安装。");
            scripts.Add(rel);
        }
        var changed=new List<string>();
        Directory.CreateDirectory(backup);
        try{
            foreach(var rel in scripts.OrderBy(p=>p==@"client\desktop.cjs"?3:p==@"client\paint.cjs"?2:p==@"skin\bundle.cjs"?1:0)){
                var next=Path.Combine(stage,rel);
                var to=Path.Combine(App,rel);
                var previous=Path.Combine(backup,rel);
                Directory.CreateDirectory(Path.GetDirectoryName(previous));
                if(File.Exists(to))File.Replace(next,to,previous);
                else File.Move(next,to);
                changed.Add(rel);
            }
            ConfigureLinks(DirectChoice??!File.Exists(Separate),false);
            Log("Updated view only for next launch. "+changed.Count+" files. Active desktop left open.");
        }catch{
            bool restored=true;
            foreach(var rel in Enumerable.Reverse(changed)){
                try{
                    var to=Path.Combine(App,rel);
                    var previous=Path.Combine(backup,rel);
                    if(File.Exists(previous))File.Replace(previous,to,null);
                    else File.Move(to,Path.Combine(stage,rel));
                }catch{restored=false;}
            }
            if(restored)BestEffort(delegate{DeleteTree(backup);});
            else Log("Rollback needs attention. Retained originals at "+backup);
            throw;
        }
        BestEffort(delegate{DeleteTree(backup);});
    }
    static void Install(bool own,string market,bool plugin) {
        Step("正在检查本机运行环境");
        if(!File.Exists(Alias))throw new IOException("请启用商店版 Codex 的 Windows 应用执行别名 chatgpt-desktop.exe。");
        string python=GetPython(),node=GetNode();
        var stage=Path.Combine(Root,"stage-"+Guid.NewGuid().ToString("N"));
        var backup=Path.Combine(Root,"old-"+Guid.NewGuid().ToString("N"));
        bool moved=false,deployed=false,oldRemoved=false,oldMarketRemoved=false,newMarket=false,registered=false;
        bool applied=false;
        bool legacy=File.Exists(LegacyExe);
        try {
            Step("正在准备原生外观组件");
            Extract(stage,python,node);
            if(own&&plugin&&market==Market&&File.Exists(Exe)&&Running(Exe)){
                Step("正在更新流光，保留已打开的对话");
                UpdateView(stage,backup);
                return;
            }
            if(own&&File.Exists(Exe))Stop(Exe);
            if(own&&legacy){
                Step("正在保护旧版流光中未发送的草稿");
                KeptDrafts=!Stop(LegacyExe,true);
            }
            if(plugin){RemovePlugin();oldRemoved=true;}
            if(market==LegacyMarket){RemoveMarket();oldMarketRemoved=true;}
            if(!own)File.WriteAllText(Marker,MarkerId,Utf8);
            if(!Directory.Exists(Data)){
                Directory.CreateDirectory(Data);
                File.WriteAllText(DataMarker,MarkerId,Utf8);
            }
            if(Directory.Exists(App)){Directory.Move(App,backup);moved=true;}
            Directory.Move(stage,App);deployed=true;
            Run(Exe,"--check",7000);
            Step("正在向 Codex 注册本地插件");
            if(market!=Market){AddMarket(Market);newMarket=true;}
            AddPlugin();registered=true;
            if(!HasPlugin()||CheckMarket()!=Market)throw new IOException("Codex 尚未确认插件已安装。");
            if(!own||(!moved&&!File.Exists(Path.Combine(Legacy,"native_theme.py")))){
                Step("正在配置原生深色配色");
                BestEffort(delegate{Theme("apply");applied=true;});
            }
            Step("正在整理本机用量");
            BestEffort(delegate{WarmIndex(python);});
            ConfigureLinks(DirectChoice??!File.Exists(Separate),false);
            if(moved)BestEffort(delegate{DeleteTree(backup);});
            if(legacy&&!KeptDrafts&&!Running(LegacyExe))BestEffort(delegate{DeleteTree(Legacy);});
            if(KeptDrafts)Log("Legacy drafts kept. Native shortcut installed. Legacy process was not interrupted.");
        }catch{
            if(applied)BestEffort(delegate{Theme("restore");});
            if(registered)BestEffort(RemovePlugin);
            if(newMarket)BestEffort(RemoveMarket);
            if(deployed)BestEffort(delegate{DeleteTree(App);});
            if(moved)BestEffort(delegate{Directory.Move(backup,App);});
            if(oldMarketRemoved)BestEffort(delegate{AddMarket(LegacyMarket);});
            if(oldRemoved)BestEffort(AddPlugin);
            if(!own&&!Directory.Exists(App)&&Owned())BestEffort(Clean);
            throw;
        }finally{BestEffort(delegate{DeleteTree(stage);});}
    }
    static void Clean() {
        if (File.Exists(DataMarker) && File.ReadAllText(DataMarker,Utf8).Trim() == MarkerId) DeleteTree(Data);
        File.Delete(Marker);
    }
    static void Remove(string market,bool plugin) {
        Step("正在退出流光");
        Stop(Exe);Stop(LegacyExe);
        ConfigureLinks(false,true);
        if(File.Exists(Path.Combine(Data,"theme-original.json"))) {
            Step("正在还原原生深色外观");
            Theme("restore");
        }
        Step("正在移除 Codex 本地插件");
        if (plugin) RemovePlugin();
        if (market!=null) RemoveMarket();
        Step("正在清理程序和本地缓存");
        DeleteTree(App);
        if(File.Exists(LegacyExe))DeleteTree(Legacy);
        Clean();
    }
    static void Work() {
        try {
            Log(Uninstall ? "Uninstall" : ShortcutsOnly ? (RestoreShortcuts ? "Restore shortcuts" : "Enable shortcuts") : "Install");
            Step("正在检查 Codex 桌面客户端");
            CheckFolder(Root);
            bool own=Owned();
            if (!own && (Directory.Exists(App) || Directory.Exists(Legacy) || File.Exists(Marker)))
                throw new IOException("检测到未由此安装器创建的程序目录，已保留原文件。");
            if (!own && Uninstall) return;
            CheckTree(Links);
            if(ShortcutsOnly){
                CheckFolder(App);
                if(!own||(!RestoreShortcuts&&!File.Exists(Exe)))throw new IOException("先安装流光，再管理启动入口。");
                if(!RestoreShortcuts){
                    if(!File.Exists(Alias))throw new IOException("请先启用商店版 Codex 的 chatgpt-desktop.exe 应用执行别名。");
                    Cli=GetCli();
                }
                ConfigureLinks(!RestoreShortcuts,false);
                Log("OK");
                return;
            }
            CheckTree(App);CheckTree(Legacy);
            CheckTree(Data);
            Cli=GetCli();
            string market=CheckMarket();bool plugin=HasPlugin();
            if (!own && (market!=null || plugin)) throw new IOException("检测到同名插件或本地市场，已保留原配置。");
            if (Uninstall) Remove(market,plugin);
            else Install(own,market,plugin);
            Log("OK");
        } catch (Exception e) {
            Failure=e.Message;
            Result=e.Data.Contains("exit") ? (int)e.Data["exit"] : 1;
            Log(e.ToString());
        } finally {
            BestEffort(delegate {
                if (Directory.Exists(Root) && !Directory.EnumerateFileSystemEntries(Root).Any()) Directory.Delete(Root,false);
            });
        }
    }
    static int Gui(bool forceInstall) {
        bool exists=File.Exists(Marker);
        bool enabled=exists&&new[]{"desktop-codex","start-codex","desktop-chatgpt","start-chatgpt"}
            .Any(k=>File.Exists(Path.Combine(Links,k+".txt")))&&!File.Exists(Separate);
        const string removal="将还原已备份的快捷方式，移除流光、本地插件和用量缓存。保留原版应用和对话。";
        const string restore="恢复备份的原快捷方式，移除流光创建的直达入口。以后可用桌面「Codex 流光」单独开启美化。当前窗口和外观偏好保持不变。";
        const string direct="将添加桌面和开始菜单「Codex」。已有的「Codex」或「ChatGPT」快捷方式仅在确认指向原版后才会备份并更新。保留商店原入口、任务栏固定项和自启动设置。";
        const string normal="流光通过本机调试管道为原版 Codex 加载深蓝外观、输入增强和本机统计。首次安装会备份深色配色。";
        using (var form = new Form {
            Text=Name, StartPosition=FormStartPosition.CenterScreen, BackColor=Color.FromArgb(8,25,49),
            ForeColor=Color.White, Font=new Font("Microsoft YaHei UI",10), ClientSize=new Size(536,300),
            FormBorderStyle=FormBorderStyle.FixedDialog, MaximizeBox=false, MinimizeBox=false,
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath), AutoScaleMode=AutoScaleMode.Dpi }) {
            var title=new Label { Text=Uninstall ? "卸载流光" : ShortcutsOnly ? (RestoreShortcuts?"恢复原入口":"启用直达") : exists ? "管理流光 3.6.0" : "安装流光 3.6.0", AutoSize=true, Left=24,Top=19,
                Font=new Font("Microsoft YaHei UI",17,FontStyle.Bold) };
            var info=new Label { Left=27,Top=67,Width=482,Height=137, ForeColor=Color.FromArgb(198,221,249),
                Text=Uninstall ? removal : ShortcutsOnly ? (RestoreShortcuts?restore:direct) :
                     normal+"\n\n"+(enabled ? "直达已启用。点「恢复原入口」可以单独撤销快捷方式变更。原版商店入口、任务栏和自启动保持不变。" :
                     File.Exists(Separate)?"已选用独立的「Codex 流光」。点「启用直达」可在桌面和开始菜单直接打开。":direct), AutoEllipsis=true };
            var choose=new CheckBox {Left=30,Top=199,Width=469,Height=27,Checked=!File.Exists(Separate),
                Visible=!Uninstall&&!ShortcutsOnly&&!exists, Text="直接从桌面和开始菜单打开增强版 Codex"};
            choose.CheckedChanged+=delegate{info.Text=normal+"\n\n"+(choose.Checked?direct:"仅创建桌面「Codex 流光」，保留原来的快捷方式。");};
            var progress=new ProgressBar { Visible=false, Left=30,Top=218,Width=476,Height=4,Style=ProgressBarStyle.Marquee };
            Func<string,int,Button> button=delegate(string caption,int left) {
                var b=new Button {Left=left,Top=240,Height=36,Width=109,Text=caption,FlatStyle=FlatStyle.Flat,
                    BackColor=Color.FromArgb(26,55,90),Cursor=Cursors.Hand};
                b.FlatAppearance.BorderSize=0;
                return b;
            };
            var primary=button(Uninstall ? "确认卸载" : ShortcutsOnly?"确认更改":exists ? "更新或重装" : "安装",397);
            primary.BackColor=Color.FromArgb(35,105,185);
            var cancel=button("取消",277);
            var uninstall=button("卸载",30);
            var shortcuts=button(enabled?"恢复原入口":"启用直达",150);
            uninstall.Visible=shortcuts.Visible=exists&&!forceInstall&&!Uninstall&&!ShortcutsOnly;
            form.Controls.AddRange(new Control[]{title,info,choose,progress,primary,cancel,uninstall,shortcuts});
            bool working=false;
            Result=2;
            form.AcceptButton=primary;
            form.CancelButton=cancel;
            form.FormClosing+=delegate(object s,FormClosingEventArgs e) { if (working) e.Cancel=true; };
            cancel.Click+=delegate { form.Close(); };
            uninstall.Click+=delegate {
                Uninstall=true;
                title.Text="卸载流光";
                info.Text=removal;
                uninstall.Visible=shortcuts.Visible=false;
                primary.Text="确认卸载";
            };
            shortcuts.Click+=delegate {
                RestoreShortcuts=enabled;
                ShortcutsOnly=true;
                title.Text=shortcuts.Text;
                info.Text=enabled?restore:direct;
                uninstall.Visible=shortcuts.Visible=false;
                primary.Text="确认更改";
            };
            Step=delegate(string s) { form.Invoke(new Action(delegate { info.Text=s; })); };
            primary.Click+=delegate {
                working=true;
                if(choose.Visible)DirectChoice=choose.Checked;
                primary.Visible=cancel.Visible=uninstall.Visible=shortcuts.Visible=choose.Visible=false;
                progress.Visible=true;
                title.Text=Uninstall ? "正在卸载" : ShortcutsOnly?"正在更改入口":"正在安装";
                var worker=new Thread(delegate() {
                    Result=0;
                    Work();
                    form.BeginInvoke(new Action(delegate {
                        working=false;
                        progress.Visible=false;
                        cancel.Left=primary.Left;
                        cancel.Text="完成";
                        cancel.Visible=true;
                        form.AcceptButton=cancel;
                        title.Text=Result==0 ? Uninstall ? "已卸载流光" : ShortcutsOnly?"已更新启动入口":"已安装流光" : "操作未完成";
                        info.Text=Failure!=null ? Failure + "\n\n详细日志位于 " + LogFile : CompletionText();
                    }));
                });
                worker.SetApartmentState(ApartmentState.STA);
                worker.Start();
            };
            Application.Run(form);
            return Result;
        }
    }
    [STAThread]
    static int Main(string[] args) {
        var switches = new HashSet<string>(args,StringComparer.OrdinalIgnoreCase);
        if (switches.Any(a=>!new[]{"/silent","/uninstall","/install","/shortcuts","/restore-shortcuts"}.Contains(a,StringComparer.OrdinalIgnoreCase)) ||
            switches.Count(a=>!String.Equals(a,"/silent",StringComparison.OrdinalIgnoreCase))>1) return 64;
        Silent=switches.Contains("/silent");
        Uninstall=switches.Contains("/uninstall");
        RestoreShortcuts=switches.Contains("/restore-shortcuts");
        ShortcutsOnly=RestoreShortcuts||switches.Contains("/shortcuts");
        bool first;
        using(var gate=new Mutex(true,@"Local\CodexLumi.Setup.1",out first)) {
            if(!first) { Log("Already running"); return 32; }
            try {
                if(Silent) { Work(); return Result; }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                return Gui(switches.Contains("/install"));
            } catch(Exception e) {
                Log(e.ToString());
                if (!Silent) MessageBox.Show(e.Message,Name,MessageBoxButtons.OK,MessageBoxIcon.Error);
                return 1;
            } finally { gate.ReleaseMutex(); }
        }
    }
}

