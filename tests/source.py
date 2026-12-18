"""Build a small source archive from explicit release inputs, omitting every profile."""
from pathlib import Path
import sys,zipfile,hashlib,os
root=Path(__file__).resolve().parents[1]
target=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root/'Lumi-Source.zip'
def files():
    for name in ('README.md','Lumi-使用说明.md','Lumi-Deep-Blue.txt','bridge.py','check_bridge.py','host.py','build.ps1','setup/build.ps1','setup/Setup.cs','stats/stats.py','stats/test_stats.py','dash/Dashboard.cs','client/native_theme.py','client/transport.py','client/service.py','client/theme.json','lab/art.js','lab/art.py','lab/art.html','lab/icon.py','lab/vendor.cjs'):
        yield root/name
    for f in (root/'lumi').iterdir():
        if f.is_file() and f.suffix in ('.cs','.csproj','.ico','.manifest'):yield f
    for f in (root/'tests').iterdir():
        if f.is_file() and f.suffix in ('.js','.py','.ps1'):yield f
    for base in ['marketplace','ui']:
        for f in (root/base).rglob('*'):
            if f.is_file() and f.suffix in ('.md','.json','.txt','.js','.css','.png','.webp','.jpg','.html','.woff2'):yield f
items=sorted(set(files()))
target.parent.mkdir(parents=True,exist_ok=True)
temp=target.with_suffix('.zip.part')
with zipfile.ZipFile(temp,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
 for f in items:
    assert f.is_file() and not f.is_symlink() and f.resolve().is_relative_to(root)
    if f.suffix not in ('.ico','.jpg','.png','.webp','.woff2'):
        bs=f.read_bytes()
        assert b'\x00' not in bs and b'BEGIN '+b'PRIVATE KEY' not in bs,f
        for env in ('USERPROFILE','CODEX_THREAD_ID'):
            private=os.environ.get(env,'')
            if len(private)>8:assert private.encode() not in bs and private.replace('\\','/').encode() not in bs,f
    z.write(f,f.relative_to(root).as_posix())
with zipfile.ZipFile(temp) as z:
 assert z.testzip() is None
 for x in ['ui/index.html','ui/optics.js','ui/vendor/markdown.js','lumi/Lumi.csproj','marketplace/plugins/codex-lumi/.mcp.json','marketplace/.agents/plugins/marketplace.json','marketplace/plugins/codex-lumi/.codex-plugin/plugin.json']:
    assert x in z.namelist(),x
 for x in z.namelist():
    assert all(d not in x.split('/') for d in ['_tmp','__pycache__','qa-lib','node_modules','bin','obj','data'])
    assert x.split('/')[-1] not in ['config.toml','usage.json','theme-original.json','python.txt','auth.json','usage-index.json','cookies']
temp.replace(target)
print('Source',len(items),'files',target.stat().st_size,'bytes',hashlib.sha256(target.read_bytes()).hexdigest())
