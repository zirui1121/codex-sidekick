"""Install, upgrade and uninstall in a temporary profile using the shipped scripts.
The current user's shortcut, app process, Codex settings and plugins are isolated.
"""
import os,sys,shutil,subprocess,json,tomllib,uuid,pathlib
P=pathlib.Path
root=P(__file__).resolve().parents[1]
src=max((root/'build').glob('app-*'),key=lambda s:s.stat().st_mtime)
test=root/'lab'/('install-'+uuid.uuid4().hex[:8])
test.mkdir(parents=True)
profile=test/'用户 files';profile.mkdir()
home=profile/'.codex';home.mkdir()
data=profile/'CodexLumi/data'
repo=test/'package'
shutil.copytree(src,repo)
setup=test/'setup'
setup.mkdir()
shutil.copy2(root/'setup/build.ps1',setup/'build.ps1')
shortcuts=(root/'setup/Shortcuts.cs').read_text('utf-8-sig')
assert 'Environment.GetFolderPath' not in shortcuts
(setup/'Shortcuts.cs').write_text(shortcuts,encoding='utf8')
template=(root/'setup/Setup.cs').read_text('utf-8-sig')
assert template.count('Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)')==1
assert template.count('Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)')==1
assert template.count('Environment.GetFolderPath(Environment.SpecialFolder.Programs)')==1
programs=profile/'Programs'
programs.mkdir()
template=template.replace('Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)', '@"'+str(profile)+'"')
template=template.replace('Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)', '@"'+str(profile)+'"')
template=template.replace('Environment.GetFolderPath(Environment.SpecialFolder.Programs)', '@"'+str(programs)+'"')
assert 'SpecialFolder.DesktopDirectory' not in template and 'SpecialFolder.Programs' not in template
template=template.replace('Path.Combine(Local,@"Microsoft', 'Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"Microsoft')
template=template.replace('Path.GetTempPath(), "CodexLumi-setup.log"','Local, "CodexLumi-setup.log"')
(setup/'Setup.cs').write_text(template,encoding='utf8')
config=home/'config.toml'
config.write_text('[desktop]\nappearanceTheme = "dark"\n[desktop.appearanceDarkChromeTheme]\ncontrast = 48\nsurface = "#122131"\n',encoding='utf8')
def setting():
 return tomllib.loads(config.read_text('utf8'))['desktop']
initial=setting()
env=dict(os.environ)
env['CODEX_HOME']=str(home)
env.pop('CODEX_THREAD_ID',None)
scratch=test/'temp';scratch.mkdir()
env['TEMP']=env['TMP']=str(scratch)
out=test/'Setup check.exe'
subprocess.run(['pwsh','-NoLogo','-NoProfile','-File',str(setup/'build.ps1'),'-Payload',str(repo),'-OutFile',str(out)],check=True,env=env,stdout=subprocess.DEVNULL)
def run(mode):
 r=subprocess.run([str(out),'/silent',mode],cwd=str(test),env=env,timeout=110)
 print(mode,r.returncode,flush=True)
 if r.returncode:
    print((profile/'CodexLumi-setup.log').read_text('utf8')[-1300:])
    raise RuntimeError('installer failed')
print('profile',test.name,flush=True)
legacy='--busy' in sys.argv
app=profile/'CodexLumi/app'
standalone=profile/'Codex 流光.lnk'
package=profile/'ChatGPT.lnk'
direct=profile/'Codex.lnk'
start=programs/'Codex.lnk'
foreign=programs/'ChatGPT.lnk'
records=profile/'CodexLumi/shortcuts'
host=profile/'CodexLumi/native/Lumi.exe'
def ps(script,**kw):
    return subprocess.check_output(['pwsh','-NoProfile','-NonInteractive','-Command',
        "$ErrorActionPreference='Stop';$w=New-Object -ComObject WScript.Shell;"+script],
        cwd=test,env={**env,**{k:str(v) for k,v in kw.items()}}).decode('utf-8-sig').strip()
