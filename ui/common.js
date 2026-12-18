'use strict';
const $=(s,root=document)=>root.querySelector(s);
const $$=(s,root=document)=>[...root.querySelectorAll(s)];
const on=(s,ev,f)=>$(s).addEventListener(ev,f);
const app=$('#app'),modal=$('#modal'),pop=$('#popover');
pop.removeAttribute('popover');
const root=document.documentElement,sys=window.chrome?.webview;
const esc=(s='')=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const ic=(n,cls='')=>`<svg viewBox="0 0 24 24" class="ic ${cls}" aria-hidden="true">${icons[n]||''}</svg>`;
function paintIcons(base=document){
 $$('[data-ic]',base).forEach(e=>{e.innerHTML=ic(e.dataset.ic);if(e.title)e.setAttribute('aria-label',e.title)});
}
function short(n,prec=1){
 if(n==null||!Number.isFinite(+n))return '—';
 for(const [u,m] of [['B',1e9],['M',1e6],['K',1e3]])if(n>=m)return parseFloat((n/m).toFixed(prec))+u;
 return (+n).toLocaleString('en-US');
}
const num=n=>n==null?'—':(+n).toLocaleString('en-US');
const pct=(a,b,places=1)=>b>0&&a!=null?(a/b*100).toFixed(places)+'%':'—';
const hhmm=s=>s?new Date(s*1000).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}):'';
const dateKey=t=>[t.getFullYear(),t.getMonth()+1,t.getDate()].map(v=>String(v).padStart(2,'0')).join('-');
const shiftDate=(i,d=new Date())=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+i,12);
const when=d=>{if(!d)return '';let a=new Date(d*1000);return dateKey(a)===dateKey(new Date())?hhmm(d):dateKey(a)===dateKey(shiftDate(-1))?'昨天':a.getMonth()+1+' 月 '+a.getDate()+' 日'};
const cut=(s,n=60)=>s&&s.length>n?s.slice(0,n-1)+'…':s||'';
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const running=()=>!!state.pending||state.sending;
const codeName=s=>(s||'默认模型').replace(/^gpt-/i,'GPT-').replace(/-(astra|luna|terra|sol)$/i,(_,w)=>' '+w[0].toUpperCase()+w.slice(1));
let state={
 page:'home',id:null,usage:{threads:[],daily:[],periods:{}},threads:[],models:[],pins:new Set(),cursor:null,active:null,
 options:{refraction:100,brightness:100,simple:false,still:false,enter:true,fold:false,homePeriod:'7',model:'',effort:'',font:16},
 native:{},folder:'',attachments:[],locked:'',network:false,pending:null,sending:false,viewKey:0,drafts:new Map(),effort:'',model:'',
 statsPage:'total',statsPeriod:'30',files:new Map(),width:0,height:0,statsMax:30
};
const requestTable=new Map();
let nextId=1;
const eventHandlers={};
function listen(event,fn){eventHandlers[event]=fn}
function message(msg){
 const p=msg&&requestTable.get(msg.rid);
 if(p){requestTable.delete(msg.rid);clearTimeout(p.timer);if(msg.error)p.reject(new Error(msg.error));else p.resolve(msg.data)}
 else if(msg?.event&&eventHandlers[msg.event])eventHandlers[msg.event](msg.data||{});
}
function request(action,payload={},timeout=36000){
 return new Promise((resolve,reject)=>{
  const rid=nextId++;
  if(!sys){reject(new Error('请在 Lumi 流光桌面应用中使用'));return}
  const timer=setTimeout(()=>{requestTable.delete(rid);reject(new Error('连接超时，请查看状态后重试'))},timeout);
  requestTable.set(rid,{resolve,reject,timer});
  sys.postMessage({rid,action,payload});
 });
}
function signal(action,payload={}){sys?.postMessage({action,payload})}
if(sys)sys.addEventListener('message',e=>message(e.data));
let toastTimer;
function toast(text,time=3400){
 let el=$('#hint');
 el.textContent=text;el.classList.add('on');clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>el.classList.remove('on'),time);
}
function showError(e){toast(e?.message||String(e),5100)}
let popAnchor,afterDialog;
function closeMenu(){pop.hidden=true;popAnchor?.setAttribute('aria-expanded','false');popAnchor=null}
function menu(b,opts,caption='',align='left'){
 if(!pop.hidden&&b===popAnchor){closeMenu();return}
 closeMenu();popAnchor=b;b.setAttribute('aria-expanded','true');
 pop.innerHTML=(caption?`<div class="menuLabel">${esc(caption)}</div>`:'')+opts.map((o,i)=>o.divider?'<div class="menuRule"></div>':
 `<button role="menuitem" data-index="${i}" class="option ${o.on?'chosen':''} ${o.red?'danger':''}" ${o.disabled?'disabled':''}>${o.icon?ic(o.icon):''}<span>${esc(o.label)}${o.note?`<small class="fine">${esc(o.note)}</small>`:''}</span>${o.on?ic('Check','tick'):''}</button>`).join('');
 pop.hidden=false;pop.setAttribute('role','menu');Lenses.refresh();
 let r=b.getBoundingClientRect(),w=pop.offsetWidth,h=pop.offsetHeight;
 let y=r.bottom+h+14<innerHeight&&r.top<h+14?r.bottom+8:r.top-h-9;
 if(r.top>=h+18)y=r.top-h-9;
 pop.style.top=clamp(y,10,innerHeight-h-10)+'px';
 pop.style.left=clamp(align==='left'?r.left:align==='center'?(r.right+r.left-w)*.5:r.right-w,10,innerWidth-w-10)+'px';
 pop.onclick=async e=>{const op=e.target.closest('[data-index]');if(!op)return;closeMenu();try{await opts[+op.dataset.index].run?.()}catch(err){showError(err)}};
 pop.onkeydown=e=>{
   let buttons=$$('button:enabled',pop);
   if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();let i=buttons.indexOf(document.activeElement);buttons[(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus()}
   if(e.key==='Escape'){e.stopPropagation();closeMenu();b.focus()}
 };
 if(b.matches(':focus-visible'))$('button:enabled',pop)?.focus();
}
function dialog(name,ico,html,setup,done){
 closeMenu();if(modal.open)modal.close();
 modal.innerHTML=`<div class="modalHead"><h2 id="dialogTitle">${ic(ico)}${esc(name)}</h2><button class="icon" aria-label="关闭" id="dismiss">${ic('X')}</button></div><div class="content">${html}</div>`;
 modal.setAttribute('aria-labelledby','dialogTitle');
 $('#dismiss').onclick=()=>modal.close();
 afterDialog=done;modal.showModal();modal.scrollTop=0;setup?.();Lenses.refresh();
}
modal.addEventListener('close',()=>{Lenses.refresh();if(!modal.open){let f=afterDialog;afterDialog=null;f?.();}})
modal.addEventListener('click',e=>{if(e.target!==modal)return;let b=modal.getBoundingClientRect();if(e.clientX<b.left||e.clientY<b.top||e.clientX>b.right||e.clientY>b.bottom)modal.close()});
document.addEventListener('pointerdown',e=>{if(!pop.hidden&&!pop.contains(e.target)&&!popAnchor?.contains(e.target))closeMenu()},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!pop.hidden)closeMenu()});
document.addEventListener('scroll',e=>{if(!pop.hidden&&e.target!==pop&&!pop.contains(e.target))closeMenu();hideTip()},true);
function tooltip(x,y,text){
 const t=$('#tooltip');t.textContent=text;t.hidden=false;
 t.style.left=clamp(x-t.offsetWidth*.5,8,innerWidth-t.offsetWidth-10)+'px';
 t.style.top=(y-t.offsetHeight<20?y+18:y-t.offsetHeight-12)+'px'
}
function hideTip(){$('#tooltip').hidden=true}
function tabs(el,options,value,change,title){
 el.innerHTML='<span class="lens"></span>'+options.map(([k,name])=>`<button data-key="${k}" role="tab">${esc(name)}</button>`).join('');
 el.setAttribute('role','tablist');el.setAttribute('aria-label',title);
 let lens=$('.lens',el),btns=$$('button',el),active=value,drag=null,moving=false,silent=false;
 function align(k,anim){
  let b=btns.find(x=>x.dataset.key===k)||btns[0];if(el.offsetWidth===0)return;
  btns.forEach(btn=>{btn.setAttribute('aria-selected',btn===b?'true':'false');btn.tabIndex=btn===b?0:-1});
  let x=b.offsetLeft,w=b.offsetWidth,prev=lens.getBoundingClientRect(),from=prev.x-el.getBoundingClientRect().x-1;
  lens.getAnimations().forEach(a=>a.cancel());lens.style.width=w+'px';lens.style.transform=`translateX(${x}px)`;
  if(anim&&!root.classList.contains('still')&&prev.width>0){
   let d=x-from;let a=lens.animate([{transform:`translateX(${from}px) scale(${prev.width/w},1.06)`},{transform:`translateX(${x+d*.045}px) scale(1.075,1.05)`,offset:.69},{transform:`translateX(${x}px) scale(1,1)`}],{duration:390,easing:'cubic-bezier(.24,.69,.21,1)'});
   lens.classList.add('moving');a.onfinish=()=>lens.classList.remove('moving')
  }else lens.classList.remove('moving');
 }
 function select(k,focus=false){
    align(k,true);if(focus)btns.find(b=>b.dataset.key===k)?.focus();
    if(k!==active){active=k;change(k)}
 }
 function near(x){return btns.reduce((a,b)=>Math.abs(x-b.offsetLeft-b.offsetWidth/2)<Math.abs(x-a.offsetLeft-a.offsetWidth/2)?b:a)}
 el.onclick=e=>{if(!silent&&e.target.closest('button'))select(e.target.closest('button').dataset.key)};
 el.onkeydown=e=>{
  let i=btns.findIndex(b=>b.dataset.key===active);
  if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();i=e.key==='Home'?0:e.key==='End'?btns.length-1:(i+(e.key==='ArrowRight'?1:-1)+btns.length)%btns.length;select(btns[i].dataset.key,true)}
 };
 el.onpointerdown=e=>{if(e.button!==0)return;drag=e.clientX;moving=false};
 el.onpointermove=e=>{
    if(drag===null||!e.buttons)return;
    if(!moving&&Math.abs(e.clientX-drag)<4)return;
    el.setPointerCapture(e.pointerId);moving=true;
    lens.classList.add('moving');lens.getAnimations().forEach(a=>a.cancel());
    let w=lens.offsetWidth,x=clamp(e.clientX-el.getBoundingClientRect().x,4+w/2,el.clientWidth-w/2-4);
    lens.style.transform=`translateX(${x-w/2}px) scale(1.13,1.12)`;
    btns.forEach(b=>b.style.transform=root.classList.contains('still')?'':`scale(${1+.08*Math.max(0,1-Math.abs(b.offsetLeft+b.offsetWidth*.5-x)/w)})`)
 };
 el.onpointerup=e=>{
   if(moving){silent=true;setTimeout(()=>silent=false,0);select(near(e.clientX-el.getBoundingClientRect().x).dataset.key)}
   drag=null;moving=false;btns.forEach(b=>b.style.transform='')
 };
 el.onpointercancel=()=>{drag=null;moving=false;btns.forEach(b=>b.style.transform='');align(active,false)};
 el.refreshLens=()=>align(active,false);
 el.setLens=k=>{active=k;align(k,false)};
 align(value,false);
}
function alignTabs(){$$('.tabs').forEach(el=>el.refreshLens?.())}
function delayLayout(){Lenses.refresh();requestAnimationFrame(()=>{alignTabs();Optics.changed()})}
window.addEventListener('resize',()=>{closeMenu();delayLayout();hideTip()});
async function copyText(text){try{await navigator.clipboard.writeText(text);toast('已复制',1500)}catch{await request('copy',{text}).then(()=>toast('已复制')).catch(showError)}}
