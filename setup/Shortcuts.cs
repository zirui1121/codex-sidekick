using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;

// User-initiated shell shortcuts only. Do not change packaged app registration,
// protocol handlers, startup tasks, the taskbar, or the global Codex CLI.
internal static partial class Setup {
    const string AppId="OpenAI.Codex_2p2nqsd0c76g0!App";
    const string ReceiptId="CodexLumi.shortcuts.1";
    const string LegacyText="打开原版 Codex，载入流光深蓝美化与输入增强";
    const string DirectText="通过流光打开原版 Codex · 深蓝外观、输入增强和本机统计";
    static readonly List<string> ActiveLinks=new List<string>();
    static readonly List<string> Untouched=new List<string>();
    static bool Standalone;
    static string CompletionText(){
        string message=Uninstall?"已还原受管理的入口，保留 Codex 对话。":
            ActiveLinks.Count>0?"直接打开"+String.Join("、",ActiveLinks)+" 即可使用流光。":
            Standalone?"从桌面「Codex 流光」打开增强界面。":"已保留现有快捷方式，可再次运行安装器。";
        if(Untouched.Count>0)message+="\n已保留同名或改动过的 "+String.Join("、",Untouched)+"。";
        if(KeptDrafts)message+="\n旧版仍有任务或草稿。请保存后手动退出。";
        else if(!Uninstall&&!RestoreShortcuts)message+="\n若原版已提前启动，请先保存工作，从托盘完全退出后再打开。";
        return message;
    }

    static string Digest(byte[] bytes) {
        if(bytes==null)return "-";
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","");
    }
    static byte[] ReadSmall(string file) {
        FileAttributes flags;
        try{flags=File.GetAttributes(file);}
        catch(FileNotFoundException){return null;}
        catch(DirectoryNotFoundException){return null;}
        if((flags&(FileAttributes.ReparsePoint|FileAttributes.Directory))!=0||new FileInfo(file).Length>1048576)
            throw new IOException("已保留异常的快捷方式或备份。\n"+file);
        return File.ReadAllBytes(file);
    }

