'use strict';
const form=$('#composer'),draft=$('#draft'),historyPane=$('#history'),timeline=$('#turns'),inputMirror=$('#mirror'),caret=$('#cursor');
const effortNames={none:'无',minimal:'最低',low:'低',medium:'中',high:'高',xhigh:'超高',max:'最大',ultra:'极高',persistent:'持续'};
let editKey='',ime=false,caretFrame=0,prevX=-999,prevY=-999,keystroke=0,layoutId=0;
const defaultHeight=()=>state.page==='chat'?47:innerHeight<=670?51:innerHeight<=790?58:71;
function saveDraft(){
 if(!editKey)return;
 state.drafts.set(editKey,{text:draft.value,attachments:state.attachments,folder:state.folder,model:state.model,effort:state.effort});
 signal('draftState',{changed:[...state.drafts.values()].some(d=>d.text||d.attachments.length)});
}
function restoreDraft(){
 editKey=state.id||'new';
 const d=state.drafts.get(editKey);
 draft.value=d?.text||'';state.attachments=d?.attachments||[];
 state.folder=d?.folder||state.active?.folder||'';
 state.model=d?.model??(state.active?.model||state.options.model||'');
 state.effort=d?.effort??(state.active?.effort||state.options.effort||'');
 ime=false;
 updatePicks();drawAttachments();sendState();adjustEditor();placeCaret();
}
const modelInfo=()=>state.models.find(m=>m.id===state.model)||state.models.find(m=>m.id===state.defaultModel)||state.models[0];
function updatePicks(){
 let m=modelInfo(),effort=state.effort;
 if(m&&effort&&!m.efforts.includes(effort)){state.effort='';effort=''}
 $('#model span').textContent=codeName(m?.name||state.model);
 $('#effort span').textContent=effortNames[effort||m?.defaultEffort]||'自动';
 $('#effort').title=effort?'推理强度':'推理强度 · 使用模型默认';
 const folder=state.folder?.replace(/^\\\\\?\\/,'')||'';
 $('#folder span').textContent=folder.split(/[\\/]/).filter(Boolean).pop()||'选择文件夹';
 $('#folder').title=folder||'选择工作区。不指定时在本机创建单独的任务目录';
 $('#folder').disabled=!!state.id;
 $('#folder i:last-child').hidden=!!state.id;
 $('#folder').style.opacity=state.id?'.78':'';
}
function selectModel(){
 const opts=state.models.map(m=>({label:codeName(m.name),on:m.id===modelInfo()?.id,icon:'Orbit',run:()=>{
   state.model=m.id;state.effort='';
   if(!state.id){state.options.model=m.id;state.options.effort='';prefs()}updatePicks()
 }}));
 if(!opts.length)opts.push({label:'重新读取可用模型',icon:'RefreshCw',run:async()=>{let r=await request('models');state.models=r.models;state.defaultModel=state.models.find(m=>m.default)?.id;updatePicks();if(state.models.length)selectModel();else toast('此账户尚未返回模型列表')}});
 menu($('#model'),opts,'选择模型','right')
}
function selectEffort(){
 const m=modelInfo();if(!m?.efforts?.length){toast('该模型使用默认的推理强度');return}
 let opts=['',...m.efforts].map(k=>({label:effortNames[k]||k||'模型默认',on:state.effort===k,run:()=>{
   state.effort=k;if(!state.id){state.options.effort=k;prefs()}updatePicks()
 }}));menu($('#effort'),opts,'推理强度','right')
}
function drawAttachments(){
 const c=$('#fileChips');c.hidden=!state.attachments.length;
 c.innerHTML=state.attachments.map((f,i)=>`<div class="chip">${ic(f.image?'Image':'FileText')}<span class="cut" title="${esc(f.name)}">${esc(f.name)}</span><button type="button" title="移除附件" data-remove="${i}">${ic('X')}</button></div>`).join('');
 c.onclick=e=>{let b=e.target.closest('[data-remove]');if(!b)return;state.attachments.splice(Number(b.dataset.remove),1);drawAttachments();sendState();draft.focus()};
 Optics.changed()
}
async function attach(paste=false){
 const key=editKey,room=12-state.attachments.length;
 if(room<1){toast('一次最多添加 12 个文件');return}
 try{
  const d=await request(paste?'pasteImage':'attach',{limit:room},300000);
  if(editKey!==key||!d.files)return;
  if(d.files.length>room)toast('仅保留前 '+room+' 个附件');
  state.attachments.push(...d.files.slice(0,room));drawAttachments();sendState();draft.focus()
 }catch(e){showError(e)}
}
function adjustEditor(){
 if(state.page==='stats'||!draft.clientWidth)return;
 let slot=form.parentElement,limit=slot.clientWidth;
 let width=state.width?clamp(state.width,Math.min(limit,Math.min(535,innerWidth*.71)),limit):limit;
 let widthCss=state.width?Math.round(width)+'px':'100%';
 if(form.style.width!==widthCss)form.style.width=widthCss;
 let base=state.height||defaultHeight(),max=innerHeight*(state.page==='chat'?.37:.55);
 let h=base;
 if(!state.height&&draft.value.length){
   inputMirror.style.width=draft.clientWidth+'px';
   inputMirror.textContent=draft.value+'\u200b';
   h=Math.max(base,inputMirror.scrollHeight+3);
 }
 const height=clamp(h,44,max)+'px';
 if(draft.style.getPropertyValue('--input-h')!==height){draft.style.setProperty('--input-h',height);Optics.changed()}
 placeCaret();
}
function placeCaret(){
 if(caretFrame)return;
 caretFrame=requestAnimationFrame(()=>{
  caretFrame=0;
  if(document.activeElement!==draft||ime||draft.selectionStart!==draft.selectionEnd||state.page==='stats'||root.classList.contains('still')){
    draft.classList.remove('smooth');caret.hidden=true;prevX=-999;return
  }
  inputMirror.style.width=draft.clientWidth+'px';
  const marker=document.createElement('span');marker.textContent='\u200b';
  const i=draft.selectionEnd,s=draft.value;
  inputMirror.replaceChildren(document.createTextNode(s.slice(0,i)),marker,document.createTextNode(s.slice(i)));
  const x=marker.offsetLeft-draft.scrollLeft,y=marker.offsetTop+Math.max(0,(marker.offsetHeight-21)*.5)-draft.scrollTop;
  if(!Number.isFinite(x)||x>draft.clientWidth||x<0||y>draft.clientHeight||y< -15){draft.classList.remove('smooth');caret.hidden=true;return}
  draft.classList.add('smooth');caret.hidden=false;
  caret.classList.toggle('ease',Math.abs(prevX-x)<130&&Math.abs(prevY-y)<29);
  caret.style.transform=`translate3d(${x}px,${y}px,0)`;
  if(x!==prevX||prevY!==y){
   prevX=x;prevY=y;caret.classList.remove('pulse');clearTimeout(keystroke);
   keystroke=setTimeout(()=>caret.classList.add('pulse'),135)
  }
 })
}
function setupGrip(el,vertical){
 let p=null;
 function reset(){
  if(vertical){state.height=state.options.height=0}else{state.width=state.options.width=0}
  prefs();adjustEditor();Optics.changed()
 }
 el.ondblclick=reset;
 el.onpointerdown=e=>{
  if(e.button!==0)return;
  p={x:e.clientX,y:e.clientY,h:draft.offsetHeight,w:form.offsetWidth};el.setPointerCapture(e.pointerId);form.classList.add('sizeHi');
 };
 el.onpointermove=e=>{
  if(!p)return;
  if(vertical)state.height=clamp(p.h+(p.y-e.clientY)*(state.page==='chat'?1:1.6),46,innerHeight*(state.page==='chat'?.37:.55));
  else state.width=clamp(p.w+(e.clientX-p.x)*2,Math.min(525,form.parentElement.clientWidth),form.parentElement.clientWidth);
  if(!layoutId)layoutId=requestAnimationFrame(()=>{layoutId=0;adjustEditor();Optics.changed()})
 };
 el.onpointerup=el.onpointercancel=()=>{
   if(!p)return;p=null;form.classList.remove('sizeHi');state.options.height=state.height;state.options.width=state.width;prefs();draft.focus({preventScroll:true})
 };
 el.onkeydown=e=>{
   if(e.key==='Enter'){reset();return}
   if(['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();let inc=e.key==='ArrowUp'||e.key==='ArrowRight'?20:-20;
    if(vertical)state.options.height=state.height=clamp(draft.offsetHeight+inc,46,innerHeight*.55);
    else state.options.width=state.width=clamp(form.offsetWidth+inc,Math.min(525,form.parentElement.clientWidth),form.parentElement.clientWidth);
    adjustEditor();prefs();Optics.changed()
   }
 };
}
function isMine(){return !!state.pending&&state.pending.id===state.id&&state.page==='chat'}
function sendState(){
 const b=$('#send'),stop=isMine();
 if(b.classList.contains('stop')!==stop){b.innerHTML=ic(stop?'Square':'ArrowUp');b.classList.toggle('stop',stop)}
 b.disabled=state.sending||(!stop&&(state.loadPending||running()||!draft.value.trim()&&!state.attachments.length));
 b.title=stop?'停止当前任务':running()?'请等待当前任务完成':state.options.enter?'发送  Enter':'发送  Ctrl + Enter';
 b.setAttribute('aria-label',b.title);
 const dirty=!!(draft.value||state.attachments.length)||[...state.drafts.entries()].some(([k,v])=>k!==editKey&&(v.text||v.attachments.length));
 if(state.dirty!==dirty){state.dirty=dirty;signal('draftState',{changed:dirty})}
}
function setupEditor(){
 $('#model').onclick=selectModel;$('#effort').onclick=selectEffort;
 $('#folder').onclick=()=>{
  let b=$('#folder');
  const choose=async()=>{const d=await request('chooseFolder',{},300000);if(d.path){state.folder=d.path;updatePicks()}};
  menu(b,[{label:'选择本地文件夹…',icon:'FolderOpen',run:choose},{label:'单独的任务目录',note:'发送时自动创建',icon:'Folder',on:!state.folder,run:()=>{state.folder='';updatePicks()}}],'工作区')
 };
 $('#attach').onclick=()=>attach();
 draft.addEventListener('paste',e=>{if([...(e.clipboardData?.items||[])].some(x=>x.type.startsWith('image/'))){e.preventDefault();attach(true)}});
 draft.addEventListener('compositionstart',()=>{
    ime=true;draft.classList.remove('smooth');caret.hidden=true;prevX=-999;placeCaret()
 });
 draft.addEventListener('compositionend',()=>{ime=false;placeCaret()});
 draft.addEventListener('blur',()=>{ime=false;prevX=-999});
 matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',placeCaret);
 draft.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!ime&&!e.shiftKey&&!e.altKey&&(state.options.enter||e.ctrlKey||e.metaKey)){
      e.preventDefault();if(!running()&&!$('#send').disabled&&!e.repeat)submitMessage()
    }
 };
 draft.oninput=()=>{adjustEditor();sendState()};
 for(const ev of ['focus','blur','scroll','select','click','keyup'])draft.addEventListener(ev,placeCaret);
 document.addEventListener('selectionchange',()=>{if(document.activeElement===draft)placeCaret()});
 form.onsubmit=e=>{e.preventDefault();if(isMine())stopTurn();else submitMessage()};
 form.onpointermove=e=>{if(!root.classList.contains('still')&&e.pointerType==='mouse'){const b=form.getBoundingClientRect();form.style.setProperty('--light',((e.clientX-b.x)*100/b.width).toFixed(0)+'%')}};
 form.onclick=e=>{if(e.target===form)draft.focus()};
 setupGrip($('#sizeGrip'),true);setupGrip($('#sideGrip'),false);
 historyPane.addEventListener('scroll',()=>$('#toEnd').hidden=atEnd(),{passive:true});
 $('#toEnd').onclick=()=>bottom(true)
}
function threadInfo(){
 const el=$('#threadInfo'),j=state.usage.threads.find(x=>x.id===state.id)||{},live=state.liveStats?.[state.id]||{};
 const ctx=live.context??j.context,win=live.window??j.window;
 let cached=live.cached??j.cached,input=live.input??j.input;
 let rate=j.tps==null?'—':'≈ '+Number(j.tps).toFixed(1)+' tok/s';
 el.innerHTML=`<span title="缓存输入 ${num(cached)} / 输入 ${num(input)}">${ic('Layers')} 缓存 ${pct(cached,input)}</span><span title="最近上下文 ${num(ctx)} / ${num(win)}" class="${win&&ctx/win>.85?'warn':''}">${ic('Gauge')} 上下文 ${pct(ctx,win,0)}</span><span title="最近一轮输出均速，包含工具和等待时间">${ic('Zap')} ${rate}</span>${j.id?'<button id="threadDetail">详情</button>':''}`;
 if($('#threadDetail'))$('#threadDetail').onclick=()=>showThreadStats(state.id)
}

