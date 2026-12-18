function clipEl(tag,cls='',text=''){
 const el=document.createElement(tag)
 if(cls)el.className=cls
 if(text)el.textContent=text
 return el
}
function clipIcon(name){
 const d={
   pin:'m14 3 7 7-4 1-5 6-5-5 6-5ZM9.5 14.5 3 21',
   locate:'M3 5h12a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H4m6-6-6 6 5 4',
   expand:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
   compare:'M3 4h7v16H3zM14 4h7v16h-7z',
   ask:'M8 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h6l4 3v-3h4a2 2 0 0 0 2-2v-5M14 4h7m-3.5-3v6M8 10h4m-4 4h8',
   move:'M5 8h15l-4-4m4 12H4l4 4',
   next:'M4 12h15m-6-6 6 6-6 6',
   math:'M20 6c-1-2-4-3-6-1-2 2-2 10-4 13-1 2-4 3-6 0m2-8h11',
   close:'M6 6l12 12M18 6 6 18',copy:'M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM3 15V5a2 2 0 0 1 2-2h10',
   plus:'M5 12h14M12 5v14',minus:'M5 12h14',reset:'M4 4v6h6m-6 0a8.5 8.5 0 1 1 .6 6.5',
   down:'M6 9l6 6 6-6',tick:'M4 13l5 5L20 6',pen:'m5 16 11-11a2.8 2.8 0 0 1 4 4L9 20l-6 1 2-5ZM14 7l4 4'
 }
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path')
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v)
 p.setAttribute('d',d[name]);svg.append(p);return svg
}
function makeClippings(shell,api,side,css){
 const ctrl=new AbortController(),signal=ctrl.signal,prefs=api.prefs
 const host=clipEl('lumi-clips'),root=host.attachShadow({mode:'open'}),sheet=new CSSStyleSheet()
 sheet.replaceSync(css);root.adoptedStyleSheets=[sheet]
 const tray=clipEl('div','tray glass'),dock=clipEl('div','dock'),toast=clipEl('div','toast glass')
 const dialog=clipEl('dialog','glass'),head=clipEl('header'),inner=clipEl('div','inner'),foot=clipEl('footer')
 const bar=clipEl('div','bar'),footer=clipEl('div','buttons'),status=clipEl('div','status')
 const manual=clipEl('textarea','manual')
 manual.setAttribute('aria-label','手动复制以下文字');manual.readOnly=true
 for(const [node,label] of [[tray,'所选文字'],[dock,'暂存的片段']]){
   node.setAttribute('role','group');node.setAttribute('aria-label',label);node.hidden=true
 }
 for(const node of [toast,status]){node.setAttribute('role','status');node.setAttribute('aria-live','polite');node.hidden=true}
 dialog.setAttribute('aria-labelledby','lumi-clip-title')
 manual.hidden=true;foot.append(status,manual,bar,footer);dialog.append(head,inner,foot)
 root.append(tray,dock,toast,dialog)
 document.body.append(host)
 const bank=new Map()
 let basis=null
 let resizeUntil=0,resizeRetry=0
 let cargo=null,popup=null,free=null,delay=0,flashing=0,frame=0,range=null,down=false,busy=false
 let composing=false,returnTo=null,scopeKey=null,routeTimer=0,turn=0,waiting=0,watched=null,hideSelection=false
 const route=(all=false,anchor=null)=>clipRoute(shell,side,all,anchor)
 const same=(a,b)=>!!(a&&b&&a.address===b.address&&a.account===b.account)
 const identity=r=>({address:r.address,source:r.source,title:r.title,account:r.account})
 const label=r=>r.title||r.source+' 对话'
 const ready=()=>!!(prefs.questions||prefs.transfer||prefs.formulas||prefs.reference)
 const paper=makePaper({shell,root,prefs,signal,route,identity,same,button,notice,refresh:schedule,available:()=>!dialog.open&&!busy})
 function button(text,icon,action,cls=''){
   const b=clipEl('button',cls)
   b.type='button';b.setAttribute('aria-label',text)
   if(icon)b.append(clipIcon(icon))
   if(cls.split(' ').includes('icon'))b.title=text
   else b.append(clipEl('span','',text))
   b.addEventListener('click',e=>{if(e.isTrusted&&!busy&&!signal.aborted)action(e)})
   return b
 }
 function hideTray(){clearTimeout(delay);range=null;tray.hidden=true;tray.replaceChildren()}
 function notice(msg,ms=3400){
   const zone=dialog.open?status:toast
   zone.textContent=msg;zone.hidden=!msg
   if(zone===toast){clearTimeout(flashing);flashing=setTimeout(()=>{toast.hidden=true;toast.textContent=''},ms)}
 }
 async function copy(text,trigger){
   if(!text||!dialog.open)return
   const page=popup
   try{
     await navigator.clipboard.writeText(text)
     if(page!==popup)return
     manual.value='';manual.hidden=true
     notice('已复制')
   }catch{
     if(page!==popup)return
     manual.value=text;manual.hidden=false
     notice('可按 Ctrl+C 复制选中的文字。')
     manual.focus();manual.select()
   }
 }
 function dismiss(refocus=true){
   if(free)free()
   free=null;popup=null
   if(dialog.open)dialog.close()
   head.replaceChildren();inner.replaceChildren();status.textContent='';status.hidden=true
   manual.hidden=true;manual.value='';bar.replaceChildren();footer.replaceChildren()
   if(refocus&&returnTo?.isConnected&&!returnTo.closest('[hidden]'))returnTo.focus({preventScroll:true})
   returnTo=null;schedule()
 }
 function open(kind,title,icon,where){
   paper.hide()
   if(popup)dismiss(false)
   const old=root.activeElement
   if(old?.isConnected&&!tray.contains(old))returnTo=old
   hideTray();toast.hidden=true;toast.textContent='';dock.hidden=true
   popup={kind,where};dialog.dataset.kind=kind
   const name=clipEl('h2','',title);name.id='lumi-clip-title'
   const mark=clipEl('span','symbol');mark.append(clipIcon(icon))
   head.append(mark,name,button('关闭','close',()=>dismiss(),'icon exit'))
   dialog.showModal();inner.scrollTop=0
 }
 dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)dismiss()})
 dialog.addEventListener('keydown',e=>{
   e.stopPropagation()
   if(e.key==='Escape'&&!e.isComposing&&!busy){e.preventDefault();dismiss()}
 })
 dialog.addEventListener('keyup',e=>e.stopPropagation())
 dialog.addEventListener('click',e=>{
   if(e.target!==dialog||busy||!e.isTrusted)return
   const r=dialog.getBoundingClientRect()
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismiss()
 })
 function totalClips(list){return list.reduce((n,x)=>n+x.quote.length+x.question.length,0)}
 function clear(local=null){
   clearTimeout(resizeRetry);resizeRetry=0
   const keep=local&&!busy&&['compare','math'].includes(popup?.kind)&&popup.where?.verified&&
     popup.where.editor===local.editor&&popup.where.address===local.address
   paper.reset(local);basis=null
   turn++;clearTimeout(routeTimer);routeTimer=0;waiting=0;cargo=null;bank.clear();scopeKey=null
   clearTimeout(flashing);toast.hidden=true;toast.textContent=''
   hideTray();dock.hidden=true;dock.replaceChildren();busy=false
   if(keep){
     popup.where.account=scopeKey=local.account;popup.where.targets=[]
     schedule()
   }else dismiss(false)
 }
 function checkAccount(){
   const account=side.clipInfo().account
   if(scopeKey!==null&&scopeKey!==account){clear();return false}
   scopeKey=account;return true
 }
 async function commit(where,text,done,e){
   if(!e.isTrusted||busy||!text.trim()||!popup||!checkAccount())return
   if(text.length>clipLimit){notice('内容超过 24,000 字符，请缩短后再追加或选择复制。');return}
   const cur=route()
   if(!same(where,cur)||composing){notice('请确认当前对话，结束输入法选词后再试。');return}
   if(popup.kind==='transfer'&&(!cur.account||!cur.verified||!cargo||same(cargo.from,cur))){
     notice('无法确认目标对话，请复制后自行粘贴。');return
   }
   const serial=turn
   busy=true;dismiss(false);hideTray()
   const valid=()=>{
     if(signal.aborted||turn!==serial||composing)return false
     const next=route()
     return same(next,where)&&next.editor===cur.editor&&turn===serial
   }
   let ok=false
   try{ok=await appendClip(cur.editor,text,valid)}catch{}
   if(serial!==turn||signal.aborted)return
   busy=false
   if(ok){done();notice('已追加到草稿，请检查后发送。')}
   else notice('未能确认追加结果。请先检查输入框，内容仍保留，可手动复制。',5600)
   schedule()
 }
 function section(text,sub){
   const line=clipEl('div','section')
   line.append(clipEl('strong','',text))
   if(sub)line.append(clipEl('span','',sub))
   return line
 }
 function ask(where,selection){
   if(!prefs.questions||!where||!checkAccount())return
   const list=bank.get(where.address)||[]
   let last=null
   if(selection){
     if(!list.length&&bank.size>=10){notice('已有 10 条对话暂存问题。请先处理其中一条。');return}
     if(list.length>=12||selection.text.length+(selection.question?.length||0)+totalClips(list)>clipLimit){notice('每组最多 12 段、24,000 字符，请先处理已选内容。');return}
     last={quote:selection.text,question:selection.question||'',uncertain:selection.uncertain}
     list.push(last);bank.set(where.address,list)
   }
   if(!list.length)return
   open('questions','逐段追问','ask',where)
   const message=()=>clipQuestions(list)
   const save=button('追加到草稿','pen',e=>commit(where,message(),()=>bank.delete(where.address),e),'primary append')
   const carryAll=button('带到对话','move',()=>carry(where,message(),true),'quiet')
   const copyAll=button('复制全部','copy',()=>copy(message(),copyAll),'quiet')
   const add=button('继续选段','plus',()=>dismiss(),'continue')
   const meta=section('共 '+list.length+' 处','仅在当前窗口暂存')
   const sync=()=>{
     const missing=list.some(v=>!v.question.trim())
     save.disabled=carryAll.disabled=copyAll.disabled=missing
     save.title=missing?'请填写每一段的问题':'保留原有草稿，追加这些问题'
     status.hidden=true;manual.hidden=true;manual.value=''
   }
   inner.append(meta)
   let focus
   list.forEach((entry,i)=>{
     const block=clipEl('div','card')
     const row=clipEl('div','itemhead'),index=clipEl('span','index',String(i+1).padStart(2,'0'))
     const remove=button('删除第 '+(i+1)+' 段','close',()=>{
       list.splice(i,1)
       if(list.length){ask(where);return}
       bank.delete(where.address);dismiss()
     },'icon trash')
     const tag=clipEl('span','meta',entry.uncertain?'请核对公式符号':'原文')
     row.append(index,tag,remove)
     const quote=clipEl('blockquote','quote',entry.quote)
     quote.tabIndex=0
     const question=clipEl('textarea','question')
     question.rows=2;question.placeholder='这段想问什么？';question.value=entry.question;question.maxLength=3000
     question.setAttribute('aria-label','第 '+(i+1)+' 段的问题')
     question.addEventListener('input',()=>{entry.question=question.value;sync()})
     if(entry===last||!focus&&!entry.question)focus=question
     block.append(row,quote,question);inner.append(block)
   })
   if(prefs.transfer)bar.append(carryAll)
   bar.append(copyAll)
   footer.append(add,save);sync()
   if(focus){focus.focus({preventScroll:true});focus.closest('.card').scrollIntoView({block:'nearest'})}
   else save.focus()
 }
 function pair(where,a,b){
   if(!prefs.formulas||!prefs.compare||!where||!checkAccount()||!same(where,route()))return
   basis=null
   open('compare','公式前后对照','compare',where)
   free=makeComparison({inner,bar,footer,button,copy,ask:prefs.questions?(text=>ask(where,{
     text,question:'从上一步到这一步，变化的项是怎样推导出来的？请把中间步骤写出来。'
   })):null},a,b)
 }
 function math(where,source,element=null){
   if(!prefs.formulas||!checkAccount())return
   let compare=null
   if(where&&prefs.compare){
     const known=source.known!==false&&!source.uncertain
     const items=known&&selectedPair(source.text)
     if(items){pair(where,...items);return}
     const previous=same(where,basis)?basis.tex:element?precedingTeX(shell,element):''
     const parsed=clipTeX(source.text)
     if(known&&same(where,basis)&&!parsed.extra){pair(where,previous,parsed.tex);return}
     compare={
       previous,
       start:t=>pair(where,previous,t),
       hold:t=>{
         if(!prefs.compare||!checkAccount()||!same(where,route()))return
         basis={...identity(where),tex:t}
         dismiss(false);notice('已选上一步。请点另一条公式，或选中源码后点「公式」。',4600)
       }
     }
   }
   open('math','公式预览','math',where)
   free=makeNotation({inner,bar,footer,button,copy,compare,ask:prefs.questions&&where?(text=>ask(where,{text})):null},source)
 }
 function carry(where,text,questions=false){
   if(!prefs.transfer||!where||!text.trim()||!checkAccount())return
   if(cargo&&(!same(cargo.from,where)||cargo.to||cargo.manual)){
     transfer()
     notice('还有一份待传文字，请先处理或丢弃它。此次选段尚未加入。');return
   }
   const next=cargo?cargo.text+'\n\n'+text:text
   if(next.length>clipLimit){notice('待传文字过长，请控制在 24,000 字符内。');return}
   if(!cargo)cargo={from:identity(where),to:null,manual:false,text:'',filter:'all',count:0}
   cargo.text=next;cargo.count++
   transfer()
   if(questions)notice('已复制一份问题到这里，原对话中的追问仍保留。')
 }
 function stopWaiting(){
   waiting=0;clearTimeout(routeTimer);routeTimer=0
 }
 function go(target){
   const current=cargo
   if(!current||!checkAccount()||!current.from.account||target.address===current.from.address)return
   current.to=target;current.manual=false;stopWaiting()
   dismiss(false)
   if(!side.openClip(target.address,current.from.account)){
     if(cargo===current){current.to=null;transfer();notice('目标已不在列表中。可以手动切换，或复制后粘贴。')}
     return
   }
   waiting=Date.now()+7600;schedule()
 }
 function transfer(){
   if(!prefs.transfer||!cargo||!checkAccount())return
   stopWaiting()
   const cur=route(true),data=cargo
   if(!data)return
   const dest=cur&&!same(cur,data.from)&&cur.account&&cur.account===data.from.account&&cur.verified&&
     (data.manual||data.to?.address===cur.address)?identity(cur):null
   if(dest){data.to=dest;data.manual=false}
   open('transfer',dest?'确认目标与内容':'带到对话','move',dest)
   const path=clipEl('div','path')
   function address(item,fallback){
     const part=clipEl('div','address')
     if(item){
       part.dataset.origin=item.source
       part.append(originIcon(item.source),clipEl('strong','',item.source),clipEl('span','',label(item)))
       part.title=item.source+' · '+label(item)
     }else part.append(clipEl('span','',fallback))
     return part
   }
   const preview=clipEl('textarea','preview'),counter=clipEl('span','meta')
   preview.rows=4;preview.value=data.text;preview.maxLength=clipLimit
   preview.setAttribute('aria-label','预览并编辑待传文字')
   const title=section('待传文字');title.append(counter)
   path.append(address(data.from),clipIcon('next'),address(dest||data.to,'选择另一条对话'))
   inner.append(path,title,preview)
   const copyText=button('复制','copy',()=>copy(data.text,copyText),'quiet')
   const discard=button('丢弃',null,()=>{
     if(!discard.classList.contains('confirm')){
       discard.classList.add('confirm');discard.lastChild.textContent='确认丢弃'
       discard.setAttribute('aria-label','确认丢弃');return
     }
     cargo=null;stopWaiting();dismiss()
   },'quiet discard')
   bar.append(discard,copyText)
   const targets=clipEl('div','destinations'),choose=button('自己切换','move',()=>{
     data.manual=true;data.to=null;dismiss()
     notice('请打开目标对话或新聊天，再点「待传文字」核对并追加。',4600)
   },'manual-target')
   const insert=button('追加到草稿','pen',e=>commit(dest,data.text,()=>{cargo=null},e),'primary append')
   function edit(){
     data.text=preview.value;counter.textContent=data.text.length.toLocaleString('zh-CN')+' 字符'
     const empty=!data.text.trim()
     copyText.disabled=insert.disabled=empty;choose.disabled=empty||!data.from.account
     for(const b of targets.querySelectorAll('button'))b.disabled=empty
     status.hidden=true;manual.hidden=true;manual.value=''
   }
   preview.addEventListener('input',edit)
   function reselect(){data.to=null;data.manual=false;transfer()}
   if(dest){
     inner.append(clipEl('p','hint','将追加在目标对话的现有草稿末尾。只传上方文字，不附带文件，也不会自动发送。'))
     footer.append(button('更换目标',null,reselect),insert)
   }else{
     const entries=(cur?.targets||side.clipInfo(true).targets).filter(t=>t.address!==data.from.address)
     const find=clipEl('input','search')
     find.type='search';find.placeholder='搜索已加载的对话';find.setAttribute('aria-label',find.placeholder)
     const menu=clipEl('div','origins')
     const filters=['all','ChatGPT','Codex']
     function draw(){
       const term=find.value.trim().toLocaleLowerCase()
       targets.replaceChildren()
       for(const b of menu.children)b.setAttribute('aria-pressed',String(b.dataset.origin===data.filter))
       if(!data.from.account){targets.append(clipEl('p','hint','无法核对当前账户。请复制这段文字，再到目标对话手动粘贴。'));return}
       const results=entries.filter(x=>(data.filter==='all'||x.source===data.filter)&&(x.title+' '+(x.project||'')).toLocaleLowerCase().includes(term))
       const counts=new Map()
       for(const x of results){const k=x.source+'|'+x.title;counts.set(k,(counts.get(k)||0)+1)}
       for(const row of results.slice(0,80)){
         const b=button(row.title,null,()=>{
           if(cur?.address===row.address){data.to=row;transfer()}
           else go(row)
         },'target')
         b.dataset.origin=row.source;b.disabled=!data.text.trim()
         const duplicate=counts.get(row.source+'|'+row.title)>1
         const context=(row.project||'')+(duplicate?' · '+row.address.slice(-6):'')
         const info=clipEl('small','',row.source+(context?'  '+context:''))
         b.prepend(originIcon(row.source));b.append(info,clipIcon('next'))
         b.title=row.title+' · '+info.textContent;b.setAttribute('aria-label','前往 '+b.title)
         targets.append(b)
       }
       if(!results.length)targets.append(clipEl('p','hint','没有找到已加载的对话。可点「自己切换」，再从原生侧栏打开目标。'))
       if(results.length>80)targets.append(clipEl('p','hint','仅列出前 80 项，可以搜索标题缩小范围。'))
     }
     for(const kind of filters){
       const b=button(kind==='all'?'全部':kind,null,()=>{data.filter=kind;draw()})
       b.dataset.origin=kind;menu.append(b)
     }
     find.addEventListener('input',draw)
     const controls=clipEl('div','searchbar');controls.append(menu,find)
     inner.append(section('选择目标','打开后再确认，不会立即写入'),controls,targets)
     draw()
     if(same(cur,data.from)&&!data.to)footer.append(button('继续选段','plus',()=>dismiss(),'continue'))
     footer.append(choose)
   }
   edit()
 }
 const size=new ResizeObserver(()=>schedule())
 function observe(el){
   if(watched===el)return
   size.disconnect();watched=el
   if(el)size.observe(el)
 }
 function edgePosition(cur){
   const rect=cur?.root.getBoundingClientRect(),pad=10
   const x=rect?rect.right-dock.offsetWidth:innerWidth-dock.offsetWidth-24
   const y=(rect?.top??(innerHeight-30))-dock.offsetHeight-10
   moveTo(dock,x,Math.max(60,y),pad)
 }
 function moveTo(el,x,y,pad=8){
   el.style.left=Math.round(Math.max(pad,Math.min(x,innerWidth-el.offsetWidth-pad)))+'px'
   el.style.top=Math.round(Math.max(pad,Math.min(y,innerHeight-el.offsetHeight-pad)))+'px'
 }
 function redraw(){
   frame=0
   if(signal.aborted)return
   if(!cargo&&!bank.size&&!popup&&!paper.active&&!basis){
     observe(null);dock.hidden=true;dock.replaceChildren();scopeKey=null;return
   }
   if(!checkAccount())return
   const now=route()
   // The native composer's width can briefly reach zero during a snap.
   // No writing or navigation action uses this grace period.
   if(!now&&performance.now()<resizeUntil&&(paper.active||popup?.kind==='math'||popup?.kind==='compare')){
     clearTimeout(resizeRetry);resizeRetry=setTimeout(schedule,80);return
   }
   if(basis&&!same(basis,now))basis=null
   paper.sync(now)
   if(popup){
     if(popup.where&&!same(popup.where,now))dismiss(false)
     return
   }
   if(waiting&&cargo){
     if(now?.verified&&cargo.to?.address===now.address&&now.account===cargo.from.account){
       stopWaiting()
       if(!down&&!composing&&document.activeElement!==now.editor){transfer();return}
     }else if(waiting<Date.now()){
       stopWaiting();notice('暂未确认目标。可重新选择或自己切换，文字尚未写入。',4700)
     }else{
       clearTimeout(routeTimer);routeTimer=setTimeout(schedule,135)
     }
   }
   const list=now&&bank.get(now.address)
   if(!cargo&&!list&&!basis){dock.hidden=true;dock.replaceChildren();observe(null);return}
   const pending=cargo&&now?.verified&&now.account&&now.account===cargo.from.account&&!same(now,cargo.from)&&
      (cargo.manual||cargo.to?.address===now.address)
   const handoff=waiting?'正在切换…':pending?'确认待传文字':'待传文字'
   const fingerprint=[now?.address,list?.length,cargo?handoff:'',basis?1:0].join(' ')
   if(dock.dataset.state!==fingerprint||!dock.childElementCount){
     dock.replaceChildren();dock.dataset.state=fingerprint
     if(basis)dock.append(button('已选上式 · 取消','close',()=>{basis=null;schedule()},'pill glass cancel-pair'))
     if(list){
       const addr=identity(now)
       dock.append(button('追问 · '+list.length,'ask',()=>{
          const current=route()
          if(same(current,addr))ask(current)
          else schedule()
       },'pill glass review'))
     }
     if(cargo)dock.append(button(handoff,'move',transfer,'pill glass carry'))
   }
   dock.hidden=busy;observe(now?.root||null)
   if(!busy)edgePosition(now)
 }
 function schedule(){
   if(!frame&&!signal.aborted&&(cargo||bank.size||popup||paper.active||basis||!dock.hidden||watched))frame=requestAnimationFrame(redraw)
 }
 function showTray(keyboard=false){
   clearTimeout(delay)
   if(down||busy||dialog.open||!ready()||signal.aborted||document.hidden||hideSelection)return
   const r=clipRange(shell)
   if(!r){hideTray();return}
   const rect=r.getBoundingClientRect()
   if(!rect.height||rect.bottom<0||rect.top>innerHeight){hideTray();return}
   const where=route(false,clipElement(r.startContainer))
   if(!where&&!prefs.formulas){hideTray();return}
   range=r.cloneRange();tray.replaceChildren()
   function choose(kind){
     const current=range
     hideTray()
     if(!current||!current.startContainer.isConnected||!clipMessage(shell,current.startContainer))return
     const fresh=route(false,clipElement(current.startContainer))
     if(where&&!same(where,fresh)){notice('对话已经切换，请重新选择。');return}
     const value=clipText(current)
     if(!value?.text?.trim()||value.text.length>clipLimit){notice(value?.error||'请缩小范围，选择可见的文字。');return}
     hideSelection=true
     if(kind==='ask')ask(fresh,value)
     else if(kind==='paper'){if(fresh&&checkAccount())paper.select(fresh,value,current)}
     else if(kind==='move')carry(fresh,value.text)
     else math(fresh,value,clipElement(current.startContainer))
   }
   if(prefs.questions&&where)tray.append(button('追问这段','ask',()=>choose('ask'),'pick-ask'))
   if(prefs.reference&&where)tray.append(button('固定题面','pin',()=>choose('paper'),'pick-paper'))
   if(prefs.transfer&&where)tray.append(button('带到对话','move',()=>choose('move'),'pick-move'))
   if(prefs.formulas)tray.append(button('公式','math',()=>choose('math'),'pick-math'))
   if(!tray.childElementCount)return
   tray.classList.remove('adjacent')
   tray.hidden=false
   const box=tray.getBoundingClientRect(),below=rect.bottom+8
   // Leave the native selection actions intact. When there is room, continue
   // their row into the empty gutter rather than obscuring the next sentence.
   const row=document.elementFromPoint(Math.min(innerWidth-1,rect.left+Math.min(50,rect.width/2)),Math.max(0,rect.top-19))?.closest('div[role=presentation]')
   const box0=row?.getBoundingClientRect()
   const beside=box0&&box0.height>=18&&box0.height<=48&&box0.bottom<=rect.top+1&&box0.top>5&&
      row.querySelector('button')&&!shell.contains(row)&&
      (box0.right+box.width+18<innerWidth?box0.right+7:box0.left-box.width>18?box0.left-box.width-7:0)
   const y=below+box.height+8<=innerHeight?below:rect.top-45-box.height
   if(beside){
      tray.classList.add('adjacent')
      moveTo(tray,beside,box0.top+(box0.height-tray.offsetHeight)/2)
   }else moveTo(tray,rect.left+Math.min(rect.width,box.width)/2-box.width/2,y)
   if(keyboard)tray.firstElementChild.focus({preventScroll:true})
 }
 function later(){
   clearTimeout(delay)
   if(!down&&!dialog.open&&!busy&&ready()&&!hideSelection)delay=setTimeout(showTray,72)
 }
 tray.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse')e.preventDefault()})
 document.addEventListener('selectionchange',()=>{
   if(dialog.open||busy||root.activeElement||down||!ready())return
   const s=getSelection()
   if(!s||s.isCollapsed){hideTray();hideSelection=false;return}
   hideSelection=false
   if(clipMessage(shell,s.anchorNode))later()
   else hideTray()
 },{signal})
 document.addEventListener('pointerdown',e=>{
   if(e.target===host)return
   down=true;hideSelection=false;hideTray()
   if(waiting)stopWaiting()
 },{capture:true,signal})
 window.addEventListener('pointercancel',()=>{down=false;hideTray()},{capture:true,signal})
 window.addEventListener('pointerup',e=>{
   down=false
   if(!dialog.open&&e.target!==host&&e.button===0&&!getSelection()?.isCollapsed)later()
 },{capture:true,signal})
 shell.addEventListener('click',e=>{
   if(!prefs.formulas||!e.isTrusted||e.button||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||
      !getSelection()?.isCollapsed||dialog.open||busy)return
   const el=e.target.closest?.(clipMath)
   if(!el||el.closest('a,button,[role=button],textarea,[contenteditable=true]')||!clipMessage(shell,el))return
   const source=clipFormula(el)
   if(source?.text?.trim()&&source.text.length<=clipLimit)math(route(false,el),source,el)
 },{signal})
 window.addEventListener('keydown',e=>{
    if(dialog.open||e.isComposing||!e.isTrusted)return
    if(e.key==='Escape'){
      if(!tray.hidden){hideSelection=true;hideTray()}
      if(waiting)stopWaiting()
      return
    }
    if(e.key==='Tab'&&!e.shiftKey&&!tray.hidden&&e.target!==host){
      e.preventDefault();tray.firstElementChild?.focus({preventScroll:true})
    }
 },{capture:true,signal})
 shell.addEventListener('compositionstart',()=>{composing=true},{signal,capture:true})
 shell.addEventListener('compositionend',()=>{composing=false},{signal,capture:true})
 window.addEventListener('blur',()=>{down=false;hideTray()},{signal})
 document.addEventListener('scroll',e=>{
   if(!tray.hidden&&e.target!==host)hideTray()
 },{signal,capture:true,passive:true})
 window.addEventListener('resize',()=>{resizeUntil=performance.now()+550;hideTray();schedule()},{signal})
 function sync(){
   document.documentElement.toggleAttribute('data-lumi-math',prefs.formulas)
   if(!prefs.reference)paper.clear()
   if(!prefs.compare||!prefs.formulas)basis=null
   if(!prefs.questions)bank.clear()
   if(!prefs.transfer){cargo=null;stopWaiting()}
   const openNow=popup?.kind
   if(openNow&&!(openNow==='math'?prefs.formulas:openNow==='compare'?prefs.formulas&&prefs.compare:prefs[openNow]))dismiss(false)
   if(!tray.hidden)hideTray()
   schedule()
 }
 sync()
 return {sync,clear,schedule,destroy(){
   ctrl.abort();clear();cancelAnimationFrame(frame);size.disconnect()
   document.documentElement.removeAttribute('data-lumi-math');host.remove()
 }}
}
