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
 let stream=null,side=null,clips=null,figures=null,auto=false
 let enabled=false,done=false,raf=0,prefRev=0,mountTimer=0,routeRev=0,lastMatch=null
 const reading=makeReading(()=>hub?.readSync())
 const chosen=key=>assets.gallery.find(s=>s.id===key)||assets.gallery[0]
 let transcript=null,dim=false
 function considerReading(){
   if(!enabled)return
   if(!transcript?.isConnected)transcript=placement==='thread'?binding?.root.closest('.thread-scroll-container'):null
   const room=transcript?.clientHeight||0
   const next=!!(prefs.dimLong&&room>0&&transcript.scrollHeight>room*(dim?1.52:1.78))
   if(dim===next)return
   dim=next;light?.reading(dim);hub?.readingState?.()
 }
 function tune(){
    if(!enabled)return
    doc.dataset.lumiScene=prefs.scene
    doc.toggleAttribute('data-lumi-respond',prefs.respond&&prefs.flow>0)
    light?.tune(prefs);edge?.sync()
    considerReading()
 }
 function appearance(p,version){
   if(version!==prefRev||done||hub?.editing)return false
   Object.assign(prefs,p)
   tune();apply()
   return true
 }
 const ui={prefs,reduced,apply,layout,reading,gallery:assets.gallery,chosen,get dimmed(){return dim},
   get id(){return id},get auto(){return auto},
   setAuto(v){
     if(v===auto)return
     auto=v
     if(enabled){
       apply()
       if(!prefs.eco&&!reduced()&&prefs.autoEco)ui.notice(auto?'已暂时减轻背景特效':'已恢复背景特效',2000)
     }
   },
   notice(text,ms){hub?.desk.notice(text,ms)},
   news(value){hub?.desk.news(value)},
   bottom(){stream?.bottom()},jump(b){stream?.jump(b)},
   openTask(id){return side?.open(id)},
   resetClippings(local){clips?.clear(local);figures?.reset()},
   routeChanged(){clips?.schedule()},
   updated(what){
     if(what==='pins')stream?.paint()
     hub?.desk.sync(what)
   },
   selectScene(id){
     const choice=chosen(id)
     if(id!==choice.id||id===prefs.scene)return
     ui.save({scene:id,...(prefs.looks[id]||choice.defaults)})
   },
   boxes(){return {hub,compose:surface,rail}},
   pointer(x,y){light?.pointer(x,y)},
   clearEdge(){edge?.clear()},
   save(next){
     Object.assign(prefs,next);prefRev++
     if('scene' in next||'brightness' in next||'highlights' in next||'flow' in next){
       const {brightness,highlights,flow}=prefs
       prefs.looks[prefs.scene]={brightness,highlights,flow}
       tune()
     }else if('interactive' in next||'dimLong' in next||'respond' in next)tune()
     else if('spectrum' in next)edge?.sync()
     else if(['follow','autoEco','quota','paste','pins','unified','questions','transfer','formulas','reference','figures','compare','rounds'].some(k=>k in next))apply()
   }
 }
 ui.desk=makeDeskState(ui)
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
   id=key;routeRev++;reading.select(id);ui.desk.select(id);stream?.select();side?.schedule();figures?.sync()
   clips?.schedule()
   if(lastData){lastData={...lastData,thread:null,rounds:null};hub?.push(lastData)}
 }
 function detach(){
   sizes.disconnect();reading.select('');edge?.clear()
   figures?.destroy();figures=null
   stream?.destroy();stream=null;auto=false
   transcript=null
   if(dim){dim=false;light?.reading(false)}
   if(layoutNode){layoutNode.removeAttribute('data-lumi-layout');layoutNode.removeAttribute('data-lumi-tight')}
   layoutNode=null;surface=null;placement='';id='';lastMatch=null;routeRev++
   binding?.destroy();binding=null;hub?.destroy();hub=null;ui.desk.select('')
 }
 function apply(){
   if(!enabled)return
   stream?.sync()
   figures?.sync()
   const eco=prefs.eco||reduced()||auto
   doc.toggleAttribute('data-lumi-eco',eco)
   binding?.sync();hub?.sync();edge?.sync();considerReading()
   side?.sync()
   clips?.sync()
   rail=shell.querySelector('.sidebar-foreground')
   light?.update(!eco&&doc.dataset.theme==='dark',[
     [rail,'rail',14],
     [hub?.big&&hub.host,'panel',25],
     [surface,'compose',21]
   ],placement==='thread')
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
   considerReading();light?.changed()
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
   stream=makeStream(root,edit,ui)
   figures=makeFigures(root,edit,ui)
   if(lastData)hub.push({...lastData,thread:null,rounds:null})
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
   document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet]
   reading.mount()
   light=glassLayer(shell,chosen);tune()
   edge=makeEdge(shell,ui)
   side=makeSidebar(shell,ui)
   clips=makeClippings(shell,ui,side,assets.clippings)
   changes.observe(shell,{childList:true,subtree:true,attributes:true,attributeFilter:['data-app-shell-active-page','data-composer-placement','data-app-action-sidebar-thread-active','data-sidebar-active-conversation']})
   look.observe(doc,{attributes:true,attributeFilter:['data-reduced-motion','data-theme']})
   probe();if(!binding)apply()
 }
 function reset(){
   enabled=false;clearTimeout(mountTimer);mountTimer=0;cancelAnimationFrame(raf);raf=0
   changes.disconnect();look.disconnect()
   clips?.destroy();clips=null;side?.destroy();side=null;detach();ui.desk.reset();reading.unmount();edge?.destroy();edge=null;light?.destroy();light=null;rail=null
   doc.removeAttribute('data-lumi');doc.removeAttribute('data-lumi-eco')
   doc.removeAttribute('data-lumi-scene');doc.removeAttribute('data-lumi-respond')
   document.adoptedStyleSheets=document.adoptedStyleSheets.filter(t=>t!==sheet)
 }
 function state(){
   if(!shell.isConnected){dispose();return null}
   if(enabled){
     if(!document.hidden)side?.check()
     if(binding&&binding.editor.isConnected&&hub?.host.isConnected&&binding.editor.offsetWidth&&binding.root.closest('[data-app-shell-active-page=false]')==null){
       identify()
       if(!document.hidden)considerReading()
     }else if(!document.hidden)soon()
   }
   return {id,place:placement,revision:routeRev,options:prefRev,prefs:{...prefs},active:enabled,
     textSize:reading.size,fontChanges:reading.changes,editing:!!hub?.editing,autoEco:auto,tools:ui.desk.status(),rounds:hub?.rounds||0,
     visible:!document.hidden,front:document.hasFocus(),optics:!!light?.ready,scene:light?.current||null,dimmed:dim}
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
 return Object.freeze({state,deliver,appearance,reading:reading.receive,extras:x=>enabled&&!done&&ui.desk.receive(x),action,dispose})
}
