// Local reference encoder. The table is supplied once, on demand, in the
// isolated desktop renderer. No strings from a conversation leave count().
// Word boundaries follow o200k_base, see the attribution in vocab.cjs.
function makeTextTokens(){
 const encoder=new TextEncoder()
 const parts=/[^\r\n\p{L}\p{N}]?[\p{Lu}\p{Lt}\p{Lm}\p{Lo}\p{M}]*[\p{Ll}\p{Lm}\p{Lo}\p{M}]+(?:'[sStTmMdD]|'[rR][eE]|'[vV][eE]|'[lL][lL])?|[^\r\n\p{L}\p{N}]?[\p{Lu}\p{Lt}\p{Lm}\p{Lo}\p{M}]+[\p{Ll}\p{Lm}\p{Lo}\p{M}]*(?:'[sStTmMdD]|'[rR][eE]|'[vV][eE]|'[lL][lL])?|\p{N}{1,3}| ?[^\s\p{L}\p{N}]+[\r\n/]*|\s*[\r\n]+|\s+(?!\S)|\s+/gu
 const missing=2147483647,mask=(1<<19)-1
 let started=false,ready=false,bytes,table,offset
 function hash(b,i,j){
   let h=2166136261
   for(;i<j;i++)h=Math.imul(h^b[i],16777619)
   return (h^(h>>>16))&mask
 }
 async function supply(code){
   if(started)return ready
   started=true
   try{
     if(typeof code!=='string'||code.length>1600000)throw Error('unknown table')
     const gzip=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(code):Uint8Array.from(atob(code),c=>c.charCodeAt(0))
     const stream=new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'))
     bytes=new Uint8Array(await new Response(stream).arrayBuffer())
     if(bytes.length!==1597668)throw Error('incomplete table')
     offset=new Uint32Array(199999)
     table=new Uint32Array(mask+1)
     let pos=0
     for(let i=1;i<=199998;i++){
       const len=bytes[pos++]
       if(!len||len>128||pos+len>bytes.length)throw Error('invalid rank')
       offset[i]=pos
       let index=hash(bytes,pos,pos+len)
       while(table[index])index=(index+1)&mask
       table[index]=i
       pos+=len
       if((i&32767)===0)await new Promise(resolve=>setTimeout(resolve,0))
     }
     if(pos!==bytes.length)throw Error('extra data')
     ready=true
   }catch{bytes=table=offset=null}
   return ready
 }
 function rank(data,lo,hi){
   if(hi-lo>128)return missing
   let i=hash(data,lo,hi),key
   outer:while((key=table[i])){
     i=(i+1)&mask
     let p=offset[key]
     if(bytes[p-1]!==hi-lo)continue
     for(let k=lo;k<hi;k++)if(bytes[p++]!==data[k])continue outer
     return key
   }
   return missing
 }
 // Reuse only integer offsets and ranks for short pieces.
 const pos=new Uint16Array(258),ranks=new Uint32Array(258)
 function merge(data){
   let n=data.length
   if(n<=1||rank(data,0,n)!==missing)return 1
   if(n===2)return 2
   for(let i=0;i<n-1;i++){pos[i]=i;ranks[i]=rank(data,i,i+2)}
   pos[n-1]=n-1;pos[n]=n
   while(n>1){
     let best=missing,idx=0
     for(let i=0;i<n-1;i++)if(ranks[i]<best){best=ranks[i];idx=i}
     if(best===missing)break
     pos.copyWithin(idx+1,idx+2,n+1)
     ranks.copyWithin(idx,idx+1,n-1)
     n--
     if(idx>0)ranks[idx-1]=rank(data,pos[idx-1],pos[idx+1])
     if(idx<n-1)ranks[idx]=rank(data,pos[idx],pos[idx+2])
   }
   return n
 }
 // For longer pieces (notably continuous CJK text) never split through a
 // merge. A small min-heap resolves ties in byte order without quadratic scans.
 function longWord(data){
   const n=data.length,prev=new Int32Array(n),next=new Int32Array(n+1)
   const live=new Int32Array(n),heap=[]
   function offer(i){
     if(i<0||next[i]===n){if(i>=0)live[i]=0;return}
     const r=rank(data,i,next[next[i]])
     live[i]=r
     if(r===missing)return
     const v=r*n+i
     let j=heap.length
     while(j>0&&heap[(j-1)>>1]>v){heap[j]=heap[(j-1)>>1];j=(j-1)>>1}
     heap[j]=v
   }
   for(let i=0;i<n;i++){prev[i]=i-1;next[i]=i+1}
   for(let i=0;i<n-1;i++)offer(i)
   let total=n
   while(heap.length){
     const value=heap[0],last=heap.pop()
     if(heap.length){
       let pos=0
       while(pos*2+1<heap.length){
         let child=pos*2+1
         if(heap[child+1]<heap[child])child++
         if(heap[child]>=last)break
         heap[pos]=heap[child];pos=child
       }
       heap[pos]=last
     }
     const i=value%n
     if(live[i]!==Math.floor(value/n))continue
     const removed=next[i],after=next[removed]
     live[removed]=0;next[i]=after
     if(after<n)prev[after]=i
     total--
     offer(prev[i]);offer(i)
   }
   return total
 }
 function word(s){
   if(s.length===1&&s.charCodeAt(0)<128)return 1
   const data=encoder.encode(s)
   return data.length<=256?merge(data):longWord(data)
 }
 function fallback(s){
   let sum=0
   for(const [v] of s.matchAll(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{M}]+|\p{N}{1,3}|\s+|./gu)){
     if(/^\s/.test(v))sum+=/[\r\n]/.test(v)?1:Math.floor(v.length/6)
     else if(/^\p{Script=Han}/u.test(v))sum+=.74
     else if(/^\p{L}/u.test(v))sum+=Math.max(1,v.length/5)
     else sum+=v.length>1&&!/^\d/.test(v)?2:1
   }
   return s?Math.max(1,Math.round(sum)):0
 }
 function count(text){
   if(!text)return 0
   if(!ready)return fallback(text)
   const words=new Map()
   let n=0
   for(const [s] of text.matchAll(parts)){
     let v=words.get(s)
     if(!v){v=word(s);if(words.size<1024&&s.length<80)words.set(s,v)}
     n+=v
   }
   return n
 }
 return {supply,count,get ready(){return ready},get started(){return started}}
}
