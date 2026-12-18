"""Parent-bound local reader. Only route kind and a thread id cross the UI boundary."""
import ctypes, os, json, sys, threading, time, sqlite3, re, pathlib
from ctypes import wintypes as w
here = pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(here))
import stats
out = pathlib.Path(sys.argv[2])
parent = int(sys.argv[1])
data = pathlib.Path(os.environ.get('CODEX_HOME') or pathlib.Path.home()/'.codex')
kernel = ctypes.WinDLL('kernel32',use_last_error=True)
kernel.OpenProcess.restype = w.HANDLE
kernel.WaitForSingleObject.argtypes = [w.HANDLE,w.DWORD]
handle=kernel.OpenProcess(0x100000,False,parent)
stop=threading.Event()
def read_route():
    path = data/'.codex-global-state.sqlite'
    if not path.is_file(): return {}
    db=sqlite3.connect(path.as_uri()+'?mode=ro',timeout=.08,uri=True)
    try:
        row=db.execute("select value from settings where key='desktop-last-route-v1' limit 1").fetchone()
        if not row: return {}
        item=json.loads(row[0])
        if isinstance(item,str): item={'route':item}
        route=item.get('route','').split('?')[0]
        loc=(item.get('row') or {}).get('sidebarThreadLocationId','')
        other=loc=='chats' or route.startswith('/c/')
        m=re.search(r'(?i)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:/|$)',route)
        tid=m.group(1) if m else ''
        if tid and 'client-new-thread' in route:
            bindings=db.execute("select value from settings where key='client-thread-bindings-v1' limit 1").fetchone()
            tid=json.loads(bindings[0]).get('client-new-thread:'+tid,'') if bindings else ''
        return {'other':other,'id':tid,'home':route in ('/','/new','/new-thread','/codex','/codex/new','/local/new')}
    finally: db.close()
def main():
    if not handle: return
    t=threading.Thread(target=stats.main,args=(['--cache',str(out),'--watch'],stop),daemon=True)
    t.start()
    prev=None
    while kernel.WaitForSingleObject(handle,750)==258:
        if (out/'sleep').exists() or (out/'route-off').exists(): continue
        try:
            r=read_route()
            if r!=prev:
                tmp=out/'route.next'
                tmp.write_text(json.dumps(r),encoding='utf8')
                tmp.replace(out/'route.json')
                prev=r
        except (sqlite3.Error,ValueError,OSError,AttributeError,TypeError): pass
    stop.set()
    t.join(2)
if __name__=='__main__': main()

