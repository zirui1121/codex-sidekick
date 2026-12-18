'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm')
const {readRecent,TurnReader,valid}=require('../client/turns.cjs')
const b=require('../skin/bundle.cjs')
const script=f=>fs.readFileSync(path.join(__dirname,'../skin',f),'utf8')
const source=['reference.js','figures.js','compare.js','rounds.js'].map(script).join('\n;\n')
const js=vm.createContext({})
vm.runInContext(source,js)
const id='07089001-4567-489a-9999-100000000001',other=id.replace(/1$/,'2')
function mock(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'lumi-turns-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const folder=path.join(home,'sessions','2026','12','18')
 fs.mkdirSync(folder,{recursive:true})
 const file=path.join(folder,'rollout-source-'+id+'.jsonl')
 const write=(...events)=>fs.writeFileSync(file,events.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\r\n')+'\r\n')
 const read=(args={})=>readRecent(id,{home,...args})
 return {home,file,write,read}
}
const event=(turn_id,type,extra={})=>({type:'event_msg',payload:{type,turn_id,...extra}})
const usage=(i,c,o)=>({input_tokens:i,cached_input_tokens:c,output_tokens:o,total_tokens:i+o,reasoning_output_tokens:1})
const record=(turn_id,counts,extra={})=>({
 timestamp:'2026-12-18T02:00:00.000Z', type:'token_usage_record',
 payload:{thread_id:id,turn_id,response_id:'never-export',turn_token_usage:counts,thread_token_usage:usage(999999,54321,100),...extra}
})
test('17/18/20/23 true by default and independent of unrelated window settings',()=>{
 const keys=['reference','figures','compare','rounds']
 for(const key of keys){
   const before=b.options({scene:'ocean'}),saved=b.options({scene:'aurora'})
   assert.equal(before[key],true)
   const merged=b.mergeOptions(saved,before,{...before,[key]:false})
   assert.equal(merged.scene,'aurora')
   assert.equal(merged[key],false)
   for(const other of keys.filter(k=>k!==key))assert.equal(merged[other],true)
 }
 new vm.Script(b.init({}))
})
test('17/18/20 no saved content, network API, programmatic send or HTML injection',()=>{
 const sentinel='private_sample_17_18_20_23'
 assert(!JSON.stringify(b.options({basis:sentinel,paper:sentinel,alias:sentinel,rows:sentinel})).includes(sentinel))
 assert(!/fetch\(|WebSocket|XMLHttpRequest|localStorage|sessionStorage|indexedDB|clipboard\.read|\.submit\(|requestSubmit\(|\.innerHTML\s*=|\.outerHTML\s*=|postMessage\(|console\.|\.execCommand\(|KeyboardEvent|\.click\(\)|\.toDataURL\(/.test(source))
})
test('18 Chinese figure numbers preserve ordered aliases as plain text',()=>{
 const items=[{no:1},{no:3},{no:12,alias:'报错 <1>'}]
 assert.equal(js.figureWords(items.slice(0,1)),'图 1')
 assert.equal(js.figureWords(items.slice(0,2)),'图 1 和图 3')
 assert.equal(js.figureWords(items),'图 1、图 3 和图 12（报错 <1>）')
})
test('20 two recognizable expressions, explicit alignments and ambiguous selections',()=>{
 const a=js.selectedPair('第一步 \\[I = x\\] 于是 \\(I = x+1\\)')
 assert.deepEqual([...a],['I = x','I = x+1'])
 assert.deepEqual([...js.selectedPair('$$a$$\n$$b$$')],['a','b'])
 assert.deepEqual([...js.selectedPair('\\begin{aligned}y&=x\\\\[2pt]y&=x+2\\end{aligned}')],['y=x','y=x+2'])
 for(const no of ['普通文字\n两行', '\\(1\\) \\[2\\] $$3$$','\\['.repeat(12000),'$$a$$', '\\(x\\)\\(\\)','\\begin{aligned}a\\\\b\\\\c\\end{aligned}','\\['+'x'.repeat(6001)+'\\]\\(2\\)'])assert.equal(js.selectedPair(no),null)
})
test('20 common symbols, repeated symbols, swapped sides, bounded diff',()=>{
 for(const [a,c,x,y] of [['aa+bc','aa-c','00110','0010'],['abc','abc','000','000'],['xx','x','01','0'],['','abc','','111'],['xy','aaxy','00','1100']]){
   const diff=js.compareSymbols(a,c)
   assert.equal(diff.left.join(''),x)
   assert.equal(diff.right.join(''),y)
 }
 const large=js.compareSymbols('a'+'x'.repeat(2000)+'b','a'+'y'.repeat(2000)+'b')
 assert(large.broad);assert(!large.left[0]&&!large.right.at(-1))
})
test('23 use latest cumulative row once, do not add cached or reasoning twice',async t=>{
 const {write,read}=mock(t)
 write(event('earlier','task_started'),record('earlier',usage(30,10,5)),event('earlier','turn_aborted'),
   event('latest','task_started'),record('latest',usage(480,300,20)),
   record('latest',usage(1110,990,60),{usage:usage(630,500,40)}),event('latest','task_complete',{last_agent_message:'private reply'}),
   record('not-ours',usage(700000,600000,100),{thread_id:other}),event('latest','turn_aborted',{thread_id:other}))
 const data=await read()
 assert.equal(data.state,'ready')
 const at=Date.parse('2026-12-18T02:00:00Z')/1000
 assert.deepEqual(data.rows,[{at,state:'done',fresh:120,cached:990,output:60},{at,state:'stopped',fresh:20,cached:10,output:5}])
 for(const v of [id,'private reply','never-export','999999','latest','earlier'])assert(!JSON.stringify(data).includes(v))
})
test('23 deduplication of request rows requires a reliable start and valid counts',async t=>{
 const {write,read}=mock(t)
 const raw=(k,r,u)=>record(k,undefined,{usage:u,response_id:r})
 write(raw('cut','5',usage(9,4,2)),event('ok','task_started'),raw('ok','1',usage(10,5,1)),
   raw('ok','1',usage(10,5,1)),raw('ok','2',usage(9,4,2)),
   event('bad','task_started'),raw('bad','3',usage(10,20,3)),raw('bad','4',usage(40,20,2)),
   record('invalid',{...usage(10,2,3),total_tokens:40}))
 const result=await read()
 assert.deepEqual(result.rows.map(r=>[r.fresh,r.cached,r.output]),[[null,null,null],[null,null,null],[10,9,3],[null,null,null]])
 for(const v of [null,usage(-1,0,4),usage(1,2,3),usage(1,0,.1),usage(0,0,0),usage(4,'1',1),usage(1e24,0,100)])assert.equal(valid(v),null)
})
test('23 tolerate chunk boundaries, incomplete writes, giant lines and limited reads',async t=>{
 const {write,read,file}=mock(t)
 const first=record('1',usage(34,20,3)),second=record('2',usage(20,3,2))
 const tail=JSON.stringify(record('unfinished',usage(5,2,1)))
 write(first,'A'.repeat(1600000)+JSON.stringify(record('not a record',usage(1,0,3))),second,'x'.repeat(512*1024-120))
 assert.deepEqual((await read()).rows.map(r=>r.output),[2,3])
 fs.appendFileSync(file,tail)
 assert.deepEqual((await read()).rows.map(r=>r.output),[2,3])
 const view=await read({budget:600000})
 assert.equal(view.limited,true);assert.deepEqual(view.rows.map(r=>r.output),[2])
 assert.equal((await read({budget:1000})).state,'limited')
 fs.appendFileSync(file,'\n')
 assert.deepEqual((await read()).rows.map(r=>r.output),[1,2,3])
})
test('23 newest twelve local turns in reverse order, archived fallback, invalid id and abort',async t=>{
 const {write,read,home,file}=mock(t)
 assert.equal((await read()).state,'empty')
 write(...Array.from({length:18},(_,i)=>record('turn'+i,usage(100,76,i))))
 assert.deepEqual((await read()).rows.map(v=>v.output),Array.from({length:12},(_,i)=>17-i))
 fs.mkdirSync(path.join(home,'archived_sessions'))
 fs.renameSync(file,path.join(home,'archived_sessions',path.basename(file)))
 assert.equal((await read()).rows.length,12)
 assert.equal((await readRecent('../not-an-id',{home})).state,'empty')
 assert.equal((await readRecent(other,{home})).state,'empty')
 await assert.rejects(()=>read({signal:AbortSignal.abort()}),{name:'AbortError'})
})
test('23 no reads on closed, unknown or repeated tab, stale completions never cross routes',async()=>{
 const waiting=[],flush=()=>new Promise(resolve=>setImmediate(resolve))
 const reader=new TurnReader((key,{signal})=>new Promise(ok=>waiting.push({key,signal,ok})))
 reader.update(id,0,true);reader.update(id,1,false);reader.update('unknown',1,true)
 await flush();assert.equal(waiting.length,0)
 reader.update(id,1,true);reader.update(id,1,true);await flush()
 assert.equal(waiting.length,1)
 reader.update(other,1,true);await flush();assert(waiting[0].signal.aborted)
 waiting[0].ok({state:'bad',rows:[1]});await flush()
 assert.equal(reader.value.state,'loading')
 waiting[1].ok({state:'ready',rows:[2]});await flush()
 assert.deepEqual(reader.value,{state:'ready',rows:[2],ticket:1})
 reader.update(other,2,true);await flush()
 assert.equal(waiting.length,3)
 reader.clear();waiting[2].ok({state:'late',rows:[3]});await flush()
 assert.equal(reader.value,null);assert(waiting[2].signal.aborted)
})
