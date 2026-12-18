// The only edit surface is the app's own ProseMirror. No keyboard proxy, no draft mirror.
function bindEditor(root,editor,body,frame,api){
  const listeners=new AbortController(), {signal}=listeners
  const listen=(node,key,fn,opts={})=>node.addEventListener(key,fn,{...opts,signal})
  const grip=document.createElement('lumi-grip'), caret=document.createElement('lumi-caret')
  const motion=matchMedia('(prefers-reduced-motion:reduce)'),hc=matchMedia('(forced-colors:active)')
  let moving=null,raf=0,fadeTimer=0,drag=0,composing=false,previous=null,animation=null
  const prefersNative=()=>!api.prefs.smooth||motion.matches||hc.matches||document.documentElement.dataset.reducedMotion==='true'
  caret.setAttribute('aria-hidden','true')
  grip.setAttribute('title','上下拖动调整输入高度 · 双击恢复自动高度')
  grip.setAttribute('role','separator')
  grip.setAttribute('aria-label','输入框高度。上下方向键调节，双击或按 Home 恢复自动高度')
  grip.setAttribute('aria-orientation','horizontal')
  grip.tabIndex=0
  body.append(caret,grip)
  function nativeCaret(){
    clearTimeout(fadeTimer)
    if(editor.hasAttribute('data-lumi-cursor')) editor.removeAttribute('data-lumi-cursor')
    caret.hidden=true
    previous=null;animation?.cancel();animation=null
  }
  nativeCaret()
  function bounds(){
    const area=root.closest('[data-app-shell-main-pane],[role=main]')?.clientHeight||innerHeight
    if(api.dot&&api.chatPane?.isConnected){
      const footer=(root.closest('.conversation-footer')||root.closest('.composer-wrap')||root).getBoundingClientRect()
      const pane=api.chatPane.getBoundingClientRect()
      const scale=frame.getBoundingClientRect().height/Math.max(1,frame.offsetHeight)||1
      const available=(Math.min(innerHeight,footer.bottom)-Math.max(0,pane.top))/scale
      const controls=Math.max(0,footer.height/scale-frame.offsetHeight)
      const reading=Math.min(180,Math.max(128,available*.24))
      return Math.max(40,Math.floor(Math.min(540,area*.59,available-controls-reading)))
    }
    const reserve=root.getAttribute('data-composer-placement')==='home'?260:156
    return Math.max(58,Math.round(Math.min(540,area*.59,area-reserve)))
  }
  function setHeight(px,save){
    const max=bounds(),v=px?Math.max(40,Math.min(max,Math.round(px))):0
    if(api.dot)root.style.setProperty('--lumi-dot-cap',max+'px')
    if(save)api.save({height:v})
    if(v){
      root.style.setProperty('--lumi-height',v+'px')
      root.setAttribute('data-lumi-resized','')
    }else{
      root.removeAttribute('data-lumi-resized')
      root.style.removeProperty('--lumi-height')
    }
    grip.setAttribute('aria-valuemin','40')
    grip.setAttribute('aria-valuemax',String(max))
    grip.setAttribute('aria-valuenow',String(v||40))
    grip.setAttribute('aria-valuetext',v?v+' 像素':'自动')
    queue()
    api.layout()
  }
  function stopDrag(ev,cancel=false){
    if(!moving||ev&&ev.pointerId!=null&&ev.pointerId!==moving.id)return
    if(drag){cancelAnimationFrame(drag);drag=0}
    const m=moving;moving=null
    if(grip.hasPointerCapture(m.id))grip.releasePointerCapture(m.id)
    grip.removeAttribute('data-dragging')
    if(cancel||Math.abs(m.last-m.initial)<3)setHeight(m.original,false)
    else setHeight(m.last<42?0:m.last,true)
    api.layout()
  }
  listen(grip,'pointerdown',e=>{
    if(e.button!==0||!e.isPrimary)return
    e.preventDefault();e.stopPropagation()
    if(e.detail===2){setHeight(0,true);return}
    const initial=frame.offsetHeight
    moving={id:e.pointerId,base:e.clientY,original:api.prefs.height,initial,last:initial,
      scale:frame.offsetHeight/Math.max(1,frame.getBoundingClientRect().height)}
    grip.setPointerCapture(e.pointerId);grip.setAttribute('data-dragging','1')
  })
  listen(grip,'pointermove',e=>{
    if(!moving||e.pointerId!==moving.id)return
    moving.last=moving.initial+(moving.base-e.clientY)*moving.scale
    if(!drag)drag=requestAnimationFrame(()=>{drag=0;if(moving)setHeight(moving.last,false)})
  })
  listen(grip,'pointerup',e=>stopDrag(e))
  listen(grip,'pointercancel',e=>stopDrag(e,true))
  listen(grip,'lostpointercapture',e=>stopDrag(e,true))
  listen(grip,'dblclick',e=>{e.preventDefault();e.stopPropagation();stopDrag(null,true);setHeight(0,true)})
  listen(grip,'click',e=>{e.preventDefault();e.stopPropagation()})
  listen(grip,'keydown',e=>{
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
    e.preventDefault();e.stopPropagation()
    setHeight(e.key==='Home'?0:e.key==='End'?bounds():frame.offsetHeight+(e.key==='ArrowUp'?1:-1)*(e.shiftKey?56:22),true)
  })
  // Never edit, wrap, split or read the text nodes of the user's document.
  // During IME composition the selected range may be the marked syllable.
  function rangePoint(sel){
    const node=sel.focusNode,offset=sel.focusOffset
    if(!node||!editor.contains(node)||!sel.rangeCount||(!composing&&!sel.isCollapsed))return
    const r=document.createRange();r.setStart(node,offset);r.collapse(true)
    const rects=r.getClientRects()
    let b=rects.length?rects[rects.length-1]:null
    if(b&&b.height>2)return {left:b.left,top:b.top,h:b.height}
    if(node.nodeType===3&&node.length){
      const atLeft=offset===0
      r.setStart(node,atLeft?0:offset-1);r.setEnd(node,atLeft?1:offset)
      b=r.getBoundingClientRect()
      if(!b.height)return
      const rtl=getComputedStyle(node.parentElement).direction==='rtl'
      return {left:(atLeft!==rtl)?b.left:b.right,top:b.top,h:b.height}
    }
    const el=node.nodeType===1?node:node.parentElement
    if(!el||!editor.contains(el)||(!el.querySelector('br')&&el.childNodes.length))return
    const br=el.querySelector('br'), line=br?.getBoundingClientRect()
    if(line?.height>2)return {left:line.left,top:line.top,h:line.height}
    const cs=getComputedStyle(el),q=el.getBoundingClientRect(),h=parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)*1.45
    return {left:q.left+parseFloat(cs.paddingLeft),top:q.top+parseFloat(cs.paddingTop),h}
  }
  function draw(){
    raf=0
    if(!editor.isConnected||document.hidden||!document.hasFocus()||document.activeElement!==editor||
      prefersNative()||!editor.isContentEditable)return nativeCaret()
    try{
      const sel=document.getSelection(),pt=sel&&rangePoint(sel)
      if(!pt)return nativeCaret()
      const f=frame.getBoundingClientRect(),p=body.getBoundingClientRect()
      const scale=p.width/body.offsetWidth||1
      if(!p.width||pt.top+pt.h*.55<f.top||pt.top+pt.h*.55>f.bottom||
         pt.left<f.left-1||pt.left>f.right+1||pt.h>f.height*1.2)return nativeCaret()
      const round=n=>Math.round(n*devicePixelRatio)/devicePixelRatio
      const x=round((pt.left-p.left)/scale-body.clientLeft),h=Math.max(11,Math.min(32,round(pt.h/scale)))
      const y=round((pt.top-p.top+pt.h*.5)/scale-h*.5-body.clientTop)
      if(![x,y,h].every(Number.isFinite))return nativeCaret()
      if(previous&&previous.x===x&&previous.y===y&&previous.h===h&&previous.ime===composing)return
      const next='translate3d('+x+'px,'+y+'px,0)'
      const smooth=previous&&Math.abs(previous.y-y)<45&&Math.abs(previous.x-x)<188
      caret.hidden=false
      caret.style.height=h+'px'
      if(smooth&&(previous.x!==x||previous.y!==y)){
        // Sample the ease-out curve once per move. A 240 Hz monitor should not
        // cause 24 style updates just to move one character to the right.
        let sx=previous.x,sy=previous.y
        if(animation?.playState==='running'){
          const matrix=new DOMMatrixReadOnly(getComputedStyle(caret).transform)
          sx=matrix.m41;sy=matrix.m42
        }
        animation?.cancel()
        const delta=Math.hypot(x-sx,y-sy)
        const n=Math.max(4,Math.min(api.prefs.eco?5:8,Math.ceil(delta*.35)+1))
        const duration=Math.min(composing?80:92,Math.max(55,n*12))
        const path=[]
        for(let i=0;i<=n;i++){
           const t=i/n,u=1-(1-t)**2.05
           const tx=sx+(x-sx)*u,ty=sy+(y-sy)*u
           path.push({offset:t,transform:'translate3d('+tx+'px,'+ty+'px,0)',easing:'steps(1,end)'})
        }
        animation=caret.animate(path,{duration,fill:'none'})
      }else{animation?.cancel();animation=null}
      caret.style.transform=next
      if(!caret.hasAttribute('data-lit'))caret.setAttribute('data-lit','')
      caret.toggleAttribute('data-ime',composing)
      previous={x,y,h,ime:composing}
      if(!editor.hasAttribute('data-lumi-cursor'))editor.setAttribute('data-lumi-cursor','')
      clearTimeout(fadeTimer)
      if(!composing)fadeTimer=setTimeout(()=>caret.removeAttribute('data-lit'),450)
    }catch{nativeCaret()}
  }
  function queue(){
    if(!raf&&!signal.aborted)raf=requestAnimationFrame(draw)
  }
  listen(document,'selectionchange',()=>{if(previous||document.activeElement===editor)queue()})
  for(const e of ['input','focus','compositionupdate','pointerup'])listen(editor,e,queue)
  listen(editor,'compositionstart',()=>{composing=true;queue()})
  listen(editor,'compositionend',()=>{composing=false;queue()})
  listen(editor,'blur',()=>{composing=false;nativeCaret()})
  listen(window,'focus',queue)
  listen(window,'blur',()=>{nativeCaret();stopDrag(null,true)})
  listen(window,'resize',()=>{if(!moving)setHeight(api.prefs.height,false)})
  listen(document,'visibilitychange',()=>document.hidden?nativeCaret():queue())
  for(const el of [editor,frame,frame.parentElement,body])listen(el,'scroll',queue,{passive:true})
  const observer=new ResizeObserver(queue)
  for(const el of [editor,frame,body])observer.observe(el)
  let adapt=0
  const room=api.dot&&new ResizeObserver(()=>{
    if(!moving&&!adapt)adapt=requestAnimationFrame(()=>{
      adapt=0
      if(!moving&&root.isConnected&&!signal.aborted)setHeight(api.prefs.height,false)
    })
  })
  if(room)for(const el of [root.closest('.conversation-footer')||root,api.chatPane,frame])room.observe(el)
  for(const q of [hc,motion])listen(q,'change',queue)
  setHeight(api.prefs.height,false)
  return {
    editor,root,body,frame,grip,
    sync(){if(!moving)setHeight(api.prefs.height,false);queue()},
    destroy(){
      listeners.abort();observer.disconnect();nativeCaret()
      if(room){room.disconnect();cancelAnimationFrame(adapt);root.style.removeProperty('--lumi-dot-cap')}
      cancelAnimationFrame(raf);cancelAnimationFrame(drag)
      root.removeAttribute('data-lumi-resized');root.style.removeProperty('--lumi-height')
      caret.remove();grip.remove()
    }
  }
}
