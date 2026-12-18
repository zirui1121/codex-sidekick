'use strict'
const fs=require('node:fs'),path=require('node:path')
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8')
const key='__lumiNativeStyle3'
const scripts=['editor.js','light.js','edge.js','reading.js','panel.js','runtime.js'].map(read).join('\n;\n')
const assets={css:read('shell.css'),panel:read('panel.css'),art:'data:image/webp;base64,'+fs.readFileSync(path.join(__dirname,'abyss.webp')).toString('base64')}
const threadId=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)
const percent=(n,min,max,standard)=>Number.isFinite(n)?Math.max(min,Math.min(max,Math.round(n))):standard
const typeSize=n=>percent(Math.round(n/5)*5,80,160,100)
function options(p){
 return {period:['7','30','all'].includes(p?.period)?p.period:'7',height:Number.isFinite(p?.height)?Math.max(0,Math.min(Math.round(p.height),540)):0,
   compact:p?.compact===true,smooth:p?.smooth!==false,eco:p?.eco===true,
   brightness:percent(p?.brightness,45,145,90),highlights:percent(p?.highlights,0,200,130),
   flow:percent(p?.flow,0,200,100),spectrum:p?.spectrum!==false}
}
const check='location.origin==="app://-" && location.pathname==="/index.html" && self===top && document.documentElement.getAttribute("data-codex-window-type")==="electron" && !!document.querySelector(".shell-debug-panel-margins")'
const state='globalThis.'+key+'?.state()'
const quote=o=>JSON.stringify(o).replaceAll('<','\\u003c').replaceAll('>','\\u003e')
function init(prefs){
 return '(()=>{"use strict";if(!('+check+'))return null;\n'+scripts+'\n;const before=globalThis.'+key+';before?.dispose();globalThis.'+key+'=installSkin('+quote(assets)+','+quote(options(prefs))+');return '+state+'})()'
}
function packet(data,revision){
 return 'globalThis.'+key+'?.deliver('+quote(data)+','+Number(revision)+')'
}
function reading(id,pct,ack){
 if(id!==''&&!threadId(id))throw Error('Invalid thread')
 const accepted=ack.filter(a=>Array.isArray(a)&&threadId(a[0])&&Number.isFinite(a[1])).slice(0,50).map(a=>[a[0],typeSize(a[1])])
 return 'globalThis.'+key+'?.reading('+quote(id)+','+typeSize(pct)+','+quote(accepted)+')'
}
function action(name){
 if(!['show','pause','dashboard','editor'].includes(name))throw Error('Unknown view')
 return 'globalThis.'+key+'?.action('+quote(name)+')'
}
function summarize(raw){
 if(!raw?.periods)return null
 const fields=['sessions','messages','activeDays','total','input','output','cached','subTokens','reviewTokens']
 const numbers=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,Number.isFinite(obj?.[k])&&obj[k]>=0?obj[k]:null]))
 const periods={}
 for(const name of ['7','30','all']){
   const source=raw.periods[name]
   if(!source)return null
   periods[name]={...numbers(source,fields),models:(source.models||[]).slice(0,500).map(m=>({model:typeof m.model==='string'?m.model.substring(0,90):'unknown',...numbers(m,['total','input','cached'])}))}
 }
 const daily=raw.daily.filter(i=>/^\d{4}-\d\d-\d\d$/.test(i.date)).slice(-3660).map(d=>({date:d.date,total:Number.isFinite(d.total)?d.total:0}))
 return {...numbers(raw,['issues','updated','recordErrors']),complete:raw.complete===true,daily,periods}
}
function select(raw,id,stats){
 if(!stats)return null
 const src=id?raw.threads?.find(t=>t.id===id):null
 const thread=src?Object.fromEntries(['input','cached','total','context','window','tps'].map(k=>[k,Number.isFinite(src[k])?src[k]:null])):null
 return {...stats,thread}
}
module.exports={reading,threadId,typeSize,init,check,state,packet,action,options,summarize,select}