def check_direct():
    links=json.loads(ps('''@($env:LINK1,$env:LINK2,$env:LINK3)|ForEach-Object {
        $l=$w.CreateShortcut($_)
        [pscustomobject]@{path=$l.TargetPath;args=$l.Arguments;dir=$l.WorkingDirectory;description=$l.Description;icon=$l.IconLocation}
    }|ConvertTo-Json -Compress''',LINK1=direct,LINK2=start,LINK3=package))
    for l in links:
        assert P(l['path'])==host and l['args']=='--show' and P(l['dir'])==host.parent and '流光' in l['description'],l
    assert (records/'desktop-chatgpt.original').read_bytes()==original_package
    assert foreign.read_bytes()==original_foreign and not standalone.exists()
def check_restored():
    assert not direct.exists() and not start.exists()
    assert standalone.is_file() and package.read_bytes()==original_package
    assert original_foreign==foreign.read_bytes()
    assert P(ps('$w.CreateShortcut($env:LINK1).TargetPath',LINK1=standalone))==host
def shortcut_bytes():
    return {f:f.read_bytes() for f in [direct,start,package,standalone,foreign,*records.glob('*')] if f.is_file()}
def fail(mode,code=None):
    p=subprocess.run([str(out),'/silent',*mode.split()],env=env,cwd=test,timeout=35)
    assert p.returncode!=0 and (code==None or p.returncode==code),(mode,p.returncode)
# Optional fixture for Windows AppsFolder links where WSH reports a blank target.
# Only a copy of this fixture in the disposable test directory is modified.
if env.get('LUMI_TEST_PACKAGE_LINK'):
    shutil.copyfile(env['LUMI_TEST_PACKAGE_LINK'],package)
    assert ps('''$s=New-Object -ComObject Shell.Application;
        $s.NameSpace($env:TESTDESK).ParseName("ChatGPT.lnk").ExtendedProperty("System.Link.TargetParsingPath")''',
        TESTDESK=profile)=='OpenAI.Codex_2p2nqsd0c76g0!App'
else:
    ps('''$l=$w.CreateShortcut($env:LINK1)
        $l.TargetPath=Join-Path (Get-AppxPackage OpenAI.Codex).InstallLocation 'app/ChatGPT.exe'
        $l.Save()''',LINK1=package)
ps('''$l=$w.CreateShortcut($env:LINK1)
    $l.TargetPath=Join-Path (Get-AppxPackage OpenAI.Codex).InstallLocation 'app/ChatGPT.exe'
    $l.Arguments="--user-defined"
    $l.Save()''',LINK1=foreign)
