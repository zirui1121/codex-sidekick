'use strict'
const fs=require('node:fs'),path=require('node:path')
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8')
// Only compact plain script lines. Leave templates, continued strings, and
// the pinned third-party parser byte-for-byte intact.
function script(file){
 const source=read(file)
 return /\x60|\\\r?\n/.test(source)?source:source.replace(/^[ \t]*(?:\/\/[^\r\n]*)?/gm,'')
}
function style(file){
 return read(file).replace(/\/\*[\s\S]*?\*\//g,'').replace(/^[ \t]+/gm,'')
}
const {scenes,options,mergeOptions}=require('./gallery.cjs')
const key='__lumiNativeStyle3'
// Hold off on instantiating the offline parser until a formula is actually opened.
// Keep the UMD export private to this isolated renderer, including on re-install.
const katex='let cachedTeX;function lumiTeX(){if(cachedTeX)return cachedTeX;const module={exports:{}},exports=module.exports;\n'+read('katex.min.js')+'\n;return cachedTeX=module.exports}\n'
const scripts=katex+['editor.js','figures.js','environments.js','light.js','edge.js','reading.js','stream.js','sidebar.js','extract.js','tokens.js','chat.js','dot.js','notation.js','compare.js','reference.js','clippings.js','desk.js','rounds.js','panel.js','runtime.js'].map(script).join('\n;\n')
const gallery=scenes.map(({file,...s})=>({...s,art:'data:image/webp;base64,'+fs.readFileSync(path.join(__dirname,file)).toString('base64')}))
const assets={css:['shell.css','conversation.css','figures.css','dot.css'].map(style).join('\n'),panel:['panel.css','desk.css','rounds.css'].map(style).join('\n'),clippings:style('clippings.css'),gallery}
const threadId=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)
const percent=(n,min,max,standard)=>Number.isFinite(n)?Math.max(min,Math.min(max,Math.round(n))):standard
const typeSize=n=>percent(Math.round(n/5)*5,80,160,100)
function appearance(p,revision){
 if(!Number.isSafeInteger(revision)||revision<0)throw Error('Invalid revision')
 return 'globalThis.'+key+'?.appearance('+quote(options(p))+','+revision+')'
}
const check='location.origin==="app://-" && location.pathname==="/index.html" && self===top && document.documentElement.getAttribute("data-codex-window-type")==="electron" && !!document.querySelector(".shell-debug-panel-margins")'
const state='globalThis.'+key+'?.state()'
const quote=o=>JSON.stringify(o).replaceAll('<','\\u003c').replaceAll('>','\\u003e')
function init(prefs){
 return '(()=>{"use strict";if(!('+check+'))return null;\n'+scripts+'\n;const before=globalThis.'+key+';before?.dispose();globalThis.'+key+'=installSkin('+quote(assets)+','+quote(options(prefs))+');return '+state+'})()'
}
function vocabulary(){
 return 'globalThis.'+key+'?.vocabulary('+quote(require('./vocab.cjs'))+')'
}
function packet(data,revision){
 return 'globalThis.'+key+'?.deliver('+quote(data)+','+Number(revision)+')'
}
function extras(id,book,limits,completed){
 if(id!==''&&!threadId(id))throw Error('Invalid thread')
 return 'globalThis.'+key+'?.extras('+quote({id,book,limits,completed})+')'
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
module.exports={appearance,mergeOptions,reading,threadId,typeSize,init,check,state,packet,vocabulary,extras,action,options,summarize,select}
