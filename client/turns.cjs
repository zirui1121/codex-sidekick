'use strict'
// Opened on demand only. Read the current local session backwards. Keep no
// paths, identifiers, prompts, tool output or copies of the log on disk.
const os=require('node:os'),path=require('node:path'),fs=require('node:fs/promises')
const {threadId}=require('../skin/bundle.cjs')
const LIMIT=12, CHUNK=512*1024, MAX=128*1024*1024, ROW=64*1024
const empty=(state='empty')=>({state,rows:[]})
const count=n=>Number.isSafeInteger(n)&&n>=0
function valid(x){
 if(!x||!['input_tokens','cached_input_tokens','output_tokens','total_tokens'].every(k=>count(x[k])))return null
 const {input_tokens:i,cached_input_tokens:c,output_tokens:o,total_tokens:t}=x
 return c<=i&&i+o===t&&t>0?[i-c,c,o]:null
}
async function locate(home,id,signal){
 if(!threadId(id))return null
 let result
 const pending=['archived_sessions','sessions'].map(k=>path.join(home,k))
 while(pending.length){
  signal?.throwIfAborted()
  const dir=pending.pop()
  try{
   if(!(await fs.lstat(dir)).isDirectory())continue
   for(const entry of await fs.readdir(dir,{withFileTypes:true})){
    const file=path.join(dir,entry.name)
    if(entry.isDirectory()&&!entry.isSymbolicLink())pending.push(file)
    if(!entry.isFile()||!entry.name.toLowerCase().endsWith(id+'.jsonl'))continue
    const st=await fs.lstat(file)
    if(st.isFile()&&(!result||st.mtimeMs>result.mtimeMs||st.mtimeMs===result.mtimeMs&&st.size>result.size))
     result={file,size:st.size,mtimeMs:st.mtimeMs}
   }
  }catch(e){if(!['ENOENT','ENOTDIR','EACCES','EPERM'].includes(e.code))throw e}
 }
 return result
}
// Complete lines only. A screenshot may occupy many megabytes on one line;
// a discarded prefix is never treated as a fresh usage event.
async function *backward(stream,size,signal,budget){
 const buf=Buffer.allocUnsafe(CHUNK)
 let offset=size,carry=null,skipping=true
 while(offset>0&&size-offset<budget){
  signal?.throwIfAborted()
  const n=Math.min(offset,CHUNK,budget-size+offset)
  offset-=n
  const {bytesRead}=await stream.read(buf,0,n,offset)
  if(bytesRead!==n)throw Error('changed')
  let end=n
  while(end>0){
   const lf=buf.lastIndexOf(10,end-1),piece=buf.subarray(lf+1,end)
   if(!skipping){
    if(piece.length+(carry?.length||0)>ROW)skipping=true
    else if(lf>=0||offset===0)yield carry?Buffer.concat([piece,carry]):piece
    else carry=carry?Buffer.concat([piece,carry]):Buffer.from(piece)
   }
   if(lf<0)break
   end=lf;carry=null;skipping=false
  }
 }
}
const USAGE=Buffer.from('"token_usage_record"')
function parse(line){
 const head=line.subarray(0,220)
 if(!head.includes(USAGE)&&!head.includes('"event_msg"'))return
 if(!head.includes(USAGE)&&!/"type"\s*:\s*"(?:task_started|task_complete|turn_aborted)"/.test(line.subarray(0,400).toString()))return
 try{
  const x=JSON.parse(line.toString('utf8'))
  if(x.type==='token_usage_record'||x.type==='event_msg')return x
 }catch{}
}
async function readRecent(id,{home=process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),signal,budget=MAX,limit=LIMIT}={}){
 if(!threadId(id)||!path.isAbsolute(home))return empty()
 const match=await locate(home,id,signal)
 if(!match)return empty()
 const stream=await fs.open(match.file,'r'),found=new Map(),status=new Map()
 try{
  const st=await stream.stat()
  if(!st.isFile()||st.size<match.size)return empty('changed')
  for await(const line of backward(stream,match.size,signal,budget)){
   const x=parse(line),p=x?.payload
   if(!p||typeof p.turn_id!=='string'||!p.turn_id||p.turn_id.length>160)continue
   if(p.thread_id!==id&&(x.type!=='event_msg'||p.thread_id!=null))continue
   const key=p.turn_id
   if(x.type==='event_msg'){
    if(p.type==='task_started'){
     const item=found.get(key)
     if(item)item.start=true
     if(found.size>=limit)break
    }else if((p.type==='turn_aborted'||p.type==='task_complete')&&status.size<128&&!status.has(key))
      status.set(key,p.type==='turn_aborted'?'stopped':'done')
    continue
   }
   if(x.type!=='token_usage_record')continue
   let item=found.get(key)
   if(!item){
    if(found.size>=limit)break
    const time=Date.parse(x.timestamp)
    item={at:Number.isFinite(time)&&time>0?Math.floor(time/1000):null,whole:valid(p.turn_token_usage),
          sum:[0,0,0],seen:new Set(),invalid:false,start:false}
    found.set(key,item)
    if(found.size>=limit&&item.whole)break
   }
   // The most recent cumulative count already includes all earlier requests.
   // Never add or use thread_token_usage, which may include inherited activity.
   if(item.whole||item.invalid)continue
   const v=valid(p.usage),response=p.response_id
   if(!v||typeof response!=='string'||!response||response.length>200||item.seen.size>=8192){item.invalid=true;continue}
   if(item.seen.has(response))continue
   item.seen.add(response)
   for(let i=0;i<3;i++)item.sum[i]+=v[i]
  }
  if((await stream.stat()).size<match.size)return empty('changed')
  const rows=[]
  for(const [key,t] of found){
   const v=t.whole||(!t.invalid&&t.start&&t.seen.size?t.sum:null)
   const known=v&&count(v[0]+v[1]+v[2])
   rows.push({at:t.at,state:status.get(key)||'recorded',
     fresh:known?v[0]:null,cached:known?v[1]:null,output:known?v[2]:null})
  }
  return {state:rows.length?'ready':match.size>budget?'limited':'empty',rows,limited:match.size>budget&&rows.length<limit}
 }finally{await stream.close()}
}
class TurnReader{
 constructor(read=readRecent){this.read=read;this.key='';this.rev=0;this.value=null;this.request=null}
 clear(){
   this.request?.abort()
   if(this.key)this.rev++
   this.key='';this.value=null;this.request=null
 }
 update(id,ticket,known){
   if(!threadId(id)||!Number.isSafeInteger(ticket)||ticket<=0){this.clear();return}
   const key=id+'/'+ticket+'/'+!!known
   if(key===this.key)return
   this.clear();this.key=key;this.rev++
   this.value={...empty(known?'loading':'empty'),ticket}
   if(!known)return
   const request=this.request=new AbortController()
   Promise.resolve().then(()=>this.read(id,{signal:request.signal})).catch(()=>empty('failed')).then(data=>{
     if(this.request!==request||request.signal.aborted)return
     this.value={...data,ticket};this.rev++
   })
 }
}
module.exports={valid,readRecent,TurnReader}
