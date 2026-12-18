"""Lumi desktop workspace. All transports are stdio; there are no public listeners."""
from __future__ import annotations
import json,sys,os,pathlib,threading,time,re,uuid,secrets,queue,shutil
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
here=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(here))
from transport import Rpc,Fault
from native_theme import change as change_theme
Path=pathlib.Path
NATIVE=Path(os.environ.get('CODEX_HOME') or Path.home()/'.codex')
write_lock=threading.Lock()
def emit(obj):
    data=json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode('utf-8',errors='replace')
    with write_lock:
        sys.stdout.buffer.write(data+b'\n')
        sys.stdout.buffer.flush()
def event(name,**data):
    emit({'event':name,'data':data})
def short_name(t):
    title=' '.join((t.get('name') or '').split())
    return title[:144] or '未命名对话'
def summary(t):
    return dict(id=t['id'],name=short_name(t),updated=t.get('updatedAt'),folder=t.get('cwd',''),model=t.get('model') or '',
        effort=t.get('reasoningEffort') or '',canWrite=t.get('canAcceptDirectInput') is not False)
def body(it):
    fragments=[]
    for entry in it.get('content') or []:
        if entry.get('type')=='text':fragments.append(entry.get('text',''))
        elif entry.get('type') in ['image','localImage']:fragments.append('〔图片〕')
        elif entry.get('name'):fragments.append('〔'+entry['name']+'〕')
    return '\n'.join(fragments)
def message_list(turns):
    msgs=[]
    budget=1_200_000
    # Bound a page, favor recent turns. Never hydrate tool output or reasoning traces.
    for turn in turns:
        group=[]
        for m in turn.get('items',[]):
            role=m.get('type')
            if role=='userMessage':role,text='user',body(m)
            elif role=='agentMessage' and m.get('phase')!='commentary':role,text='assistant',m.get('text','')
            elif role=='plan':role,text='assistant',m.get('text','')
            else:continue
            if not text:continue
            limit=min(200_000,budget)
            if limit<=0:break
            if len(text)>limit:text=text[:limit]+'\n\n〔内容较长，原生窗口可查看全文〕'
            group.append(dict(role=role,text=text,item=m['id'],turn=turn['id']))
            budget-=len(text)
        if turn.get('status')=='failed':
            group.append(dict(role='note',text='此轮执行失败',turn=turn['id']))
        msgs.append(group)
        if budget<=0:msgs[-1].insert(0,dict(role='note',text='较早的长消息已省略，可在原生窗口查看。'));break
    return [m for group in reversed(msgs) for m in group]
def readable_error(exc):
    msg=str(exc)
    if re.search('lock|in use|busy|already (active|open)|another (client|process)|loaded by',msg,re.I):
        return '此对话由另一个 Codex 窗口占用。请切回原生窗口继续，或新建对话。'
    if re.search('no rollout|thread not found|not exist|no persisted|not found for thread',msg,re.I):
        return '此对话没有可用的本机记录。可切回原生窗口查看。'
    if isinstance(exc,Fault):
        if re.search(r'(?i)token=|bearer |authorization:|[?&]key=|sk-[a-zA-Z0-9_-]{15}',msg):return 'Codex 请求失败，请检查原生窗口的登录与权限设置。'
        return msg[:330]
    if isinstance(exc,FileNotFoundError):return '找不到所选文件或文件夹。'
    if isinstance(exc,PermissionError):return '本机访问被拒绝，请检查权限。'
    return '此操作未完成，请稍后重试。'
def clean_path(s):
    s=str(s or '')
    if s.startswith('\\\\?\\'):s=s[4:]
    return s
def lock_present(tid):
    # A zero-length marker can persist after release. Probe it read-only.
    # Windows refuses overlapping reads while another writer holds the range.
    try:
        with (NATIVE/'thread-writer-locks'/(tid+'.lock')).open('rb',buffering=0) as f:f.read(1)
        return False
    except PermissionError:return True
    except OSError:return False
