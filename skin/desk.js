// Private data plane. Titles and project labels are only used by this window.
// The host is given requested bookmark addresses and a bounded list of local IDs.
function makeDeskState(api){
 const pending=new Map(),book=new Map(),chatBook=new Map()
 let seq=0,generation=0,refresh=0,profile=0,items=[],completed={},id='',error=''
 let limits={state:'idle',values:[]}
 const identity=v=>JSON.stringify([v.id,v.turn,v.item])
 const list=()=>[...book.values()].sort((a,b)=>b.at-a.at)
 const chat=()=>id.startsWith('chat:')
 function set(v,remove){
   if(!id||id!==v.id||!api.prefs.pins)return
   const k=identity(v),old=book.get(k)
   const entry={id,turn:v.turn,item:v.item,where:v.where,label:v.label||'',at:old?.at||Date.now()}
   if(chat()){
     if(remove)chatBook.delete(k)
     else{
       if(!old&&chatBook.size>=500){api.notice('当前窗口的书签已满，请先移除不用的书签');return false}
       chatBook.set(k,entry)
     }
   }else pending.set(k,{...entry,remove,seq:++seq})
   if(remove)book.delete(k);else book.set(k,entry)
   error='';api.updated('pins');return true
 }
 function receive(x){
   const ack=new Set(x.book.ack||[])
   for(const [k,v] of pending)if(ack.has(v.seq))pending.delete(k)
   if(x.id!==(chat()?'':id))return false
   if(!chat())receiveLocal(x)
   if(JSON.stringify(limits)!==JSON.stringify(x.limits)){
     limits=x.limits;api.updated('limits')
   }
   if(JSON.stringify(completed)!==JSON.stringify(x.completed)){
     completed=x.completed;api.updated('tasks')
   }
   return true
 }
 function receiveLocal(x){
   const prev=JSON.stringify(list())
   book.clear()
   for(const b of x.book.items)if(b.id===id)book.set(identity(b),b)
   if(x.book.error){
     if(!error)api.notice(x.book.error==='capacity'?'书签已满，请先移除不用的书签':'书签未保存，请检查本地书签文件',6000)
     error=x.book.error;pending.clear()
   }else for(const [k,v] of pending)if(v.id===id){
     if(v.remove)book.delete(k);else book.set(k,v)
   }
   const next=JSON.stringify(list())
   if(prev!==next||x.book.error)api.updated('pins')
 }
 return {list,receive,has(b){return book.has(identity(b))},
   select(next){
     id=next;generation++;book.clear()
     for(const [k,b] of chat()?chatBook:pending)if(b.id===id&&!b.remove)book.set(k,b)
     api.updated('route')
   },
   toggle(b){
     const old=book.get(identity(b))
     if(set(old||b,!!old))api.notice(old?'已移除书签':chat()?(api.dot?'已加入 Dot 书签':'已加到本窗口的 ChatGPT 书签'):'已加书签，可在书签列表中命名',2300)
   },
   remove(b){set(b,true)},rename(b,label){set({...b,label},false)},
   tasks(rows){items=rows;generation++;api.updated('tasks')},
   accountChanged(){
      profile++;generation++;limits={state:'idle',values:[]}
      chatBook.clear();api.accountChanged?.()
      api.updated('limits')
   },
   get limits(){return limits},
   get work(){
     const known=[]
     for(const v of items){
       const at=completed[v.id]
       const state=v.task|| (at?'done':'')
       if(['wait','run','done'].includes(state))known.push({...v,state,at:state==='done'?at*1000:0})
     }
     return known
   },
   reset(){
      id='';items=[];book.clear();chatBook.clear();limits={state:'idle',values:[]};completed={};generation++
   },
   query(){refresh++},
   status(){return {refresh,generation,profile,changes:[...pending.values()].slice(0,24),taskKeys:items.map(v=>v.id)}}
 }
}
function makeDeskPanel({api,home,host,shadow,group,card,shortcuts,meter,node,icon,button,toggleOnPress}){
 const data=api.desk
 let tab='tasks',mode='all',editing=false,toast=0,clock=0,trigger=null,updating=false
 const tray=node('div','desk-tools'),panel=node('div','desk-pop'),face=node('section','desk-face')
 const bar=node('div','desk-nav'),body=node('div','desk-content'),tail=node('div','desk-foot')
 const notice=node('div','desk-notice'),live=node('div','desk-live')
 const down=button('回到最新内容','go',()=>api.bottom(),'desk-down')
 down.append(node('span','','下方有更新'));down.hidden=true
 notice.setAttribute('role','status');notice.setAttribute('aria-live','polite')
 notice.setAttribute('aria-atomic','true');notice.hidden=true
 live.append(notice,down)
 if(api.dot)shadow.prepend(live);else shadow.append(live)
 panel.setAttribute('popover','auto');panel.setAttribute('role','dialog');panel.setAttribute('aria-label','流光对话工具')
 panel.append(face);face.append(bar,body,tail);shadow.append(panel)
 const tabs=new Map(),triggers=new Map()
 const on=()=>panel.matches(':popover-open')
 const period=v=>{
   if(!v?.minutes)return v?.key==='secondary'?'额度 B':'额度'
   if(v.minutes%1440===0)return (v.minutes/1440)+' 天'
   return v.minutes%60===0?(v.minutes/60)+' 小时':v.minutes+' 分钟'
 }
 const pad=n=>String(n).padStart(2,'0')
 const time=(at,day=true)=>{
   const t=new Date(at)
   return (day?(t.getMonth()+1)+' 月 '+t.getDate()+' 日 ':'')+pad(t.getHours())+':'+pad(t.getMinutes())
 }
 const countDown=reset=>{
   if(!reset)return '未提供重置时间'
   const diff=Math.ceil((reset-Date.now())/60000)
   if(diff<=0)return '正在等待新读数'
   const nums=[Math.floor(diff/1440)+' 天',Math.floor(diff%1440/60)+' 小时',diff%60+' 分钟']
   return nums.filter(n=>!n.startsWith('0 ')).join(' ')+' 后重置'
 }
 function showNotice(message,ms=2600){
   clearTimeout(toast);notice.textContent=message;notice.hidden=!message
   if(ms)toast=setTimeout(()=>{notice.hidden=true;notice.textContent=''},ms)
 }
 function buttonFor(id,name,ic){
   const section=button(name,ic,()=>{
     if(tab===id)return
     tab=id;render();position()
   },'desk-section')
   section.append(node('span','',name))
   bar.append(section);tabs.set(id,section)
   const btn=button(id==='tasks'?'待我处理和任务进度':id==='pins'?'当前对话书签':'查看 Codex 剩余额度',ic,()=>toggle(id,btn),'desk-'+id)
   btn.setAttribute('aria-haspopup','dialog');btn.setAttribute('aria-expanded','false')
   toggleOnPress(btn,panel,()=>tab===id)
   triggers.set(id,btn);tray.append(btn);return btn
 }
 const quota=buttonFor('limits',api.chat?'Codex 额度':'额度','gauge'),work=buttonFor('tasks','任务','list'),pins=buttonFor('pins','书签','pin')
 if(api.chat)quota.append(node('span','quota-source','Codex'))
 const short=node('span','quota-short'),value=node('strong','quota-val')
 quota.append(short,value)
 const count=node('i','attention');work.append(count);count.hidden=true
 const countPins=node('i','has-pins');pins.append(countPins);countPins.hidden=true
 const close=button('关闭','close',()=>panel.hidePopover())
 bar.append(close)
 if(home)group.insertBefore(tray,group.firstChild)
 else meter.insertBefore(tray,shortcuts)
 function position(){
   if(!on())return
   const target=trigger?.isConnected&&trigger.offsetWidth?trigger:host
   const r=target.getBoundingClientRect(),w=panel.offsetWidth,h=panel.offsetHeight
   const left=Math.max(10,Math.min(innerWidth-w-10,r.left+r.width*.5-w*.65))
   const top=r.top>=h+21?r.top-h-9:Math.min(innerHeight-10-h,r.bottom+9)
   panel.style.left=Math.round(left)+'px';panel.style.top=Math.round(Math.max(10,top))+'px'
 }
 function updateTime(){
   if(!on()||tab!=='limits')return
   const now=Date.now()
   const q=data.limits
   const b=tail.querySelector('button')
   if(b){
     b.disabled=updating||q.state==='loading'||q.retry>now
     b.title=b.disabled&&q.retry>now?'请在 '+time(q.retry,false)+' 后刷新':'重新读取 Codex 额度'
   }
   for(const n of body.querySelectorAll('[data-reset]')){
     const t=Number(n.dataset.reset)
     n.textContent=countDown(t)
     if(t&&t<=now)n.closest('.cycle').querySelector('strong').textContent='—'
   }
 }
 function renderLimits(){
   const q=data.limits
   const missing=()=>node('div','desk-empty',q.state==='loading'||updating?'正在读取 Codex 额度…':
     q.state==='expired'?'上次读数已过期，等待更新。':'暂时没有可用的官方读数。可在原生账户菜单核对额度。')
   const vals=q.values.filter(v=>!v.reset||v.reset>Date.now())
   if(vals.length){
     for(const v of vals){
       const row=node('div','cycle'),head=node('div','cycle-head'),track=node('div','cycle-track'),fill=node('i')
       head.append(node('span','',period(v)+' · 剩余'),node('strong','',v.left+'%'))
       fill.style.width=v.left+'%';track.append(fill)
       row.toggleAttribute('data-low',v.left<=15)
       const detail=node('div','cycle-info'),delta=node('span')
       delta.dataset.reset=String(v.reset||0)
       detail.append(delta,node('span','',v.reset?time(v.reset):''))
       row.append(head,track,detail);body.append(row)
     }
     if(q.blocked)body.append(node('div','desk-empty','账户当前不可使用常规额度，请在原生账户菜单核对。'))
   }else body.append(missing())
   const reload=button('刷新额度','reset',()=>{
     if(updating||data.limits.retry>Date.now())return
     updating=true;data.query();updateTime()
   },'desk-link')
   reload.append(node('span','','刷新'))
   tail.append(node('span','',(q.at?'更新于 '+time(q.at,false)+' · ':'')+'Codex 本机登录账户'),reload)
   updateTime()
 }
 function renderPins(){
   const all=data.list()
   if(!all.length)body.append(node('div','desk-empty',api.id||api.chat?'点回复下方的书签图标，把这段解答留在这里。':'当前对话暂时没有可定位的本机回复。'))
   for(let i=0;i<all.length;i++){
     const b=all[i],row=node('div','desk-line'),name=b.label||'书签 '+(all.length-i)
     const go=button('跳到 '+name,'pin',()=>{panel.hidePopover();api.jump(b)},'desk-line-open')
     const txt=node('span','desk-name');txt.append(node('strong','',name),node('small','',time(b.at)))
     go.append(txt)
     const edit=button('给「'+name+'」命名','pen',()=>{
       if(editing)return
       editing=true
       const input=node('input','pin-name')
       input.type='text';input.placeholder='书签名称';input.autocomplete='off';input.maxLength=48
       input.value=b.label;input.setAttribute('aria-label','书签名称')
       const done=()=>{
         const label=input.value.trim()
         editing=false;data.rename(b,label);render();position()
       }
       const save=button('保存名称','tick',done)
       const cancel=button('取消命名','close',()=>{editing=false;render();position()})
       row.replaceChildren(input,save,cancel)
       input.addEventListener('keydown',e=>{
         e.stopPropagation()
         if(e.isComposing)return
         if(e.key==='Enter'){e.preventDefault();done()}
         if(e.key==='Escape'){e.preventDefault();cancel.click()}
       })
       input.focus();input.select()
     })
     const remove=button('移除「'+name+'」','close',()=>data.remove(b))
     row.append(go,edit,remove);body.append(row)
   }
   tail.append(node('span','',all.length+' 枚书签 · '+(api.chat?(api.dot?'Dot':'ChatGPT')+' 书签仅留在本窗口，重载后清空':'仅保存定位和自己填写的名称')))
 }
 function renderTasks(){
   const all=data.work
   const kinds=[['wait','待我处理'],['run','进行中'],['done','已完成']]
   const filter=node('div','task-filter')
   for(const [key,label] of [['all','全部'],...kinds]){
     const size=key==='all'?all.length:all.filter(t=>t.state===key).length
     const b=button(label+' '+size,null,()=>{mode=key;render();position()},'task-kind')
     b.textContent=label+' '+size;b.setAttribute('aria-pressed',String(mode===key));b.dataset.kind=key
     filter.append(b)
   }
   body.append(filter)
   let shown=0
   for(const [key,label] of kinds){
      if(mode!=='all'&&key!==mode)continue
      const group=all.filter(t=>t.state===key).sort((a,b)=>b.at-a.at)
      if(!group.length)continue
      for(const item of group){
        const line=button('打开原对话 · '+item.title,null,()=>{
          if(api.openTask(item.id))panel.hidePopover()
          else{panel.hidePopover();showNotice('这条会话已不在侧栏，请展开对应项目',4200)}
        },'task-row')
        const txt=node('span','desk-name')
        txt.append(node('strong','',item.title),node('small','',(item.project||'最近')+(item.at?' · '+time(item.at):'')))
        line.dataset.kind=key;line.append(node('i'),txt,node('small','',label));body.append(line);shown++
      }
   }
   if(!shown)body.append(node('div','desk-empty',mode==='wait'?'没有明确等待你确认的会话。':'当前侧栏里没有符合条件的任务。'))
   tail.append(node('span','','统计已加载的本机 Codex 对话，点开后在原会话中处理。'))
 }
 function render(){
   if(!on())return
   clearInterval(clock);clock=0;editing=false
   for(const [key,b] of tabs)b.setAttribute('aria-pressed',String(tab===key))
   for(const [key,b] of triggers)b.setAttribute('aria-expanded',String(tab===key))
   body.replaceChildren();tail.replaceChildren()
   if(tab==='limits'){
     renderLimits();clock=setInterval(updateTime,5000)
   }else if(tab==='tasks')renderTasks()
   else renderPins()
 }
 function toggle(id,b){
   if(on()&&tab===id){panel.hidePopover();return}
   api.clearEdge();tab=id;trigger=b
   if(id==='tasks')mode=data.work.some(v=>v.state==='wait')?'wait':'all'
   if(!on())panel.showPopover()
   render();position();tabs.get(tab).focus({preventScroll:true})
 }
 panel.addEventListener('toggle',()=>{
   if(!on()){
     clearInterval(clock);clock=0;editing=false
     for(const b of triggers.values())b.setAttribute('aria-expanded','false')
     body.replaceChildren();tail.replaceChildren()
   }
   api.clearEdge()
 })
 function sync(what=''){
   const p=api.prefs
   if(what==='limits')updating=false
   if(what==='route'){
     if(on())panel.hidePopover()
     showNotice('',0);down.hidden=true
   }
   const q=data.limits
   const vals=q.values.filter(v=>!v.reset||v.reset>Date.now())
   const first=vals[0]
   quota.hidden=tabs.get('limits').hidden=!p.quota
   short.textContent=first?period(first)+' 余':'额度'
   value.textContent=first?first.left+'%':q.state==='loading'?'…':'—'
   quota.toggleAttribute('data-low',!!first&&(first.left<=15||q.blocked))
   const tip=first?(api.chat?'Codex 额度 · ':'')+vals.map(v=>period(v)+'剩余 '+v.left+'% · '+countDown(v.reset)).join('\n'):'Codex 剩余额度'
   quota.title=tip;quota.setAttribute('aria-label',tip)
   pins.hidden=tabs.get('pins').hidden=home||!p.pins
   const n=data.list().length
   pins.title='当前对话书签 · '+n;countPins.hidden=!n
   const workItems=data.work,waiting=workItems.filter(t=>t.state==='wait').length
   count.hidden=!waiting;count.textContent=waiting?String(Math.min(99,waiting)):''
   work.title=(api.chat?'Codex · ':'')+(waiting?waiting+' 项待我处理':'任务 · '+workItems.filter(t=>t.state==='run').length+' 项进行中')
   work.setAttribute('aria-label',work.title)
   tray.toggleAttribute('data-auto',api.auto)
   if(on()&&tabs.get(tab).hidden)panel.hidePopover()
   if(on()&&!editing&&(!what||what===tab)){
     const y=body.scrollTop
     render();body.scrollTop=y;position()
   }
 }
 sync()
 return {tray,sync,position,notice:showNotice,news(v){down.hidden=!v},
   get frames(){return [tray,face]},
   get editing(){return editing},
   destroy(){clearTimeout(toast);clearInterval(clock);if(on())panel.hidePopover()}
 }
}
