// One ephemeral reading aid in this window. A canvas copies only the already
// decoded pixels. It is never serialized and never requests or exports a URL.
function paperText(value,code){
 const el=clipEl(code?'pre':'div','paper-text')
 if(code){el.textContent=value.text;return el}
 if(value.known===true&&!clipRender(clipTeX(value.text).tex,el))return el
 let pos=0,used=0
 for(const m of value.text.matchAll(/\\\(([^]*?)\\\)|\\\[([^]*?)\\\]/g)){
   if(used++>=12)break
   el.append(document.createTextNode(value.text.slice(pos,m.index)))
   const part=clipEl('span','paper-inline')
   if(clipRender(m[1]||m[2]||'',part))part.textContent=m[0]
   else part.querySelector('math')?.setAttribute('display','inline')
   el.append(part);pos=m.index+m[0].length
 }
 el.append(document.createTextNode(value.text.slice(pos)))
 return el
}
function makePaper({shell,root,prefs,signal,route,identity,same,button,notice,refresh,available}){
 const pane=clipEl('section','paper glass'),bar=clipEl('div','paper-heading'),content=clipEl('div','paper-content')
 pane.setAttribute('aria-label','题面随读');pane.hidden=true
 content.tabIndex=0;content.setAttribute('role','region');content.setAttribute('aria-label','已固定的题面')
 const symbol=clipIcon('pin'),title=clipEl('strong','','题面随读'),summary=clipEl('span','paper-label')
 let entry=null,original=null,collapsed=false,anchor=null,editorRoot=null,space=null,draw=0
 let hot=null,leave=0
 const toggle=button('收起题面','down',()=>{collapsed=!collapsed;fold();align()},'icon paper-toggle')
 const close=button('取消固定','close',clear,'icon paper-remove')
 const source=button('定位原文','locate',()=>{
   if(!original?.isConnected||!same(entry,route())){notice('原文暂未加载。已固定的题面仍可阅读。');return}
   original.scrollIntoView({block:'center',behavior:'instant'})
 },'icon paper-locate')
 const bigger=button('放大题图','expand',()=>{
   pane.toggleAttribute('data-large');sizeLabel();align()
 },'icon paper-expand')
 function sizeLabel(){
   const label=pane.hasAttribute('data-large')?'缩小题图':'放大题图'
   bigger.title=label;bigger.setAttribute('aria-label',label)
 }
 const hover=button('固定这张图片','pin',()=>{
   const node=hot
   hide()
   if(!validImage(node))return
   const r=route(false,node)
   if(!r||!same(r,route())){notice('请等对话载入后再固定图片。');return}
   const canvas=clipEl('canvas','paper-image')
   canvas.setAttribute('role','img');canvas.setAttribute('aria-label','固定的题图')
   const scale=Math.min(1,2200/node.naturalWidth,1800/node.naturalHeight)
   canvas.width=Math.max(1,Math.round(node.naturalWidth*scale))
   canvas.height=Math.max(1,Math.round(node.naturalHeight*scale))
   try{canvas.getContext('2d').drawImage(node,0,0,canvas.width,canvas.height)}
   catch{notice('暂时无法固定这张图片。');return}
   pin(r,canvas,node,'题图 · '+node.naturalWidth+' × '+node.naturalHeight,true)
 },'icon pin-image glass')
 hover.hidden=true
 bar.append(symbol,title,summary,bigger,source,toggle,close);pane.append(bar,content);root.append(pane,hover)
 const resized=new ResizeObserver(align)
 function fold(){
   pane.toggleAttribute('data-folded',collapsed);content.hidden=collapsed
   bigger.hidden=collapsed||!pane.hasAttribute('data-image')
   const label=collapsed?'展开题面':'收起题面'
   toggle.title=label;toggle.setAttribute('aria-label',label);toggle.setAttribute('aria-expanded',String(!collapsed))
 }
 function align(){
   if(!draw&&entry&&!signal.aborted)draw=requestAnimationFrame(position)
 }
 function position(){
   draw=0
   if(!entry||pane.hidden||!anchor||!editorRoot?.isConnected||!anchor.isConnected)return
   const a=anchor.getBoundingClientRect(),b=editorRoot.getBoundingClientRect(),pad=8
   const width=Math.floor(Math.min(a.width-2*pad,Math.max(b.width,Math.min(308,a.width-16)),780,innerWidth-16))
   if(width<180||a.height<105||a.bottom<=0){pane.style.visibility='hidden';unreserve();return}
   pane.style.visibility=''
   const top=Math.max(6,a.top+6)
   const left=Math.max(8,a.left+pad,Math.min(a.right-width-pad,innerWidth-width-8,b.left+(b.width-width)/2))
   pane.style.width=width+'px';pane.style.top=Math.round(top)+'px';pane.style.left=Math.round(left)+'px'
   const room=Math.max(48,Math.min(innerHeight,b.top)-top-60)
   const tall=pane.hasAttribute('data-large')
   const h=Math.floor(Math.max(48,Math.min(room,(tall?.47:.245)*a.height,tall?440:218)))
   pane.style.setProperty('--paper-h',h+'px')
   const reserve=Math.ceil(pane.offsetHeight)+10
   if(space&&space.style.getPropertyValue('--lumi-reserve')!==reserve+'px')
     space.style.setProperty('--lumi-reserve',reserve+'px')
 }
 function unreserve(){
   if(space)space.style.removeProperty('--lumi-reserve')
 }
 function detach(){
   resized.disconnect();unreserve()
   pane.hidden=true;anchor=null;editorRoot=space=null
   cancelAnimationFrame(draw);draw=0
 }
 function clear(){
   hide();detach();entry=null;original=null
   content.replaceChildren();summary.textContent=''
 }
 function reset(local){
   hide()
   if(!entry||!local||entry.address!==local.address||!editorRoot?.contains(local.editor)){clear();return}
   entry.account=local.account
   if(innerWidth<540||innerHeight<520){collapsed=true;fold()}
   align()
 }
 function sync(cur){
   if(!entry)return
   if(!prefs.reference||!same(cur,entry)){clear();return}
   if(editorRoot!==cur.root||!anchor?.isConnected){
     detach()
     const native=cur.root.closest('.thread-scroll-container,[data-app-action-timeline-scroll]')
     const area=native?.parentElement
     if(area?.matches('[data-request-input-activity-root]'))space=area
     const transcript=cur.scope.querySelector('[data-thread-find-target=conversation],article')
     anchor=space||native||transcript||cur.scope
     if(anchor===shell||anchor===document.body)anchor=cur.pane
     editorRoot=cur.root
     for(const n of [anchor,editorRoot,pane])resized.observe(n)
   }
   source.hidden=!original?.isConnected
   if(pane.hidden){pane.hidden=false;pane.style.visibility='hidden'}
   align()
 }
 function pin(where,value,from,label,image){
   if(!prefs.reference||!where||!same(where,route()))return
   clear()
   entry=identity(where);original=from;collapsed=innerWidth<540||innerHeight<520
   pane.toggleAttribute('data-image',image)
   pane.removeAttribute('data-large');sizeLabel()
   summary.textContent=label
   content.append(value);content.scrollTop=0
   fold();sync(where);refresh()
   const s=getSelection()
   if(s?.rangeCount&&shell.contains(s.anchorNode))s.removeAllRanges()
 }
 function select(where,value,range){
   const el=clipElement(range.startContainer)
   const from=el.closest('pre,p,blockquote,li,h1,h2,h3,h4')||el
   const code=!!el.closest('pre,code')
   pin(where,paperText(value,code),from,(code?'代码 · ':'')+value.text.trim().replace(/\s+/g,' ').slice(0,100),false)
 }
 function validImage(el){
   return el?.localName==='img'&&el.isConnected&&el.complete&&el.naturalWidth>0&&el.offsetWidth>=48&&el.offsetHeight>=38&&
     !el.closest('.sidebar-foreground,'+clipInactive)&&shell.contains(el)&&
     !!el.closest('[data-thread-navigation-content=attachment],[data-composer-attachments-row],'+clipBody)
 }
 function hide(){clearTimeout(leave);hot=null;hover.hidden=true}
 function offer(e){
   if(!prefs.reference||!available()||e.pointerType==='touch')return
   const el=e.target?.nodeType===1?e.target:null
   const n=el?.localName==='img'?el:el?.closest('button,[role=button]')?.querySelector('img')
   if(!validImage(n))return
   clearTimeout(leave);hot=n
   const r=n.getBoundingClientRect()
   hover.style.left=Math.round(Math.min(innerWidth-40,Math.max(6,r.left+4)))+'px'
   hover.style.top=Math.round(Math.min(innerHeight-40,Math.max(6,r.top+4)))+'px'
   hover.hidden=false
 }
 function away(){
   clearTimeout(leave);leave=setTimeout(()=>{if(!hover.matches(':hover')&&root.activeElement!==hover)hide()},220)
 }
 shell.addEventListener('pointerover',offer,{signal,passive:true})
 shell.addEventListener('focusin',offer,{signal})
 shell.addEventListener('pointerout',()=>{if(hot)away()},{signal,passive:true})
 shell.addEventListener('focusout',()=>{if(hot)away()},{signal})
 hover.addEventListener('pointerenter',()=>clearTimeout(leave))
 hover.addEventListener('pointerleave',away)
 hover.addEventListener('blur',hide)
 window.addEventListener('keydown',e=>{
   if(!hot||hover.hidden)return
   if(e.key==='Escape')hide()
   if(e.key==='Tab'&&!e.shiftKey&&e.target!==hover&&e.target?.contains?.(hot)){e.preventDefault();hover.focus()}
 },{capture:true,signal})
 document.addEventListener('scroll',()=>{if(hot)hide()},{signal,capture:true,passive:true})
 window.addEventListener('resize',()=>{hide();align()},{signal})
 return {select,clear,hide,reset,sync,get active(){return !!entry}}
}
