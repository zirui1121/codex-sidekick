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
[assembly: AssemblyVersion("2.0.0.0")]

internal static class Setup {
    const string Name = "Codex 流光";
    const string PluginId = "codex-lumi@lumi-local";
    const string MarkerId = "CodexLumi.setup.1";
    static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string Root = Path.Combine(Local, "CodexLumi");
    static readonly string App = Path.Combine(Root, "app");
    static readonly string Data = Path.Combine(Root, "data");
    static readonly string Marker = Path.Combine(Root, ".lumi-installed");
    static readonly string Exe = Path.Combine(App, "Lumi.exe");
    static readonly string Market = Path.Combine(App, "marketplace");
    static readonly string Link = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Name + ".lnk");
    static readonly string LogFile = Path.Combine(Path.GetTempPath(), "CodexLumi-setup.log");
    static readonly Encoding Utf8 = new UTF8Encoding(false);
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8388608 };
    static string Cli;
    static bool Silent, Uninstall;
    static int Result;
    static string Failure;
    static Action<string> Step = delegate(string s) { };
    static void Log(string line) {
        try { File.AppendAllText(LogFile, DateTime.Now.ToString("s") + "  " + line + Environment.NewLine, Utf8); }
        catch { }
    }
    static bool Same(string a, string b) {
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
            !(leaf == "app" || leaf == "data" || leaf.StartsWith("stage-") || leaf.StartsWith("old-")))
            throw new IOException("拒绝清理安装目录以外的路径。");
        CheckFolder(Root);
        if ((leaf == "app" || leaf == "data") && !Owned()) throw new IOException("安装标记丢失。");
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
    static bool CheckMarket() {
        foreach (var r in Rows("marketplace list","marketplaces")) {
            if (Convert.ToString(r["name"]) != "lumi-local") continue;
            if (!Same(Convert.ToString(r["root"]),Market)) throw new IOException("此电脑已有同名的 lumi-local 插件市场，已保留原配置。");
            return true;
        }
        return false;
    }
    static bool HasPlugin() {
        return Rows("list --marketplace lumi-local","installed").Any(r=>Convert.ToString(r["pluginId"]) == PluginId);
    }
    static void AddMarket() { Codex("marketplace add \"" + Market + "\""); }
    static void AddPlugin() { Codex("add " + PluginId); }
    static void RemovePlugin() { Codex("remove " + PluginId); }
    static void RemoveMarket() { Codex("marketplace remove lumi-local"); }
    static void Extract(string target,string python) {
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
        if(!File.Exists(Path.Combine(target,"Lumi.exe")) || !File.Exists(mp) || !File.Exists(mcp) ||
           !File.Exists(Path.Combine(target,"service.py")) || !File.Exists(Path.Combine(target,@"ui\index.html")) ||
           !File.Exists(Path.Combine(target,@"runtimes\win-x64\native\WebView2Loader.dll")))
            throw new IOException("安装包缺少必要文件。");
        var config=File.ReadAllText(mcp,Utf8);
        if(!config.Contains("__PYTHON__") || !config.Contains("__APP__")) throw new IOException("安装包中的 MCP 配置缺少路径占位符。");
        config=config.Replace("__PYTHON__",python.Replace('\\','/')).Replace("__APP__",App.Replace('\\','/'));
        Json.DeserializeObject(config);
        File.WriteAllText(mcp,config,Utf8);
        File.WriteAllText(Path.Combine(target,"python.txt"),python,Utf8);
    }
    // Called only on the STA thread hosting the installer.
    static void Shortcut(string operation) {
        if (!File.Exists(Link) && operation != "create") return;
        if (File.Exists(Link) && (File.GetAttributes(Link) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("桌面快捷方式路径异常。");
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link=shell.CreateShortcut(Link);
        if (File.Exists(Link) && !Same((string)link.TargetPath,Exe)) {
            if (operation=="delete") return;
            throw new IOException("桌面已有同名快捷方式，已保留原文件。");
        }
        if(operation=="delete") { File.Delete(Link); return; }
        if(operation=="create") {
            link.TargetPath=Exe;
            link.Arguments="--show";
            link.WorkingDirectory=App;
            link.Description="Lumi 流光 · 深海蓝工作台";
            link.IconLocation=Exe + ",0";
            link.Save();
        }
    }
    static void Stop() {
        if (!File.Exists(Exe)) return;
        Run(Exe, "--quit", 12000);
        var watch=Stopwatch.StartNew();
        while(true) {
            bool active=false;
            foreach(var p in Process.GetProcessesByName("Lumi")) {
                using(p) {
                    try {if(!p.HasExited && Same(p.MainModule.FileName,Exe)) active=true;}
                    catch (InvalidOperationException) { } catch (System.ComponentModel.Win32Exception) { }
                }
            }
            if (!active) return;
            if (watch.ElapsedMilliseconds > 8000) throw new IOException("流光仍在运行。请先保留草稿并等待任务结束，然后从托盘退出流光再试。");
            Thread.Sleep(100);
        }
    }
    static void Start() {
        using(var p=Process.Start(new ProcessStartInfo(Exe,"--background") { UseShellExecute=false, WorkingDirectory=App, CreateNoWindow=true })) {
            if(p.WaitForExit(650) && p.ExitCode!=0) throw new IOException("流光未能正常启动。");
        }
    }
    static readonly string DataMarker = Path.Combine(Data, ".lumi-data");
    static void Theme(string mode) {
        var file=Path.Combine(App,"native_theme.py");
        if (!File.Exists(file)) return;
        string python=File.ReadAllText(Path.Combine(App,"python.txt"),Utf8).Trim();
        if(!File.Exists(python))python=GetPython();
        var line=Run(python,"-I -B \""+file+"\" "+mode+" \""+Data+"\"",40000);
        Log("Native dark palette " + mode + " " + line);
    }
    static void Install(bool own,bool market,bool plugin) {
        Step("正在检查 Python 运行环境");
        var runtimes=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"dotnet\shared\Microsoft.WindowsDesktop.App");
        if(!Directory.Exists(runtimes)||!Directory.GetDirectories(runtimes,"8.*").Any())
            throw new IOException("需要 Microsoft .NET 8 桌面运行时 x64。");
        var python = GetPython();
        Shortcut("check");
        var stage=Path.Combine(Root,"stage-"+Guid.NewGuid().ToString("N"));
        var backup=Path.Combine(Root,"old-"+Guid.NewGuid().ToString("N"));
        bool moved=false, deployed=false, oldRemoved=false, madeLink=false, stopped=false, registered=false;
        try {
            Step("正在准备程序和本地插件");
            Extract(stage,python);
            if (own) { Step("正在退出旧版流光"); Stop(); stopped=true; }
            if (plugin) { RemovePlugin(); oldRemoved=true; }
            if (!own) {
                File.WriteAllText(Marker,MarkerId,Utf8);
                if (!Directory.Exists(Data)) {
                    Directory.CreateDirectory(Data);
                    File.WriteAllText(DataMarker,MarkerId,Utf8);
                }
            }
            if (Directory.Exists(App)) { Directory.Move(App,backup); moved=true; }
            Directory.Move(stage,App);
            deployed=true;
            Step("正在向 Codex 注册本地插件");
            if (!market) AddMarket();
            AddPlugin();
            registered=true;
            if (!HasPlugin()) throw new IOException("Codex 尚未确认插件已安装。");
            madeLink=!File.Exists(Link);
            Shortcut("create");
            if(!own || !File.Exists(Path.Combine(backup,"native_theme.py"))) {
                Step("正在配置原生深色外观");
                BestEffort(delegate { Theme("apply"); });
            }
            Step("正在启动流光");
            Start();
            if (moved) BestEffort(delegate { DeleteTree(backup); });
        } catch {
            if (madeLink) BestEffort(delegate { Shortcut("delete"); });
            if (deployed) {
                if (!own) BestEffort(delegate { Theme("restore"); });
                if (registered) BestEffort(RemovePlugin);
                if (!market) BestEffort(delegate { if (CheckMarket()) RemoveMarket(); });
                BestEffort(delegate { DeleteTree(App); });
            }
            if (moved) BestEffort(delegate { Directory.Move(backup,App); });
            if (oldRemoved && File.Exists(Exe)) BestEffort(AddPlugin);
            if (stopped && File.Exists(Exe)) BestEffort(Start);
            if (!own && !Directory.Exists(App) && Owned()) BestEffort(Clean);
            throw;
        } finally {
            BestEffort(delegate { DeleteTree(stage); });
        }
    }
    static void Clean() {
        if (File.Exists(DataMarker) && File.ReadAllText(DataMarker,Utf8).Trim() == MarkerId) DeleteTree(Data);
        File.Delete(Marker);
    }
    static void Remove(bool market,bool plugin) {
        Step("正在退出流光");
        Stop();
        if(File.Exists(Path.Combine(Data,"theme-original.json"))) {
            Step("正在还原原生深色外观");
            Theme("restore");
        }
        Step("正在移除 Codex 本地插件");
        if (plugin) RemovePlugin();
        if (market) RemoveMarket();
        Step("正在清理程序和本地缓存");
        Shortcut("delete");
        DeleteTree(App);
        Clean();
    }
    static void Work() {
        try {
            Log(Uninstall ? "Uninstall" : "Install");
            Step("正在检查 Codex 桌面客户端");
            CheckFolder(Root);
            bool own=Owned();
            if (!own && (Directory.Exists(App) || File.Exists(Marker)))
                throw new IOException("检测到未由此安装器创建的程序目录，已保留原文件。");
            if (!own && Uninstall) return;
            CheckTree(App);
            CheckTree(Data);
            Cli=GetCli();
            bool market=CheckMarket(), plugin=HasPlugin();
            if (!own && (market || plugin)) throw new IOException("检测到同名插件或本地市场，已保留原配置。");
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
        using (var form = new Form {
            Text=Name, StartPosition=FormStartPosition.CenterScreen, BackColor=Color.FromArgb(8,25,49),
            ForeColor=Color.White, Font=new Font("Microsoft YaHei UI",10), ClientSize=new Size(478,242),
            FormBorderStyle=FormBorderStyle.FixedDialog, MaximizeBox=false, MinimizeBox=false,
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath), AutoScaleMode=AutoScaleMode.Dpi }) {
            var title=new Label { Text=Uninstall ? "卸载流光" : exists ? "管理流光" : "安装流光", AutoSize=true, Left=24,Top=19,
                Font=new Font("Microsoft YaHei UI",17,FontStyle.Bold) };
            var info=new Label { Left=27,Top=72,Width=425,Height=108, ForeColor=Color.FromArgb(198,221,249),
                Text=Uninstall ? "将移除深海蓝工作台、本地插件、快捷方式和流光缓存。若原生深色配色仍由流光设置，将自动还原。保留 Codex 对话。" :
                     "安装深海蓝工作台、Codex 本地插件和桌面快捷方式。首次安装会备份并更新原生深色配色，可在设置中还原。\n\n" + App, AutoEllipsis=true };
            var progress=new ProgressBar { Visible=false, Left=30,Top=165,Width=418,Height=4,Style=ProgressBarStyle.Marquee };
            Func<string,int,Button> button=delegate(string caption,int left) {
                var b=new Button {Left=left,Top=187,Height=34,Width=98,Text=caption,FlatStyle=FlatStyle.Flat,
                    BackColor=Color.FromArgb(26,55,90),Cursor=Cursors.Hand};
                b.FlatAppearance.BorderSize=0;
                return b;
            };
            var primary=button(Uninstall ? "确认卸载" : exists ? "重新安装" : "安装",350);
            primary.BackColor=Color.FromArgb(35,105,185);
            var cancel=button("取消",242);
            var uninstall=button("卸载",30);
            uninstall.Visible=exists && !forceInstall && !Uninstall;
            form.Controls.AddRange(new Control[]{title,info,progress,primary,cancel,uninstall});
            bool working=false;
            Result=2;
            form.AcceptButton=primary;
            form.CancelButton=cancel;
            form.FormClosing+=delegate(object s,FormClosingEventArgs e) { if (working) e.Cancel=true; };
            cancel.Click+=delegate { form.Close(); };
            uninstall.Click+=delegate {
                Uninstall=true;
                title.Text="卸载流光";
                info.Text="将移除深海蓝工作台、本地插件、快捷方式和流光缓存。若原生深色配色仍由流光设置，将自动还原。保留 Codex 对话。";
                uninstall.Visible=false;
                primary.Text="确认卸载";
            };
            Step=delegate(string s) { form.Invoke(new Action(delegate { info.Text=s; })); };
            primary.Click+=delegate {
                working=true;
                primary.Visible=cancel.Visible=uninstall.Visible=false;
                progress.Visible=true;
                title.Text=Uninstall ? "正在卸载" : "正在安装";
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
                        title.Text=Result==0 ? Uninstall ? "已卸载流光" : "已安装流光" : "操作未完成";
                        info.Text=Failure!=null ? Failure + "\n\n详细日志位于 " + LogFile :
                          Uninstall ? "已完成清理，Codex 对话已保留。" :
                          "流光已启动。双击桌面上的「Codex 流光」打开深海蓝工作台。原生配色和插件可在下次启动 Codex 时加载。\n\n再次运行此程序即可卸载。";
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
        if (switches.Any(a=>!new[]{"/silent","/uninstall","/install"}.Contains(a,StringComparer.OrdinalIgnoreCase)) ||
            (switches.Contains("/install") && switches.Contains("/uninstall"))) return 64;
        Silent=switches.Contains("/silent");
        Uninstall=switches.Contains("/uninstall");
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

