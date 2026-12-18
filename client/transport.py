"""Local Codex stdio client. The UI never receives raw RPC, credentials, or config."""
import json, os, pathlib, queue, subprocess, threading, itertools, shutil
from concurrent.futures import Future, TimeoutError

class Fault(Exception):
    def __init__(self, message, code=-1):
        super().__init__(message)
        self.code=code

def cli():
    # Resolve Store versions at launch, not through an old registry path.
    try:
        ps=pathlib.Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
        folder=subprocess.check_output([str(ps),'-NoProfile','-NonInteractive','-Command',
             '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);(Get-AppxPackage OpenAI.Codex | Select-Object -First 1).InstallLocation'],
             encoding='utf8',timeout=9,creationflags=subprocess.CREATE_NO_WINDOW,stderr=subprocess.DEVNULL).strip()
        p=pathlib.Path(folder)/'app/resources/codex.exe'
        if folder and p.is_absolute() and p.is_file():return p
    except (OSError,subprocess.SubprocessError,KeyError):pass
    exe=shutil.which('codex.exe')
    if not exe:raise Fault('未找到 Codex 桌面客户端')
    return pathlib.Path(exe).resolve()

class Rpc:
    def __init__(self,path=None,listener=None):
        self.n=itertools.count(10)
        self.inflight={}
        self.lock=threading.Lock()
        self.writer=threading.Lock()
        self.events=listener
        exe=path or cli()
        self.proc=subprocess.Popen([str(exe),'app-server','--stdio'],stdin=subprocess.PIPE,
             stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        self.pump=threading.Thread(target=self._read,daemon=True)
        self.pump.start()
        try:
            self.ask('initialize',{'clientInfo':{'name':'lumi_theme_setup','title':'Lumi','version':'3.0.0'}},20)
            self.send({'method':'initialized','params':{}})
        except BaseException:
            self.close()
            raise

    def _read(self):
        try:
            for line in self.proc.stdout:
                try:r=json.loads(line)
                except (ValueError,TypeError):continue
                if not isinstance(r,dict):continue
                if 'method' in r:
                    if self.events:
                        try:self.events(self,r)
                        except Exception:
                            if 'id' in r:self.reject(r['id'])
                    elif 'id' in r:self.reject(r['id'])
                elif 'id' in r:
                    with self.lock:f=self.inflight.pop(r['id'],None)
                    if f:
                        if 'error' in r:
                            e=r['error']
                            f.set_exception(Fault(str(e.get('message','RPC 请求失败'))[:600],e.get('code',-1)))
                        else:f.set_result(r.get('result') or {})
        except (ValueError,OSError):pass
        finally:
            with self.lock:
                wait=self.inflight
                self.inflight={}
            for f in wait.values():f.set_exception(Fault('Codex 连接已关闭'))
            if self.events:self.events(self,{'method':'lumi/offline'})
    def send(self,r):
        s=json.dumps(r,ensure_ascii=False,separators=(',',':')).encode('utf8')+b'\n'
        with self.writer:
            self.proc.stdin.write(s)
            self.proc.stdin.flush()
    def reject(self,key):
        self.send({'id':key,'error':{'code':-32601,'message':'Unsupported by this client'}})
    def ask(self,method,params=None,timeout=35):
        if method not in ('initialize','config/read','config/value/write'):raise Fault('不支持的主题操作')
        if method=='config/value/write' and (params or {}).get('keyPath')!='desktop.appearanceDarkChromeTheme':raise Fault('只允许修改深色配色')
        k=next(self.n)
        f=Future()
        with self.lock:self.inflight[k]=f
        try:
            self.send({'id':k,'method':method,'params':params or {}})
            return f.result(timeout)
        except TimeoutError as e:
            raise Fault('Codex 响应超时，请检查会话后再操作') from e
        finally:
            with self.lock:self.inflight.pop(k,None)
    def close(self):
        try:self.proc.stdin.close()
        except (OSError,ValueError):pass
        try:self.proc.wait(2)
        except subprocess.TimeoutExpired:
            self.proc.terminate()
            self.proc.wait(3)
    def __enter__(self):return self
    def __exit__(self,*a):self.close()