original_package=package.read_bytes()
original_foreign=foreign.read_bytes()
fail('/shortcuts /uninstall',64)
fail('/shortcuts')
if legacy:
    # A running v2 guard refuses to exit until a simulated unsaved draft is saved.
    app.mkdir(parents=True);data.mkdir(parents=True,exist_ok=True)
    marker='CodexLumi.setup.1'
    (app.parent/'.lumi-installed').write_text(marker)
    (data/'.lumi-data').write_text(marker)
    (data/'theme-original.json').write_text(json.dumps({'previous':initial['appearanceDarkChromeTheme']}))
    (app/'native_theme.py').write_text('# simulated old version')
    shutil.copytree(repo/'marketplace',app/'marketplace')
    bundle=app/'marketplace/plugins/codex-lumi'
    mcp=bundle/'.mcp.json'
    mcp.write_text(mcp.read_text().replace('__PYTHON__',P(sys.executable).as_posix()).replace('__APP__',app.as_posix()))
    meta=bundle/'.codex-plugin/plugin.json'
    meta.write_text(meta.read_text(encoding='utf-8').replace('3.0.0','2.0.0'),encoding='utf-8')
    source=test/'Unsaved.cs'
    source.write_text('using System;using System.IO;using System.Threading;class Unsaved {static void Main(string[] a) { if(a.Length>0)return;var until=DateTime.UtcNow.AddSeconds(85);while(!File.Exists("saved") && DateTime.UtcNow<until)Thread.Sleep(100);}}')
    csc=P(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    subprocess.run([str(csc),'/nologo','/target:winexe','/out:'+str(app/'Lumi.exe'),str(source)],check=True)
    for args in [['marketplace','add',str(app/'marketplace')],['add','codex-lumi@lumi-local']]:
        subprocess.run(['codex','plugin',*args,'--json'],env=env,cwd=test,check=True,stdout=subprocess.DEVNULL)
    cmd='$w=New-Object -ComObject WScript.Shell;$l=$w.CreateShortcut("'+str(profile/'Codex 流光.lnk')+'");$l.TargetPath="'+str(app/'Lumi.exe')+'";$l.Save()'
    subprocess.run(['pwsh','-NoProfile','-Command',cmd],check=True,cwd=test,env=env)
    subprocess.run([sys.executable,'-B','-I',str(repo/'native_theme.py'),'apply',str(data)],cwd=test,env=env,check=True)
    (data/'theme-original.json').write_text(json.dumps({'previous':initial['appearanceDarkChromeTheme']}))
    old=subprocess.Popen([str(app/'Lumi.exe')],cwd=str(test),env=env,creationflags=subprocess.CREATE_NO_WINDOW)
run('/install')
if legacy:
    assert old.poll() is None and (app/'Lumi.exe').is_file()
    cmd='(New-Object -ComObject WScript.Shell).CreateShortcut("'+str(direct)+'").TargetPath'
    assert P(subprocess.check_output(['pwsh','-NoProfile','-Command',cmd],env=env).decode('utf-8-sig').strip())==app.parent/'native/Lumi.exe'
    assert 'Legacy drafts kept' in (profile/'CodexLumi-setup.log').read_text('utf8')
    (test/'saved').touch();old.wait(timeout=8)
    print("PASS guarded v2 draft process kept during migration",flush=True)
check_direct()
print('PASS desktop, Start, verified package shortcut, preserved custom arguments',flush=True)
assert (data/'theme-original.json').is_file()
assert (profile/'CodexLumi/native/skin/editor.js').exists()
assert (data/'native/usage.json').exists()
assert not (profile/'CodexLumi/native/service.py').exists()
assert setting()['appearanceDarkChromeTheme']==json.loads((root/'client/theme.json').read_bytes())
(data/'glass-options.json').write_text('{"simple":true}',encoding='utf-8')
assert (home/'plugins/cache/lumi-local/codex-lumi/3.0.0/.mcp.json').is_file()
before_shortcuts=shortcut_bytes()
run('/shortcuts')
assert shortcut_bytes()==before_shortcuts
with start.open('rb') as locked:
    fail('/restore-shortcuts')
assert shortcut_bytes()==before_shortcuts
print('PASS idempotent shortcuts and rollback when Start menu link is locked',flush=True)
run('/restore-shortcuts')
check_restored()
if '--active' not in sys.argv:
    run('/install')
    check_restored()
    run('/shortcuts')
    check_direct()
    print('PASS exact restore, opt-out preserved on upgrade and enabled again',flush=True)
if '--active' in sys.argv:
    # Simulate the previous release with just a standalone icon and no preference.
    (records/'separate.txt').unlink()
    import time
    # No communication with an already running production host. Test the live
    # branch with a disposable process in this test's private install tree.
    target=profile/'CodexLumi/native'
    assert target.resolve().is_relative_to(test.resolve()) and not legacy
    src=test/'Session.cs'
    src.write_text('''using System;
using System.IO;
using System.Threading;
using System.Reflection;
[assembly: AssemblyVersion("3.0.0.0")]
class Session {
 static void Main(string[] a) {
   if(a.Length>0)return;
   var until=DateTime.UtcNow.AddSeconds(90);
   if(File.Exists("lock")){
     using(var f=File.OpenRead(@"client\\desktop.cjs")){
       File.WriteAllText("ready","1");
       while(!File.Exists("release")&&DateTime.UtcNow<until)Thread.Sleep(65);
     }
   }
   File.WriteAllText("ok","1");
   while(!File.Exists("finished")&&DateTime.UtcNow<until)Thread.Sleep(65);
 }
}''', encoding='utf-8')
    csc=P(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    subprocess.run([str(csc),'/nologo','/target:winexe','/out:'+str(target/'Lumi.exe'),str(src)],check=True)
    oldFiles=['skin/runtime.js','skin/shell.css','skin/light.js','skin/edge.js',
              'skin/panel.js','skin/panel.css','client/paint.cjs','client/desktop.cjs']
    for name in oldFiles:
        (target/name).write_text('/* v3.0 '+name+' */',encoding='ascii')
    additions=['skin/'+item for item in ('reading.js','environments.js','gallery.cjs','aurora.webp','crystal.webp','ocean.webp','tide.webp')]
    additions+=['client/books.cjs','client/limits.cjs','skin/stream.js','skin/sidebar.js','skin/desk.js','skin/desk.css','skin/conversation.css']
    additions+=['skin/'+item for item in ('extract.js','clippings.js','clippings.css','notation.js','katex.min.js')]
    additions+=['client/turns.cjs','skin/reference.js','skin/compare.js','skin/figures.js','skin/figures.css','skin/rounds.js','skin/rounds.css']
    additions+=['skin/'+item for item in ('dot.js','dot.css','chat.js','tokens.js','vocab.cjs')]
    prior=os.environ.get('LUMI_TEST_PRIOR_STATS')
    if prior:
        import hashlib
        old=P(prior).read_bytes()
        assert hashlib.sha256(old).hexdigest()=='fa755d6e0ff1a20249ba6b30712540f21c7b9a0e75498eecd8ba0207c29122d1'
        (target/'stats.py').write_bytes(old)
        oldFiles.append('stats.py')
    for name in additions:
        (target/name).rename(test/('withheld-'+P(name).name))
    def snapshot():
        return {str(n.relative_to(target)):n.read_bytes() for n in target.rglob('*') if n.is_file() and n.suffix in ('.js','.cjs','.css','.py','.exe','.webp')}
    original=snapshot()
    prefs=data/'native/native-options.json'
    prefs.write_text('{"period":"30","height":175,"eco":false,"spectrum":false,"scene":"ocean"}',encoding='ascii')
    beforePrefs=prefs.read_bytes()
    configBefore=config.read_bytes()
    (target/'lock').touch()
    fake=subprocess.Popen([str(target/'Lumi.exe')],cwd=target,env=env,creationflags=subprocess.CREATE_NO_WINDOW)
    def marker(name):
        for _ in range(100):
            if (target/name).exists():return
            time.sleep(.07)
        raise AssertionError('fake process did not signal '+name)
    try:
        marker('ready')
        before=(target/'stats.py').read_bytes()
        (target/'stats.py').write_bytes(before+b'\n# unexpected local edits\n')
        fail('/install')
        assert (target/'stats.py').read_bytes()==before+b'\n# unexpected local edits\n'
        (target/'stats.py').write_bytes(before)
        assert snapshot()==original
        print('PASS unrecognized stats module is preserved',flush=True)
        fail('/install')
        assert fake.poll() is None
        check_restored()
        assert snapshot()==original and configBefore==config.read_bytes() and prefs.read_bytes()==beforePrefs
        print('PASS locked view update rolled back, no host interruption',flush=True)
        (target/'release').touch()
        marker('ok')
        run('/install')
        check_direct()
        assert fake.poll() is None
        assert configBefore==config.read_bytes() and prefs.read_bytes()==beforePrefs
        assert 'Updated view only for next launch' in (profile/'CodexLumi-setup.log').read_text('utf-8')
        for name in oldFiles+additions:
            assert (target/name).read_bytes()==(repo/name).read_bytes()
        print('PASS running 3.x process preserved, backgrounds installed and settings unchanged',flush=True)
        before_abort=shortcut_bytes()
        fail('/uninstall')
        assert fake.poll() is None and shortcut_bytes()==before_abort
        print('PASS refused live uninstall leaves launchers intact',flush=True)
    finally:
        (target/'release').touch()
        (target/'finished').touch()
        fake.wait(timeout=8)
run('/install')
check_direct()
assert (data/'glass-options.json').is_file()
if legacy:
    assert not app.exists()
    # Post-install user changes must survive both upgrade and uninstall.
    shutil.copyfile(foreign,direct)
    run('/shortcuts')
    assert direct.read_bytes()==original_foreign
run('/uninstall')
assert package.read_bytes()==original_package and foreign.read_bytes()==original_foreign
assert not start.exists()
assert (direct.read_bytes()==original_foreign if legacy else not direct.exists())
assert not (profile/'Codex 流光.lnk').exists()
assert not (profile/'CodexLumi/native').exists() and not data.exists()
assert setting()==initial
print('PASS temporary install/upgrade/uninstall and exact palette restoration',flush=True)