let mdPromise=null,turnPage=null,paging=false;
function loadMarkdownKit(){
 if(!mdPromise)mdPromise=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src='vendor/markdown.js';script.onload=()=>{
     const kit=window.markdownKit;
     kit.marked.use({renderer:{
       html(t){return esc(t.raw??t.text??t)},
       image(t){return esc(t.text?'〔图片 · '+t.text+'〕':'〔图片〕')}
     }});
     resolve(kit)
   };script.onerror=reject;document.head.append(script)
 });return mdPromise
}
// Protect TeX from Markdown's own backslash escape and emphasis rules.
// Restore it as text after sanitization, never by interpolating into HTML.
function protectMath(raw){
 const snippets=[],token='LumiMath'+crypto.randomUUID().replaceAll('-','')+'N';
 if(raw.length>44000||!/[\\$]/.test(raw))return {text:raw,restore(){}};
 const text=raw.replace(/(`{3,}|~{3,})[\s\S]*?\1|(`+)[^\n]*?\2|\\\$|\$\$[\s\S]{1,12000}?\$\$|\\\[[\s\S]{1,12000}?\\\]|\\\([^\n]{1,5000}?\\\)|(?<!\$)\$(?![\s$])(?:\\[^\n]|[^$\n\\]){1,5000}?(?<!\s)\$(?!\$)/g,(v,fence,code)=>{
    if(fence||code)return v;
    return token+(snippets.push(v)-1)+'X'
 });
 function restore(fragment){
    if(!snippets.length)return;
    const pattern=new RegExp(token+'(\\d+)X','g');
    const walk=document.createTreeWalker(fragment,NodeFilter.SHOW_TEXT);
    let node;
    while(node=walk.nextNode()){
       if(node.data.includes(token))node.data=node.data.replace(pattern,(_,i)=>snippets[Number(i)]||'')
    }
 }
 return {text,restore}
}
function rich(el,text){
 if(!window.markdownKit||text.length>180000){el.textContent=text;el.classList.add('live');return}
 const {marked,DOMPurify,hljs,renderMath}=window.markdownKit;
 el.classList.remove('live');
 try{
   const math=protectMath(text);
   let html=marked.parse(math.text,{gfm:true,breaks:true,async:false});
   const safe=DOMPurify.sanitize(html,{ALLOWED_TAGS:['a','b','code','em','pre','blockquote','br','del','strong','p','h1','h2','h3','h4','h5','h6','li','ul','ol','table','thead','tbody','tr','th','td','hr','kbd','s','sub','sup','span'],ALLOWED_ATTR:['href','title','class','start'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,RETURN_DOM_FRAGMENT:true});
   math.restore(safe);
   for(let node of safe.querySelectorAll('[class]'))if(node.tagName!=='CODE'||!/^language-[\w+#-]+$/.test(node.className))node.removeAttribute('class');
   for(let link of safe.querySelectorAll('a')){
    let url=link.getAttribute('href')||'';link.removeAttribute('href');
    if(/^https?:\/\/[^\s<>]+$/i.test(url)){
     link.href=url;link.title=url;link.onclick=e=>{e.preventDefault();e.stopPropagation();request('link',{url}).catch(showError)}
    }else {link.title=url;link.style.textDecoration='none'}
   }
   for(let block of safe.querySelectorAll('pre')){
    const code=block.querySelector('code');
    if(!code)continue;
    const source=code.textContent,lang=code.className.replace(/^language-/,'')||'text';
    if(hljs.getLanguage(lang)&&source.length<36000)code.innerHTML=hljs.highlight(source,{language:lang,ignoreIllegals:true}).value;
    const box=document.createElement('div');box.className='codeBox';
    const bar=document.createElement('div');bar.className='codeHead';bar.textContent=lang;
    const button=document.createElement('button');button.innerHTML=ic('Copy')+'复制';button.onclick=()=>copyText(source);bar.append(button);
    block.before(box);box.append(bar,block);
   }
   el.replaceChildren(safe);
   if(/[$\\]/.test(text)&&text.length<44000){
     renderMath(el,{trust:false,throwOnError:false,maxExpand:500,maxSize:18,
      delimiters:[{left:'$$',right:'$$',display:true},{left:'\\[',right:'\\]',display:true},{left:'\\(',right:'\\)',display:false},{left:'$',right:'$',display:false}]})
   }
 }catch{el.classList.add('live');el.textContent=text}
}
// Parse the newest messages first. Delay offscreen markdown, syntax trees and
// formulas until the reader approaches. Keep the plain text searchable.
const lazyText=new WeakMap();
const lazyWatch=new IntersectionObserver(entries=>{
 const todo=entries.filter(e=>e.isIntersecting).map(e=>e.target);
 if(!todo.length)return;
 function hydrate(){
   if(!todo.length||state.page!=='chat')return;
   const t=performance.now(),stick=atEnd();
   do{
     let item=todo.pop(),text=lazyText.get(item);
     if(item.isConnected&&text!==undefined){
       lazyWatch.unobserve(item);lazyText.delete(item);
       rich($('.message',item),text);copyMessage(item,text);
       item.classList.remove('deferred');
     }
   }while(todo.length&&performance.now()-t<6);
   if(stick)bottom();
   if(todo.length)requestAnimationFrame(hydrate);
 }
 requestAnimationFrame(hydrate);
},{root:historyPane,rootMargin:'720px 0px'});
function clearTimeline(){
 lazyWatch.disconnect();timeline.replaceChildren();turnPage=null;
}
function row(m,defer=false){
 const item=document.createElement('article');item.className='bubble '+(m.role==='assistant'?'assistant':m.role==='user'?'user':'note');
 item.setAttribute('aria-label',m.role==='user'?'你':m.role==='assistant'?'Codex':'提示');
 if(m.item)item.dataset.item=m.item;
 let body=document.createElement('div');body.className='message';item.append(body);
 if(m.role==='assistant'){
   if(m.live){body.classList.add('live');body.textContent=m.text||''}
   else if(defer){
     let lines=1;for(let i=0;i<m.text.length;i++)if(m.text.charCodeAt(i)===10)lines++;
     const height=Math.min(22000,Math.max(lines,Math.ceil(m.text.length/44))*29+34);
     body.textContent=m.text;body.className='message live';
     lazyText.set(item,m.text);item.classList.add('deferred');
     item.style.setProperty('--estimate',height+'px');
     lazyWatch.observe(item)
   }else{rich(body,m.text);copyMessage(item,m.text)}
 }else body.textContent=m.text||'';
 return item
}
function copyMessage(el,text){
 if(!text)return;
 let action=document.createElement('button');action.className='copyMsg';action.innerHTML=ic('Copy')+'复制回复';action.onclick=()=>copyText(text);el.append(action)
}
function atEnd(){return historyPane.scrollHeight-historyPane.clientHeight-historyPane.scrollTop<85}
function bottom(smooth=false){historyPane.scrollTo({top:historyPane.scrollHeight,behavior:smooth&&!root.classList.contains('still')?'smooth':'instant'});$('#toEnd').hidden=true}
function insertPage(d,prepend=false){
 let prev=historyPane.scrollHeight;
 $('.oldTurns',timeline)?.remove();
 let frag=new DocumentFragment();
 turnPage=d.cursor;
 if(turnPage){
  const b=document.createElement('button');b.className='pill oldTurns';b.innerHTML=ic('Clock')+'加载更早的消息';
  b.onclick=earlier;frag.append(b)
 }
 if(!prepend)lazyWatch.disconnect();
 const messages=d.messages||[];
 for(let i=0;i<messages.length;i++){
   const m=messages[i];
   if(isMine()&&m.role==='assistant'&&m.turn&&m.turn===state.pending.turn)continue;
   frag.append(row(m,prepend||i<messages.length-4))
 }
 if(prepend){timeline.prepend(frag);historyPane.scrollTop=historyPane.scrollHeight-prev;return}
 timeline.replaceChildren(frag);
 if(!timeline.childElementCount)timeline.append(row({role:'note',text:'这条对话还没有可显示的消息。'}));
 if(d.external&&!isMine()){
    const hint=document.createElement('div');hint.className='notify';hint.innerHTML=ic('AppWindow')+'<span>此对话可能正在其他窗口处理</span><button>切回原生窗口</button>';
    $('button',hint).onclick=goNative;
    const refresh=document.createElement('button');refresh.innerHTML=ic('RefreshCw')+'刷新';
    refresh.onclick=()=>openThread(state.id);hint.append(refresh);timeline.append(hint)
 }
 if(isMine())pendingBubble();
 bottom();let initialKey=state.viewKey;requestAnimationFrame(()=>{if(initialKey===state.viewKey){bottom();delayLayout()}})
}
async function earlier(){
 if(!turnPage||paging)return;
 paging=true;let key=state.viewKey;
 try{let d=await request('history',{id:state.id,cursor:turnPage},50000);if(key===state.viewKey)insertPage(d,true)}catch(e){showError(e)}finally{paging=false}
}
async function openThread(id){
 if(!id)return;
 if(state.page==='chat'&&state.id===id&&isMine()){app.classList.remove('railOpen');$('#shade').hidden=true;return}
 if(state.page!=='stats')saveDraft();
 const key=++state.viewKey;
 const t=state.threads.find(t=>t.id===id)||state.usage.threads.find(t=>t.id===id)||{id,name:'对话'};
 state.id=id;state.active=t;state.loadPending=true;
 switchPage('chat');clearTimeline();timeline.innerHTML='<div class="empty">读取本地对话…</div>';
 try{
   const [d]=await Promise.all([request('history',{id},50000),loadMarkdownKit().catch(()=>null)]);
   if(state.viewKey!==key)return;
   state.active=d.thread||t;
   if(!state.drafts.has(editKey)){state.folder=state.active.folder||'';state.model=state.active.model||state.model;state.effort=state.active.effort||state.effort;updatePicks()}
   $('#pageTitle').textContent=state.active.name;insertPage(d)
 }catch(e){
   if(state.viewKey!==key)return;
   timeline.replaceChildren(row({role:'note',text:e.message||'打开失败'}));
   const b=document.createElement('button');b.className='pill oldTurns';b.textContent='重新读取';b.onclick=()=>openThread(id);timeline.append(b);
 }finally{if(key===state.viewKey){state.loadPending=false;sendState()}}
}
let early=[],drawLive=0;
function pendingBubble(){
 if(!isMine())return;
 let item=$('#liveMessage');
 if(!item){item=row({role:'assistant',live:true});item.id='liveMessage';
   const status=document.createElement('div');status.className='streamStatus';status.id='progress';item.append(status);timeline.append(item)}
 const p=state.pending,m=$('.message',item);
 $('#progress').textContent=p.tip||'思考中';
 if(m.textContent!==p.text)m.textContent=p.text;
}
function pendingUpdate(){
 if(drawLive||!isMine()||state.loadPending)return;
 drawLive=requestAnimationFrame(()=>{drawLive=0;let move=atEnd();pendingBubble();if(move)bottom()});
}
function permitNotice(msg){
 const el=document.createElement('div');el.className='notify';el.append(document.createTextNode(msg));
 const b=document.createElement('button');b.textContent='原生窗口';b.onclick=goNative;el.append(b);timeline.append(el);
}
async function submitMessage(){
 if(state.handingOff||running()||state.loadPending||(!draft.value.trim()&&!state.attachments.length)||state.page==='stats')return;
 if(!state.network){toast('尚未连接到 Codex，正在重连');connect();return}
 state.sending=true;sendState();signal('busy',{value:true});
 const m=modelInfo(),key=editKey,idx=state.viewKey,nonce=crypto.randomUUID(),text=draft.value,files=[...state.attachments],oldId=state.id;
 state.sendingNonce=nonce;early=[];
 const entered={id:oldId,text,files:files.map(f=>f.token),folder:state.folder||'',nonce,model:m?.id||'',effort:state.effort||'',readOnly:!!state.options.readOnly};
 const toDisplay=text+(files.length?'\n'+files.map(f=>'〔'+f.name+'〕').join(' '):'');
 draft.readOnly=true;
 try{
  const out=await request('start',entered,85000);
  let t=out.thread||state.threads.find(t=>t.id===out.id)||{id:out.id,name:cut(text,44)||'图片对话'};
  t.updated=Math.floor(Date.now()/1000);
  state.pending={id:out.id,nonce,turn:out.turn,text:'',tip:'思考中',started:performance.now()};
  state.drafts.delete(key);
  state.threads=[t,...state.threads.filter(t0=>t0.id!==t.id)];
  if(idx===state.viewKey&&editKey===key){
    draft.value='';state.attachments=[];state.id=out.id;state.active=t;editKey='';
    switchPage('chat');if(!oldId)clearTimeline();
    timeline.append(row({role:'user',text:toDisplay}));pendingBubble();showThreadList();bottom();
    draft.focus({preventScroll:true});
  }else{
    if(editKey===key&&draft.value===text){draft.value='';state.attachments=[];drawAttachments()}
    toast('任务已开始，可在侧栏查看');showThreadList()
  }
  loadMarkdownKit().catch(()=>null);
  state.sending=false;state.sendingNonce='';
  for(const [kind,data] of early)stream(kind,data);early=[];
  if(out.done&&state.pending)stream('done',{id:out.id,turn:out.turn,status:'completed'});
 }catch(e){
  early=[];state.sendingNonce='';showError(e);
  if(state.page==='chat'&&state.id===oldId&&/占用|原生窗口/.test(e.message)){permitNotice('草稿已保留');bottom()}
 }finally{
   state.sending=false;draft.readOnly=false;sendState();signal('busy',{value:running()})
 }
}
function stream(kind,d){
 if(state.sendingNonce&&d.nonce===state.sendingNonce){early.push([kind,d]);return}
 let p=state.pending;
 if(!p||p.id!==d.id||p.turn!==d.turn&&d.turn||d.nonce&&p.nonce!==d.nonce)return;
 if(kind==='delta'||kind==='completeMessage'){
   if(p.item!==d.item){p.item=d.item;p.text=''}
   if(kind==='delta')p.text+=d.text||'';else p.text=d.text||p.text;
   p.tip=d.phase==='commentary'?'正在处理':'正在回复';pendingUpdate()
 }else if(kind==='progress'){
   p.tip=({commandExecution:'正在运行命令',fileChange:'正在更新文件',webSearch:'正在检索资料',reasoning:'思考中',mcpToolCall:'正在使用工具'})[d.kind]||'正在处理';pendingUpdate()
 }else if(kind==='done'){
   const mine=isMine(),wasNear=atEnd();
   if(mine){
     let item=$('#liveMessage');
     if(!item){pendingBubble();item=$('#liveMessage')}
     if(item){
       if(p.text){rich($('.message',item),p.text);copyMessage(item,p.text);$('#progress')?.remove();item.removeAttribute('id')}
       else item.remove()
     }
     if(d.status==='failed'||d.error)timeline.append(row({role:'note',text:d.error||'未能完成该轮请求'}));
     else if(d.status==='interrupted')timeline.append(row({role:'note',text:'本轮已停止'}));
     else if(!p.text)timeline.append(row({role:'note',text:'本轮已结束'}));
     if(wasNear)bottom()
   }else toast(d.status==='completed'?'Codex 已完成回复':d.error||'任务已结束');
   state.pending=null;signal('busy',{value:false});sendState();showThreadList();
   request('release').catch(()=>{});
   setTimeout(()=>request('list').then(d=>{if(!running())updateThreads(d)}).catch(()=>{}),1050);
 }
}
for(let kind of ['delta','completeMessage','progress','done'])listen(kind,d=>stream(kind,d));
async function stopTurn(){
 if(!isMine())return;
 let p=state.pending;p.tip='正在停止';pendingUpdate();
 try{await request('stop',{id:p.id,turn:p.turn})}catch(e){showError(e)}
}
listen('tokens',d=>{
 let u=d.usage;if(!u?.total)return;
 state.liveStats??={};
 state.liveStats[d.id]={input:u.total.inputTokens,cached:u.total.cachedInputTokens,context:u.last?.totalTokens,window:u.modelContextWindow};
 if(d.id===state.id)threadInfo()
});
listen('notice',d=>toast(d.text,5800));
