'use strict';
let saveId;
function prefs(){
 clearTimeout(saveId);saveId=setTimeout(()=>signal('options',{...state.options,pins:[...state.pins].slice(0,180)}),220);
}
function switchPage(page){
 if(modal.open)modal.close();closeMenu();hideTip();
 if(state.page!=='stats')saveDraft();
 if(page!=='chat'&&state.page==='chat')clearTimeline();
 state.page=app.dataset.page=page;
 $('#home').hidden=page!=='home';$('#chat').hidden=page!=='chat';$('#stats').hidden=page!=='stats';
 let name=page==='stats'?'用量分析':page==='home'?'新对话':state.active?.name||'对话';
 $('#pageTitle').textContent=name;$('#pageTitle').title=name;
 $$('.nav .row').forEach(b=>b.classList.toggle('active',b.dataset.action===page));
 const nav=$('.navLens');nav.style.opacity=page==='chat'?0:1;
 nav.style.transform=`translateY(${page==='stats'?$('#usageNav').offsetTop:0}px)`;
 if(page==='home'){state.loadPending=false;state.id=null;state.active=null;$('#homeSlot').append($('#composer'));quick()}
 else if(page==='chat'){$('#chatSlot').append($('#composer'));threadInfo()}
 else fullStats();
 if(page!=='stats')restoreDraft();
 app.classList.remove('railOpen');$('#shade').hidden=true;
 if($('#threadList'))$$('.thread').forEach(e=>e.classList.toggle('active',page==='chat'&&e.dataset.id===state.id));
 Optics.scene(page);delayLayout();
}
function home(){
 state.viewKey++;if(state.page!=='stats')saveDraft();state.id=null;state.active=null;
 switchPage('home');if(!$('#home').hidden)$('#home').scrollTop=0;$('#draft').focus({preventScroll:true})
}
function statsPage(){state.viewKey++;state.statsPeriod=state.options.homePeriod;switchPage('stats');$('#statsPeriod').setLens(state.statsPeriod);$('#stats').scrollTop=0}
function focusMode(value=!state.focus){
 state.focus=value;app.classList.toggle('focus',value);
 const b=$('#focusMode');b.setAttribute('aria-pressed',String(value));
 b.innerHTML=ic(value?'Minimize2':'Maximize2');
 b.title=value?'退出专注模式  Esc':'专注模式  F11';b.setAttribute('aria-label',b.title);
 app.classList.remove('railOpen');$('#shade').hidden=true;
 Optics.config(state.options);Optics.scene(state.page);delayLayout();
 requestAnimationFrame(()=>{adjustEditor();placeCaret()});
 if(!value)$('#home').scrollTop=0;
}
function toggleRail(force){
 if(state.focus){focusMode(false);if(!app.classList.contains('fold')&&innerWidth>860)return}
 if(innerWidth<=860){
   let show=force??!app.classList.contains('railOpen');
   app.classList.toggle('railOpen',show);$('#shade').hidden=!show;
 }else{
   app.classList.toggle('fold');state.options.fold=app.classList.contains('fold');prefs();
 }
 delayLayout();requestAnimationFrame(()=>{if(state.page!=='stats')adjustEditor()})
}
function showThreadList(){
 let all=state.threads;
 let groups=[['已固定',[]],['今天',[]],['昨天',[]],['过去 7 天',[]],['更早',[]]];
 for(let t of all){
  let i=state.pins.has(t.id)?0:t.updated>=new Date().setHours(0,0,0,0)/1000?1:t.updated>=shiftDate(-1).setHours(0,0,0,0)/1000?2:t.updated>=shiftDate(-6).setHours(0,0,0,0)/1000?3:4;
  groups[i][1].push(t)
 }
 function threadRow(t){
   let pin=state.pins.has(t.id);
   return `<div class="thread ${state.id===t.id&&state.page==='chat'?'active':''}" data-id="${esc(t.id)}"><button class="go" title="${esc(t.name)}">${ic(state.pending?.id===t.id?'LoaderCircle':'MessageSquare')}<span>${esc(t.name||'未命名对话')}</span></button><button class="pin icon ${pin?'on':''}" title="${pin?'取消固定':'固定对话'}" aria-label="${pin?'取消固定':'固定对话'}">${ic(pin?'PinOff':'Pin')}</button></div>`;
 }
 $('#threadList').innerHTML=groups.map(([label,rows])=>rows.length?`<div class="listTitle">${label}</div>`+rows.map(threadRow).join(''):'').join('')||
 `<div class="empty">${state.network?'还没有本地对话':'正在读取对话…'}</div>`;
 if(state.cursor)$('#threadList').insertAdjacentHTML('beforeend','<button class="row more">加载更多对话</button>');
}
function updateThreads(d,append=false){
 if(!Array.isArray(d.threads))return;
 let seen=new Set();
 let list=append?[...state.threads,...d.threads]:d.threads;
 state.threads=list.filter(t=>!seen.has(t.id)&&seen.add(t.id));state.cursor=d.next||null;showThreadList()
}
async function moreThreads(){
 if(state.paging||!state.cursor)return;
 state.paging=true;
 try{updateThreads(await request('list',{cursor:state.cursor}),true)}catch(e){showError(e)}finally{state.paging=false}
}
function find(){
 dialog('搜索对话','Search',`<label class="search">${ic('Search')}<input id="search" autofocus aria-label="搜索对话" placeholder="输入对话名称或模型"><button id="clear" class="icon" title="清空" hidden>${ic('X')}</button></label><div class="searchResults"></div>`,()=>{
  const input=$('#search'),results=$('.searchResults');
  let gen=0,timer=null;
  function render(list){
    results.innerHTML=list.slice(0,75).map(t=>`<button data-id="${esc(t.id)}" class="option">${ic('MessageSquare')}<span class="cut">${esc(t.name||'未命名对话')}</span><small>${when(t.updated)}</small></button>`).join('')||'<div class="empty">没有匹配的对话</div>';
  }
  input.oninput=()=>{
    const q=input.value.trim().toLowerCase(),cur=++gen;
    $('#clear').hidden=!q;clearTimeout(timer);
    let local=state.threads.filter(t=>(t.name+' '+t.model).toLowerCase().includes(q));
    render(local);
    if(q&&state.cursor)timer=setTimeout(async()=>{try{let z=await request('list',{search:q});if(gen===cur)render([...new Map([...local,...z.threads].map(t=>[t.id,t])).values()])}catch{}},210)
  };
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing) $('button',results)?.click();if(e.key==='ArrowDown')$('button',results)?.focus()};
  $('#clear').onclick=()=>{input.value='';input.oninput();input.focus()};
  results.onclick=e=>{let b=e.target.closest('[data-id]');if(b){modal.close();openThread(b.dataset.id)}};
  render(state.threads);input.focus();
 });
}
function connection(ok,msg){
 state.network=ok;$('#connection').classList.toggle('online',ok);
 $('#status').textContent=msg||(ok?'已连接':'离线 · 点此重连');
}
async function goNative(){
 if(state.handingOff)return;
 state.handingOff=true;
 try{
  if(!running())await request('handoff',{},10000).catch(()=>{});
  await request('original')
 }catch(e){showError(e)}finally{state.handingOff=false}
}
function windows(){
 $$('[data-window]').forEach(b=>b.onclick=()=>signal('window',{cmd:b.dataset.window}));
 if(state.native?.drag)root.classList.add('native-drag');
 else $$('.handle').forEach(el=>{
   el.onpointerdown=e=>{if(e.target.closest('button')||e.button!==0)return; if(e.detail===2)return;signal('window',{cmd:'drag'})};
   el.ondblclick=e=>{if(!e.target.closest('button'))signal('window',{cmd:'max'})}
 });
 $('#original').onclick=goNative;
 listen('maximized',d=>{$('#maxBtn').innerHTML=ic(d.yes?'Copy':'Square');$('#maxBtn').title=d.yes?'还原':'最大化'});
 listen('visibility',d=>Optics.pause(!d.active));
}
function navigation(){
 for(let pane of [$('#home'),$('#stats')])pane.addEventListener('scroll',()=>{hideTip();Optics.changed()},{passive:true});
 $('#focusMode').onclick=()=>focusMode();
 $('#collapse').onclick=()=>toggleRail(false);$('#expand').onclick=()=>toggleRail(true);
 $('#shade').onclick=()=>toggleRail(false);
 $$('[data-action]').forEach(b=>b.onclick=()=>({home,search:find,stats:statsPage})[b.dataset.action]());
 $('#threadList').onclick=e=>{
   if(e.target.closest('.more')){moreThreads();return}
   const item=e.target.closest('.thread');if(!item)return;const id=item.dataset.id;
   if(e.target.closest('.pin')){
     if(state.pins.has(id))state.pins.delete(id);else state.pins.add(id);
     prefs();showThreadList();
   }else openThread(id)
 };
 $('#settings').onclick=$('#openStyle').onclick=()=>settings('style');
 $('#connection').onclick=()=>state.network?settings('local'):connect();
 addEventListener('keydown',e=>{
   if(e.isComposing)return;
   if(!modal.open&&e.key==='F11'){e.preventDefault();focusMode();return}
   if(e.key==='Escape'&&!modal.open&&pop.hidden&&state.focus){e.preventDefault();focusMode(false);return}
   if(e.key==='Escape'&&app.classList.contains('railOpen'))toggleRail(false);
   if(modal.open||(!e.ctrlKey&&!e.metaKey))return;
   const a={n:home,k:find,b:()=>toggleRail(),',':()=>settings('style')}[e.key.toLowerCase()];
   if(a){e.preventDefault();a()}
 });
 addEventListener('resize',()=>{
  if(innerWidth>860){app.classList.remove('railOpen');$('#shade').hidden=true}
  if(state.page!=='stats')requestAnimationFrame(adjustEditor)
 });
}
listen('open',d=>{if(d.view==='dashboard')statsPage();else if(d.view==='thread'&&d.id)openThread(d.id);else home()});
