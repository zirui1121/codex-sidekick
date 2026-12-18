'use strict';
const periods=[['7','7 天'],['30','30 天'],['all','全部']];
function chartSeries(period){
 const all=state.usage.daily||[],byDate=new Map(all.map(x=>[x.date,x.total]));
 let n=period==='all'?Math.max(7,Math.round((shiftDate(0)-new Date((all.at(0)?.date||dateKey(new Date()))+'T12:00:00'))/86400000)+1):Number(period);
 const step=Math.max(1,Math.ceil(n/64)),pts=[];
 for(let offset=1-n;offset<=0;offset+=step){
   let d=shiftDate(offset),e=shiftDate(Math.min(offset+step-1,0)),v=0;
   for(let t=offset;t<=Math.min(0,offset+step-1);t++)v+=byDate.get(dateKey(shiftDate(t)))||0;
   pts.push({v,date:dateKey(d),label:(d.getMonth()+1)+'/'+d.getDate(),end:dateKey(e)});
 }
 return pts;
}
let chartCounter=0;
function drawChart(el,period){
 const data=chartSeries(period),id=++chartCounter,pts=data.map(e=>e.v),peak=Math.max(1,...pts);
 let ww=1000,h=100;
 let xy=data.map(({v},i)=>[5+(ww-10)*i/(data.length-1),h-4-80*v/peak]);
 // Shape-preserving interpolation. Flat tangents at extrema prevent false peaks.
 let dy=xy.slice(1).map(([x,y],i)=>y-xy[i][1]);
 let slope=xy.map((_,i)=>i===0?dy[0]:i===xy.length-1?dy.at(-1):dy[i-1]*dy[i]<=0?0:2*dy[i-1]*dy[i]/(dy[i-1]+dy[i]));
 let curve=xy.map(([x,y],i)=>{if(!i)return `M${x},${y}`;let [px,py]=xy[i-1],d=(x-px)/3;return `C${px+d},${py+slope[i-1]/3} ${x-d},${y-slope[i]/3} ${x},${y}`}).join(' ');
 let ticks=data.length===7?7:6;
 let labels=Array.from({length:ticks},(_,i)=>data[Math.round(i*(data.length-1)/(ticks-1))].label);
 labels[ticks-1]='今天';
 let grid=[16,56,96].map(v=>`<path d="M0,${v} H1000" fill="none" stroke="#abdcff25" stroke-width="1" stroke-dasharray="3 5" vector-effect="non-scaling-stroke"/>`).join('');
 el.innerHTML=`<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
 <defs><linearGradient id="area${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#57caff" stop-opacity=".34"/><stop offset="1" stop-color="#397fff" stop-opacity="0"/></linearGradient><linearGradient id="line${id}" x1="0" x2="1"><stop stop-color="#739eff"/><stop offset=".54" stop-color="#8ddaff"/><stop offset="1" stop-color="#83e4ff"/></linearGradient></defs>
 ${grid}
 <path d="${curve} L995,101 L5,101 Z" fill="url(#area${id})"/>
 <path d="${curve}" fill="none" stroke="#2c92ff29" stroke-width="7" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
 <path d="${curve}" fill="none" stroke="url(#line${id})" stroke-width="2.25" vector-effect="non-scaling-stroke" stroke-linecap="round"/></svg>
 <div class="axis">${labels.map(l=>`<span>${l}</span>`).join('')}</div>
 ${xy.map(([x,y],i)=>data.length===7||i===xy.length-1?`<b class="point ${i===xy.length-1?'latest':''}" style="left:${x/10}%;top:calc((100% - 22px) * ${y/100})"></b>`:'').join('')}<b class="vline"></b><span class="probe"></span>`;
 el.tabIndex=0;el.setAttribute('role','img');el.setAttribute('aria-label','Token 用量曲线，左右键查看逐日用量');
 let index=data.length-1;
 const move=i=>{
  index=clamp(i,0,data.length-1);let e=data[index],[x,y]=xy[index];
  $('.vline',el).style.left=$('.probe',el).style.left=x/10+'%';
  $('.probe',el).style.top='calc((100% - 22px) * '+(y/100)+')';
  let b=el.getBoundingClientRect();
  tooltip(b.x+x*b.width/ww,b.y+y*(b.height-22)/100,e.date+(e.end===e.date?'':' 至 '+e.end)+'\n'+num(e.v)+' Token');
 };
 el.onpointermove=e=>move(Math.round(((e.clientX-el.getBoundingClientRect().left)/el.clientWidth)*(data.length-1)));
 el.onpointerleave=el.onblur=hideTip;el.onfocus=()=>move(index);
 el.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(index+(e.key==='ArrowRight'?1:-1))}};
}
function metrics(m={},detail=false,animate=false){
 let items=[
  ['Token 总量',short(m.total),'主对话 '+pct((m.total||0)-(m.subTokens||0)-(m.reviewTokens||0),m.total,0)],
  ['缓存命中率',pct(m.cached,m.input),'缓存 '+short(m.cached)+' Token'],
  ['会话数',num(m.sessions),num(m.messages)+' 条消息'],
  ['活跃天数',num(m.activeDays)+(m.activeDays!=null?' 天':''),'日均 '+short(m.activeDays?m.total/m.activeDays:0)]
 ];
 return items.map(([name,n,d])=>`<div class="metric"><label>${name}</label><strong class="${animate?'swap':''}">${esc(n).replace(/( 天|%)$/,'<em>$1</em>')}</strong>${detail?`<small>${esc(d)}</small>`:''}</div>`).join('')
}
function quick(animate=false){
 let k=state.options.homePeriod;
 $('#quickData').innerHTML=metrics(state.usage.periods?.[k],false,animate);drawChart($('#quickChart'),k);
}
function heat(el){
 const by=new Map(state.usage.daily.map(d=>[d.date,d.total]));
 const values=[...by.values()].filter(x=>x>0).sort((a,b)=>a-b);
 const levels=['#aecaff19','#264d80','#3469aa','#529be8','#99dfff'];
 let start=-25*7-(new Date().getDay()+6)%7,blocks='';
 for(let i=0;i<182;i++){
   let key=dateKey(shiftDate(start+i)),n=by.get(key)||0;
   let l=n?1+[.25,.5,.75].filter(q=>n>=(values[Math.floor(q*values.length)]||Infinity)).length:0;
   blocks+=start+i>0?'<span style="opacity:0"></span>':`<span style="background:${levels[l]}" data-v="${key} · ${num(n)} Token"></span>`
 }
 el.innerHTML=`<h2>${ic('CalendarDays')}近 26 周活跃度</h2><div class="heat" style="grid-auto-flow:column;grid-template-rows:repeat(7,1fr)">${blocks}</div><div class="heatLegend">${dateKey(shiftDate(start))} – ${dateKey(new Date())}<div>少 ${levels.map(c=>`<i style="background:${c}"></i>`).join('')} 多</div></div>`;
 el.onpointermove=e=>{let v=e.target.dataset.v;if(v)tooltip(e.clientX,e.clientY,v);else hideTip()};
 el.onpointerleave=hideTip;
}
function queryStats(){
 const wrap=$('#queryList'),s=$('#queryText').value.toLowerCase().trim(),agents=$('#agents').getAttribute('aria-checked')==='true';
 const found=state.usage.threads.filter(t=>(agents||!t.sub)&&(!s||[t.name,t.id,t.model].join(' ').toLowerCase().includes(s)));
 wrap.innerHTML=`<div class="listRow"><b>对话</b><span>Token 总量</span><span>缓存</span><span>上下文</span><span>≈ tok/s</span></div>`+found.slice(0,state.statsMax).map(t=>{
   const name=t.name||(t.role==='review'?'审核':t.sub?'子代理':'对话')+' · '+t.id.slice(-8);
   return `<button class="listRow" data-id="${esc(t.id)}" title="${esc(name)} · 上下文 ${num(t.context)} / ${num(t.window)}，点击查看详情"><b>${esc(name)}<small>${esc(codeName(t.model))} · ${when(t.updated)}</small></b><span>${short(t.total)}</span><span>${pct(t.cached,t.input)}</span><span>${pct(t.context,t.window,0)}</span><span>${t.tps==null?'—':t.tps.toFixed(1)}</span></button>`
 }).join('')+(found.length>state.statsMax?'<button class="pill" id="moreStats">显示更多</button>':!found.length?'<div class="empty">没有匹配的本地记录</div>':'');
 wrap.onclick=e=>{let t=e.target.closest('[data-id]');if(t)showThreadStats(t.dataset.id);if(e.target.id==='moreStats'){state.statsMax+=30;queryStats()}};
}
function showThreadStats(id){
 const t=state.usage.threads.find(t=>t.id===id);if(!t)return;
 const numbers=[['模型',codeName(t.model)],['累计 Token',num(t.total)],['缓存输入 / 输入',num(t.cached)+' / '+num(t.input)],['最近上下文 / 窗口',num(t.context)+' / '+num(t.window)],['最近一轮均速',t.tps==null?'—':'≈ '+t.tps.toFixed(2)+' tok/s']];
 dialog('对话用量','Activity',`<div class="fine" style="margin:0 0 14px">${esc(t.name||t.id)}</div><div class="fields">${numbers.map(([k,v])=>`<div class="setting"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div><div class="endActions"><button class="pill" id="lock">${ic('Pin')}锁定到原生指标条</button>${!t.sub?'<button class="primary" id="jump">打开对话</button>':''}</div>`,()=>{
    $('#lock').onclick=()=>{signal('lock',{id});modal.close();toast('已锁定。可在托盘菜单恢复自动跟随')};
    if($('#jump'))$('#jump').onclick=()=>{modal.close();openThread(id)};
 })
}
function fullStats(animate=false,quiet=false){
 Optics.changed();
 let page=state.statsPage,k=state.statsPeriod,ds=$('#details'),m=state.usage.periods?.[k]||{};
 $('#statsPeriod').hidden=page==='threads';hideTip();
 $('#notes').textContent=`${state.usage.complete?'更新于 '+hhmm(state.usage.updated):'正在建立索引'} · 仅本机可用日志，含子代理和审核请求。均速包含工具及等待时间。${(state.usage.issues||state.usage.recordErrors)?'部分记录读取失败。':''}`;
 if(page==='threads'&&quiet&&$('#queryText')){queryStats();return}
 if(page==='total'){
   ds.innerHTML=`<section class="sheet" data-glass="panel"><h2>${ic('ChartSpline')}Token 用量<small>${num(m.total)} Token</small></h2><div class="metrics">${metrics(m,true,animate)}</div><div class="chart"></div></section><section class="sheet" data-glass="panel" id="heatmap"></section>`;
   drawChart($('.chart',ds),k);heat($('#heatmap'));
 }else if(page==='models'){
   ds.innerHTML=`<section class="sheet" data-glass="panel"><h2>${ic('Orbit')}模型分布<small>${num(m.requests)} 次请求</small></h2><div class="barRow legend"><span>模型</span><span>占比</span><strong>Token</strong><em>命中率</em></div>${(m.models||[]).map(it=>`<div class="barRow" title="${esc(it.model)} · ${num(it.total)} Token · ${pct(it.total,m.total)}"><b>${esc(codeName(it.model))}</b><div class="barTrack"><span style="width:${100*it.total/Math.max(1,m.total)}%"></span></div><strong>${short(it.total)}</strong><em>${pct(it.cached,it.input)}</em></div>`).join('')||'<div class="empty">这个区间暂无用量</div>'}</section>`;
 }else{
   ds.innerHTML=`<section class="sheet" data-glass="panel"><div id="queries"><label class="search">${ic('Search')}<input id="queryText" aria-label="搜索对话和模型" placeholder="搜索对话和模型"></label><span>含子代理</span><button role="switch" aria-label="包含子代理和审核" id="agents" class="switch" aria-checked="false"></button></div><div id="queryList"></div></section>`;
   $('#queryText').oninput=()=>{state.statsMax=30;queryStats()};
   $('#agents').onclick=()=>{$('#agents').setAttribute('aria-checked',$('#agents').getAttribute('aria-checked')!=='true');queryStats()};
   queryStats();
 }
 delayLayout();
}
function setupData(){
 tabs($('#quickPeriod'),periods,state.options.homePeriod,k=>{state.options.homePeriod=k;quick(true);prefs()},'首页用量周期');
 tabs($('#statsPeriod'),periods,state.statsPeriod,k=>{state.statsPeriod=k;fullStats(true)},'统计周期');
 tabs($('#statsPage'),[['total','概览'],['models','模型'],['threads','对话']],state.statsPage,k=>{state.statsPage=k;fullStats()},'分析视图');
 quick();
}
function usage(d){
 if(!d?.periods)return;
 state.usage=d;
 if(state.page==='home')quick();
 if(state.page==='chat')threadInfo();
 if(state.page==='stats')fullStats(false,true);
}
listen('usage',usage);
