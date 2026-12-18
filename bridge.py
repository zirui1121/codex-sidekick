"""Lumi stdio plugin. No sockets. Only totals, no thread names or transcripts."""
import os, pathlib, sys, json, subprocess, ctypes, time
base=pathlib.Path(__file__).resolve().parent
data=base.parent/'data'
def start(mode):
    subprocess.Popen([str(base/'Lumi.exe'),mode],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,cwd=str(base),creationflags=0x08000000)
def boot():
    try:
        k=ctypes.WinDLL('kernel32')
        k.OpenEventW.restype=ctypes.c_void_p
        signal=k.OpenEventW(0x100000,0,r'Local\CodexLumi.Show.v1')
        if signal:
            k.CloseHandle(ctypes.c_void_p(signal))
            return
        if (data/'manual').exists(): return
        # Only auto-open when this Windows desktop app is present.
        u=ctypes.WinDLL('user32')
        callback=ctypes.WINFUNCTYPE(ctypes.c_bool,ctypes.c_void_p,ctypes.c_void_p)
        found=False
        @callback
        def each(hwnd,_):
            nonlocal found
            if not u.IsWindowVisible(ctypes.c_void_p(hwnd)): return True
            buf=ctypes.create_unicode_buffer(128)
            u.GetClassNameW(ctypes.c_void_p(hwnd),buf,128)
            if buf.value!='Chrome_WidgetWin_1': return True
            pid=ctypes.c_ulong()
            u.GetWindowThreadProcessId(ctypes.c_void_p(hwnd),ctypes.byref(pid))
            k.OpenProcess.restype=ctypes.c_void_p
            h=k.OpenProcess(0x1000,False,pid.value)
            if not h: return True
            path=ctypes.create_unicode_buffer(2048); size=ctypes.c_ulong(len(path))
            k.QueryFullProcessImageNameW(ctypes.c_void_p(h),0,path,ctypes.byref(size))
            k.CloseHandle(ctypes.c_void_p(h))
            p=path.value.lower()
            if '\\openai.codex_' in p and p.endswith(('\\chatgpt.exe','\\codex.exe')):
                found=True
                return False
            return True
        u.EnumWindows(each,0)
        if found: start('--background')
    except Exception: pass
def tool(n,desc,key,options):
    return dict(name=n,description=desc,inputSchema={'type':'object','properties':{key:{'type':'string','enum':options}},'required':[key],'additionalProperties':False})
tools=[tool('lumi_summary','Get aggregated local Codex token usage. Excludes chat content.','period',['7','30','all']),tool('lumi_open','Open Lumi workspace, dashboard or draft editor on this Windows desktop when requested.','view',['workspace','dashboard','editor'])]
def answer(obj):
    m=obj.get('method')
    if m=='initialize':
        return {'protocolVersion':obj.get('params',{}).get('protocolVersion','2025-06-18'),'capabilities':{'tools':{}},'serverInfo':{'name':'codex-lumi','version':'2.0.0'}}
    if m=='ping':return {}
    if m=='tools/list':return {'tools':tools}
    if m=='tools/call':
        p=obj['params'];args=p.get('arguments',{});err=False
        if p.get('name')=='lumi_summary' and args.get('period') in ('7','30','all'):
            try:
                obj=json.loads((data/'usage.json').read_bytes())
                period=obj['periods'][args['period']]
                msg=json.dumps({'period':args['period'],'updated':obj['updated'],'complete':obj['complete'],'totals':{k:v for k,v in period.items() if k!='models' and isinstance(v,(int,float))}},ensure_ascii=False)
            except (OSError,ValueError,KeyError):
                msg='统计暂不可用，请打开流光并等首次索引完成。';err=True
        elif p.get('name')=='lumi_open' and args.get('view') in ('workspace','dashboard','editor'):
            start({'workspace':'--show','dashboard':'--dashboard','editor':'--editor'}[args['view']]);msg='已请求打开流光窗口。'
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
            if q.get('method')=='initialize':boot()
        except (ValueError,TypeError):continue
