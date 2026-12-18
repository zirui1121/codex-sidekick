'use strict'
// This module only styles the existing application renderer. The transport is an
// inherited, private pipe pair. There is no HTTP service or page-to-Node binding.
const fs=require('node:fs'),path=require('node:path'),{StringDecoder}=require('node:string_decoder')
const skin=require('../skin/bundle.cjs')
const {Notebook}=require('./books.cjs')
const {Limits}=require('./limits.cjs')
const {TurnReader}=require('./turns.cjs')
const APP_PAGE=/^app:\/\/-\/index\.html(?:[?#].*)?$/
const readJSON=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return null}}
const writeJSON=(file,value)=>{
 const temp=file+'.'+process.pid+'.next'
 fs.writeFileSync(temp,JSON.stringify(value),'utf8')
 fs.renameSync(temp,file)
}
const METHODS=new Set(['Browser.getVersion','Target.getTargets','Target.attachToTarget','Target.detachFromTarget','Page.getFrameTree','Page.createIsolatedWorld','Runtime.evaluate'])
class Pipe{
 constructor(child){
   const [,,,writer,reader]=child.stdio
   this.writer=writer;this.pending=new Map();this.id=0;this.gone=false
   const u=new StringDecoder('utf8')
   let buf=''
   reader.on('data',chunk=>{
     buf+=u.write(chunk)
     let end
     while((end=buf.indexOf('\0'))>=0){
       const raw=buf.slice(0,end);buf=buf.slice(end+1)
       let msg
       try{msg=JSON.parse(raw)}catch{continue}
       if(Number.isInteger(msg.id)&&this.pending.has(msg.id)){
         const finish=this.pending.get(msg.id)
         this.pending.delete(msg.id)
         finish(msg.error?null:msg.result)
       }
     }
     if(buf.length>12582912)buf=''
   })
   const end=()=>{
     this.gone=true
     for(const finish of this.pending.values())finish(null)
     this.pending.clear()
   }
   reader.on('end',end);reader.on('error',end);writer.on('error',end);child.once('exit',end)
 }
 ask(method,params={},sessionId,timeout=5500){
   if(this.gone||this.writer.destroyed||!METHODS.has(method))return Promise.reject(Error('pipe'))
   return new Promise((ok,no)=>{
     const id=++this.id
     const timer=setTimeout(()=>{this.pending.delete(id);no(Error('timeout'))},timeout)
     this.pending.set(id,value=>{clearTimeout(timer);if(value==null)no(Error('unavailable'));else ok(value)})
     const data=JSON.stringify({id,method,params,sessionId})+'\0'
     try{this.writer.write(data)}catch{this.pending.delete(id);clearTimeout(timer);no(Error('pipe'))}
   })
 }
}
// Kept out of appearance preferences so a second window cannot clobber another
// thread's size. Only explicit overrides are stored, never a transcript or title.
class ReadingSizes{
 constructor(raw,save){
   this.values=new Map()
   this.save=save
   for(const [id,n] of Object.entries(raw||{})){
     if(skin.threadId(id)&&Number.isFinite(n)&&skin.typeSize(n)!==100)this.values.set(id,skin.typeSize(n))
   }
 }
 get(id){return this.values.get(id)??100}
 commit(pairs){
   if(!Array.isArray(pairs)||!pairs.length)return []
   const values=new Map(this.values),ack=[]
   let changed=false
   for(const item of pairs.slice(0,50)){
     if(!Array.isArray(item)||!skin.threadId(item[0])||!Number.isFinite(item[1]))continue
     const id=item[0],pct=skin.typeSize(item[1])
     ack.push([id,pct])
     if(pct===(values.get(id)??100))continue
     if(pct===100)values.delete(id)
     else values.set(id,pct)
     changed=true
   }
   if(changed){
     try{this.save(Object.fromEntries(values))}catch{return []}
     this.values=values
   }
   return ack
 }
}
class WindowSkin{
 constructor(link,target,parent){
   this.turns=new TurnReader()
   this.link=link;this.target=target;this.parent=parent
   this.session=null;this.context=0;this.live=false;this.lastPacket='';this.version=0
   this.sentExtras='';this.limitRequest=0;this.profile=0
   this.previous=null;this.front=false;this.visible=true;this.status=null;this.failures=0;this.nextVisit=0
 }
 ask(method,params){return this.link.ask(method,params,this.session)}
 async evaluate(expression){
   const msg=await this.ask('Runtime.evaluate',{expression,contextId:this.context,returnByValue:true,silent:true,includeCommandLineAPI:false,userGesture:false})
   if(msg.exceptionDetails)throw Error('script')
   return msg.result?.value
 }
 async prepare(){
   if(!this.session){
      const r=await this.link.ask('Target.attachToTarget',{targetId:this.target,flatten:true})
      this.session=r.sessionId
   }
   if(!this.context){
     const result=await this.ask('Page.getFrameTree')
     const frame=result.frameTree.frame
     if(frame.parentId||!APP_PAGE.test(frame.url))throw Error('not application')
     const world=await this.ask('Page.createIsolatedWorld',{frameId:frame.id,worldName:'Lumi.Native.Visuals.3'})
     this.context=world.executionContextId
   }
   if(!Number.isInteger(this.context)||this.context<1)throw Error('context')
 }
 async pulse(){
   if(this.nextVisit>Date.now())return
   try{
     await this.prepare()
     let status=this.live?await this.evaluate(skin.state):null
     if(!status){
       this.live=false
       if(this.parent.paused||!await this.evaluate(skin.check))return
       this.previous=this.parent.prefs
       status=await this.evaluate(skin.init(this.previous))
       if(!status)return
       this.live=true;this.version=0;this.lastPacket='';this.sentExtras='';this.limitRequest=0;this.profile=0
     }
     // Pausing unmounts the composer and clears its thread id. Reattach first,
     // then sync the current thread's saved size and data in this same pulse.
     if(!status.active&&!this.parent.paused){
       if(!await this.action('show'))return
       status=await this.evaluate(skin.state)
       if(!status)return
     }
     this.status=status;this.failures=0;this.front=!!status.front;this.visible=!!status.visible
     // Transfer the public reference vocabulary once, and only on demand.
     // The isolated view sends no counts, text or conversation key back.
     if(status.visible&&status.needsVocabulary===true)await this.evaluate(skin.vocabulary())
     if(status.options!==this.version){
       const next=skin.options(status.prefs)
       if(this.parent.setOptions(this.previous,next)){
          this.previous=next;this.version=status.options
       }
     }
     // Never replace a newer local drag with an arriving remote snapshot.
     if(this.version===status.options&&this.previous!==this.parent.prefs){
       const desired=this.parent.prefs
       if(JSON.stringify(desired)===JSON.stringify(this.previous)||
          (status.visible&&!status.editing&&await this.evaluate(skin.appearance(desired,status.options))))this.previous=desired
     }
     const sizes=this.parent.reading
     const book=this.parent.books.commit(status.tools?.changes)
     const ack=sizes.commit(status.fontChanges)
     const pct=sizes.get(status.id)
     if(ack.length||(!status.fontChanges?.length&&status.id&&status.textSize!==pct))
       await this.evaluate(skin.reading(status.id,pct,ack))
     if(this.parent.paused){
       if(status.active)await this.action('pause')
       return
     }
     if(!status.active||!this.visible){this.turns.clear();return}
     const parent=this.parent
     parent.refresh()
     if(status.tools){
       const tools=status.tools
       if(Number.isSafeInteger(tools.profile)&&tools.profile!==this.profile){
         this.profile=tools.profile;parent.limits.invalidate()
       }
       const manual=Number.isSafeInteger(tools.refresh)&&tools.refresh>this.limitRequest
       if(manual)this.limitRequest=tools.refresh
       if(status.place||!parent.prefs.quota)parent.limits.update(parent.prefs.quota,manual)
       const q=parent.limits.view()
       const key=[status.id,status.revision,parent.books.rev,parent.limits.rev,q.state,q.values.length,tools.generation,parent.activityVersion].join('/')
       if(book.ack.length||key!==this.sentExtras||book.error){
         const marks=parent.books.list(status.id)
         const completed={}
         if(Array.isArray(tools.taskKeys))for(const id of tools.taskKeys.slice(0,500)){
           if(skin.threadId(id)&&parent.completed.has(id))completed[id]=parent.completed.get(id)
         }
         const payload=skin.extras(status.id,{...book,items:marks},q,completed)
         if(await this.evaluate(payload))this.sentExtras=key
       }
     }
     const ticket=status.place==='thread'&&parent.prefs.rounds?status.rounds:0
     this.turns.update(status.id,ticket,ticket>0&&parent.raw?.threads?.some(t=>t.id===status.id&&!t.sub))
     if(!status.place)return
     const gen=[status.revision,status.id,parent.stamp,this.turns.rev].join('/')
     if(this.lastPacket!==gen&&parent.overview){
       const data=skin.select(parent.raw,status.id,parent.overview)
        if(this.turns.value)data.rounds=this.turns.value
       if(await this.evaluate(skin.packet(data,status.revision)))this.lastPacket=gen
     }
   }catch{
     this.failures++;this.nextVisit=Date.now()+Math.min(12000,400*this.failures)
     this.context=0;this.live=false;this.status=null
     // A reload invalidates the isolated world. Retry the same target before reattaching.
     if(this.failures%3===0)await this.disconnect()
   }
 }
 async action(cmd){
   if(!this.context||!this.live)return false
   if(cmd==='pause'){this.lastPacket='';this.sentExtras='';this.turns.clear()}
   try{return !!await this.evaluate(skin.action(cmd))}catch{return false}
 }
 async disconnect(){
   this.turns.clear()
   const sessionId=this.session
   this.context=0;this.session=null;this.live=false
   if(sessionId)try{await this.link.ask('Target.detachFromTarget',{sessionId},undefined,800)}catch{}
 }
}
class NativeSkin{
 constructor(child,data,report=()=>{}){
   this.child=child;this.data=data;this.report=report
   this.link=new Pipe(child);this.windows=new Map()
   this.next=0;this.timer=null;this.busy=false;this.ended=false;this.command='';this.paused=false
   this.file=path.join(data,'usage.json');this.settings=path.join(data,'native-options.json')
   this.prefs=skin.options(readJSON(this.settings))
   const typeFile=path.join(data,'native-reading.json')
   this.reading=new ReadingSizes(readJSON(typeFile),next=>writeJSON(typeFile,next))
   const pins=path.join(data,'native-bookmarks.json')
   this.books=new Notebook(readJSON(pins)||(fs.existsSync(pins)?{}:null),next=>writeJSON(pins,next))
   this.limits=new Limits()
   this.completed=new Map();this.activityVersion=0
   this.raw=null;this.overview=null;this.stamp='';this.last=''
   this.child.once('exit',()=>this.stop())
 }
 setOptions(before,current){
   const next=skin.mergeOptions(this.prefs,before,current)
   if(JSON.stringify(this.prefs)===JSON.stringify(next))return true
   try{writeJSON(this.settings,next)}catch{return false}
   this.prefs=next
   return true
 }
 refresh(){
   try{
     const stat=fs.statSync(this.file),stamp=stat.mtimeMs+'-'+stat.size
     if(stamp===this.stamp||stat.size>64000000)return
     const raw=readJSON(this.file),overview=skin.summarize(raw)
     if(!overview)return
     this.raw=raw;this.overview=overview;this.stamp=stamp
     const completed=new Map()
     for(const t of raw.threads||[])if(!t.sub&&skin.threadId(t.id)&&Number.isSafeInteger(t.completedAt)&&t.completedAt>0)
        completed.set(t.id,t.completedAt)
     if(completed.size!==this.completed.size||[...completed].some(([id,v])=>this.completed.get(id)!==v)){
       this.completed=completed;this.activityVersion++
     }
   }catch{}
 }
 async discover(){
   const {targetInfos}=await this.link.ask('Target.getTargets',{filter:[{type:'page'}]})
   const active=new Set()
   for(const info of targetInfos){
     if(info.type!=='page'||!APP_PAGE.test(info.url))continue
     active.add(info.targetId)
     if(!this.windows.has(info.targetId))this.windows.set(info.targetId,new WindowSkin(this.link,info.targetId,this))
   }
   for(const [target,w] of this.windows){
     if(!active.has(target)){this.windows.delete(target);void w.disconnect()}
   }
   this.next=Date.now()+((active.size>0)?4400:1100)
 }
 status(code){
   if(this.last!==code){this.last=code;this.report(code)}
 }
 dispatch(cmd){
   if(!['dashboard','editor','show','pause'].includes(cmd))return
   this.paused=cmd==='pause';this.command=cmd;this.until=Date.now()+13000
   this.next=0
   for(const w of this.windows.values())w.nextVisit=0
   clearTimeout(this.timer)
   if(!this.busy)this.timer=setTimeout(()=>this.poll(),25)
 }
 async poll(){
   if(this.busy||this.ended)return
   this.busy=true
   let delay=1050
   try{
     if(this.link.gone){this.status('disconnected');return}
     if(this.next<=Date.now())await this.discover()
     const all=Array.from(this.windows.values())
     await Promise.all(all.map(w=>w.pulse()))
     if(this.ended)return
     const front=all.find(t=>t.front&&t.live)||all.find(t=>t.visible&&t.live)||all.find(t=>t.live)
     if(this.command){
       const key=this.command
       if(key==='pause'||key==='show'||Date.now()>this.until||front&&await front.action(key)){
          if(this.command===key)this.command=''
       }
     }
     if(this.paused){this.status('paused');delay=3200}
     else if(front){
       this.status(front.status?.optics?'glass':front.status?.prefs?.eco?'eco':'ready')
       if(!front.visible)delay=3450
       else if(front.status?.editing)delay=220
     }else{this.status('waiting');delay=all.length?850:1300}
     if(this.command)delay=370
   }catch{this.status('retry');delay=2450}
   finally{
     this.busy=false
     if(!this.ended&&!this.link.gone)this.timer=setTimeout(()=>this.poll(),delay)
   }
 }
 stop(){
   this.ended=true;clearTimeout(this.timer);this.limits.clear()
   for(const w of this.windows.values())w.turns.clear()
   this.windows.clear()
 }
}
module.exports={NativeSkin,Pipe,APP_PAGE,ReadingSizes}