class Workspace:
    def __init__(self,data,exe=None,workspace=None):
        self.data=Path(data)
        self.exe=exe
        self.workroot=Path(workspace) if workspace else (Path('E:/Codex-Data') if Path('E:/Codex-Data').is_dir() else Path.home()/'Documents/Codex')
        self.rpc=None
        self.connect_lock=threading.Lock()
        self.submit_lock=threading.Lock()
        self.prompts={}
        self.owned=None
        self.active=None
        self.early_done=set()
        self.active_guard=threading.Lock()
        self.models={}
        self.folders=set()
        self.assets={}
        self.allowed={}
        self.closing=False
        self.changes={}
        self.nonce=None
    def getrpc(self):
        with self.connect_lock:
            if not self.rpc or self.rpc.proc.poll() is not None:
                if self.closing:raise Fault('正在关闭')
                self.rpc=Rpc(self.exe,self.notify)
            return self.rpc
    def listing(self,a):
        opts=dict(limit=120,currentAccountOnly=True,sortKey='updated_at',useStateDbOnly=True)
        if a.get('cursor'):opts['cursor']=str(a['cursor'])[:2000]
        if a.get('search'):opts['searchTerm']=str(a['search'])[:220]
        res=self.getrpc().ask('thread/list',opts)
        ss=[]
        for t in res.get('data',[]):
            if t.get('agentRole') or t.get('threadSource') in ('guardian_review','subagent') or t.get('ephemeral'):continue
            v=summary(t)
            self.allowed[v['id']]=v;ss.append(v)
        return {'threads':ss,'next':res.get('nextCursor')}
    def require_thread(self,tid):
        if tid not in self.allowed:
            try:uuid.UUID(tid)
            except (ValueError,TypeError,AttributeError):raise Fault('无法识别此会话')
            res=self.getrpc().ask('thread/list',{'includedThreadIds':[tid],'currentAccountOnly':True,'useStateDbOnly':True,'limit':1})
            t=next((q for q in res.get('data',[]) if q.get('id')==tid),None)
            if not t:raise Fault('该会话未出现在当前账户的本地列表。')
            self.allowed[tid]=summary(t)
        return self.allowed[tid]
    def elsewhere(self,tid):
        if self.owned==tid or not lock_present(tid):return False
        # An unsubscribed thread can remain loaded *in our own app-server*.
        try:return tid not in self.getrpc().ask('thread/loaded/list',{},timeout=4).get('data',[])
        except Exception:return True
    def handoff(self):
        with self.submit_lock:
            if self.active:return {'active':True}
            with self.connect_lock:
                self.owned=None
                rpc,self.rpc=self.rpc,None
                if rpc:rpc.close()
            return {'active':False}
    def history(self,a):
        tid=a.get('id','')
        info=self.require_thread(tid)
        params={'threadId':tid,'itemsView':'summary','sortDirection':'desc','limit':18}
        if a.get('cursor'):params['cursor']=str(a['cursor'])[:3000]
        page=self.getrpc().ask('thread/turns/list',params,timeout=45)
        turns=page.get('data',[])
        return {'thread':info,'messages':message_list(turns),'cursor':page.get('nextCursor'),'external':self.elsewhere(tid)}
    def getmodels(self):
        result=self.getrpc().ask('model/list',{'limit':100},timeout=22)
        rows=[]
        for m in result.get('data',[]):
            if m.get('hidden'):continue
            v={'id':m['id'],'name':m.get('displayName') or m['id'],'default':bool(m.get('isDefault')),
               'efforts':[x.get('reasoningEffort') for x in m.get('supportedReasoningEfforts',[]) if x.get('reasoningEffort')],
               'defaultEffort':m.get('defaultReasoningEffort') or ''}
            rows.append(v);self.models[v['id']]=v
        return {'models':rows}
    def files(self,paths):
        items=[]
        for file in paths[:12]:
            f=Path(clean_path(file))
            if not f.is_file():continue
            key=secrets.token_urlsafe(13)
            self.assets[key]=f
            items.append({'name':f.name,'token':key,'image':f.suffix.lower() in ('.png','.jpg','.jpeg','.webp')})
        return {'files':items}
    def send(self,a):
        if not self.submit_lock.acquire(blocking=False):raise Fault('另一个请求正在提交')
        try:
            if self.active:raise Fault('请等待当前任务完成，或先停止它。')
            msg=str(a.get('text','')).strip()
            if not msg and not a.get('files'):raise Fault('请先输入内容')
            if len(msg)>300_000:raise Fault('单条消息过长，可以改为添加文件。')
            fs=[]
            for key in a.get('files') or []:
                if key not in self.assets or not self.assets[key].is_file():raise Fault('附件已失效，请重新选择。')
                fs.append(self.assets[key])
            paths=[str(f) for f in fs if f.suffix.lower() not in ('.png','.jpg','.jpeg','.webp')]
            if paths:msg+='\n\n附加的本地文件\n'+'\n'.join(json.dumps(s,ensure_ascii=False) for s in paths)
            inputs=[{'type':'text','text':msg,'text_elements':[]}] if msg else []
            inputs += [{'type':'localImage','path':str(f)} for f in fs if str(f) not in paths]
            model=str(a.get('model') or '')
            effort=str(a.get('effort') or '')
            if model and model not in self.models:raise Fault('所选模型不可用，请重新选择模型。')
            if effort and (not model or effort not in self.models[model]['efforts']):raise Fault('所选推理强度不可用。')
            tid=a.get('id') or ''
            if tid and not self.require_thread(tid)['canWrite']:raise Fault('该对话由原生客户端管理，请在原生窗口继续。')
            if tid and self.elsewhere(tid):raise Fault('此对话正在另一个 Codex 窗口中运行。请切回原生窗口继续，或新建对话。')
            if not tid and a.get('folder') and a.get('folder') not in self.folders:raise Fault('请先通过文件夹对话框选择工作区。')
            rpc=self.getrpc()
            if self.owned and tid!=self.owned:self.release()
            sbox='read-only' if a.get('readOnly') else 'workspace-write'
            base={'approvalPolicy':'on-request','sandbox':sbox}
            if tid:
                if self.owned!=tid:
                    r=rpc.ask('thread/resume',dict(base,threadId=tid,excludeTurns=True))
                    self.owned=r['thread']['id']
                    if self.owned!=tid:raise Fault('未能匹配原对话，请切回原生窗口。')
                info=self.allowed[tid]
            else:
                folder=a.get('folder')
                if not folder:
                    now=datetime.now()
                    wd=self.workroot/now.strftime('%Y-%m-%d')/('lumi-'+now.strftime('%H%M%S')+'-'+secrets.token_hex(2))
                    wd.mkdir(parents=True,exist_ok=False);folder=str(wd)
                if not Path(folder).is_dir():raise Fault('工作区不存在，请重新选择。')
                if model:base['model']=model
                r=rpc.ask('thread/start',dict(base,cwd=folder))
                tid=self.owned=r['thread']['id'];info=summary(r['thread'])
                info['name']=(' '.join(msg.split())[:42] or '图片对话');info['folder']=folder;self.allowed[tid]=info
            self.nonce=str(a.get('nonce',''))[:90]
            params={'threadId':tid,'input':inputs,'approvalPolicy':'on-request'}
            if model:params['model']=model
            if effort:params['effort']=effort
            res=rpc.ask('turn/start',params,timeout=60)
            turn=res['turn']
            key=turn['id']
            with self.active_guard:
                finished=key in self.early_done or turn.get('status') in ('completed','failed','interrupted')
                if not finished:self.active=(tid,key)
                self.early_done.discard(key)
            return dict(id=tid,turn=key,thread=info,done=finished,nonce=self.nonce)
        except BaseException:
            if self.owned and not self.active:self.release()
            raise
        finally:self.submit_lock.release()
    def release(self):
        tid=self.owned
        if not tid or self.active:return
        if self.rpc and self.rpc.proc.poll() is None:
            try:self.rpc.ask('thread/unsubscribe',{'threadId':tid},timeout=5)
            except Exception:pass
        self.owned=None
    def prompt(self,rpc,req):
        p=req.get('params',{});method=req['method'];k=req['id']
        if method in ('item/commandExecution/requestApproval','item/fileChange/requestApproval','item/tool/requestUserInput') and p.get('threadId')==self.owned:
            key=secrets.token_hex(12)
            self.prompts[key]=(k,method,p)
            if method=='item/tool/requestUserInput':
                questions=[q for q in p.get('questions',[]) if not q.get('isSecret')]
                if len(questions)!=len(p.get('questions',[])):
                    self.prompts.pop(key,None);rpc.send({'id':k,'result':{'answers':{}}});event('notice',text='敏感问题请在原生窗口处理。');return
                event('question',key=key,items=questions)
            else:
                isfile=method.startswith('item/fileChange')
                if isfile:
                    subject=self.changes.get(p.get('itemId'),'')
                else:subject=p.get('command') or ''
                can=bool(subject and len(subject)<15000 and 'accept' in (p.get('availableDecisions') or ['accept']))
                event('approval',key=key,kind='file' if isfile else 'command',subject=subject[:15000],reason=p.get('reason'),cwd=p.get('cwd'),can=can)
            return
        if method=='item/permissions/requestApproval':res={'permissions':{},'scope':'turn'}
        elif method=='mcpServer/elicitation/request':res={'action':'decline','content':None}
        elif method=='item/tool/call':res={'success':False,'errorMessage':'Please use the native Codex window for this tool.'}
        else:
            rpc.reject(k);return
        rpc.send({'id':k,'result':res})
        event('notice',text='此类授权需要在原生窗口处理，本次未授予额外权限。')
    def decide(self,a):
        info=self.prompts.pop(a.get('key'),None)
        if not info:raise Fault('请求已失效。')
        k,m,p=info
        if m=='item/tool/requestUserInput':
            provided=a.get('answers') or {}
            res={'answers':{q['id']:{'answers':[str(provided[q['id']])[:10000]]} for q in p.get('questions',[]) if q['id'] in provided}}
        else:
            allowed=bool(a.get('accept') is True and 'accept' in (p.get('availableDecisions') or ['accept']))
            detail=(self.changes.get(p.get('itemId')) if m.startswith('item/fileChange') else p.get('command'))
            res={'decision':'accept' if allowed and detail and len(detail)<15000 else 'decline'}
        self.getrpc().send({'id':k,'result':res})
        return {'ok':True}
    def notify(self,rpc,msg):
        method=msg.get('method','')
        if method=='lumi/offline':
            if rpc is self.rpc and not self.closing:
                self.active=self.owned=None
                event('disconnected')
            return
        if 'id' in msg:return self.prompt(rpc,msg)
        p=msg.get('params') or {};tid=p.get('threadId')
        if not self.owned or tid!=self.owned:return
        packet={'id':tid,'nonce':self.nonce,'turn':p.get('turnId')}
        if method=='item/agentMessage/delta':event('delta',**packet,item=p.get('itemId'),text=p.get('delta',''))
        elif method=='item/started':
            item=p.get('item',{});what=item.get('type','')
            if what=='fileChange':self.changes[item['id']]='\n'.join(ch.get('path','')+'\n'+ch.get('diff','') for ch in item.get('changes',[]))
            if what not in ('userMessage','agentMessage'):event('progress',**packet,kind=what)
        elif method=='item/completed':
            m=p.get('item',{})
            if m.get('type')=='agentMessage':event('completeMessage',**packet,item=m.get('id'),text=m.get('text',''),phase=m.get('phase'))
        elif method=='thread/tokenUsage/updated':event('tokens',**packet,usage=p.get('tokenUsage'))
        elif method=='turn/started':
            turn=p.get('turn',{}).get('id')
            if turn:self.active=(tid,turn)
        elif method=='turn/completed':
            turn=p.get('turn') or {};key=turn.get('id')
            with self.active_guard:
                if self.active==(tid,key):self.active=None
                if self.submit_lock.locked():self.early_done.add(key)
            err=turn.get('error') or {}
            self.prompts.clear();self.changes.clear()
            event('done',id=tid,nonce=self.nonce,turn=key,status=turn.get('status'),error=readable_error(Fault(err.get('message',''))) if err else '')
        elif method=='error' and not p.get('willRetry'):event('notice',text=readable_error(Fault((p.get('error') or {}).get('message','Codex 返回错误'))))
    def dispatch(self,action,a):
        if action in ('connect','list'):return self.listing(a)
        if action=='history':return self.history(a)
        if action=='models':return self.getmodels()
        if action=='start':return self.send(a)
        if action=='stop':
            if self.active!=(a.get('id'),a.get('turn')):raise Fault('此轮已结束，或运行在原生窗口。')
            return self.getrpc().ask('turn/interrupt',{'threadId':a['id'],'turnId':a['turn']})
        if action=='decide':return self.decide(a)
        if action=='theme' and a.get('mode') in ('status','apply','restore'):return change_theme(self.data,a['mode'],self.getrpc())
        if action=='filesFromPicker':return self.files(a['paths'])
        if action=='folderFromPicker':
            p=clean_path(a['path'])
            if not Path(p).is_dir():raise Fault('这个文件夹不可用。')
            self.folders.add(p);return {'path':p}
        if action=='handoff':return self.handoff()
        if action=='release':
            with self.submit_lock:self.release()
            return {}
        raise Fault('未知操作')
    def serve(self):
        def handle(o):
            rid=o.get('rid')
            try:emit({'rid':rid,'data':self.dispatch(o['action'],o.get('payload') or {})})
            except Exception as e:emit({'rid':rid,'error':readable_error(e)})
        pool=ThreadPoolExecutor(max_workers=4)
        try:
            for row in sys.stdin.buffer:
                try:r=json.loads(row)
                except (ValueError,TypeError):continue
                if r.get('action')=='shutdown':break
                pool.submit(handle,r)
        finally:
            self.closing=True
            if self.rpc:self.rpc.close()
            pool.shutdown(wait=False,cancel_futures=True)
if __name__=='__main__':Workspace(sys.argv[1],sys.argv[2] if len(sys.argv)>2 else None).serve()
