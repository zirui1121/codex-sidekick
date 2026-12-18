// Sample only in response to reading or generation. The normal idle state
// has no frame callback. Two quiet probes are required to restore effects.
function makeRateGuard(api){
 let frame=0,restore=0,start=0,prev=0,slow=0,count=0,after=0,stable=0,closed=false
 const allowed=()=>!closed&&api.prefs.autoEco&&!api.prefs.eco&&!api.reduced()
 function cancel(){
   cancelAnimationFrame(frame);frame=0;clearTimeout(restore);restore=0;stable=0
 }
 function later(ms){
   clearTimeout(restore)
   restore=setTimeout(()=>{restore=0;sample()},ms)
 }
 function tick(now){
   frame=0
   if(!allowed()||document.hidden)return
   if(!start)start=now
   const delta=now-prev
   if(prev&&delta>0&&delta<=300){count++;if(delta>=43)slow++}
   prev=now
   if(now-start<950&&count<120){frame=requestAnimationFrame(tick);return}
   after=now+2300
   if(api.auto){
     stable=count>=18&&slow<=2?stable+1:0
     if(stable>=2){stable=0;after=now+6500;api.setAuto(false)}
     else later(stable?2800:11000)
   }else if(slow>=6&&slow>=count*.23){
     after=now+12000;stable=0;api.setAuto(true);later(12500)
   }
 }
 function sample(){
   if(frame||restore||performance.now()<after||!allowed()||document.hidden)return
   count=slow=start=prev=0;frame=requestAnimationFrame(tick)
 }
 return {sample,sync(){
   if(!allowed()){cancel();if(api.auto)api.setAuto(false)}
   else if(api.auto&&!frame&&!restore)later(3500)
 },destroy(){closed=true;cancel()}}
}
function makePasteWatch(root,edit,api,signal){
 let deadline=0,count=0,found=0,prior=0,latest=0,queued=false
 const images=()=>figureImages(root).filter(({img})=>img?.complete&&img.naturalWidth>0).length
 const observer=new MutationObserver(check)
 function clear(){
   clearTimeout(deadline);observer.disconnect();deadline=0;count=found=prior=latest=0
 }
 function scan(){
   queued=false
   if(!deadline||signal.aborted)return
   found=Math.max(found,Math.min(count,images()-prior))
   if(found===count){
     clearTimeout(deadline);deadline=0;observer.disconnect()
     api.notice('已显示 '+count+' 张图片预览',2400)
   }else api.notice('正在等待图片预览 · '+found+' / '+count,0)
 }
 function check(){
   if(deadline&&!queued){queued=true;queueMicrotask(scan)}
 }
 root.addEventListener('load',check,{capture:true,signal})
 root.addEventListener('paste',event=>{
   if(!api.prefs.paste||!edit.contains(event.target))return
   const files=[...(event.clipboardData?.items||[])].filter(a=>a.kind==='file'&&/^image\//i.test(a.type)).length
   if(!files)return
   const now=performance.now(),actual=images()
   if(!deadline&&(now-latest>1800||actual<prior+found))clear()
   if(!count)prior=actual
   latest=now;count+=files
   clearTimeout(deadline)
   deadline=setTimeout(()=>{
     const rest=count-found;clear()
     api.notice('还有 '+rest+' 张图片未确认，请检查预览或拖入文件',5000)
   },7500)
   observer.observe(root,{childList:true,subtree:true,attributeFilter:['src'],attributes:true})
   check()
 },{capture:true,signal})
 return {clear,sync(){if(!api.prefs.paste)clear()}}
}
function makeStream(root,edit,api){
 const stops=new AbortController(),signal=stops.signal
 const pane=api.chatPane||root.closest('.thread-scroll-container,[data-app-action-timeline-scroll]')
 const chat=!!api.chat,route=()=>api.route??api.id
 const paste=makePasteWatch(root,edit,api,signal),rate=makeRateGuard(api)
 const final=api.dot?'.message-row[data-message-id]:is(.assistant,[data-dot-message]):not(.self,.pending)':chat?'[data-chatgpt-assistant-response],[data-message-author-role=assistant]:not([data-chatgpt-assistant-response] *):not(:has([data-chatgpt-assistant-response]))':'[data-response-update-thread][data-response-update-turn][data-response-update-item][data-completed-response-item][data-final-response=true]'
 const stop='button:is([aria-label="停止"],[aria-label="停止生成"],[aria-label="停止生成回复"],[aria-label="Stop"],[aria-label="Stop generating" i],[data-testid="stop-button"])'
 let active=false,releaseAt=0,follow=true,unseen=false,frame=0,check=0,key='',lastTop=0,lastHeight=0,hold=0
 let hovering=false,userUntil=0,highlight=null,glow=0,jumping=0,wait=0,markFrame=0,resumedRange=null
 const candidates=new Set()
 const atEnd=()=>pane&&pane.scrollHeight-pane.clientHeight-pane.scrollTop<28
 function contrast(){
   if(pane)pane.toggleAttribute('data-lumi-away',pane.scrollHeight-pane.clientHeight-pane.scrollTop>6)
 }
 const selected=()=>{
    const sel=document.getSelection()
    return !!(sel&&!sel.isCollapsed&&sel.rangeCount&&sel.getRangeAt(0)!==resumedRange&&pane?.contains(sel.anchorNode)&&!root.contains(sel.anchorNode))
 }
 function changed(v){
    if(unseen===v)return
    unseen=v;api.news(v)
 }
 function pause(){
    if(!pane)return
    follow=false;hold=pane.scrollTop
 }
 function bottom(){
    if(!pane)return
    // Explicitly returning to the bottom overrides the *current* selection.
    // Never clear it on the user's behalf. A new selection pauses again.
    const sel=document.getSelection()
    resumedRange=sel&&!sel.isCollapsed&&sel.rangeCount?sel.getRangeAt(0):null
    follow=true;changed(false);cancelJump()
    pane.scrollTo({top:pane.scrollHeight,behavior:'instant'})
    lastTop=hold=pane.scrollTop;lastHeight=pane.scrollHeight
    contrast()
 }
 function update(){
    frame=0
    if(!pane||signal.aborted||document.hidden)return
    const h=pane.scrollHeight,top=pane.scrollTop,growth=h>lastHeight+1
    if(active||performance.now()<releaseAt){
      if(growth)rate.sample()
      if(api.prefs.follow){
        if(selected()&&follow)pause()
        if(follow&&!hovering&&growth&&!jumping){
          if(h-pane.clientHeight-top>1)pane.scrollTo({top:h,behavior:'instant'})
        }else if(growth&&!follow){
          if(selected()&&top>hold+3&&performance.now()>userUntil)pane.scrollTo({top:hold,behavior:'instant'})
          changed(true)
        }
      }
    }
    lastTop=pane.scrollTop;lastHeight=h;contrast()
 }
 function queue(){
    if(!frame&&pane&&!document.hidden)frame=requestAnimationFrame(update)
 }
 function running(){
    check=0
    if(!pane)return
    const next=!!root.querySelector(stop)
    if(next!==active){
      active=next
      if(active){
        follow=atEnd()&&!selected()&&!jumping
        hold=pane.scrollTop;releaseAt=0;rate.sample()
      }else releaseAt=performance.now()+1500
      queue()
    }
 }
 function scroll(){
    const top=pane.scrollTop,delta=top-lastTop
    const manual=performance.now()<userUntil
    // The native renderer may jump on each delta, before our next resize
    // callback. Restore the selection anchor in this same scroll event.
    if(api.prefs.follow&&!follow&&!manual&&!jumping&&!hovering&&(active||performance.now()<releaseAt)&&
      top>hold+1&&selected()){
       pane.scrollTo({top:hold,behavior:'instant'})
       lastTop=pane.scrollTop;changed(true);contrast()
       return
    }
    contrast()
    if(api.prefs.follow){
      if(delta<-2&&pane.scrollHeight>=lastHeight-1&&!atEnd())pause()
      if((manual||delta>1||!active)&&atEnd()&&!selected()&&!jumping){
        follow=true;changed(false)
      }else if(!follow&&(manual||!selected()))hold=top
    }
    lastTop=top
    if(Math.abs(delta)>1)rate.sample()
    if(active&&lastHeight!==pane.scrollHeight)queue()
 }
 function interact(up){
   cancelJump();userUntil=performance.now()+450
   if(up&&api.prefs.follow)pause()
 }
 function attach(){
    if(!pane)return
    lastTop=pane.scrollTop;lastHeight=pane.scrollHeight;follow=atEnd()
    const options={signal,passive:true}
    pane.addEventListener('wheel',e=>{
      if(e.ctrlKey||root.contains(e.target))return
      interact(e.deltaY<0);rate.sample()
    },options)
    pane.addEventListener('pointerdown',e=>{
      if(root.contains(e.target))return
      hovering=true;interact(false)
    },options)
    const up=()=>{if(!hovering)return;hovering=false;if(selected()){userUntil=0;pause()}}
    window.addEventListener('pointerup',up,options)
    window.addEventListener('pointercancel',up,options)
    pane.addEventListener('scroll',scroll,options)
    window.addEventListener('keydown',e=>{
      if(e.target.closest?.('input,textarea,[contenteditable=true]')||!pane.contains(e.target)&&e.target!==document.body)return
      if(['PageUp','ArrowUp','Home'].includes(e.key))interact(true)
      if(['End','PageDown','ArrowDown'].includes(e.key))interact(false)
    },options)
    document.addEventListener('selectionchange',()=>{
      const sel=document.getSelection()
      if(resumedRange&&(!sel?.rangeCount||sel.isCollapsed||sel.getRangeAt(0)!==resumedRange))resumedRange=null
      if(active&&api.prefs.follow&&follow&&selected())pause()
    },options)
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden){rate.sync();running();queue()}
    },options)
    window.addEventListener('resize',()=>{rate.sample();queue()},options)
    pane.addEventListener('load',e=>{if(e.target.tagName==='IMG'){rate.sample();queue()}},{capture:true,signal})
 }
 function markData(response){
   if(chat){
     if(!response?.isConnected||!route()||response.closest(clipInactive)||!pane.contains(response))return null
     if(api.dot){
       const item=response.dataset.messageId
       return item&&item.length<=256?{id:route(),item,turn:item}:null
     }
     const turn=response.closest('[data-chatgpt-conversation-turn-id]')?.dataset.chatgptConversationTurnId
     const field=response.matches('[data-chatgpt-selection-message-id]')?response:response.querySelector('[data-chatgpt-selection-message-id]')
     const raw=field?.dataset.chatgptSelectionConversationId?.replace(/^chatgpt:/i,'')
     if(raw&&route().includes(':id:')&&!route().endsWith(':id:'+raw))return null
     const item=field?.dataset.chatgptSelectionMessageId||response.dataset.chatgptSearchMessageIds?.trim().split(/\s+/)[0]||response.dataset.messageId
     if(!item||item.length>256)return null
     return {id:route(),item,turn:turn||item}
   }
   const a=response?.dataset
   if(!a||!api.id||a.responseUpdateThread!==api.id||!a.responseUpdateItem||!a.responseUpdateTurn)return null
   const b={id:api.id,item:a.responseUpdateItem,turn:a.responseUpdateTurn}
   return /^[\w:.-]{1,180}$/.test(b.item)&&/^[\w:.-]{1,180}$/.test(b.turn)?b:null
 }
 function repaint(btn,b){
   const v=!!api.desk.has(b)
   btn.setAttribute('aria-pressed',String(v))
   btn.title=v?'取消此回复的书签':'收藏此回复'
   btn.setAttribute('aria-label',btn.title)
 }
 function bookmark(response){
   let bar=response.querySelector('.turn-action-controls > [data-markdown-copy=exclude]:not(button)')||response.querySelector('.turn-action-controls')
   if(api.dot){
     bar=response.querySelector('.message-bubble-wrap')
   }else if(chat){
     bar=bar||response.querySelector('[data-testid=message-actions],[data-message-actions]')||response
     const prior=response.querySelector('[data-lumi-pin]')
     if(prior&&prior.parentElement!==bar)prior.remove()
   }
   if(!bar)return
   const current=bar.querySelector('[data-lumi-pin]')
   const data=markData(response)
   if(!api.prefs.pins||!data){current?.remove();return}
   if(current){repaint(current,data);return}
   const btn=document.createElement('button')
   btn.type='button';btn.setAttribute('data-lumi-pin','');btn.setAttribute('data-markdown-copy','exclude')
   if(api.dot)btn.setAttribute('data-lumi-dot-pin','')
   if(bar===response)btn.setAttribute('data-lumi-chat-pin','')
   const ns='http://www.w3.org/2000/svg',icon=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path')
   icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true')
   p.setAttribute('d','M6 3.5h12c.8 0 1.5.7 1.5 1.5v16L12 16l-7.5 5V5c0-.8.7-1.5 1.5-1.5Z')
   icon.append(p);btn.append(icon);repaint(btn,data)
   btn.addEventListener('click',e=>{
     e.preventDefault();e.stopPropagation()
     const b=markData(response)
     if(!b||!response.isConnected||!api.prefs.pins||chat&&!api.sameRoute())return
     const y=response.getBoundingClientRect().top-pane.getBoundingClientRect().top+pane.scrollTop
     const where=Math.max(0,Math.min(1,y/Math.max(1,pane.scrollHeight)))
     api.desk.toggle({...b,where})
   })
   bar.append(btn)
 }
 function scan(){
    markFrame=0
    if(signal.aborted||!pane||!api.prefs.pins){candidates.clear();return}
    const add=new Set()
    for(const n of candidates)if(n.isConnected){
       if(n.matches(final))add.add(n)
       else if(chat&&n.closest(final))add.add(n.closest(final))
       else if(n.matches('.turn-action-controls')||n.closest('.turn-action-controls')){
          const r=n.closest(final);if(r)add.add(r)
       }else for(const r of n.querySelectorAll(final))add.add(r)
    }
    candidates.clear()
    for(const response of add)bookmark(response)
 }
 function consider(n){
   if(!n||!api.prefs.pins)return
   candidates.add(n)
   if(!markFrame)markFrame=requestAnimationFrame(scan)
 }
 function cancelJump(){clearTimeout(wait);wait=0;jumping=0}
 function clearGlow(){clearTimeout(glow);highlight?.removeAttribute('data-lumi-jumped');highlight=null}
 function jump(b){
   if(b.id!==route()||!pane||!api.prefs.pins)return
   cancelJump();clearGlow();pause()
   const old=pane.scrollTop
   jumping=performance.now()+2500
   let moved=false,anchor=false
   function find(){
     if(signal.aborted||!jumping||b.id!==route())return
     const match=chat?[...pane.querySelectorAll(final)].find(n=>markData(n)?.item===b.item):
       pane.querySelector(final+'[data-response-update-thread="'+CSS.escape(b.id)+'"][data-response-update-turn="'+CSS.escape(b.turn)+'"][data-response-update-item="'+CSS.escape(b.item)+'"]')
     if(match){
       cancelJump()
       const y=match.getBoundingClientRect().top-pane.getBoundingClientRect().top+pane.scrollTop-28
       pane.scrollTo({top:Math.max(0,y),behavior:'instant'})
       highlight=match;match.setAttribute('data-lumi-jumped','')
       glow=setTimeout(clearGlow,1750);return
     }
     if(performance.now()>jumping){
       cancelJump()
       pane.scrollTo({top:old,behavior:'instant'})
       api.notice('这条回复尚未加载，请先翻到附近再试',4300);return
     }
     const item=chat?pane.querySelector('[data-chatgpt-conversation-turn-id="'+CSS.escape(b.turn)+'"]'):
       pane.querySelector('[data-content-search-turn-key="'+CSS.escape(b.turn)+'"],[data-turn-key="history-content:turn:'+CSS.escape(b.turn)+'"]')
     if(item&&!anchor){item.scrollIntoView({block:'start',behavior:'instant'});anchor=true}
     else if(!item&&!moved){pane.scrollTo({top:b.where*pane.scrollHeight,behavior:'instant'});moved=true}
     wait=setTimeout(find,130)
   }
   find()
 }
 const observer=new MutationObserver(records=>{
    let generation=false,body=false
    for(const m of records){
       const inRoot=root.contains(m.target)
       if(inRoot){
         if(!generation&&(m.type==='attributes'&&m.target.tagName==='BUTTON'||m.type==='childList'&&!edit.contains(m.target)))generation=true
         continue
       }
       body=true
       if(chat){
         if(m.type==='attributes'){
           if(m.target.matches(final+', [data-chatgpt-selection-message-id],[data-chatgpt-conversation-turn]')){
             api.chatCount();consider(m.target)
           }
         }else{
           const markers=api.dot?'.message-row[data-message-id]':'[data-chatgpt-conversation-turn],[data-chatgpt-assistant-response],[data-message-author-role=assistant]'
           for(const n of [...m.addedNodes,...m.removedNodes]){
             if(n.nodeType!==1||n.hasAttribute('data-lumi-pin')||n.closest('[data-markdown-text-style]'))continue
             const affected=n.matches(markers)||n.childElementCount&&n.querySelector(markers)
             if(affected)api.chatCount()
             if(n.isConnected&&(affected||n.matches('[data-chatgpt-selection-message-id],.turn-action-controls,[data-message-actions],[data-testid=message-actions]')))consider(n)
           }
         }
         continue
       }
       if(!api.prefs.pins)continue
       if(m.type==='attributes'){
         if(m.target.matches('[data-response-update-thread]'))consider(m.target)
         continue
       }
       for(const n of m.addedNodes)if(n.nodeType===1&&!n.hasAttribute('data-lumi-pin')&&!n.closest('[data-markdown-text-style=assistant-message]'))consider(n)
    }
    if(generation&&!check)check=setTimeout(running,30)
    if(body&&(active||performance.now()<releaseAt))queue()
 })
 const heights=new ResizeObserver(()=>{if(active||performance.now()<releaseAt)queue();else contrast()})
 function select(){
   if(key===route())return
   key=route();resumedRange=null;cancelJump();clearGlow();changed(false);paste.clear()
   if(!pane)return
   lastTop=pane.scrollTop;lastHeight=pane.scrollHeight;follow=atEnd();consider(pane)
 }
 function sync(){
   rate.sync();paste.sync()
   if(!pane)return
   contrast()
   if(!api.prefs.follow)changed(false)
   if(!api.prefs.pins)for(const n of pane.querySelectorAll('[data-lumi-pin]'))n.remove()
   else consider(pane)
 }
 if(pane){
   attach()
   observer.observe(pane,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-label','data-final-response','data-completed-response-item','data-response-update-item',...(chat?['hidden','inert','data-chatgpt-search-message-ids','data-chatgpt-selection-message-id','data-chatgpt-conversation-turn-id']:[]),...(api.dot?['data-message-id','data-dot-message']:[])]})
   if(api.dot&&!pane.contains(root))observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-label']})
   heights.observe(pane);heights.observe(root)
   for(const child of pane.children)if(!child.contains(root))heights.observe(child)
   running();select();sync()
 }
 return {bottom,select,sync,jump,paint(){consider(pane)},destroy(){
   stops.abort();observer.disconnect();heights.disconnect();paste.clear();rate.destroy()
   pane?.removeAttribute('data-lumi-away')
   cancelAnimationFrame(frame);cancelAnimationFrame(markFrame);clearTimeout(check);cancelJump();clearGlow();candidates.clear()
   if(pane)for(const n of pane.querySelectorAll('[data-lumi-pin]'))n.remove()
 }}
}
