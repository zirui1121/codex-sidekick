// This layer never rebuilds navigation. It decorates native titles and mounts
// just one control in Recents. The project tree and app shortcuts are untouched.
function originIcon(source){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg')
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true')
 svg.setAttribute('width','16');svg.setAttribute('height','16')
 svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor')
 svg.setAttribute('stroke-width',source==='Codex'?'2':'1.55')
 svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round')
 const path=(d,angle)=>{
   const p=document.createElementNS(ns,'path');p.setAttribute('d',d)
   if(angle)p.setAttribute('transform','rotate('+angle+' 12 12)')
   svg.append(p)
 }
 if(source==='Codex')path('M5 6.8 10.3 12 5 17.2M12.4 17.2H19')
 else if(source==='Dot')path('M12 3c7 0 10 4.2 10 9s-4.2 9-10 9S2 17 2 12s3-9 10-9ZM9 11v2m6-2v2')
 else for(let a=0;a<360;a+=60)path('M12 8.42 6.3 11.7V7.35a5.28 5.28 0 0 1 9.92-2.5',a)
 return svg
}
function makeSidebar(shell,api){
 const stop=new AbortController(),signal=stop.signal
 const section='[data-app-action-sidebar-section]'
 const thread='[data-app-action-sidebar-thread-row]'
 const gpt='[data-sidebar-chatgpt-conversation-key],[data-sidebar-archive-chatgpt-id],[data-app-action-sidebar-thread-kind="chatgpt" i],[data-app-action-sidebar-thread-id^="chatgpt:" i]'
 const recentNames=/^(?:Recents?|最近|最近对话|最近使用|近期)$/i
 const localKey=/^local:([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i
 const watch=['data-app-action-sidebar-thread-id','data-sidebar-chatgpt-conversation-key','data-sidebar-archive-chatgpt-id',
   'data-app-action-sidebar-thread-title','data-app-action-sidebar-section-heading','data-app-action-sidebar-section-collapsed',
   'data-app-action-sidebar-thread-active','data-sidebar-active-conversation','data-sidebar-indicator','aria-current','aria-label']
 let rail=null,timer=0,filter='all',tasks=[],signature='',mode='',pending=null,session=null
 let active='',activeChat='',lastPanel=null,lastHeader=null,cacheText='',feedback='',feedbackTimer=0,routeStamp=''
 const seen=new Map(),marks=new Set(),filtered=new Set(),badges=new Map(),described=new Map()
 const el=(name,text)=>{const n=document.createElement(name);if(text)n.textContent=text;return n}
 const panel=el('lumi-sources'),bar=el('lumi-picker'),shelf=el('lumi-shelf'),msg=el('lumi-hint')
 bar.setAttribute('role','group');bar.setAttribute('aria-label','最近对话来源')
 msg.setAttribute('role','status');msg.setAttribute('aria-live','polite')
 panel.append(bar,shelf,msg)
 const hint=(line,temporary=false)=>{
   if(temporary){
     feedback=line;clearTimeout(feedbackTimer)
     feedbackTimer=setTimeout(()=>{feedback='';schedule()},3500)
   }
   if(msg.textContent!==line)msg.textContent=line
   msg.hidden=!line
 }
 function picker(key,label){
   const b=el('button');b.type='button';b.dataset.source=key
   if(key!=='all')b.append(originIcon(key))
   b.append(el('span',label));b.setAttribute('aria-label',key==='all'?'全部对话':'只看 '+label)
   b.title=key==='all'?'全部对话':'只看 '+label+' 对话'
   b.addEventListener('click',()=>{
     feedback='';filter=key
     sync()
     if(key!=='all'&&!recent().some(r=>r.source===key)&&!otherRows().length&&mode!==key)switchMode(key)
   })
   bar.append(b)
 }
 picker('all','全部');picker('ChatGPT','ChatGPT');picker('Codex','Codex')
 const modeButton=()=>rail?.querySelector('button[aria-haspopup="menu"]:is([aria-label*="切换模式"],[aria-label*="Switch mode" i],[aria-label*="切換模式"])')
 const currentMode=()=>{
   const button=modeButton(),name=(button?.textContent||button?.getAttribute('aria-label')||'').trim()
   return /ChatGPT/i.test(name)?'ChatGPT':/Codex/i.test(name)?'Codex':''
 }
 function titleAction(row){
   if(row.matches('button[data-interactive-row-button=true],a[href^="/c/"]'))return row
   const target=row.querySelector('[data-thread-title-trigger] button[data-interactive-row-button="true"],button[data-interactive-row-button="true"]:has([data-thread-title]),a[href]:has([data-thread-title])')
   if(target)return target
   if(!row.matches(gpt)&&!row.closest(gpt)&&!row.querySelector(gpt))return null
   const candidates=row.querySelectorAll('button[data-interactive-row-button="true"],a[href^="/c/"],a[href^="https://chatgpt.com/c/"]')
   return candidates.length===1?candidates[0]:null
 }
 function rows(base){
   if(!base)return []
   const out=[],used=new Set()
   for(const n of base.querySelectorAll(thread+','+gpt)){
     let item=n.closest('[role=listitem]')||n
     if(item!==n&&item.querySelectorAll(thread).length>1)item=n
     if(used.has(item)||item.closest('lumi-sources'))continue
     const chat=item.matches(gpt)?item:item.querySelector(gpt)
     const row=chat||n
     const raw=row.getAttribute('data-app-action-sidebar-thread-id')||''
     const key=chat?(chat.getAttribute('data-sidebar-chatgpt-conversation-key')||chat.getAttribute('data-sidebar-archive-chatgpt-id')||item.querySelector('[data-sidebar-archive-chatgpt-id]')?.getAttribute('data-sidebar-archive-chatgpt-id')||raw):raw
     if(!key||key.length>256)continue
     const source=chat?'ChatGPT':'Codex',id=chat?'':localKey.exec(raw)?.[1]?.toLowerCase()||''
     const hit=titleAction(item)
     const title=(row.getAttribute('data-app-action-sidebar-thread-title')||hit?.getAttribute('aria-label')||hit?.querySelector('[data-thread-title]')?.textContent||hit?.textContent||'').trim().slice(0,140)
     const current='[data-app-action-sidebar-thread-active=true],[aria-current=page],[data-sidebar-active-conversation=true]'
     const selected=row.matches(current)||item.matches(current)||!!item.querySelector(current)||!!item.parentElement?.closest('[data-sidebar-active-conversation=true]')
     const chatId=chat&&(item.getAttribute('data-sidebar-archive-chatgpt-id')||item.querySelector('[data-sidebar-archive-chatgpt-id]')?.getAttribute('data-sidebar-archive-chatgpt-id')||key)
     const address=chat?'ChatGPT|'+chatId.replace(/^chatgpt:/i,''):id?'Codex|'+id:''
     const status=(item.matches('[data-sidebar-indicator]')?item:item.querySelector('[data-sidebar-indicator]'))?.getAttribute('data-sidebar-indicator')
     const task=/^(approval|waitingForApproval|waiting_for_approval|waitingForInput|waiting_for_input|needs-input|needs-approval)$/.test(status)?'wait':status==='working'?'run':status?'other':''
     const project=row.closest('[data-app-action-sidebar-project-label]')?.getAttribute('data-app-action-sidebar-project-label')?.trim().slice(0,60)
     used.add(item);out.push({item,row,hit,title,source,id,key:source+'|'+key,address,selected,task,project})
   }
   return out
 }
 function sectionNode(){
   if(!rail)return null
   for(const node of rail.querySelectorAll(section)){
     if(recentNames.test(node.getAttribute('data-app-action-sidebar-section-heading')||''))return node
   }
   return null
 }
 function recent(){return rows(sectionNode())}
 function otherRows(){
   const existing=new Set(recent().map(r=>r.key))
   return [...seen.values()].filter(r=>!existing.has(r.key)&&r.mode!==mode&&(filter==='all'||filter===r.source))
 }
 function nativeOpen(entry){
   if(!entry?.hit?.isConnected||entry.hit.matches(':disabled,[aria-disabled=true],[aria-haspopup=menu]')||entry.hit.closest('[inert]'))return false
   if(!entry.item.contains(entry.hit)||entry.item.querySelector('input,[contenteditable=true]')||entry.item.closest('[aria-hidden=true]'))return false
   if(filtered.has(entry.item)){filter='all';sync()}
   entry.hit.click()
   return true
 }
 function cancel(){if(pending){clearInterval(pending.tick);pending=null}}
 function switchMode(to,key=''){
   if(pending||!['ChatGPT','Codex'].includes(to))return
   const button=modeButton()
   if(!button||button.disabled||!currentMode()||currentMode()===to){
     hint(key?'请在原生侧栏重新打开这条对话。':'当前列表没有已加载的 '+to+' 对话。',true);return
   }
   // Only the user-initiated mode selector is activated. Never select an
   // arbitrary menu, a destructive action or a similarly named conversation.
   const before=currentMode()
   const op=pending={until:Date.now()+4700,clicked:false}
   hint('正在切换到 '+to+'…',true)
   function check(){
     if(pending!==op)return
     if(Date.now()>op.until){
       cancel();hint(op.clicked&&key?'未找到原会话，请在原生列表中打开。':'请从左上角的模式菜单切换到 '+to+'。',true);return
     }
     const now=currentMode()
     if(now===to){
       if(key&&!nativeOpen(recent().find(r=>r.key===key)))return
       cancel();feedback='';schedule();return
     }
     if(now&&now!==before){cancel();return}
     if(op.clicked||!button.isConnected||button.getAttribute('aria-expanded')!=='true')return
     const menu=document.getElementById(button.getAttribute('aria-controls')||'')
     if(!menu||menu.getAttribute('role')!=='menu'||!menu.getClientRects().length)return
     const opts=[...menu.querySelectorAll('[role=menuitem],[role=menuitemradio]')].filter(n=>!n.matches('[aria-disabled=true],[data-disabled]')&&n.getClientRects().length)
     const names=opts.map(n=>(n.getAttribute('aria-label')||n.textContent||'').trim())
     if(!names.some(n=>/^Codex/.test(n))||!names.some(n=>/^ChatGPT/.test(n)))return
     const targets=opts.filter((_,i)=>names[i].startsWith(to))
     if(targets.length===1){
       op.clicked=true;targets[0].click()
     }
   }
   op.tick=setInterval(check,95)
   if(button.getAttribute('aria-expanded')!=='true')button.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}))
   check()
 }
 const profileWatch=new MutationObserver(()=>{if(session&&accountLabel(session.node)!==session.identity)sync()})
 const accountLabel=n=>(n.getAttribute('aria-label')||'')+'|'+n.textContent.slice(0,128)
 // Codex unmounts the entire sidebar at narrow widths. We may retain a
 // visible local math preview or reading pane only for the identical editor.
 // This never reuses the old account token, navigation cache or transfers.
 let folded=null,narrowUntil=0
 window.addEventListener('resize',()=>{
   if(innerWidth<=820)narrowUntil=performance.now()+1600
   if(!rail?.isConnected||innerWidth<=820)schedule()
 },{signal})
 function localEditor(){
   if(!api.id)return null
   const list=[...shell.querySelectorAll('[data-composer-placement=thread] .ProseMirror[data-codex-composer=true]')]
     .filter(n=>n.offsetWidth&&!n.closest('[data-app-shell-active-page=false],[inert],[hidden],[aria-hidden=true]'))
   if(list.length!==1)return null
   const parent=list[0].closest('.thread-scroll-container,[data-app-action-timeline-scroll],[data-app-shell-active-page=true]')
   const id=parent?.querySelector('[data-response-update-thread]')?.getAttribute('data-response-update-thread')
   return id?.replace(/^local:/,'').toLowerCase()===api.id?list[0]:null
 }
 function accountGuard(){
   // Opposite-mode shortcuts are scoped to this window and this account
   // control. A replaced control or changed account invalidates the cache.
   const account=rail?.querySelector('[data-testid=accounts-profile-button],[data-testid=profile-button],[data-app-action-sidebar-profile],[data-app-action-sidebar-account],button[aria-label*="账户菜单"],button[aria-label*="Account menu" i]')||
    shell.querySelector('[data-sidebar-navigation-root] button[aria-haspopup=menu]:is([aria-label*="个人资料菜单"],[aria-label*="profile menu" i],[aria-label*="個人資料選單"])')
   const identity=account?accountLabel(account):''
   if(!account&&!session){
     if(folded&&(folded.id!==api.id||!folded.editor.isConnected))folded=null
     return
   }
   if(!account||session?.node!==account||session?.identity!==identity){
     const before=session
     let editor=null
     if(before&&!account&&!rail&&(innerWidth<=820||performance.now()<narrowUntil)){
       editor=localEditor()
       folded=editor?{editor,id:api.id,identity:before.identity}:null
     }else{
       if(!before&&account&&folded&&folded.id===api.id&&identity===folded.identity&&localEditor()===folded.editor)
         editor=folded.editor
       folded=null
     }
     if(before){cancel();feedback='';filter='all';api.desk.accountChanged?.()}
     profileWatch.disconnect()
     seen.clear();session=account?{node:account,identity,token:Symbol()}:null
     if(account)profileWatch.observe(account,{attributes:true,attributeFilter:['aria-label'],characterData:true,childList:true,subtree:true})
     if(before||editor)api.resetClippings?.(editor?{editor,address:'Codex|'+api.id,account:session?.token}:null)
   }
 }
 function remember(list){
   if(!session||!mode||!list.length)return
   for(const [k,r] of seen)if(r.mode===mode)seen.delete(k)
   for(const {source,key,title,address} of list.slice(0,18)){
     if(title&&source===mode)seen.set(key,{source,key,title,mode,address})
   }
 }
 function renderShelf(list){
   const gap=[...seen.values()].filter(r=>r.mode!==mode&&!list.some(v=>v.key===r.key)&&(filter==='all'||r.source===filter))
   const display=gap.slice(0,filter==='all'?3:18)
   const hash=JSON.stringify(display)
   if(hash!==cacheText){
     cacheText=hash;shelf.replaceChildren()
     for(const entry of display){
       const b=el('button');b.type='button';b.title='打开 '+entry.source+' 对话 · '+entry.title
       b.dataset.source=entry.source;b.append(originIcon(entry.source),el('span',entry.title),el('small',entry.source))
       b.addEventListener('click',()=>switchMode(entry.mode,entry.key))
       shelf.append(b)
     }
   }
   shelf.hidden=!display.length
   hint(feedback||(filter!=='all'&&!display.length&&!list.some(v=>v.source===filter)?'暂无已加载的 '+filter+' 对话':''))
 }
 function label(n,source){
   if(!n)return
   marks.add(n)
   if(n.dataset.lumiSource===source&&badges.get(n)?.isConnected)return
   badges.get(n)?.remove()
   if(n.matches('a,button')&&(!n.hasAttribute('aria-description')||described.get(n)===n.getAttribute('aria-description'))){
     const desc=source+' 对话'
     n.setAttribute('aria-description',desc);described.set(n,desc)
   }
   const a=el('lumi-origin');a.setAttribute('aria-hidden','true')
   a.title=source+' 对话';a.dataset.source=source;a.append(originIcon(source))
   n.dataset.lumiSource=source
   n.prepend(a);badges.set(n,a)
 }
 function release(n){
   if(described.get(n)===n.getAttribute('aria-description'))n.removeAttribute('aria-description')
   described.delete(n)
   badges.get(n)?.remove();badges.delete(n);n.removeAttribute('data-lumi-source');marks.delete(n)
 }
 function headers(){
   const pane=shell.querySelector('[data-app-shell-active-page=true]')||shell
   const compose=pane.querySelector('[data-chatgpt-composer]')
   const chat=compose||pane.querySelector('[data-chatgpt-conversation-turn]')
   const src=api.id?'Codex':api.chat||chat?'ChatGPT':active
   const header=pane.querySelector('[data-app-shell-page-header] [data-thread-title-trigger],[data-app-action-thread-title],[data-app-action-conversation-title]')||
     (src?shell.querySelector('[data-app-shell-header-toolbar] button.conversation-header-control[aria-haspopup=menu]:has(span.truncate)'):null)
   if(lastHeader!==header&&lastHeader)release(lastHeader)
   if(lastPanel!==compose&&lastPanel)release(lastPanel)
   lastHeader=header;lastPanel=compose
   if(header&&src&&!header.matches('input,[contenteditable=true]')&&!header.querySelector('input,[contenteditable=true]'))label(header,src)
   else if(header)release(header)
   if(compose&&!compose.closest('textarea,input,[contenteditable=true]')&&!compose.hasAttribute('data-lumi-chat-root'))label(compose,'ChatGPT')
   else if(compose&&marks.has(compose))release(compose)
 }
 function clear(){
   panel.remove()
   for(const n of marks)release(n)
   for(const n of filtered)n.removeAttribute('data-lumi-filtered')
   filtered.clear();cancel();seen.clear();active=mode='';lastPanel=lastHeader=null
   cacheText='';shelf.replaceChildren();feedback='';filter='all';clearTimeout(feedbackTimer)
 }
 function sync(){
   clearTimeout(timer);timer=0
   if(signal.aborted)return
   const current=shell.querySelector('.sidebar-foreground')
   if(rail!==current){
     observer.disconnect();clear();rail=current
     if(rail)observer.observe(rail,{subtree:true,childList:true,attributes:true,attributeFilter:watch})
   }
   accountGuard()
   const all=rows(rail),local=new Map()
   const selected=[...new Set(all.filter(r=>r.selected&&r.address).map(r=>r.address))]
   activeChat=selected.length===1&&selected[0].startsWith('ChatGPT|')?selected[0].slice(8):''
   const currentKeys=currentMode()+'\n'+selected.join('\n')
   if(currentKeys!==routeStamp){routeStamp=currentKeys;api.routeChanged?.()}
   for(const v of all)if(v.id&&v.title&&v.hit){
     const old=local.get(v.id)
     if(!old||(!old.project&&v.project)||(!old.task&&v.task))local.set(v.id,v)
   }
   tasks=[...local.values()].slice(0,500).map(({id,title,task,project})=>({id,title,task,project}))
   const next=JSON.stringify(tasks)
   if(next!==signature){signature=next;api.desk.tasks(tasks)}
   if(!api.prefs.unified){if(panel.parentNode||marks.size||seen.size)clear();return}
   const box=sectionNode(),list=all.filter(v=>box?.contains(v.item))
   const nav=box?.querySelector('[data-sidebar-nav-list]')||box?.querySelector('[data-sidebar-archive-list]')
   const show=nav&&box.getAttribute('data-app-action-sidebar-section-collapsed')!=='true'
   mode=currentMode()
   active=all.find(v=>v.selected)?.source||''
   if(show){
     if(panel.nextSibling!==nav||panel.parentNode!==nav.parentNode)nav.before(panel)
     for(const b of bar.children)b.setAttribute('aria-pressed',String(b.dataset.source===filter))
     remember(list);renderShelf(list)
   }else panel.remove()
   const hide=new Set(),keep=new Set()
   for(const row of list){
     if(row.hit){label(row.hit,row.source);keep.add(row.hit)}
     if(show&&filter!=='all'&&filter!==row.source)hide.add(row.item)
   }
   for(const n of marks)if(n!==lastHeader&&n!==lastPanel&&!keep.has(n))release(n)
   for(const n of filtered)if(!hide.has(n)){n.removeAttribute('data-lumi-filtered');filtered.delete(n)}
   for(const n of hide)if(!filtered.has(n)){n.setAttribute('data-lumi-filtered','');filtered.add(n)}
   headers()
 }
 function schedule(){if(!timer&&!signal.aborted)timer=setTimeout(sync,70)}
 const observer=new MutationObserver(changes=>{
   for(const c of changes){
     if(panel.contains(c.target)||c.target.closest?.('lumi-origin'))continue
     if(c.type==='childList'&&[...c.addedNodes,...c.removedNodes].every(n=>n===panel||n.nodeName==='LUMI-ORIGIN'))continue
     schedule();break
   }
 })
 window.addEventListener('keydown',e=>{if(e.key==='Escape')cancel()},{capture:true,signal})
 window.addEventListener('pointerdown',()=>{if(pending)cancel()},{capture:true,signal})
 // The selection tools see only an opaque account token, never the profile name.
 // Resolve targets again on each click. Titles can change or be identical.
 function clipInfo(full=false){
   if(rail!==shell.querySelector('.sidebar-foreground'))sync()
   accountGuard()
   const all=rows(rail),targets=new Map(),selected=new Set()
   for(const {address,title,source,project,hit,selected:current} of all){
     if(!address||address.length>270)continue
     if(current)selected.add(address)
     if(!hit||!title||(!full&&!current))continue
     if(!targets.has(address)||project)targets.set(address,{address,title,source,project})
   }
   if(full&&session&&api.prefs.unified)for(const {address,source,title} of seen.values()){
     if(address&&!targets.has(address))targets.set(address,{address,title,source})
   }
   return {account:session?.token,keys:[...selected],targets:[...targets.values()]}
 }
 function openClip(address,account){
   if(!account||clipInfo().account!==account||!address)return false
   const choice=rows(rail).find(r=>r.address===address&&r.hit)
   if(choice)return nativeOpen(choice)
   const cached=[...seen.values()].find(r=>r.address===address)
   if(!cached||!api.prefs.unified||pending)return false
   switchMode(cached.mode,cached.key)
   return !!pending||currentMode()===cached.mode
 }
 sync()
 return {sync,schedule,clipInfo,openClip,sourceMode:currentMode,selectedSource:()=>active,chatKey:()=>activeChat,check(){
    if(!rail?.isConnected||session&&!session.node.isConnected||!panel.isConnected&&api.prefs.unified&&rail?.querySelector('[data-app-action-sidebar-section-collapsed=false][data-app-action-sidebar-section-heading=Recents] [data-sidebar-nav-list]'))schedule()
    if(api.prefs.unified&&((lastHeader&&!lastHeader.isConnected)||(lastPanel&&!lastPanel.isConnected)))schedule()
   },open(id){
     const target=rows(rail).find(v=>v.id===id&&v.hit)
     return !!target&&nativeOpen(target)
   },destroy(){stop.abort();observer.disconnect();profileWatch.disconnect();session=folded=null;clearTimeout(timer);clear()}}
}
