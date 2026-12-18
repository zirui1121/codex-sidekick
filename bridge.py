"""Read aggregated numbers or request a view of the official app. No session operations."""
import os, pathlib, sys, json, subprocess, ctypes, time
base=pathlib.Path(__file__).resolve().parent
data=base.parent/'data'/'native'
def start(mode):
    subprocess.Popen([str(base/'Lumi.exe'),mode],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,cwd=str(base),creationflags=0x08000000)
def refresh_if_idle():
    # Querying the plugin from the unthemed official client should also work.
    try:
        if (data/'usage.json').exists() and time.time()-(data/'usage.json').stat().st_mtime<12:return
        k=ctypes.WinDLL('kernel32')
        k.OpenEventW.restype=ctypes.c_void_p
        signal=k.OpenEventW(0x100000,0,r'Local\CodexLumi.Native.3.show')
        if signal:
            k.CloseHandle(ctypes.c_void_p(signal))
            return
        subprocess.run([sys.executable,'-I','-B',str(base/'stats.py'),'--cache',str(data)],
            stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
            cwd=base,timeout=5,creationflags=0x08000000)
    except (OSError,subprocess.SubprocessError):pass
def tool(n,desc,key,options):
    return dict(name=n,description=desc,inputSchema={'type':'object','properties':{key:{'type':'string','enum':options}},'required':[key],'additionalProperties':False})
tools=[tool('lumi_summary','Get aggregated local Codex token usage. Excludes chat content.','period',['7','30','all']),tool('lumi_open','Show the official Codex desktop, native usage panel or native composer on explicit user request only.','view',['workspace','dashboard','editor'])]
def answer(obj):
    m=obj.get('method')
    if m=='initialize':
        return {'protocolVersion':obj.get('params',{}).get('protocolVersion','2025-06-18'),'capabilities':{'tools':{}},'serverInfo':{'name':'codex-lumi','version':'3.0.0'}}
    if m=='ping':return {}
    if m=='tools/list':return {'tools':tools}
    if m=='tools/call':
        p=obj['params'];args=p.get('arguments',{});err=False
        if p.get('name')=='lumi_summary' and args.get('period') in ('7','30','all'):
            try:
                refresh_if_idle()
                obj=json.loads((data/'usage.json').read_bytes())
                period=obj['periods'][args['period']]
                msg=json.dumps({'period':args['period'],'updated':obj['updated'],'complete':obj['complete'],'totals':{k:v for k,v in period.items() if k!='models' and isinstance(v,(int,float))}},ensure_ascii=False)
            except (OSError,ValueError,KeyError):
                msg='统计暂不可用，请打开流光并等首次索引完成。';err=True
        elif p.get('name')=='lumi_open' and args.get('view') in ('workspace','dashboard','editor'):
            start({'workspace':'--show','dashboard':'--dashboard','editor':'--editor'}[args['view']]);msg='已请求定位原版 Codex。若原程序尚未通过流光启动，完整增强将在下次从「Codex 流光」启动时加载。'
        else:msg='未知参数';err=True
        return {'content':[{'type':'text','text':msg}],'isError':err}
    raise KeyError()
if __name__=='__main__':
    for line in sys.stdin.buffer:
        try:
            q=json.loads(line)
            if 'id' not in q:continue
            r={'jsonrpc':'2.0','id':q['id']}
            try:r['result']=answer(q)
            except KeyError:r['error']={'code':-32601,'message':'Unknown method'}
            except Exception:r['error']={'code':-32603,'message':'Local operation failed'}
            print(json.dumps(r),flush=True)
        except (ValueError,TypeError):continue
