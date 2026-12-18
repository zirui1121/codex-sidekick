"""Real Codex CLI -> isolated local Responses stream. No account or real model needed."""
from pathlib import Path
import os,sys,threading,json,queue,contextlib,uuid,time,subprocess
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'client'))
from transport import cli

class Server(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(self,*args):pass
    def do_GET(self):self.send_error(404)
    def do_POST(self):
        if not self.path.endswith('/responses'):self.send_error(404);return
        data=self.rfile.read(int(self.headers.get('Content-Length','0')))
        if self.headers.get('Authorization'):self.send_error(401);return
        print('request',self.path,'bytes',len(data),flush=True)
        self.send_response(200)
        for k,v in [('Content-Type','text/event-stream'),('Cache-Control','no-cache'),('Connection','close')]:
            self.send_header(k,v)
        self.end_headers()
        self.close_connection=True
        ref=uuid.uuid4().hex
        i=0
        def packet(what,**kwargs):
            nonlocal i
            event={'type':what,'sequence_number':i,**kwargs}
            self.wfile.write(('event: '+what+'\ndata: '+json.dumps(event,ensure_ascii=False)+'\n\n').encode('utf8'))
            self.wfile.flush();i+=1
        ident='resp_'+ref
        res=dict(id=ident,object='response',status='in_progress',created_at=int(time.time()),model='gpt-5.4',output=[])
        packet('response.created',response=res)
        item=dict(id='msg_'+ref,type='message',role='assistant',status='in_progress',content=[],phase='final_answer')
        packet('response.output_item.added',item=item,output_index=0)
        part=dict(type='output_text',text='',annotations=[])
        ids=dict(output_index=0,content_index=0,item_id=item['id'])
        packet('response.content_part.added',part=part,**ids)
        for chunk in ['你好，','深海蓝','。']:
            packet('response.output_text.delta',delta=chunk,**ids);part['text']+=chunk
        if b'HOLD_TEST' in data:
            hold.wait(20)
            return
        packet('response.output_text.done',text=part['text'],**ids)
        packet('response.content_part.done',part=part,**ids)
        item.update(status='completed',content=[part])
        packet('response.output_item.done',item=item,output_index=0)
        res.update(status='completed',output=[item],usage=dict(input_tokens=600,input_tokens_details=dict(cached_tokens=200),output_tokens=11,output_tokens_details=dict(reasoning_tokens=0),total_tokens=611))
        packet('response.completed',response=res)

hold=threading.Event()
def run():
    exe=cli()
    run=root/'lab'/('loop-'+uuid.uuid4().hex[:10])
    test=run/'workspace'
    wd=run/'profile'
    data=run/'data'
    for d in [wd,test,data]:d.mkdir(exist_ok=True,parents=True)
    safe={k:v for k,v in os.environ.items() if k.upper() in ('SYSTEMROOT','COMSPEC','WINDIR','TEMP','TMP','USERNAME','USERPROFILE','LOCALAPPDATA','APPDATA','PATH','PATHEXT','SYSTEMDRIVE','PROGRAMDATA','PROGRAMFILES','PROGRAMFILES(X86)','PROCESSOR_ARCHITECTURE','HOMEPATH','HOMEDRIVE','NUMBER_OF_PROCESSORS','PUBLIC','COMPUTERNAME')}
    os.environ.clear();os.environ.update(safe)
    os.environ['CODEX_HOME']=str(wd)
    os.environ['NO_PROXY']='localhost,127.0.0.1'
    os.chdir(test)
    with ThreadingHTTPServer(('127.0.0.1',0),Server) as http:
        threading.Thread(target=http.serve_forever,daemon=True).start()
        (wd/'config.toml').write_text(f'''model = "gpt-5.4"
model_provider = "lumi_qa"
check_for_update_on_startup = false
[model_providers.lumi_qa]
name = "Lumi QA"
base_url = "http://127.0.0.1:{http.server_port}/v1"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false
[analytics]
enabled = false
''',encoding='utf-8')
        if '--window' in sys.argv:
            app=root/'lab/testrun/Lumi.exe'
            if not app.is_file():raise RuntimeError('Run tests/window.ps1 before this test.')
            print('isolated desktop',run.name,flush=True)
            try:
                child=subprocess.Popen([str(app),'--glass-test',str(run)],cwd=str(app.parent),creationflags=subprocess.CREATE_NO_WINDOW)
                code=child.wait(100)
                report=(run/'result.txt').read_text(encoding='utf8')
                print(report)
                assert code==0 and 'PASS isolated full UI' in report
            finally:
                hold.set();http.shutdown()
            return
        import service
        assert service.NATIVE==wd
        signals=queue.Queue()
        service.emit=lambda o:signals.put(o)
        ws=service.Workspace(data,exe=exe,workspace=test)
        try:
            print('isolated',run.name,flush=True)
            assert not ws.dispatch('connect',{})['threads']
            ws.dispatch('folderFromPicker',{'path':str(test)})
            def turn(label,tid='',stop=False):
                a=dict(text=label,id=tid,nonce=uuid.uuid4().hex,folder=str(test),readOnly=True)
                r=ws.dispatch('start',a)
                print('started',bool(r['id']),bool(r['turn']),r['done'],flush=True)
                ans=''
                observed=[]
                cancel=False
                deadline=time.monotonic()+40
                while time.monotonic()<deadline:
                    item=signals.get(timeout=17)
                    event=item['event'];d=item['data']
                    observed.append(event)
                    if event=='delta':
                        ans+=d['text']
                        if stop and not cancel:
                            cancel=True
                            ws.dispatch('stop',dict(id=r['id'],turn=r['turn']))
                            print('interrupt sent',flush=True)
                    if event in ('approval','question'):
                        ws.dispatch('decide',{'key':d['key'],'accept':False})
                    if event=='notice':print('notice',d.get('text','')[:180],flush=True)
                    if event=='done':
                        print('events',observed,'status',d['status'],d.get('error','')[:280],flush=True)
                        assert d['status']==('interrupted' if stop else 'completed')
                        if not stop:assert ans=='你好，深海蓝。',repr(ans)
                        assert d['nonce']==a['nonce']
                        assert not ws.active
                        ws.dispatch('release',{})
                        break
                else:raise TimeoutError('turn')
                return r['id']
            tid=turn('local-hello')
            v=ws.history({'id':tid})
            print('first history',len(v['messages']),'external hint',v.get('external'),flush=True)
            assert v['external']==False
            assert any(x['text']=='你好，深海蓝。' for x in v['messages'])
            assert tid==turn('local-continue',tid)
            assert tid==turn('HOLD_TEST',tid,True)
            hold.set()
            assert len(ws.history({'id':tid})['messages'])>=5
            assert not ws.dispatch('handoff',{})['active']
            assert ws.rpc is None and not service.lock_present(tid)
            other=service.Workspace(data,exe=exe,workspace=test)
            try:
                assert not other.history({'id':tid})['external']
                assert not ws.history({'id':tid})['external']
                other.getrpc().ask('thread/resume',dict(threadId=tid,excludeTurns=True,sandbox='read-only',approvalPolicy='on-request'))
                assert ws.history({'id':tid})['external']
                try:ws.send(dict(id=tid,text='do not submit'))
                except service.Fault as e:assert '原生窗口' in str(e)
                else:raise AssertionError('duplicate writer allowed')
            finally:
                if other.rpc:other.rpc.close()
            print('PASS: release for native handoff and detect a different writer',flush=True)
            print('PASS: isolated start, delta, complete, release, history, resume and interrupt',flush=True)
        finally:
            hold.set()
            ws.closing=True
            if ws.rpc:ws.rpc.close()
            http.shutdown()
if __name__=='__main__':run()
