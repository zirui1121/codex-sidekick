'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const {Notebook}=require('../client/books.cjs')
const {Limits,windows}=require('../client/limits.cjs')
const b=require('../skin/bundle.cjs')
const source=n=>fs.readFileSync(path.join(__dirname,'../skin/'+n+'.js'),'utf8')
const id='11111111-aaaa-bbbb-cccc-eeeeeeeeeeee',other='22222222-aaaa-bbbb-cccc-eeeeeeeeeeee'
const item={id,turn:'turn-01',item:'msg_5',label:'指针',seq:3,where:.35}
const now=Date.now()
const cycle={limitId:'codex',primary:{usedPercent:43,windowDurationMins:300,resetsAt:Math.floor(now/1000)+3500}}
const tick=()=>new Promise(ok=>setImmediate(ok))
test('notebook separates equal response IDs by thread and never saves text or titles',()=>{
 let file,writes=0
 const n=new Notebook(null,p=>{writes++;file=p})
 const result=n.commit([{...item,content:'secret',path:'secret',title:'secret'}, {...item,id:other,seq:4}])
 assert.deepEqual(result.ack,[3,4]);assert.equal(writes,1);assert(!JSON.stringify(file).includes('secret'))
 assert.equal(n.list(id).length,1);assert.equal(n.list(other).length,1)
 n.commit([item]);assert.equal(writes,1)
 n.commit([{...item,label:'  指针\t移动  ',where:.2}])
 const saved=new Notebook(file,()=>{})
 assert.equal(saved.list(id)[0].label,'指针 移动');assert.equal(saved.list(id)[0].where,.35)
 assert.equal(saved.list(other)[0].label,'指针')
 n.commit([{...item,remove:true}])
 assert.equal(n.list(id).length,0);assert.equal(n.list(other).length,1)
})
test('labels and positions are bounded, invalid addresses do not enter disk state',()=>{
 const n=new Notebook(null,()=>{})
 assert.deepEqual(n.commit([{...item,id:'../'},{...item,item:'",*'},{...item,turn:'*'},{...item,seq:-1}]).ack,[])
 const snap={...item,label:'\u202E头'+'🍃'.repeat(120),where:23}
 assert.deepEqual(n.commit([snap]).ack,[3])
 assert.equal([...n.list(id)[0].label].length,48);assert.equal(n.list(id)[0].where,1)
 assert(!n.list(id)[0].label.includes('\u202e'))
 assert.throws(()=>b.extras('invalid',{},null,{}))
})
test('a corrupt notebook or write error never acknowledges a failed bookmark',()=>{
 for(const prior of [{version:2,items:[]},{version:1,items:[{}]},{}]){
   let called=false
   const n=new Notebook(prior,()=>{called=true})
   assert.deepEqual(n.commit([item]),{error:'file',ack:[]});assert(!called)
 }
 const n=new Notebook(null,()=>{throw Error('full')})
 assert.equal(n.commit([item]).error,'file');assert.equal(n.rev,0);assert.deepEqual(n.list(id),[])
})
test('pending edits survive old acknowledgements and a thread change',()=>{
 const ui={prefs:{pins:true},notice(){},updated(){}}
 const state=vm.runInNewContext(source('desk')+'\nmakeDeskState(ui)',{ui})
 state.select(id);state.toggle(item);const first=state.status().changes[0]
 state.rename(item,'微分');state.select(other)
 const packet=(key,ack)=>({id:key,book:{ack,items:[]},limits:{values:[]},completed:{}})
 assert(!state.receive(packet(id,[first.seq])))
 assert.equal(state.status().changes.length,1);assert.equal(state.list().length,0)
 state.select(id);assert.equal(state.list()[0].label,'微分')
 state.receive(packet(id,[first.seq]));assert.equal(state.list()[0].label,'微分')
 state.receive(packet(id,[state.status().changes[0].seq]));assert.equal(state.status().changes.length,0)
})
test('only verified Codex quota fields are kept, never email, plan or credits',()=>{
 const value=windows({rateLimitsByLimitId:{codex:cycle},rateLimits:{primary:{usedPercent:5}},email:'secret',credits:{value:'secret'},ordinaryUsageAllowed:false},now)
 assert.equal(value.values[0].left,57);assert(value.blocked);assert(!JSON.stringify(value).includes('secret'))
 assert.equal(value.values[0].minutes,300)
 for(const usedPercent of ['5',-2,101,NaN,Infinity])assert.equal(windows({rateLimits:{primary:{usedPercent}}}),null)
 assert.equal(windows({rateLimits:{...cycle,limitId:'non-codex'}}),null)
 assert.equal(windows({rateLimits:{primary:{usedPercent:0,resetsAt:4}}}),null)
 assert.equal(windows({credits:20,tokens:10}),null)
 const z=windows({rateLimits:{primary:{usedPercent:100},secondary:{usedPercent:0,windowDurationMins:10080}}})
 assert.deepEqual(z.values.map(v=>v.left),[0,100])
})
test('rate limit read is single-flight, throttled, abortable and expires',async()=>{
 let calls=0,release,controller
 const l=new Limits(s=>{controller=s;calls++;return new Promise(ok=>{release=ok})})
 l.update(true);l.update(true,true);await tick()
 assert.equal(calls,1);assert.equal(l.view().state,'loading')
 release(windows({rateLimits:cycle}));await tick()
 assert.equal(l.view().state,'ready')
 l.update(true,true,now+30000);assert.equal(calls,1)
 assert.equal(l.view(now+13*60000).state,'expired')
 l.update(true,true,now+70000);await tick();assert.equal(calls,2)
 l.update(false);assert(controller.aborted)
 release(windows({rateLimits:cycle}));await tick()
 assert.equal(l.view().state,'idle');assert.equal(l.view().values.length,0)
 const f=new Limits(()=>Promise.reject(Error('private error')))
 f.update(true);await tick();assert.equal(f.view().state,'missing')
})
test('profile changes clear quota from the UI and host without a rapid request loop',async()=>{
 const ui={updated(){}}
 const state=vm.runInNewContext(source('desk')+'\nmakeDeskState(ui)',{ui})
 let calls=0
 const limits=new Limits(async()=>{calls++;return windows({rateLimits:cycle})})
 limits.update(true);await tick()
 state.receive({id:'',book:{items:[]},limits:limits.view(),completed:{}})
 assert.equal(state.limits.values.length,1)
 state.accountChanged();assert.equal(state.status().profile,1);assert.equal(state.limits.values.length,0)
 limits.invalidate();assert.equal(limits.view().values.length,0)
 limits.update(true,true);await tick();assert.equal(calls,1)
})
test('task state needs evidence, active or waiting outranks an old completion',()=>{
 const api={updated(){}}
 const s=vm.runInNewContext(source('desk')+'\nmakeDeskState(api)',{api})
 s.tasks([{id,title:'secret-title',task:'wait'},{id:other,title:'secret-project',task:'other'},{id:'unloaded',task:''}])
 s.receive({id:'',book:{items:[]},limits:{values:[]},completed:{[id]:20,[other]:99}})
 assert.equal(s.work.length,1);assert.equal(s.work[0].state,'wait')
 assert(!JSON.stringify(s.status()).includes('secret'))
 s.tasks([{id,task:'run'},{id:other,task:''}])
 assert.equal(s.work[0].state,'run');assert.equal(s.work[1].at,99000)
})
test('slow frames trigger temporary effects only and two stable probes recover',()=>{
 let now=100000,count=0,frames=new Map(),timers=new Map()
 const api={prefs:{autoEco:true,eco:false},auto:false,reduced:()=>false,setAuto(v){api.auto=v}}
 const env={api,document:{hidden:false},performance:{now:()=>now},
   requestAnimationFrame:fn=>{frames.set(++count,fn);return count},
   cancelAnimationFrame:i=>frames.delete(i),setTimeout:(fn,ms)=>{timers.set(++count,[fn,ms]);return count},
   clearTimeout:i=>timers.delete(i)}
 const g=vm.runInNewContext(source('stream')+'\nmakeRateGuard(api)',env)
 const run=ms=>{let steps=0;while(frames.size){assert(steps++<150);const [key,f]=[...frames][0];frames.delete(key);now+=ms;f(now)}}
 const later=()=>{const [k,[fn,ms]]=[...timers][0];timers.delete(k);now+=ms;fn()}
 g.sample();run(16);assert(!api.auto&&!frames.size&&!timers.size)
 now+=5000;g.sample();run(58);assert(api.auto&&!api.prefs.eco)
 later();run(16);assert(api.auto)
 later();run(16);assert(!api.auto&&!timers.size)
 api.prefs.eco=true;now+=9000;g.sample();assert(!frames.size)
 api.prefs.eco=false;env.document.hidden=true;g.sample();assert(!frames.size)
 g.destroy()
})
test('new switches are independent in simultaneous preferences and retain legacy looks',()=>{
 for(const key of ['unified','pins','follow','paste','quota','autoEco','questions','transfer','formulas']){
   const saved=b.options({height:141,scene:'ocean',eco:true,brightness:91})
   const out=b.mergeOptions(saved,{}, {[key]:false})
   assert(!out[key]);assert(out.eco);assert.equal(out.height,141);assert.equal(out.scene,'ocean');assert.equal(out.brightness,91)
 }
})
