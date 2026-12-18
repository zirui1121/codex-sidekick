function installSkin(assets,prefs){
 const doc=document.documentElement
 const shell=document.querySelector('.shell-debug-panel-margins')
 if(!shell||doc.getAttribute('data-codex-window-type')!=='electron'||window!==top||location.origin!=='app://-'||location.pathname!=='/index.html')return
 const sheet=new CSSStyleSheet()
 sheet.replaceSync(assets.css)
 const stops=new AbortController(),signal=stops.signal
 const media=['(prefers-reduced-motion:reduce)','(forced-colors:active)','(prefers-reduced-transparency:reduce)'].map(q=>matchMedia(q))
 const reduced=()=>media.some(q=>q.matches)||doc.dataset.reducedMotion==='true'
 const activePage='[data-app-shell-active-page="true"]'
 const findRoot='[data-codex-composer-root]:is([data-composer-placement=thread],[data-composer-placement=home])'
 let binding=null,layoutNode=null,placement='',surface=null,light=null,edge=null,rail=null,hub=null,id='',lastData=null
 let enabled=false,done=false,raf=0,prefRev=0,mountTimer=0,routeRev=0,lastMatch=null
 const reading=makeReading(()=>hub?.readSync())
 const ui={prefs,reduced,apply,layout,reading,
   boxes(){return {hub,compose:surface,rail}},
   pointer(x,y){light?.pointer(x,y)},
   clearEdge(){edge?.clear()},
   save(next){
     Object.assign(prefs,next);prefRev++
     if('brightness' in next||'highlights' in next||'flow' in next)light?.tune(prefs)
     if('highlights' in next||'spectrum' in next)edge?.sync()
   }
 }
 function sanitize(x){
   const s=String(x||'').replace(/^local:/,'')
   return /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(s)?s.toLowerCase():''
 }
 function identity(){
   if(!binding||placement!=='thread')return ''
   const pane=binding.root.closest('[data-app-shell-main-pane],main')||shell
   // Prefer a response tied to this exact transcript, even with the sidebar closed.
   if(lastMatch?.isConnected&&pane.contains(lastMatch))return sanitize(lastMatch.getAttribute('data-response-update-thread'))
   const transcript=binding.root.closest('.thread-scroll-container')||pane
   const response=transcript.querySelector('[data-response-update-thread]')
   if(response){lastMatch=response;return sanitize(response.getAttribute('data-response-update-thread'))}
   const rows=shell.querySelectorAll('[data-app-action-sidebar-thread-active=true][data-app-action-sidebar-thread-host-id=local]')
   if(rows.length===1&&shell.querySelectorAll(activePage+' [data-composer-placement=thread]').length<=1)
     return sanitize(rows[0].getAttribute('data-app-action-sidebar-thread-id'))
   return ''
 }
 function identify(){
   const key=identity()
   if(key===id)return
   id=key;routeRev++;reading.select(id)
   if(lastData){lastData={...lastData,thread:null};hub?.push(lastData)}
 }
 function detach(){
   sizes.disconnect();reading.select('');edge?.clear()
   if(layoutNode){layoutNode.removeAttribute('data-lumi-layout');layoutNode.removeAttribute('data-lumi-tight')}
   layoutNode=null;surface=null;placement='';id='';lastMatch=null;routeRev++
   binding?.destroy();binding=null;hub?.destroy();hub=null
 }
 function apply(){
   if(!enabled)return
   const eco=prefs.eco||reduced()
   doc.toggleAttribute('data-lumi-eco',eco)
   binding?.sync();hub?.sync();edge?.sync()
   rail=shell.querySelector('.sidebar-foreground')
   light?.update(!eco&&doc.dataset.theme==='dark',[
     [rail,'rail',14],
     [hub?.big&&hub.host,'panel',25],
     [surface,'compose',21]
   ])
   layout()
 }
 function measure(){
   raf=0
   if(!enabled||!binding||!hub||!binding.root.isConnected)return
   const rect=surface.getBoundingClientRect()
   if(layoutNode&&placement==='home'){
     const h=layoutNode.clientHeight
     const rootH=binding.root.offsetHeight
     const tight=h<477||h-rootH<331||rect.width<380
     layoutNode.toggleAttribute('data-lumi-tight',tight)
     const old=hub.big
     hub.fit(rect.width,tight)
     if(old!==hub.big){apply();return}
   }else hub.fit(rect.width,false)
   light?.changed()
 }
 function layout(){if(!raf&&!done&&enabled)raf=requestAnimationFrame(measure)}
 const sizes=new ResizeObserver(layout)
 function probe(){
   mountTimer=0
   if(!enabled||done)return
   const roots=shell.querySelectorAll(findRoot)
   let target=null
   for(const root of roots){
     if(root.closest('[data-app-shell-active-page="false"],[inert],[aria-hidden="true"]')||!root.offsetWidth)continue
     const edit=root.querySelector('[data-composer-body] .ProseMirror[data-codex-composer=true][contenteditable=true]')
     if(!edit||!edit.offsetWidth)continue
     if(!target||edit===document.activeElement)target={edit,root}
   }
   if(!target){
     if(binding){detach();apply()}
     return
   }
   const {edit,root}=target
   const place=root.getAttribute('data-composer-placement')
   if(binding?.editor===edit&&binding.root===root&&binding.grip.isConnected&&hub?.host.isConnected&&place===placement){
     identify();return
   }
   const body=edit.closest('[data-composer-body]'),frame=edit.closest('[data-composer-input-layout]')
   if(!body||!frame){detach();return}
   detach()
   placement=place;surface=body.closest('[data-composer-surface-variant]')||body
   layoutNode=place==='home'?root.closest('[class~="group/home-composer-layout"]'):null
   const anchor=layoutNode&&root.closest('[class*="ComposerRegion-"]')
   binding=bindEditor(root,edit,body,frame,ui)
   hub=makePanel(place,root,ui,assets.panel)
   if(layoutNode&&anchor&&layoutNode.querySelector('[class*="Greeting-"]')){
     layoutNode.setAttribute('data-lumi-layout','')
     anchor.before(hub.host)
     sizes.observe(layoutNode)
   }else{
     layoutNode=null
     // In unknown compact layouts stay in normal flow to keep existing controls clickable.
     root.prepend(hub.host)
   }
   sizes.observe(root);sizes.observe(surface);sizes.observe(hub.host)
   identify()
   if(lastData)hub.push({...lastData,thread:null})
   apply()
 }
 function soon(){
   if(!mountTimer&&enabled&&!done)mountTimer=setTimeout(probe,35)
 }
 const changes=new MutationObserver(records=>{
   // Streamed text, token deltas and scrolling never cause a scan of the whole document.
   if(!enabled)return
   if(binding&&(!binding.editor.isConnected||!binding.grip.isConnected||!hub?.host.isConnected||!binding.root.isConnected)){soon();return}
   for(const m of records){
     if(m.type==='attributes'){soon();return}
     if(binding)continue
     for(const n of m.addedNodes){
       if(n.nodeType===1&&(n.matches('[data-codex-composer-root],.ProseMirror')||n.querySelector('[data-codex-composer-root],.ProseMirror'))){soon();return}
     }
   }
 })
 const look=new MutationObserver(apply)
 function engage(){
   if(enabled||done||!shell.isConnected)return
   enabled=true
   doc.dataset.lumi='3'
   shell.style.setProperty('--lumi-art','url("'+assets.art+'")')
   document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet]
   reading.mount()
   light=glassLayer(shell,assets.art);light.tune(prefs)
   edge=makeEdge(shell,ui)
   changes.observe(shell,{childList:true,subtree:true,attributes:true,attributeFilter:['data-app-shell-active-page','data-composer-placement','data-app-action-sidebar-thread-active']})
   look.observe(doc,{attributes:true,attributeFilter:['data-reduced-motion','data-theme']})
   probe();if(!binding)apply()
 }
 function reset(){
   enabled=false;clearTimeout(mountTimer);mountTimer=0;cancelAnimationFrame(raf);raf=0
   changes.disconnect();look.disconnect()
   detach();reading.unmount();edge?.destroy();edge=null;light?.destroy();light=null;rail=null
   doc.removeAttribute('data-lumi');doc.removeAttribute('data-lumi-eco')
   shell.style.removeProperty('--lumi-art')
   document.adoptedStyleSheets=document.adoptedStyleSheets.filter(t=>t!==sheet)
 }
 function state(){
   if(!shell.isConnected){dispose();return null}
   if(enabled){
     if(binding&&binding.editor.isConnected&&hub?.host.isConnected&&binding.editor.offsetWidth&&binding.root.closest('[data-app-shell-active-page=false]')==null){
       identify()
     }else if(!document.hidden)soon()
   }
   return {id,place:placement,revision:routeRev,options:prefRev,prefs:{...prefs},active:enabled,
     textSize:reading.size,fontChanges:reading.changes,editing:!!hub?.editing,
     visible:!document.hidden,front:document.hasFocus(),optics:!!light?.ready}
 }
 function deliver(data,revision){
   if(!enabled||done||revision!==routeRev)return false
   identify()
   if(revision!==routeRev)return false
   lastData=data;hub?.push(data);return true
 }
 function action(key){
   if(key==='pause'){reset();return true}
   if(!enabled)engage()
   if(!binding)probe()
   if(key==='dashboard')hub?.open()
   if(key==='editor')binding?.editor.focus({preventScroll:true})
   return key==='show'||!!binding
 }
 function dispose(){if(done)return;reset();stops.abort();done=true}
 window.addEventListener('resize',layout,{signal})
 document.addEventListener('focusin',ev=>{
   if(enabled&&ev.target.matches?.('.ProseMirror[data-codex-composer]')&&binding?.editor!==ev.target)soon()
 },{signal,capture:true})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)soon()},{signal})
 for(const q of media)q.addEventListener('change',apply,{signal})
 window.addEventListener('pagehide',dispose,{signal,once:true})
 try{engage()}catch(err){dispose();throw err}
 return Object.freeze({state,deliver,reading:reading.receive,action,dispose})
}
