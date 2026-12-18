// Scope typography to the native Markdown of one response stream. Using its own
// type variables preserves the original heading ratios and vector/text layout.
// No zoom, global font mutation, DOM text extraction or replacement of messages.
function makeReading(onChange){
 const sheet=new CSSStyleSheet()
 const pending=new Map(),chatSizes=new Map()
 let id='',size=100,enabled=false,raf=0,anchor=null
 const valid=k=>typeof k==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(k)
 const clamp=n=>Number.isFinite(n)?Math.min(160,Math.max(80,Math.round(n/5)*5)):100
 const chat=()=>id.startsWith('chat:')
 const dot=()=>/^chat:\d+:dot:/.test(id)
 const root=()=>dot()?'[data-lumi-dot-scroll] .message-row:not(.self) .message-text':chat()?
   '[data-lumi-chat-pane] :is([data-chatgpt-assistant-response],[data-message-author-role=assistant],[data-chatgpt-conversation-turn]) [data-markdown-text-style=assistant-message]':
   '.thread-scroll-container :is([data-response-update-thread="'+id+'"],[data-response-update-thread="local:'+id+'"]) [data-markdown-text-style="assistant-message"]'
 function mount(){
   if(enabled)return
   document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet]
   enabled=true
 }
 function cancel(){if(raf)cancelAnimationFrame(raf);raf=0;anchor=null}
 function keepPlace(){
   if(raf||!id||!enabled)return
   const target=document.querySelector(root())
   const pane=target?.closest('.thread-scroll-container,[data-app-action-timeline-scroll],[data-lumi-chat-pane]')
   if(!pane||pane.scrollHeight<=pane.clientHeight+2)return
   const r=pane.getBoundingClientRect()
   // A paragraph is used only for its position. Never ask the native editor for text.
   if(pane.scrollHeight-pane.clientHeight-pane.scrollTop<5)anchor={pane,end:true}
   else {
     for(const y of [48,90,150,230]){
       const e=document.elementFromPoint(r.left+r.width*.46,r.top+y)?.closest('p,li,h1,h2,h3,h4,h5,h6,tr')
       if(!e||!pane.contains(e)||!e.closest(root()))continue
       anchor={pane,e,top:e.getBoundingClientRect().top}
       break
     }
   }
   if(anchor)raf=requestAnimationFrame(()=>{
     const a=anchor;anchor=null;raf=0
     if(!a?.pane?.isConnected||!a.pane.offsetWidth)return
     if(a.end){a.pane.scrollTop=a.pane.scrollHeight;return}
     if(a.e?.isConnected&&a.pane.contains(a.e)){
       const change=a.e.getBoundingClientRect().top-a.top
       if(Math.abs(change)>1&&Math.abs(change)<a.pane.scrollHeight)a.pane.scrollTop+=change
     }
   })
 }
 function apply(){
   sheet.replaceSync(!enabled||!id||size===100?'':`
     @media screen {
       html[data-lumi] ${root()} {
        --markdown-font-size:calc(var(--markdown-host-font-size,var(--codex-chat-font-size,14px)) * ${size/100})!important;
        --markdown-small-font-size:max(11px,calc(var(--markdown-font-size)*.875))!important;
        --markdown-line-height:calc(var(--markdown-font-size)*1.625)!important;
        --markdown-space:calc(var(--markdown-font-size)/4)!important;
       }
       ${dot()?`html[data-lumi] ${root()} {
          font-size:calc(var(--codex-chat-font-size,15px) * ${size/100})!important;line-height:1.6!important
       }`:chat()?`html[data-lumi] [data-lumi-chat-pane] :is([data-chatgpt-assistant-response],[data-message-author-role=assistant]) .markdown:not([data-markdown-text-style]):not([data-markdown-text-style] *) {
          font-size:${size/100}em!important;line-height:1.625!important
       }`:''}
     }`)
   onChange()
 }
 function select(key){
   const next=valid(key)||typeof key==='string'&&key.startsWith('chat:')?key:''
   if(id===next)return
   cancel();id=next;size=(chat()?chatSizes:pending).get(id)??100
   apply()
 }
 function change(n){
   if(!enabled||!id||!Number.isFinite(n))return false
   const v=clamp(n)
   if(v===size)return true
   keepPlace()
   size=v
   if(chat()){
     if(v===100)chatSizes.delete(id)
     else chatSizes.set(id,v)
     if(chatSizes.size>250)chatSizes.delete(chatSizes.keys().next().value)
   }else pending.set(id,v)
   apply()
   return true
 }
 // The native host persists only changed UUID/percentage pairs. When an older
 // reply arrives during a drag, do not move the handle back or erase newer edits.
 function receive(key,n,accepted){
   for(const [thread,value] of accepted){
     if(pending.get(thread)===value)pending.delete(thread)
   }
   if(key===id&&id&&!pending.has(id)&&clamp(n)!==size){
     size=clamp(n);apply()
   }
   return true
 }
 function unmount(){
   cancel();enabled=false;id='';size=100;chatSizes.clear()
   sheet.replaceSync('')
   document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==sheet)
 }
 return {mount,select,change,receive,unmount,clearChat(){chatSizes.clear()},
   get available(){return !!id},get size(){return size},get changes(){return [...pending].slice(0,50)}
 }
}

