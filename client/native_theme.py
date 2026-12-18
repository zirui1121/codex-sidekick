"""Change only the native dark palette. Never touch chat data or the Store package."""
import sys,json,pathlib,os,tomllib
here=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(here))
from transport import Rpc,Fault
KEY='appearanceDarkChromeTheme'
def raw():
    cfg=pathlib.Path(os.environ.get('CODEX_HOME') or pathlib.Path.home()/'.codex')/'config.toml'
    return tomllib.loads(cfg.read_text(encoding='utf-8-sig')) if cfg.exists() else {}
def omit(cfg):
    x=cfg.copy();d=x.get('desktop',{}).copy();d.pop(KEY,None)
    if d:x['desktop']=d
    else:x.pop('desktop',None)
    return x
def change(root,mode,rpc=None):
    old=root/'theme-original.json'
    palette=json.loads((here/'theme.json').read_bytes())
    before=raw()
    active=before.get('desktop',{}).get(KEY)
    if mode=='status':return {'active':active==palette,'saved':old.is_file(),'dark':before.get('desktop',{}).get('appearanceTheme')=='dark'}
    if mode=='restore':
        if not old.exists() or active!=palette:return {'changed':False,'active':active==palette}
        want=json.loads(old.read_bytes())['previous']
    elif mode=='apply':
        if active==palette:return {'changed':False,'active':True}
        want=palette
    else:raise ValueError('mode')
    owned=rpc is None
    if owned:rpc=Rpc()
    try:
        check=rpc.ask('config/read',{'includeLayers':False})
        if raw()!=before:raise Fault('外观设置刚有变化，请重试')
        if mode=='apply':
            root.mkdir(exist_ok=True,parents=True)
            tmp=root/'theme-original.part'
            tmp.write_text(json.dumps({'previous':active},ensure_ascii=False),encoding='utf8')
            tmp.replace(old)
        rpc.ask('config/value/write',{'keyPath':'desktop.'+KEY,'mergeStrategy':'replace','value':want})
        after=raw()
        found=after.get('desktop',{}).get(KEY)
        if found!=want or omit(before)!=omit(after):raise Fault('原生主题写入后校验未通过')
        if mode=='restore':old.unlink(missing_ok=True)
        return {'changed':True,'active':found==palette,'otherSettingsUnchanged':True}
    finally:
        if owned:rpc.close()
if __name__=='__main__':
    folder=pathlib.Path(sys.argv[2]) if len(sys.argv)>2 else here.parent/'data'
    try:print(json.dumps(change(folder,sys.argv[1])))
    except Exception as e:
        print('Theme action failed',type(e).__name__)
        raise SystemExit(2)
