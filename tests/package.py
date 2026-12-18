"""Install, upgrade and uninstall in a temporary profile using the shipped scripts.
The current user's shortcut, app process, Codex settings and plugins are isolated.
"""
import os,sys,shutil,subprocess,json,tomllib,uuid,pathlib
P=pathlib.Path
root=P(__file__).resolve().parents[1]
src=max((root/'build').glob('app-*'),key=lambda s:s.stat().st_mtime)
test=root/'lab'/('install-'+uuid.uuid4().hex[:8])
test.mkdir()
profile=test/'用户 files';profile.mkdir()
home=profile/'.codex';home.mkdir()
data=profile/'CodexLumi/data'
repo=test/'package'
shutil.copytree(src,repo)
setup=test/'setup'
setup.mkdir()
shutil.copy2(root/'setup/build.ps1',setup/'build.ps1')
template=(root/'setup/Setup.cs').read_text('utf-8-sig')
assert template.count('Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)')==1
assert template.count('Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)')==1
template=template.replace('Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)', '@"'+str(profile)+'"')
template=template.replace('Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)', '@"'+str(profile)+'"')
template=template.replace('Path.GetTempPath(), "CodexLumi-setup.log"','Local, "CodexLumi-setup.log"')
(setup/'Setup.cs').write_text(template,encoding='utf8')
stub=test/'Demo.cs'
stub.write_text('class Demo {static int Main(string[] a){return a.Length==1 && (a[0]=="--quit"||a[0]=="--background")?0:3;}}',encoding='utf-8')
csc=P(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
subprocess.run([str(csc),'/nologo','/target:winexe','/out:'+str(repo/'Lumi.exe'),str(stub)],check=True)
config=home/'config.toml'
config.write_text('[desktop]\nappearanceTheme = "dark"\n[desktop.appearanceDarkChromeTheme]\ncontrast = 48\nsurface = "#122131"\n',encoding='utf8')
def setting():
 return tomllib.loads(config.read_text('utf8'))['desktop']
initial=setting()
env=dict(os.environ)
env['CODEX_HOME']=str(home)
env.pop('CODEX_THREAD_ID',None)
env['TEMP']=env['TMP']=str(test)
out=test/'Setup check.exe'
subprocess.run(['pwsh','-NoLogo','-NoProfile','-File',str(setup/'build.ps1'),'-Payload',str(repo),'-OutFile',str(out)],check=True,env=env,stdout=subprocess.DEVNULL)
def run(mode):
 r=subprocess.run([str(out),'/silent',mode],cwd=str(test),env=env,timeout=110)
 print(mode,r.returncode,flush=True)
 if r.returncode:
    print((profile/'CodexLumi-setup.log').read_text('utf8')[-1300:])
    raise RuntimeError('installer failed')
print('profile',test.name,flush=True)
run('/install')
assert (profile/'Codex 流光.lnk').is_file()
assert (data/'theme-original.json').is_file()
assert (profile/'CodexLumi/app/ui/controls.js').exists()
assert setting()['appearanceDarkChromeTheme']==json.loads((root/'client/theme.json').read_bytes())
(data/'glass-options.json').write_text('{"simple":true}',encoding='utf-8')
assert (home/'plugins/cache/lumi-local/codex-lumi/2.0.0/.mcp.json').is_file()
run('/install')
assert (data/'glass-options.json').is_file()
run('/uninstall')
assert not (profile/'Codex 流光.lnk').exists()
assert not (profile/'CodexLumi/app').exists() and not data.exists()
assert setting()==initial
print('PASS temporary install/upgrade/uninstall and exact palette restoration',flush=True)
