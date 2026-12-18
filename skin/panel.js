// All numbers come from sanitized local telemetry. Native billing/limits UI remains untouched.
function makePanel(placement,base,api,panelCss){
 const home=placement==='home'
 const host=document.createElement(home?'lumi-home':'lumi-meter')
 host.setAttribute('aria-label',home?'本机 Codex 用量':'当前对话的本机用量')
 const shadow=host.attachShadow({mode:'open'})
 const theme=new CSSStyleSheet();theme.replaceSync(panelCss);shadow.adoptedStyleSheets=[theme]
 const wrap=node('div','wrap'),card=node('section','card'),head=node('div','head'),slot=node('div','slot')
 const popup=node('div','popup'),meter=node('div','meter'),mini=node('button','mini')
 const alert=node('div','warn')
 const icons={
   token:'M12 3 21 8 12 13 3 8 12 3ZM3 12l9 5 9-5M3 16l9 5 9-5',
   cache:'M20.4 9a8.6 8.6 0 0 0-15.3-2L3 10m0-5v5h5M3.6 15a8.6 8.6 0 0 0 15.3 2l2.1-3m0 5v-5h-5',
   ctx:'M12 2a10 10 0 1 0 10 10H12V2Zm4 0v6h6a10 10 0 0 0-6-6Z',
   speed:'M3 17a10 10 0 1 1 18 0M12 14l5-6M10.4 15.5a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0',
   session:'M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
   message:'M3 5h18M3 11h18M3 17h12',
   active:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4M17 3v4M3 10h18M8 15h2M14 15h2',
   settings:'M4 7h6m4 0h6M4 17h11m4 0h1M8 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Zm6 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z',
   collapse:'m6 15 6-6 6 6',show:'m6 9 6 6 6-6',close:'M6 6l12 12M6 18 18 6',
   stats:'M4 19V9M10 19V5M16 19v-7M22 19V3'
 }
 let active='overview',period=api.prefs.period,snapshot=null,condensed=false,finger='',lastPlot='',hover=0,alive=true
 function node(tag,cls,text){
   const e=document.createElement(tag)
   if(cls)e.className=cls
   if(text!=null)e.textContent=text
   return e
 }
 function svg(tag,attributes){
   const e=document.createElementNS('http://www.w3.org/2000/svg',tag)
   for(const [k,v] of Object.entries(attributes))e.setAttribute(k,String(v))
   return e
 }
 function icon(name,cl=''){
   const s=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true',class:cl})
   s.append(svg('path',{d:icons[name]}));return s
 }
 function button(title,ic,cb,cls='round'){
   const e=node('button',cls);e.type='button';e.title=title;e.setAttribute('aria-label',title)
   if(ic)e.append(icon(ic))
   e.addEventListener('click',cb)
   return e
 }
 function seg(items,desc,fn,cls){
   const bar=node('div','seg '+cls);bar.setAttribute('role','group');bar.setAttribute('aria-label',desc)
   for(const [id,name] of items){
     const b=button(name,null,()=>fn(id),'')
     b.dataset.id=id;b.textContent=name;bar.append(b)
   }
   bar.sync=id=>[...bar.children].forEach((el,i)=>{
     el.setAttribute('aria-pressed',String(el.dataset.id===id))
     if(el.dataset.id===id)bar.style.setProperty('--index',String(i))
   })
   return bar
 }
 const nf=new Intl.NumberFormat('zh-CN')
 const int=n=>Number.isFinite(n)?nf.format(Math.round(n)):'—'
 function parts(v){
   if(!Number.isFinite(v))return ['—','']
   for(const [z,k] of [[1e9,'B'],[1e6,'M'],[1e3,'K']])if(v>=z)return [(v/z).toFixed(v/z>=100?1:2).replace(/\.?0+$/,''),k]
   return [int(v),'']
 }
 const compact=v=>parts(v).join('')
 const share=(n,d)=>d>0&&Number.isFinite(n)?(100*n/d).toFixed(1)+'%':'—'
 function short(date){return date?Number(date.slice(5,7))+'/'+Number(date.slice(8,10)):''}
 const localDate=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
 function calendar(limit,fixed=0){
   const daily=snapshot?.daily||[],byDate=new Map(daily.map(d=>[d.date,d.total]))
   const today=new Date();today.setHours(12,0,0,0)
   const days=(period==='all'?Math.max(7,Math.round((today-new Date((daily[0]?.date||localDate(today))+'T12:00:00'))/86400000)+1):Number(period))
   const count=fixed||Math.min(limit,days),result=[]
   for(let i=count-1;i>=0;i--){
     const d=new Date(today);d.setDate(d.getDate()-i)
     const date=localDate(d);result.push({date,total:byDate.get(date)||0})
   }
   return result
 }
 function plot(p){
   const el=node('div','plot')
   let dates=calendar(3660)
   if(dates.length>90){
     const bins=[];const step=Math.ceil(dates.length/85)
     for(let i=0;i<dates.length;i+=step){
       const values=dates.slice(i,i+step)
       bins.push({date:values[0].date,end:values.at(-1).date,total:values.reduce((v,x)=>v+x.total,0)})
     }
     dates=bins
   }
   const max=Math.max(1,...dates.map(x=>x.total))
   const chart=svg('svg',{class:'chart',viewBox:'0 0 360 68',preserveAspectRatio:'none','aria-hidden':'true'})
   const defs=svg('defs',{}),gradient=svg('linearGradient',{id:'ripple',x1:0,x2:0,y1:0,y2:1})
   gradient.append(svg('stop',{offset:0,'stop-color':'#81e3ff','stop-opacity':'.39'}),svg('stop',{offset:1,'stop-color':'#74b6ff','stop-opacity':'0'}))
   defs.append(gradient);chart.append(defs)
   const points=dates.map((v,i)=>[i*355/Math.max(1,dates.length-1)+1,62-v.total/max*55])
   let line='M'+points[0].join(' ')
   for(let i=1;i<points.length;i++){
     const [x,y]=points[i],[x0,y0]=points[i-1],mid=(x+x0)/2
     line+=' C'+mid+' '+y0+' '+mid+' '+y+' '+x+' '+y
   }
   for(const y of [8,35,62])chart.append(svg('path',{d:'M0 '+y+'H358',stroke:'#a7dfff2c','stroke-width':'.8','stroke-dasharray':'3 4'}))
   chart.append(svg('path',{d:line+' L356 68 L1 68 Z',fill:'url(#ripple)'}))
   chart.append(svg('path',{d:line,fill:'none',stroke:'#4eb6ff33','stroke-width':6,'stroke-linecap':'round'}))
   chart.append(svg('path',{d:line,fill:'none',stroke:'#90deff','stroke-width':2.1,'stroke-linecap':'round','vector-effect':'non-scaling-stroke'}))
   const mark=node('i','marker'),label=node('span'),legend=node('div','legend')
   legend.append(node('span','',short(dates[0].date)),label,node('span','',short(dates.at(-1).end||dates.at(-1).date)))
   el.append(chart,mark,legend)
   let idx=dates.length-1
   function show(i){
     idx=i
     const v=dates[i],pt=points[i]
     mark.style.left=(pt[0]/3.6)+'%'
     mark.style.setProperty('--y',pt[1]/.68+'%')
     const desc=(v.end?short(v.date)+' – '+short(v.end):i===dates.length-1?'今日':short(v.date))+'  '+compact(v.total)+' Token'
     label.textContent=desc;el.title=desc
     el.setAttribute('aria-valuenow',String(i+1));el.setAttribute('aria-valuetext',desc)
   }
   el.tabIndex=0;el.setAttribute('role','slider');el.setAttribute('aria-label','用量趋势，左右键逐项查看')
   el.setAttribute('aria-valuemin','1');el.setAttribute('aria-valuemax',String(points.length))
   el.addEventListener('pointermove',ev=>{const r=el.getBoundingClientRect();show(Math.round(Math.max(0,Math.min(1,(ev.clientX-r.x)/r.width))*(points.length-1)))})
   el.addEventListener('pointerleave',()=>show(points.length-1))
   el.addEventListener('keydown',e=>{
     if(!['ArrowRight','ArrowLeft'].includes(e.key))return
     e.preventDefault();e.stopPropagation()
     show(Math.max(0,Math.min(dates.length-1,idx+(e.key==='ArrowLeft'?-1:1))))
   })
   show(idx);return el
 }
 function overview(p){
   const sum=node('div','summary'),data=node('div'),foot=node('div','foot')
   const label=node('div','caption'),value=node('div','value'),sub=node('div','sub')
   label.append(icon('token'),document.createTextNode('Token 总量'))
   const [count,unit]=parts(p.total)
   value.append(document.createTextNode(count),node('small','',unit));value.title=int(p.total)+' Token'
   sub.append(node('span','','输入 '+compact(p.input)),node('i'),node('span','','输出 '+compact(p.output)))
   sub.title='主会话 '+share(p.total-p.subTokens-p.reviewTokens,p.total)+' · 子代理 '+share(p.subTokens,p.total)+' · 审核 '+share(p.reviewTokens,p.total)
   data.append(label,value,sub);sum.append(data,plot(p))
   for(const [ic,name,v,hint] of [['session','会话',int(p.sessions),'本机主会话'],['message','消息',int(p.messages),'用户和助手消息'],['active','活跃天数',int(p.activeDays),'本地自然日'],['cache','缓存命中率',share(p.cached,p.input),'缓存输入 '+int(p.cached)+' / 输入 '+int(p.input)]]){
     const kv=node('div','kv'),cap=node('span','caption')
     cap.append(icon(ic),document.createTextNode(name));kv.append(cap,node('strong','',v));kv.title=hint;foot.append(kv)
   }
   slot.append(sum,foot)
 }
 function models(p){
   const rows=node('div','rows')
   if(!p.models?.length){slot.append(node('div','empty','这个时间段还没有模型用量记录'));return}
   for(const model of p.models){
     const row=node('div','mrow'),track=node('div','track'),bar=node('i')
     const label=model.model==='unknown'?'未记录型号':model.model
     row.title=label+' · '+int(model.total)+' Token · 缓存命中 '+share(model.cached,model.input)
     bar.style.width=100*model.total/Math.max(1,p.total)+'%';track.append(bar)
     row.append(node('span','name',label),track,node('strong','',compact(model.total)),node('small','',share(model.total,p.total)));rows.append(row)
   }
   slot.append(rows)
   const note=node('div','notice','子代理 '+compact(p.subTokens)+' · 审核 '+compact(p.reviewTokens)+' · 仅统计本机日志')
   slot.append(note)
 }
 function heat(p){
   const days=calendar(182,period==='all'?182:0),panel=node('div','heat'),top=node('div','heatinfo')
   const label=node('span','','近 '+days.length+' 天 · '+days.filter(d=>d.total).length+' 天有用量'),key=node('span','key','少')
   const colors=['#cadfff15','#4574a1','#5e97c9','#7fc0f3','#b0ecff']
   const max=Math.max(1,...days.map(d=>d.total))
   const level=n=>!n?0:Math.min(4,Math.ceil(Math.sqrt(n/max)*4))
   for(const c of colors){const square=node('i');square.style.backgroundColor=c;key.append(square)}
   key.append('多');top.append(label,key)
   if(days.length<50){
     panel.classList.add('daily-bars')
   }
   for(const d of days){
     const cell=node('div')
     cell.dataset.date=d.date;cell.title=d.date+' · '+int(d.total)+' Token'
     cell.style.backgroundColor=colors[level(d.total)]
     if(days.length<50){
       cell.style.height=Math.max(4,Math.round(100*d.total/max))+'%'
       cell.style.setProperty('--bar',colors[level(d.total)])
     }
     cell.addEventListener('pointerenter',()=>label.textContent=cell.title)
     panel.append(cell)
   }
   panel.addEventListener('pointerleave',()=>label.textContent='近 '+days.length+' 天 · '+days.filter(d=>d.total).length+' 天有用量')
   slot.append(top,panel)
   if(days.length<50){
      const ks=node('div','axis')
      const shown=days.length===7?days:days.filter((d,i)=>[0,5,10,15,20,25,29].includes(i))
      for(const d of shown)ks.append(node('span','',short(d.date)))
      slot.append(ks)
   }
 }
 function settings(){
   for(const [k,t,desc] of [['eco','轻量模式','停用折射和背景模糊'],['smooth','平滑光标','包含中文组字'],['height','输入框高度','也可双击上沿恢复']]){
     const row=node('div','opt'),label=node('span','',t)
     label.append(node('small','',desc))
     const b=button(t,null,()=>{
       const v=k==='height'?0:!api.prefs[k]
       api.save({[k]:v});api.apply()
       if(k!=='height')b.setAttribute('aria-checked',String(v))
       else b.textContent='已恢复'
     },'')
     if(k==='height')b.textContent='恢复自动'
     else{b.setAttribute('role','switch');b.setAttribute('aria-checked',String(api.prefs[k]))}
     row.append(label,b);slot.append(row)
   }
   slot.append(node('div','notice','仅统计本机日志。套餐额度请在原生账户菜单查看。'))
 }
 const tabs=seg([['overview','概览'],['model','模型'],['days','活跃']],'统计内容',id=>{active=id;paint(true)},'tabs')
 const terms=seg([['7','7 天'],['30','30 天'],['all','全部']],'统计范围',id=>{period=id;api.save({period});if(active==='options')active='overview';paint(true)},'period')
 const options=button('流光设置','settings',()=>{active=active==='options'?'overview':'options';paint(true)})
 const group=node('div','group')
 const close=button(home?'收起用量':'关闭用量',home?'collapse':'close',()=>{
   if(!home||popup.matches(':popover-open')){popup.hidePopover();return}
   api.save({compact:true});refresh(true);api.layout()
 })
 group.append(terms,options,close)
 head.append(tabs,group);card.append(head,slot,alert);popup.setAttribute('popover','auto')
 popup.setAttribute('aria-label','本机用量面板');popup.setAttribute('role','dialog')
 shadow.append(wrap,popup)
 const metric=button('查看本机用量详情',null,()=>toggle(),'')
 metric.setAttribute('aria-expanded','false')
 meter.append(metric)
 const part=(ic,title,number,tip,extra)=>{
    const p=node('span','part');p.title=tip
    const lab=node('span','label',title);p.append(icon(ic))
    if(title)p.append(lab)
    p.append(node('strong','',number))
    if(extra)p.append(node('em','',extra))
    return p
 }
 function meterData(){
   const t=snapshot?.thread, p=snapshot?.periods?.[period]
   const which=period==='all'?'全部':'近 '+period+' 天'
   const label=which+' · '+compact(p?.total)+' Token'
   mini.replaceChildren(part('stats','本机用量',label,which),icon('show'))
   mini.setAttribute('aria-label','展开本机用量，'+label)
   const context=t?.context,win=t?.window
   const c=part('ctx','上下文',context!=null?(win?share(context,win):compact(context)):'—',
      '最近一次记录的上下文用量 '+int(context)+' / '+int(win)+' Token',context&&win?compact(context)+' / '+compact(win):'')
   c.toggleAttribute('data-high',!!win&&context/win>=.8)
   const cache=part('cache','缓存',share(t?.cached,t?.input),'本会话缓存命中率 · 缓存输入 '+int(t?.cached)+' / 输入 '+int(t?.input))
   const rate=part('speed','',Number.isFinite(t?.tps)?t.tps.toFixed(1)+' tok/s':'— tok/s','本轮或最近一轮的平均输出速度，包含思考、工具和等待时间')
   metric.replaceChildren(cache,c,rate,icon('show','open'))
   metric.title=t?'当前会话 · '+int(t.total)+' Token · 点击查看本机用量':'没有匹配的本地用量记录，缺失项显示为 —'
   metric.setAttribute('aria-label',metric.title+'。'+metric.textContent)
 }
 function paint(transition=false){
   const p=snapshot?.periods?.[period]
   options.setAttribute('aria-pressed',String(active==='options'))
   tabs.sync(active==='options'?'overview':active);terms.sync(period)
   slot.replaceChildren()
   if(active==='options')settings()
   else if(!p)slot.append(node('div','empty','正在读取本机用量…'))
   else if(active==='model')models(p)
   else if(active==='days')heat(p)
   else overview(p)
   alert.hidden=!snapshot||snapshot.complete&&!(snapshot.issues||snapshot.recordErrors)
   if(!alert.hidden)alert.textContent=snapshot.complete?'部分记录不可读，已显示可用统计':'首次统计中，当前用量尚未汇总完整'
   if(transition&&!(matchMedia('(prefers-reduced-motion: reduce)').matches||api.prefs.eco))
     slot.animate([{opacity:.60,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:230,easing:'cubic-bezier(.2,.78,.25,1)'})
   api.layout()
 }
 function position(){
   if(!popup.matches(':popover-open'))return
   const box=host.getBoundingClientRect(),w=popup.offsetWidth
   const l=Math.max(12,Math.min(innerWidth-w-12,box.left+(box.width-w)/2))
   let b=Math.max(14,innerHeight-box.top+9)
   if(b+popup.offsetHeight>innerHeight-18)b=Math.max(12,Math.round((innerHeight-popup.offsetHeight)*.5))
   popup.style.setProperty('--left',l+'px');popup.style.setProperty('--bottom',b+'px')
 }
 function open(){
   if(!host.isConnected)return
   if(home&&!condensed){
     if(api.prefs.compact){api.save({compact:false});refresh(true)}
     paint();return
   }
   if(popup.matches(':popover-open'))return
   if(card.parentNode!==popup)popup.append(card)
   paint()
   popup.showPopover();position();metric.setAttribute('aria-expanded','true')
   close.title='关闭用量';close.setAttribute('aria-label',close.title)
 }
 function toggle(){if(popup.matches(':popover-open'))popup.hidePopover();else open()}
 function refresh(force=false){
   host.toggleAttribute('data-eco',api.prefs.eco||api.reduced())
   const now=home?(condensed||api.prefs.compact?'mini':'home'):'meter'
   if(finger!==now||force){
     finger=now
     if(popup.matches(':popover-open'))popup.hidePopover()
     wrap.replaceChildren(now==='mini'?mini:now==='home'?card:meter)
     if(now==='home'){close.title='收起用量';close.setAttribute('aria-label',close.title);paint()}
     meterData()
   }
 }
 popup.addEventListener('toggle',()=>metric.setAttribute('aria-expanded',String(popup.matches(':popover-open'))))
 mini.type='button';mini.addEventListener('click',open)
 card.addEventListener('pointermove',e=>{
   if(hover||api.reduced()||api.prefs.eco||e.pointerType==='touch')return
   hover=requestAnimationFrame(()=>{
     hover=0;if(!alive)return
     const b=card.getBoundingClientRect()
     card.style.setProperty('--lx',Math.round(e.clientX-b.x)+'px')
     card.style.setProperty('--ly',Math.round(e.clientY-b.y)+'px')
   })
 },{passive:true})
 refresh()
 return {host,open,
   get big(){return home&&finger==='home'},
   fit(maxWidth,tight){
     if(home){
       const width=Math.round(maxWidth)+'px'
       if(host.style.width!==width)host.style.width=width
       if(condensed!==tight){condensed=tight;refresh()}
     }
     position()
   },
   push(data){
      snapshot=data;meterData()
      const k=String(data?.updated)+'/'+data?.complete+'/'+data?.issues
      if(k!==lastPlot&&(finger==='home'||popup.matches(':popover-open'))&&active!=='options'){
        lastPlot=k;paint()
      }
   },
   sync(){refresh();if(active==='options')host.toggleAttribute('data-eco',api.prefs.eco||api.reduced())},
   destroy(){
     alive=false;cancelAnimationFrame(hover)
     if(popup.matches(':popover-open'))popup.hidePopover()
     host.remove()
   }
 }
}
