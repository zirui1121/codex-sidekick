'use strict'
// Separate read-only stdio request. No account record, token or raw response
// is stored, logged, or exposed to the renderer.
const cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path')
const MINUTE=60_000,TTL=12*MINUTE
let cached=''
async function cli(){
 if(cached&&fs.existsSync(cached))return cached
 const ps=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
 const args=['-NoProfile','-NonInteractive','-Command','[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);(Get-AppxPackage -Name OpenAI.Codex|Select-Object -First 1).InstallLocation']
 const dir=await new Promise((ok,no)=>cp.execFile(ps,args,{windowsHide:true,timeout:9000,maxBuffer:16384},
  (err,out)=>err?no(Error('package')):ok(out.trim())))
 if(!path.isAbsolute(dir)||!/^OpenAI\.Codex_[^\\/]+_2p2nqsd0c76g0$/i.test(path.basename(dir)))throw Error('package')
 const file=path.join(dir,'app','resources','codex.exe')
 if(!fs.existsSync(file))throw Error('cli')
 return cached=file
}
function windows(raw,at=Date.now()){
 const r=raw?.rateLimitsByLimitId?.codex??raw?.rateLimits
 if(!r||r.limitId!=null&&r.limitId!=='codex')return null
 const values=[]
 for(const key of ['primary','secondary']){
   const v=r[key]
   if(!v||!Number.isFinite(v.usedPercent)||v.usedPercent<0||v.usedPercent>100)continue
   const reset=v.resetsAt
   if(reset!=null&&(!Number.isSafeInteger(reset)||reset*1000<=at||reset>at/1000+400*86400))continue
   const minutes=v.windowDurationMins
   values.push({key,left:Math.round(100-v.usedPercent),minutes:Number.isSafeInteger(minutes)&&minutes>0&&minutes<600000?minutes:null,
                reset:reset==null?null:reset*1000})
 }
 return values.length?{at,values,blocked:raw.ordinaryUsageAllowed===false}:null
}
async function read(signal){
 const exe=await cli()
 if(signal?.aborted)return null
 return new Promise(resolve=>{
   const env={...process.env}
   for(const k of Object.keys(env))if(/^(CODEX_THREAD_ID|CODEX_ELECTRON_USER_DATA_PATH|NODE_OPTIONS|NODE_PATH|ELECTRON_RUN_AS_NODE)$/i.test(k))delete env[k]
   const child=cp.spawn(exe,['app-server','--stdio'],{windowsHide:true,stdio:['pipe','pipe','ignore'],env,shell:false})
   let finished=false,buf='',phase=1
   const timer=setTimeout(()=>finish(null),16000)
   const abort=()=>finish(null)
   const finish=value=>{
     if(finished)return
     finished=true;buf=''
     clearTimeout(timer);signal?.removeEventListener('abort',abort)
     child.stdin.end()
     const close=setTimeout(()=>{if(child.exitCode===null)child.kill()},2000)
     close.unref()
     child.once('exit',()=>clearTimeout(close))
     resolve(value)
   }
   const send=msg=>child.stdin.write(JSON.stringify(msg)+'\n')
   child.on('error',abort);child.stdin.on('error',abort)
   child.once('exit',abort)
   signal?.addEventListener('abort',abort,{once:true})
   child.stdout.setEncoding('utf8')
   child.stdout.on('data',s=>{
     if(finished)return
     buf+=s
     if(buf.length>1048576)return abort()
     let pos
     while(!finished&&(pos=buf.indexOf('\n'))>=0){
       const line=buf.slice(0,pos);buf=buf.slice(pos+1)
       let m
       try{m=JSON.parse(line)}catch{continue}
       if(!m||m.method||m.id!==phase)continue
       if(m.error||!m.result)return abort()
       if(phase===1){
          phase=2
          send({method:'initialized',params:{}})
          send({id:2,method:'account/rateLimits/read',params:{excludeResetCreditDetails:true}})
       }else finish(windows(m.result))
     }
   })
   send({id:1,method:'initialize',params:{clientInfo:{name:'lumi_usage',title:'Lumi',version:'3.6.0'}}})
 })
}
class Limits{
 constructor(fetch=read){
   this.fetch=fetch;this.rev=0;this.last=0;this.next=0;this.pending=null;this.snapshot=null;this.failed=false
 }
 update(active,manual=false,now=Date.now()){
   if(!active)return this.clear()
   if(this.pending||this.last&&now-this.last<MINUTE||!manual&&now<this.next)return
   const ctrl=new AbortController()
   this.pending=ctrl;this.last=now;this.rev++
   Promise.resolve().then(()=>this.fetch(ctrl.signal)).catch(()=>null).then(data=>{
     if(this.pending!==ctrl)return
     this.pending=null;this.snapshot=data||null;this.failed=!data;this.rev++
     this.next=Date.now()+(data?8:5)*MINUTE
     const expiry=(data?.values||[]).map(v=>v.reset).filter(t=>t>this.last)
     if(expiry.length)this.next=Math.min(this.next,Math.min(...expiry)+4000)
   })
 }
 view(now=Date.now()){
   const fresh=this.snapshot&&now-this.snapshot.at<TTL
   const values=fresh?this.snapshot.values.filter(v=>!v.reset||v.reset>now):[]
   return {state:this.pending?'loading':values.length?'ready':this.failed?'missing':this.snapshot?'expired':'idle',
     at:values.length?this.snapshot.at:0,values,blocked:!!(values.length&&this.snapshot.blocked),retry:this.last?this.last+MINUTE:0}
 }
 invalidate(){
   const last=this.last
   this.clear()
   // A profile/menu remount must not bypass the per-minute read limit.
   this.last=last
 }
 clear(){
   if(!this.last&&!this.pending&&!this.snapshot)return
   const c=this.pending
   this.pending=null;this.snapshot=null;this.last=this.next=0;this.failed=false;this.rev++
   c?.abort()
 }
}
module.exports={Limits,windows,read}