    // Recheck immediately before replacing. Files used for a rename are in the
    // same directory as the destination, even on a redirected desktop.
    static void Swap(string path,byte[] before,byte[] after) {
        string folder=Path.GetDirectoryName(path);
        CheckFolder(folder);
        string stage=Path.Combine(folder,".lumi-"+Guid.NewGuid().ToString("N")+".tmp");
        bool made=false;
        try {
            if(after!=null){
                Directory.CreateDirectory(folder);
                using(var f=File.Open(stage,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    made=true;
                    f.Write(after,0,after.Length);
                    f.Flush(true);
                }
            }
            if(Digest(ReadSmall(path))!=Digest(before))throw new IOException("操作期间快捷方式发生了变化，已停止替换。\n"+path);
            if(after==null)File.Delete(path);
            else if(before==null)File.Move(stage,path);
            else File.Replace(stage,path,null);
        } finally {
            if(made&&File.Exists(stage))BestEffort(delegate{File.Delete(stage);});
        }
    }
    sealed class LinkChanges {
        readonly Stack<Action> undo=new Stack<Action>();
        internal void Write(string path,byte[] before,byte[] after) {
            if(Digest(before)==Digest(after))return;
            Swap(path,before,after);
            undo.Push(delegate{Swap(path,after,before);});
        }
        internal void Rollback(){
            // Stop if a user edited an item during rollback. Keep its recovery files.
            while(undo.Count!=0)undo.Pop()();
        }
    }
    static bool Plain(dynamic link){
        string key=(string)link.Hotkey;
        return String.IsNullOrEmpty((string)link.Arguments)&&
               (String.IsNullOrEmpty(key)||key=="None")&&(int)link.WindowStyle==1;
    }
    static bool Official(string file) {
        try{
            dynamic wsh=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link=wsh.CreateShortcut(file);
            if(!Plain(link))return false;
            string target=(string)link.TargetPath;
            if(!String.IsNullOrWhiteSpace(target)){
                var exe=Path.Combine(Path.GetDirectoryName(Cli),@"..\ChatGPT.exe");
                return Same(target,Alias)||(File.Exists(exe)&&Same(target,exe));
            }
            // WSH leaves TargetPath blank for a packaged app link. A matching
            // file name or an empty target alone never proves ownership.
            dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
            dynamic folder=shell.NameSpace(Path.GetDirectoryName(file));
            dynamic item=folder.ParseName(Path.GetFileName(file));
            string id=Convert.ToString(item.ExtendedProperty("System.Link.TargetParsingPath"));
            return String.Equals(id,AppId,StringComparison.OrdinalIgnoreCase);
        }catch(Exception ex){Log("Skipped unrecognized link "+ex.GetType().Name);return false;}
    }
    static bool OldLauncher(string file) {
        try{
            dynamic wsh=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link=wsh.CreateShortcut(file);
            string target=(string)link.TargetPath;
            string args=(string)link.Arguments;
            string key=(string)link.Hotkey;
            if(!String.IsNullOrEmpty(key)&&key!="None"||(int)link.WindowStyle!=1)return false;
            if(Same(target,Exe))return args=="--show"&&(string)link.Description==LegacyText&&Same((string)link.WorkingDirectory,App)
                &&String.Equals((string)link.IconLocation,Exe+",0",StringComparison.OrdinalIgnoreCase);
            return File.Exists(LegacyExe)&&Same(target,LegacyExe)&&(args=="--show"||String.IsNullOrEmpty(args))&&
                ((string)link.Description=="Lumi 流光"||String.IsNullOrEmpty((string)link.Description));
        }catch{return false;}
    }
    static byte[] MakeShortcut(string text,string icon) {
        string tmp=Path.Combine(Links,Guid.NewGuid().ToString("N")+".lnk");
        try{
            dynamic wsh=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link=wsh.CreateShortcut(tmp);
            link.TargetPath=Exe;
            link.Arguments="--show";
            link.WorkingDirectory=App;
            link.Description=text;
            link.IconLocation=icon+",0";
            link.Save();
            dynamic verify=wsh.CreateShortcut(tmp);
            if(!Same((string)verify.TargetPath,Exe)||(string)verify.Arguments!="--show"||(string)verify.Description!=text)
                throw new IOException("无法确认流光快捷方式的目标。");
            return File.ReadAllBytes(tmp);
        }finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
    static string IconForPackage(LinkChanges changes) {
        // Retain the familiar icon without depending on a versioned MSIX path.
        // Never ship a copy of the package icon with the installer.
        var dest=Path.Combine(Links,"package.ico");
        var stamp=dest+".sha256";
        var old=ReadSmall(dest);
        var proof=ReadSmall(stamp);
        if(old!=null)return proof!=null&&Utf8.GetString(proof)==Digest(old)?dest:Exe;
        var file=Path.Combine(Path.GetDirectoryName(Cli),"icon-chatgpt.ico");
        if(!File.Exists(file))return Exe;
        var bytes=ReadSmall(file);
        if(bytes==null||bytes.Length<22||bytes[0]!=0||bytes[1]!=0||bytes[2]!=1||bytes[3]!=0)return Exe;
        if(proof!=null&&Utf8.GetString(proof)!=Digest(bytes))return Exe;
        changes.Write(stamp,proof,Utf8.GetBytes(Digest(bytes)));
        changes.Write(dest,null,bytes);
        return dest;
    }
    static void SkipLink(string label) {
        Untouched.Add(label);
        Log("Preserved foreign or edited shortcut "+label);
    }
    static void Daily(LinkChanges changes,string folder,string name,bool enable) {
        bool desk=folder==Desktop;
        string key=(desk?"desktop-":"start-")+name.ToLowerInvariant();
        string label=(desk?"桌面":"开始菜单")+"「"+name+"」";
        string file=Path.Combine(folder,name+".lnk");
        string record=Path.Combine(Links,key+".txt");
        string backup=Path.Combine(Links,key+".original");
        var previous=ReadSmall(record);
        var original=ReadSmall(backup);
        byte[] current;
        try{current=ReadSmall(file);}
        catch(IOException){SkipLink(label);return;}
        if(previous!=null){
            var fields=Utf8.GetString(previous).Split('\n');
            if(fields.Length!=4||fields[0]!=ReceiptId||fields[1]!=file||fields[2]!=Digest(original)||
               fields[3].Length!=64)throw new IOException("启动入口备份校验失败，已保留文件。\n"+record);
            if(fields[3]==Digest(current)){
                if(enable){ActiveLinks.Add(label);return;}
                changes.Write(file,current,original);
                Log("Restored "+label);
            }else if(fields[2]!=Digest(current)){
                // An edit made after installation belongs to the user.
                SkipLink(label);
                return;
            }
            // The original can already be back after an interrupted restore.
            changes.Write(record,previous,null);
            changes.Write(backup,original,null);
            current=original;
            original=null;
        }
        if(!enable)return;
        if(current==null&&name!="Codex")return;
        if((original!=null&&Digest(current)!=Digest(original))||(current!=null&&!Official(file))){
            SkipLink(label);
            return;
        }
        string icon=(name=="ChatGPT")?IconForPackage(changes):Exe;
        byte[] next=MakeShortcut(DirectText,icon);
        // Store the byte-exact original and its receipt BEFORE the visible link.
        changes.Write(backup,original,current);
        changes.Write(record,null,Utf8.GetBytes(String.Join("\n",ReceiptId,file,Digest(current),Digest(next))));
        changes.Write(file,current,next);
        ActiveLinks.Add(label);
        Log("Enabled "+label+" via Lumi --show");
    }
    static void ConfigureLinks(bool enable,bool removing) {
        if(!Owned())throw new IOException("缺少流光安装标记。");
        if(String.IsNullOrEmpty(Desktop)||String.IsNullOrEmpty(Programs)||Same(Desktop,Programs))
            throw new IOException("找不到当前用户的桌面或开始菜单。");
        CheckFolder(Desktop);CheckFolder(Programs);CheckTree(Links);
        Step(enable?"正在配置桌面与开始菜单入口":"正在恢复原快捷方式");
        Directory.CreateDirectory(Links);
        var changes=new LinkChanges();
        try{
            var option=ReadSmall(Separate);
            if(option!=null&&Utf8.GetString(option)!=ReceiptId)throw new IOException("检测到其他程序的入口配置，已停止操作。");
            foreach(string folder in new[]{Desktop,Programs})
                foreach(string name in new[]{"Codex","ChatGPT"})Daily(changes,folder,name,enable);
            if(!enable&&Untouched.Count==0){
                var icon=Path.Combine(Links,"package.ico");
                var stamp=icon+".sha256";
                var existing=ReadSmall(icon);
                var proof=ReadSmall(stamp);
                if(proof!=null&&Utf8.GetString(proof)==Digest(existing)){
                    changes.Write(icon,existing,null);
                    changes.Write(stamp,proof,null);
                }
            }
            // Migrate the old, installer-generated shortcut only when usable
            // direct entries exist. Opting out recreates the standalone link.
            string old=Path.Combine(Desktop,Name+".lnk");
            byte[] prior=ReadSmall(old);
            Standalone=!removing&&ActiveLinks.Count==0;
            if(prior!=null&&!OldLauncher(old)){
                Standalone=false;
                SkipLink("桌面「"+Name+"」");
            }
            else if(Standalone){
                if(prior==null||!Same(LauncherTarget(old),Exe))
                    changes.Write(old,prior,MakeShortcut(LegacyText,Exe));
            }else changes.Write(old,prior,null);
            changes.Write(Separate,option,enable||removing?null:Utf8.GetBytes(ReceiptId));
            if(Standalone)Log("Standalone launcher retained");
        }catch{
            BestEffort(changes.Rollback);
            throw;
        }finally{
            BestEffort(delegate{if(!Directory.EnumerateFileSystemEntries(Links).Any())Directory.Delete(Links,false);});
        }
    }
    static string LauncherTarget(string path){
        dynamic wsh=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        return (string)wsh.CreateShortcut(path).TargetPath;
    }
}
