// Renderer-only estimates. Inputs contain counts and short-lived fingerprints,
// never a draft, request, account record or a local Codex usage packet.
function estimatePrompt(rows,history){
 let context=0,prompt=0,latest=-1,prior=-1,shared=0
 for(let i=0;i<rows.length;i++){
   const row=rows[i]
   context+=row.tokens
   if(row.role==='user'){
     prior=latest;shared=prompt;latest=i;prompt=context
   }
 }
 const prefix=rows.slice(0,latest+1).map(r=>({id:r.id,role:r.role,stamp:r.stamp}))
 // Reconstruct the last two inputs on initial load. If an already observed
 // leading message changes, stop at the last unchanged message.
 if(history&&prefix.length&&prefix[0].id===history.prefix[0]?.id){
   let same=0
   const old=history.prefix
   for(let i=0;i<=prior;i++){
     const a=old[i],b=prefix[i]
     if(!a||a.role!==b.role||a.stamp!==b.stamp||a.id!==b.id)break
     same+=rows[i].tokens
   }
   if(old.length>=prior+1)shared=Math.min(shared,same)
   if(old.length===prefix.length&&old[latest]?.id===prefix[latest]?.id)shared=Math.min(shared,history.shared)
 }
 // Conservative reference cutoff only. This cannot observe cache writes,
 // expiry, routing, hidden prompts, images or service-side compaction.
 if(shared<1024)shared=0
 const cache=prior>=0&&prompt?shared/prompt:null
 return {context,prompt,cache,shared,history:{prefix,shared}}
}
function makeOutputClock(){
 let id=null,first=0,base=0,last=0,n=0,steps=0,rate=null,running=false,signature=null
 function reset(){
   id=null;rate=null;running=false;steps=0;signature=null
 }
 function sample(key,count,now,live,stamp){
   if(!key||key!==id){reset();id=key}
   if(!key||!Number.isFinite(count)||!Number.isFinite(now))return null
   if(!count){reset();return null}
   if(!live&&!running){
     if(n!==count||signature!==stamp)rate=null
     return rate
   }
   signature=stamp
   if(!running||count<n||now<last||now-last>12000&&count>n||count-n>8192){
     first=last=now;base=n=count;rate=null;steps=0
   }else if(count>n){
     last=now;n=count;steps++
     const elapsed=last-first,delta=n-base
     if(elapsed>=400&&steps>=2&&delta>=4){
       const v=delta*1000/elapsed
       rate=v<=2500?v:null
     }
   }
   running=!!live
   return rate
 }
 return {sample,reset}
}
const chatUser='[data-message-author-role=user],[data-user-message-bubble],[data-markdown-text-tone=user-message]'
const chatAnswer='[data-chatgpt-assistant-response],[data-message-author-role=assistant]'
const chatStop='button:is([aria-label="停止"],[aria-label="停止生成"],[aria-label="停止生成回复"],[aria-label="停止响应"],[aria-label="Stop" i],[aria-label="Stop generating" i],[aria-label="Stop streaming" i],[data-testid="stop-button"]):not(:disabled,[aria-disabled=true])'
const dotRows='.message-row[data-message-id]'
const chatSkip='[data-markdown-copy=exclude],[data-lumi-pin],.turn-action-controls,[data-message-actions],.message-inline-actions,.message-meta,.message-reactions,.sr-only,.katex-html,button,textarea,input,select,script,style,svg,video,audio,canvas,iframe,[role=toolbar],[contenteditable=true],'+clipInactive
function renderedMessage(node,role,dot){
 const select=dot?'.message-text,[data-dot-selectable-message]':role==='assistant'?
   '[data-markdown-text-style=assistant-message],.markdown':'[data-markdown-text-tone=user-message],[data-user-message-bubble]'
 const parts=[]
 function collect(el){
   if(el.nodeType===3){parts.push(el.data);return}
   if(el.nodeType!==1||el.matches(chatSkip)||el.style.display==='none'||el.style.visibility==='hidden')return
   for(let c=el.firstChild;c;c=c.nextSibling)collect(c)
   if(/^(P|DIV|LI|BR|PRE|TR|H[1-6])$/.test(el.tagName)&&parts.length&&parts.at(-1)!=='\n')parts.push('\n')
 }
 const blocks=node.matches(select)?[node]:node.querySelectorAll(select)
 if(!blocks.length)collect(node)
 else for(const block of blocks){
   if(block!==node&&block.parentElement?.closest(select)&&node.contains(block.parentElement.closest(select)))continue
   if(!block.closest(chatSkip))collect(block)
 }
 return parts.join('').trim()
}
function makeChatMeter(base,api,emit){
 const pane=api.chatPane,dot=api.dot,tokens=api.tokens,clock=makeOutputClock()
 const selector=dot?dotRows:chatUser+','+chatAnswer
 const excluded=clipInactive+',.sidebar-foreground,[data-codex-composer-root],[data-chatgpt-composer],[data-thread-find-composer],dialog,[role=dialog],[data-lumi-figure]'
 const liveFlag='[data-live-response-surface],[data-is-streaming=true],[data-streaming=true],[data-dot-typing][data-visible=true]'
 const trigger=selector+',[data-chatgpt-conversation-turn],'+liveFlag
 const serials=new WeakMap()
 let memo=new WeakMap(),ids=0,route=null,history=null,lastResult=null
 let pending=0,dead=false,changed=true,frames=0,entries=[],last=0,rev=0,busy=false,again=false
 let seenReady=false,enabled=false,previous=null,quiet=0
 const active=n=>n.isConnected&&!n.closest(excluded)&&n.style.display!=='none'&&n.style.visibility!=='hidden'
 function primary(el){
   if(!el||el===pane||el===base)return null
   let n=el.closest(selector)
   if(!n||!pane.contains(n)||base.contains(n))return null
   for(let p=n.parentElement?.closest(selector);p&&pane.contains(p);p=p.parentElement?.closest(selector))n=p
   return n
 }
 function rowId(n){
   const info=n.matches('[data-chatgpt-assistant-response]')?n:n.querySelector('[data-chatgpt-assistant-response]')
   const raw=n.dataset.messageId||info?.dataset.chatgptSearchMessageIds?.split(' ')[0]||
       n.querySelector('[data-chatgpt-selection-message-id]')?.dataset.chatgptSelectionMessageId
   if(raw&&raw.length<=256)return raw
   if(!serials.has(n))serials.set(n,++ids)
   return serials.get(n)
 }
 function scan(){
   entries=[]
   const seen=new Set()
   for(const node of pane.querySelectorAll(selector)){
     if(!active(node)||primary(node)!==node)continue
     const role=node.matches(dot?'.self':chatUser)?'user':'assistant'
     if(dot&&role==='assistant'&&!node.matches('.assistant,[data-dot-message]'))continue
     const id=rowId(node),key=role+':'+id
     if(seen.has(key))continue
     seen.add(key)
     entries.push({node,role,id})
   }
   frames=dot?0:[...pane.querySelectorAll('[data-chatgpt-conversation-turn]')].filter(active).length
   changed=false
 }
 function publish(value){
   const n=[frames||entries.filter(r=>r.role==='user').length,entries.filter(r=>r.role==='assistant').length,
    figureImages(base).filter(({img})=>img?.complete&&img.naturalWidth).length]
   const next={...value,counts:n}
   const signature=JSON.stringify(next)
   if(signature===lastResult)return
   lastResult=signature;emit(next)
 }
 function* calculate(epoch){
   if(changed)scan()
   if(!enabled){publish({off:true});return}
   const now=performance.now(),items=[]
   for(const {node,role,id} of entries){
     let summary=memo.get(node)
     if(!summary){
       const s=renderedMessage(node,role,dot)
       let count=0,h=2166136261
       // Break very large pastes into bounded slices. Prefer natural paragraph
       // breaks and never split a surrogate pair.
       for(let start=0;start<s.length;){
         let end=Math.min(start+4096,s.length)
         if(end<s.length){
           const line=s.lastIndexOf('\n',end-1)
           if(line>=start+2048)end=line+1
           if(/[\uD800-\uDBFF]/.test(s[end-1]))end--
         }
         count+=tokens.count(s.slice(start,end))
         for(let i=start;i<end;i++)h=Math.imul(h^s.charCodeAt(i),16777619)
         start=end
         if(start<s.length)yield
       }
       summary={tokens:count,stamp:h}
       if(epoch!==rev)return
       if(!again)memo.set(node,summary)
       yield
     }
     items.push({role,id,...summary})
   }
   if(epoch!==rev||!api.sameRoute())return
   const result=estimatePrompt(items,history)
   history=result.history
   const tail=entries.at(-1),lastItem=items.at(-1)
   let rate=null,live=false
   clearTimeout(quiet);quiet=0
   if(tail?.role==='assistant'){
     const node=tail.node
     const isFinal=node.matches('[data-final-response]:not([data-final-response=false])')||
          node.querySelector('[data-final-response]:not([data-final-response=false])')
     const stop=base.querySelector(chatStop)
     const signal=!!(stop&&!stop.closest(clipInactive)||node.matches(liveFlag)||node.querySelector(liveFlag)||
       (dot&&pane.querySelector('[data-dot-typing][data-visible=true]:not([hidden])')))
     const growth=previous?.id===tail.id&&previous.count<lastItem.tokens
     // Explicit progress indicators take priority. For builds with no stop
     // indicator require growth within the same unfinished answer.
     live=!!(signal||!dot&&!isFinal&&growth)
     if(live&&!signal)quiet=setTimeout(()=>request(true),1800)
     rate=clock.sample(tail.id,lastItem.tokens,now,live,lastItem.stamp)
     if(!live)rate=api.lastSpeed(lastItem,rate)
     previous={id:tail.id,count:lastItem.tokens}
   }else{previous=null;clock.reset()}
   publish({context:result.context,cache:result.cache,prompt:result.prompt,shared:result.shared,
     rate:rate==null?null:Math.round(rate*10)/10,live,reference:tokens.ready})
 }
 function run(){
   pending=0
   if(dead||document.hidden||!base.isConnected)return
   const epoch=rev,worker=calculate(epoch)
   busy=true;again=false
   function resume(){
     pending=0
     if(dead||epoch!==rev||document.hidden)return
     const start=performance.now()
     let done=false
     do{done=worker.next().done}while(!done&&performance.now()-start<5)
     if(!done){pending=setTimeout(resume,8);return}
     busy=false;last=performance.now()
     if(again)request()
   }
   resume()
 }
 function request(fast=false){
   if(dead||document.hidden)return
   if(busy){again=true;return}
   if(!pending)pending=setTimeout(run,fast?0:Math.max(0,175-(performance.now()-last)))
 }
 function clear(){
   rev++;clearTimeout(quiet);clearTimeout(pending);pending=0;busy=again=false
   clock.reset();history=previous=null
   memo=new WeakMap();entries=[];frames=0;changed=true;lastResult=null
 }
 function sync(){
   if(dead)return
   if(route!==api.route||seenReady!==tokens.ready||enabled!==api.prefs.estimates){
     clear();route=api.route;enabled=api.prefs.estimates;seenReady=tokens.ready
     emit({off:!enabled,counts:[0,0,0]})
     observe()
     request(true)
   }else request()
 }
 const observer=new MutationObserver(records=>{
   if(dead)return
   let useful=false
   for(const m of records){
     const el=m.target.nodeType===1?m.target:m.target.parentElement
     if(!el)continue
     if(base.contains(el)){
       if(el.closest('lumi-meter,lumi-grip,lumi-caret,[contenteditable=true],textarea,lumi-figure-tools'))continue
       if(m.type==='attributes'&&el.matches('button')||m.type==='childList')useful=true
       continue
     }
     const root=primary(el)
     if(root){
       if(el.closest('.turn-action-controls,.message-inline-actions,[data-lumi-pin]'))continue
       memo.delete(root);useful=true
       if(m.type==='attributes'&&root===el&&m.attributeName!=='data-final-response')changed=true
       continue
     }
     if(m.type==='characterData')continue
     if(m.type==='attributes'){
       if(el.matches(trigger)||el.querySelector(trigger)){changed=true;useful=true}
       continue
     }
     for(const n of [...m.addedNodes,...m.removedNodes]){
       if(n.nodeType===1&&(n.matches(trigger)||n.childElementCount&&n.querySelector(trigger))){
         changed=true;useful=true;break
       }
     }
   }
   if(useful)request()
 })
 function observe(){
   observer.disconnect()
   const opts={childList:true,subtree:true,attributes:true,attributeFilter:['hidden','aria-hidden','inert','data-message-id','data-final-response','data-chatgpt-search-message-ids','data-live-response-surface','data-is-streaming','data-streaming','data-visible','data-message-author-role','aria-label','disabled','data-testid']}
   observer.observe(pane,{...opts,characterData:enabled})
   if(!pane.contains(base))observer.observe(base,opts)
 }
 function visibility(){
   // While hidden the observer only invalidates changed rows. Never include
   // background time in the rate, or recount unchanged history on return.
   rev++;clearTimeout(quiet);clearTimeout(pending);pending=0;busy=again=false
   clock.reset();previous=null
   if(!document.hidden)request(true)
 }
 document.addEventListener('visibilitychange',visibility)
 return {sync,destroy(){
   dead=true;clear();observer.disconnect();document.removeEventListener('visibilitychange',visibility)
 }}
}
