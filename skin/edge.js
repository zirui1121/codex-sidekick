// One movable border, outside the app's editable tree. Never block selection,
// native resize handles, menus, dragging, scroll, caret hits or window chrome.
function makeEdge(shell,api){
 const edge=document.createElement('lumi-edge')
 edge.setAttribute('aria-hidden','true')
 const shadow=edge.attachShadow({mode:'closed'})
 const css=new CSSStyleSheet()
 css.replaceSync(`
  :host {
    display:block;position:fixed;left:0;top:0;pointer-events:none!important;
    z-index:2147483000;-webkit-app-region:no-drag;user-select:none;
    box-sizing:border-box;margin:0;padding:0;
    opacity:0;transition:opacity .22s cubic-bezier(.19,.78,.29,1);
  }
  :host([data-on]) {opacity:var(--energy,.86);transition-duration:.115s}
  :host([data-popup]) {position:absolute}
  .border,.bloom,.bloom::before {
    position:absolute;content:"";inset:0;box-sizing:border-box;border-radius:inherit;
    pointer-events:none!important;
  }
  .border,.bloom::before {
    padding:var(--line,1.3px);
    mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);
    mask-composite:exclude;
  }
  /* The unlit perimeter stays dark. A white reflection fades around the
     nearest corner, with no blur pass or coloured layer on neutral frames. */
  :host(:not([data-kind="composer"])) {
    box-shadow:0 0 0 1px #000a,inset 0 0 0 1px #08080ae6;
    --glint:radial-gradient(var(--rx,220px) var(--ry,206px) at var(--x,50%) var(--y,0%),
      #fff 0% 7%,#ffffffe6 20%,#ffffff8f 44%,#ffffff33 68%,#ffffff0d 86%,#fff0);
  }
  :host(:not([data-kind="composer"])) .border {
    background:var(--glint),linear-gradient(175deg,#33353b,#16171b 40%,#0b0b0d 88%);
  }
  :host([data-soft]:not([data-kind="composer"])) {
    --glint:linear-gradient(120deg,#ffffffbf,#ffffff38 30%,#fff0 65%);
  }
  .bloom {display:none}
  /* Colour is opt-in and confined to the native message composer. */
  :host([data-kind="composer"]) {
    --ray:linear-gradient(105deg,#67dcff 0%,#c18cff 10%,#ff7c94 19%,#ffbd44 25%,#fff1a4 28%,#6ef0e4 36%,#6ab4ff 45%,#9682ff 52%,#f572ca 61%,#ff8256 69%,#ffdf62 74%,#72efcf 84%,#57b9ff 91%,#9f89ff);
  }
  :host([data-kind="composer"]) .border,:host([data-kind="composer"]) .bloom::before {
    background:radial-gradient(92px 74px at var(--x) var(--y),#ffffffe5,#fff5 23%,transparent 77%),
      var(--ray) var(--pos,50%) 50% / 160% 100% no-repeat;
  }
  :host([data-kind="composer"]:not([data-soft])) .bloom {display:block;filter:blur(4px);opacity:var(--bloom,.75)}
  .bloom::before {padding:calc(var(--line) + 1px)}
  :host([data-soft][data-kind="composer"]) .border {background:var(--ray)}
  @media(prefers-reduced-motion:reduce){:host,:host([data-on]){transition:none}}
  @media(forced-colors:active){:host{display:none!important}}
 `)
 shadow.adoptedStyleSheets=[css]
 for(const cls of ['bloom','border']){
   const part=document.createElement('i');part.className=cls;shadow.append(part)
 }
 const stop=new AbortController(),signal=stop.signal
 const listen=(target,k,fn)=>target.addEventListener(k,fn,{capture:true,passive:true,signal})
 let tick=0,hit=null,path=[],x=0,y=0,last=0,armed=false,engaged=false,locked=false
 let watch=null,recent=null
 const composer='[data-composer-surface-variant]'
 const direct=[
   composer,'[data-app-action-sidebar-thread-row]','[data-composer-rail]',
   '[data-user-message-bubble]','[data-local-conversation-final-assistant] pre',
   '.sidebar-foreground :is(button,[role="button"])','[class~="group/sidebar-rail"] button',
   '[role="menuitem"]','[role="option"]','[role="searchbox"]',
   '[data-radix-popper-content-wrapper] [role="menu"]',
   '[role="dialog"][data-state="open"]:not([aria-modal=true])'
 ].join(',')
 const style=edge.style
 const write=(k,v)=>{if(style.getPropertyValue(k)!==v)style.setProperty(k,v)}
 const fit=n=>Math.round(n*devicePixelRatio)/devicePixelRatio
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
 function clear(){
   hit=null;path=[];recent=null;armed=false;engaged=false
   cancelAnimationFrame(tick);tick=0
   edge.removeAttribute('data-on')
   // A top-layer popover must never keep the old fixed-size border in its scroll area.
   if(edge.hasAttribute('data-popup')){edge.remove();edge.removeAttribute('data-popup')}
   watch?.disconnect()
 }
 function sync(){
   locked=api.prefs.eco||api.reduced()||api.auto===true
   edge.toggleAttribute('data-soft',locked)
   if(!api.prefs.spectrum||document.documentElement.dataset.theme!=='dark')clear()
   else if(armed)request()
 }
 function find(){
   const parts=api.boxes()
   const target=path.find(node=>node?.nodeType===1)
   if(!target)return
   const panel=parts.hub?.frames
   if(panel){
     for(const el of panel)if(el&&path.includes(el))return el
   }
   if(target.closest('[role=dialog][aria-modal=true]'))return
   const directHit=target.closest('[data-app-action-sidebar-thread-row]')||target.closest(direct)
   if(directHit)return directHit
   // Also pick up the glass before the cursor crosses its edge. Only a few
   // persistent frames are candidates; never walk a long conversation.
   let best=null,score=17
   for(const el of [parts.compose,parts.hub?.big&&panel?.[0],parts.rail]){
     if(!el?.isConnected)continue
     const b=el.getBoundingClientRect()
     if(!b.width||!b.height)continue
     const outside=Math.max(b.left-x,x-b.right,b.top-y,y-b.bottom)
     const distance=outside<0&&el!==parts.rail?0:Math.abs(outside)
     if(distance<score){score=distance;best=el}
   }
   return best
 }
 function render(t){
   tick=0
   if(!armed||signal.aborted||document.hidden)return
   if(t-last<14){request();return}
   last=t
   const el=find()
   if(!el?.isConnected){clear();return}
   const b=el.getBoundingClientRect()
   const dx=x-b.x,dy=y-b.y
   const dist=Math.max(-dx,dx-b.width,-dy,dy-b.height)
   if(b.width<18||b.height<12||dist>17){clear();return}
   if(hit!==el){
     hit=el;recent=null
     if(!watch)watch=new ResizeObserver(()=>{if(hit)request()})
     watch.disconnect();watch.observe(el)
     const r=getComputedStyle(el).borderTopLeftRadius
     const round=parseFloat(r)|| (el.classList.contains('sidebar-foreground')?15:9)
     style.borderRadius=r.endsWith('%')?r:round+'px'
     const input=el.matches(composer)&&(el.closest('[data-lumi-chat-root]')||el.querySelector('[data-composer-body] .ProseMirror[data-codex-composer="true"][contenteditable="true"]'))
     edge.dataset.kind=input?'composer':el.matches('[data-app-action-sidebar-thread-row]')?'row':el.classList.contains('card')?'panel':'control'
   }
   const pop=el.closest('.popup[popover],.type-popup[popover],.desk-pop[popover]')
   if(pop&&pop.getRootNode()?.host?.matches('lumi-home,lumi-meter')){
      if(edge.parentNode!==pop)pop.append(edge)
      edge.setAttribute('data-popup','')
   }else{
      if(edge.parentNode!==document.body)document.body.append(edge)
      edge.removeAttribute('data-popup')
   }
   const origin=pop?.getBoundingClientRect()
   const left=fit(b.left-(origin?.left||0)),top=fit(b.top-(origin?.top||0)+(pop?.scrollTop||0))
   const small=b.height<54||b.width<230
   const color=edge.dataset.kind==='composer'
   const rect=[left,top,fit(b.width),fit(b.height)].join('/')
   if(recent!==rect){
     recent=rect
     style.transform='translate3d('+left+'px,'+top+'px,0)'
     style.width=fit(b.width)+'px';style.height=fit(b.height)+'px'
     write('--line',small?'1px':color?'1.45px':'1.6px')
     if(!color){
       write('--rx',Math.round(clamp(b.width*.53,58,small?130:246))+'px')
       write('--ry',Math.round(clamp(b.height*.97,40,210))+'px')
     }
   }
   const gain=api.prefs.highlights/100
   const classic=api.prefs.scene==='classic'
   const amount=(small?.58:.78)+.12*gain
   const tint=classic?1:.86
   // Radial falloff already attenuates white at the centre of a card.
   // Preserve the composer's original response, including its outside reach.
   const falloff=color ? .43 : .22
   const distance=dist>0?1-dist/17:1-falloff*clamp(-dist/(small?54:90),0,1)
   const level=color ? amount*tint : (small ? .72 : .975)+.14*(gain-1)
   const intensity=locked ? (color ? .70 : .75) : Math.min(1,level*distance)
   write('--energy',intensity.toFixed(2))
   if(!locked){
     write('--x',Math.round(dx)+'px')
     write('--y',Math.round(dy)+'px')
     if(color){
       write('--pos',Math.round(10+76*clamp(dx/b.width,0,1))+'%')
       write('--bloom',Math.min(.86,gain*(small?.30:.49)*tint).toFixed(2))
     }
   }
   if(!engaged){engaged=true;edge.setAttribute('data-on','')}
 }
 function request(){if(!tick&&armed)tick=requestAnimationFrame(render)}
 function move(e){
   if(e.pointerType==='touch'||document.hidden)return
   api.pointer(e.clientX,e.clientY)
   if(!api.prefs.spectrum||document.documentElement.dataset.theme!=='dark'||e.buttons){
     if(armed)clear()
     return
   }
   x=e.clientX;y=e.clientY;path=e.composedPath();armed=true;request()
 }
 function leave(){clear();api.pointer(null,null)}
 listen(document,'pointermove',move)
 listen(document,'pointerdown',clear)
 listen(document,'pointerup',move)
 listen(document,'pointercancel',leave)
 listen(document,'pointerout',e=>{if(!e.relatedTarget)leave()})
 listen(window,'blur',leave)
 listen(window,'resize',clear)
 listen(document,'scroll',clear)
 listen(document,'visibilitychange',leave)
 listen(document,'keydown',()=>{if(engaged)clear()})
 return {sync,clear,destroy(){clear();stop.abort();edge.remove()}}
}

