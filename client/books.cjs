'use strict'
// A bookmark is an address in a thread and an optional, explicitly typed name.
// Message bodies, page titles, selections and paths never enter this file.
const {threadId}=require('../skin/bundle.cjs')
const token=s=>typeof s==='string'&&/^[\w:.-]{1,180}$/.test(s)
function clean(b){
 if(!threadId(b?.id)||!token(b?.turn)||!token(b?.item)||typeof b?.label!=='string')return null
 const label=Array.from(b.label.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,' ').replace(/\s+/gu,' ').trim()).slice(0,48).join('')
 const where=Number.isFinite(b.where)?Math.min(1,Math.max(0,b.where)):0
 return {id:b.id,turn:b.turn,item:b.item,label,where,at:Number.isSafeInteger(b.at)&&b.at>0?b.at:0}
}
const key=b=>JSON.stringify([b.id,b.turn,b.item])
class Notebook{
 constructor(raw,save){
   this.save=save;this.rev=0;this.rows=new Map()
   this.invalid=!!raw&&(raw.version!==1||!Array.isArray(raw.items))
   if(!this.invalid)for(const row of raw?.items||[]){
     const b=clean(row)
     if(b)this.rows.set(key(b),b)
     else this.invalid=true
   }
 }
 list(id){
   return threadId(id)?[...this.rows.values()].filter(v=>v.id===id).sort((a,b)=>b.at-a.at):[]
 }
 commit(requests){
   const ack=[]
   if(!Array.isArray(requests)||!requests.length)return {ack}
   if(this.invalid)return {ack,error:'file'}
   const next=new Map(this.rows)
   let changed=false
   for(const item of requests.slice(0,24)){
     const b=clean(item)
     if(!b||!Number.isSafeInteger(item.seq)||item.seq<1)continue
     const k=key(b),old=next.get(k)
     if(item.remove===true)changed=next.delete(k)||changed
     else if(!old||b.label!==old.label){
       if(!old&&next.size>=10000)return {ack:[],error:'capacity'}
       b.at=old?.at||Date.now()
       if(old)b.where=old.where
       next.set(k,b);changed=true
     }
     ack.push(item.seq)
   }
   if(changed){
     try{this.save({version:1,items:[...next.values()]})}
     catch{return {ack:[],error:'file'}}
     this.rows=next;this.rev++
   }
   return {ack}
 }
}
module.exports={Notebook}
