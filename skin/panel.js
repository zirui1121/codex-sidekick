// Local token counts and official quota windows have separate controls.
function makePanel(placement,base,api,panelCss){
 const chat=!!api.chat,home=placement==='home'&&!chat,brand=api.dot?'Dot':chat?'ChatGPT':'Codex'
 const host=document.createElement(home?'lumi-home':'lumi-meter')
 host.setAttribute('aria-label',chat?brand+' 对话工具':home?'本机 Codex 用量':'当前对话的本机用量')
 host.toggleAttribute('data-chat',chat)
 host.toggleAttribute('data-dot',!!api.dot)
 const shadow=host.attachShadow({mode:'open'})
 const theme=new CSSStyleSheet();theme.replaceSync(panelCss);shadow.adoptedStyleSheets=[theme]
 const wrap=node('div','wrap'),card=node('section','card'),head=node('div','head'),slot=node('div','slot')
 const popup=node('div','popup'),meter=node('div','meter'),mini=node('button','mini')
 const alert=node('div','warn')
 const icons={
   gauge:'M3 12a9 9 0 1 1 9 9 9 9 0 0 1-9-9ZM12 7v5l3.5 2',
   list:'M9.5 6H21M9.5 12H21M9.5 18H21M3 6l1.25 1.25L6.5 4.5M3 12l1.25 1.25L6.5 10.5M3 18h3',
   pin:'M6 3.5h12c.8 0 1 .6 1 1.5v16l-7-4.8L5 21V5c0-.9.2-1.5 1-1.5Z',
   pen:'m4 16 12-12c1.1-1.1 2.4-1 3.5.1s1.2 2.5.1 3.5L7.5 19.7 3 21l1-5Zm10-10 4 4',
   go:'M12 4v16m-7-7 7 7 7-7',
   tick:'M5.3 12.3l4.4 4.4L18.9 7',
   token:'M12 3 21 8 12 13 3 8 12 3ZM3 12l9 5 9-5M3 16l9 5 9-5',
   cache:'M20.4 9a8.6 8.6 0 0 0-15.3-2L3 10m0-5v5h5M3.6 15a8.6 8.6 0 0 0 15.3 2l2.1-3m0 5v-5h-5',
   ctx:'M12 2a10 10 0 1 0 10 10H12V2Zm4 0v6h6a10 10 0 0 0-6-6Z',
   speed:'M3 17a10 10 0 1 1 18 0M12 14l5-6M10.4 15.5a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0',
   session:'M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
   message:'M3 5h18M3 11h18M3 17h12',
   image:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 16l5-5 4 4 3-3 6 6M16 8.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
   active:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4M17 3v4M3 10h18M8 15h2M14 15h2',
   settings:'M4 7h6m4 0h6M4 17h11m4 0h1M8 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Zm6 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z',
   collapse:'m6 15 6-6 6 6',show:'m6 9 6 6 6-6',close:'M6 6l12 12M6 18 18 6',
   back:'M15 5 8 12l7 7',reset:'M4 11a8 8 0 1 1 1.95 6.2M4 5v6h6',
   minus:'M5 12h14',plus:'M5 12h14M12 5v14',
   stats:'M4 19V9M10 19V5M16 19v-7M22 19V3'
 }
 const firstTab=chat?'chat':'overview'
 let active=firstTab,period=api.prefs.period,snapshot=null,condensed=false,finger='',lastPlot=''
 let estimate={counts:[0,0,0]}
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
 function range(name,key,min,max,step,onChange){
   const e=node('input','range')
   e.type='range';e.min=String(min);e.max=String(max);e.step=String(step)
   e.dataset.control=key;e.setAttribute('aria-label',name)
   e.sync=n=>{
     if(e.valueAsNumber!==n)e.value=String(n)
     e.style.setProperty('--fill',(n-min)/(max-min)*100+'%')
     e.setAttribute('aria-valuetext',key==='flow'&&!n?'关闭':n+'%')
   }
   e.addEventListener('input',()=>onChange(e.valueAsNumber))
   e.addEventListener('keydown',ev=>{
     if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(ev.key))ev.stopPropagation()
   })
   return e
 }
 function scenePicker(){
   const bar=node('div','scene-list')
   bar.setAttribute('role','radiogroup');bar.setAttribute('aria-label','背景主题')
   const items=[]
   for(const item of api.gallery){
     const b=button(item.title,null,()=>choose(item.id),'scene')
     b.dataset.scene=item.id;b.title=item.title+' · '+item.hint
     b.setAttribute('role','radio')
     const picture=node('span','view')
     const img=node('img');img.alt='';img.decoding='async';img.draggable=false;img.src=item.art
     const check=node('span','check');check.append(icon('tick'))
     picture.append(img,check)
     b.append(picture,node('span','long-title',item.title),node('span','short-title',item.short))
     bar.append(b);items.push(b)
   }
   function choose(id){
     api.selectScene(id);syncControls();api.layout()
   }
   bar.addEventListener('keydown',e=>{
     if(e.metaKey||e.ctrlKey||e.altKey)return
     const index=items.indexOf(e.target)
     if(index<0)return
     const next={ArrowLeft:index-1,ArrowUp:index-1,ArrowRight:index+1,ArrowDown:index+1,Home:0,End:items.length-1}[e.key]
     if(!Number.isInteger(next))return
     e.preventDefault();e.stopPropagation()
     const selected=items[(next+items.length)%items.length]
     choose(selected.dataset.scene);selected.focus({preventScroll:true})
   })
   bar.sync=()=>{
     for(const el of items){
       const checked=el.dataset.scene===api.prefs.scene
       el.setAttribute('aria-checked',String(checked));el.tabIndex=checked?0:-1
     }
   }
   return bar
 }
 function syncControls(){
   const choice=api.chosen(api.prefs.scene)
   for(const row of slot.querySelectorAll('.scene-list,.tune'))row.sync()
   for(const b of slot.querySelectorAll('[role=switch],[role=checkbox]'))b.setAttribute('aria-checked',String(api.prefs[b.dataset.control]))
   const meta=slot.querySelector('.scene-status')
   if(meta){
     const mode=document.documentElement.dataset.theme!=='dark'?'切到深色外观后显示':
       api.reduced()?'系统简化显示':api.prefs.eco?'轻量模式':api.auto?'已自动减效':api.dimmed?'阅读减光中':api.prefs.flow===0?'静止':''
     const text=choice.title+(mode?' · '+mode:'')
     if(meta.textContent!==text)meta.textContent=text
   }
   restore.title='还原「'+choice.title+'」的亮度、高光和流速'
   restore.setAttribute('aria-label',restore.title)
 }
 function extras(tools=false){
   const study=tools==='study'
   const line=node('div',study?'effects study-set':tools?'effects feature-set':'effects')
   line.setAttribute('role','group');line.setAttribute('aria-label',study?'学习与用量':tools?'对话工具':'通用动效')
   for(const [key,label,note] of study?[
     ['reference','题面随读','固定选段或截图。关闭后清除本窗口暂存的题面'],
     ['figures','图号引用','在 Codex 和 ChatGPT 为已加载图片编号、命名，点选插入图号'],
     ['compare','公式对照','在公式预览中对照两步的变化。需要打开公式增强'],
     ['rounds','每轮用量','在 Codex 对话统计条的「每轮」页按需读取近期用量']
   ]:tools?[
     ['unified','会话来源','在原生侧栏的最近对话下显示来源和筛选'],
     ['pins','回复书签','在回复下方收藏解答。ChatGPT 书签保留在当前窗口'],
     ['follow','跟随回复','在底部跟随新内容，上翻或选择文字时暂停'],
     ['autoEco','自动减效','持续掉帧时暂停背景绘制，稳定后恢复'],
     ['quota','剩余额度','通过本机 Codex 官方接口读取账户额度，关闭后停止刷新'],
     ['paste','粘贴提示','等待原生截图预览加载成功'],
     ['questions','逐段追问','选中原文后逐段写问题，按顺序放进草稿。关闭时清空暂存的问题'],
     ['transfer','跨对话传递','选择片段，确认目标对话后追加到草稿。关闭时清空待传文字'],
     ['formulas','公式增强','点击公式放大，或选中公式源码单独试排']
   ]:[
     ['interactive','指针互动','鼠标带动视差和微小水波'],
     ['dimLong','阅读减光','长对话中自动降低背景亮度与流速'],
     ['respond','生成微光','原生停止按钮出现时，输入框边缘柔和发光']
   ]){
      const b=button(label,null,()=>{
        api.save({[key]:!api.prefs[key]});syncControls()
      },'effect')
      b.setAttribute('role','checkbox');b.title=note;b.setAttribute('aria-description',note)
      b.dataset.control=key
      const tick=node('span','toggle-mark');tick.append(icon('tick'))
      b.append(tick,node('span','',label));line.append(b)
   }
   return line
 }
 function settings(){
   const grid=node('div','tuning'),visual=node('div','visual'),switches=node('div','switches')
   const pref=api.prefs
   const meta=node('div','scene-meta')
   const status=node('span','scene-status')
   status.setAttribute('role','status');status.setAttribute('aria-live','polite')
   meta.append(status,node('span','memory','亮度、高光和流速随背景保存'))
   slot.append(scenePicker(),meta)
   for(const [key,label,min,max] of [['brightness','背景亮度',45,145],['highlights','高光强度',0,200],['flow','流动速度',0,200]]){
     const row=node('div','tune '+key),caption=node('div','caption'),num=node('output')
     caption.append(node('span','',label),num)
     const slider=range(label,key,min,max,5,n=>{
       api.save({[key]:n});if(key==='flow')syncControls();else update()
     })
     function update(){
       slider.sync(pref[key])
       const paused=key==='flow'&&(api.reduced()||pref.eco)
       slider.disabled=paused
       num.textContent=paused?'已暂停':(key==='flow'&&pref[key]===0?'关闭':pref[key]+'%')
       row.title=paused?(pref.eco?'关闭轻量模式可恢复流动':'系统已开启减少动态效果或透明度'):'拖动调整'+label+'，双击滑轨还原'
     }
     slider.addEventListener('dblclick',()=>{api.save({[key]:api.chosen(pref.scene).defaults[key]});syncControls()})
     row.sync=update
     row.append(caption,slider);visual.append(row)
     update()
   }
   for(const [key,label,desc] of [
     ['spectrum','悬停描边','输入框保留炫彩描边，其他区域为黑色细边和白色高光'],
     ['eco','轻量模式','暂停背景流动、折射与模糊'],
     ['smooth','平滑光标','包含中文组字'],
     ['height','输入框高度','双击输入框上沿也可恢复']
   ]){
     const row=node('div','opt'),title=node('span','',label)
     if(key==='spectrum')title.append(node('i','glint'))
     row.title=desc
     const b=button(label,null,()=>{
       const v=key==='height'?0:!pref[key]
       api.save({[key]:v})
       if(key!=='spectrum')api.apply()
       if(key!=='height')b.setAttribute('aria-checked',String(v))
       else b.textContent='已恢复'
       syncControls()
     },'')
     b.dataset.control=key;b.title=desc;b.setAttribute('aria-description',desc)
     if(key==='height'){b.textContent='恢复自动';b.setAttribute('aria-label','恢复输入框自动高度')}
     else{b.setAttribute('role','switch');b.setAttribute('aria-checked',String(pref[key]))}
     row.append(title,b);switches.append(row)
   }
   visual.append(extras())
   grid.append(visual,switches)
   slot.append(grid,extras(true),extras('study'))
   syncControls()
 }
 function editTheme(){
   active=active==='options'?firstTab:'options'
   api.clearEdge();paint(true)
   if(popup.matches(':popover-open'))position()
 }
 const back=button('返回统计','back',editTheme,'back')
 back.append(node('span','','外观与输入'))
 const restore=button('还原当前背景','reset',()=>{
   api.save(api.chosen(api.prefs.scene).defaults)
   syncControls();restore.focus({preventScroll:true})
 },'restore')
 restore.append(node('span','','还原本款'))
 const roundView=makeRoundView({node,button,slot,int,compact,share,request:()=>{paint();position()}})
 const modes=chat?[['chat',brand],['overview','Codex 用量']]:[['overview','概览'],['model','模型'],['days','活跃']]
 if(!home&&!chat)modes.push(['rounds','每轮'])
 const tabs=seg(modes,'统计内容',id=>{
   if(id==='rounds')roundView.start()
   active=id;paint(true);position()
 },'tabs')
 const roundTab=tabs.querySelector('[data-id=rounds]')
 function roundMode(){
   if(!roundTab)return
   const show=api.prefs.rounds
   roundTab.hidden=!show
   card.toggleAttribute('data-round-tab',show)
   if(!show&&active==='rounds')active='overview'
 }
 roundMode()
 const terms=seg([['7','7 天'],['30','30 天'],['all','全部']],'统计范围',id=>{period=id;api.save({period});if(active==='options')active='overview';paint(true)},'period')
 const options=button('流光设置','settings',editTheme)
 options.title='流光设置 · 背景与输入'
 const group=node('div','group')
 const close=button(home?'收起用量':'关闭用量',home?'collapse':'close',()=>{
   if(!home||popup.matches(':popover-open')){popup.hidePopover();return}
   api.save({compact:true});refresh(true);api.layout()
 })
 group.append(terms,options,restore,close)
 head.append(tabs,back,group);card.append(head,slot,alert);popup.setAttribute('popover','auto')
 popup.setAttribute('aria-label','本机用量面板');popup.setAttribute('role','dialog')
 shadow.append(wrap,popup)
 const metric=button('查看本机用量详情',null,()=>toggle(),'')
 metric.setAttribute('aria-expanded','false')
 meter.append(metric)
 const shortcuts=node('div','tools')
 const typeButton=button('当前对话字号',null,toggleType,'type-button')
 typeButton.append(node('span','','A'),node('span','','a'))
 typeButton.setAttribute('aria-haspopup','dialog');typeButton.setAttribute('aria-expanded','false')
 const gear=button('切换背景与调整外观','settings',()=>{
   if(popup.matches(':popover-open')&&active==='options'){popup.hidePopover();return}
   active='options';api.clearEdge()
   if(popup.matches(':popover-open')){paint(true);position()}else open()
 },'appearance')
 gear.setAttribute('aria-haspopup','dialog')
 const typePop=node('div','type-popup')
 typePop.setAttribute('popover','auto');typePop.setAttribute('role','dialog')
 typePop.setAttribute('aria-label','当前对话字号')
 const typeCard=node('section','type-card')
 const typeHead=node('div','type-head'),typeValue=node('output','type-value')
 const restoreSize=button('恢复当前对话原始字号','reset',()=>api.reading.change(100),'size-reset')
 restoreSize.append(node('span','','还原'))
 typeHead.append(node('strong','','当前对话字号'),typeValue,restoreSize)
 const rowSize=node('div','size-row')
 const smaller=button('减小回复字号','minus',()=>api.reading.change(api.reading.size-5),'step')
 const larger=button('增大回复字号','plus',()=>api.reading.change(api.reading.size+5),'step')
 const font=range('当前对话回复字号','textSize',80,160,5,n=>api.reading.change(n))
 font.addEventListener('dblclick',()=>api.reading.change(100))
 rowSize.append(smaller,font,larger)
 const footSize=node('div','type-foot','仅缩放本对话的回复正文')
 typeCard.append(typeHead,rowSize,footSize)
 typePop.append(typeCard)
 if(!home){
   shortcuts.append(typeButton,gear)
   meter.append(shortcuts)
   shadow.append(typePop)
 }
 const desk=makeDeskPanel({api,home,host,shadow,group,card,shortcuts,meter,node,icon,button,toggleOnPress})
 const miniLine=node('div','mini-line')
 const source=node('span','source-badge',brand)
 source.prepend(originIcon(brand));source.title=brand+' 对话'
 if(!home)meter.prepend(source)
 function readSync(){
   if(home)return
   const n=api.reading.size,allowed=api.reading.available
   font.sync(n)
   smaller.disabled=!allowed||n<=80;larger.disabled=!allowed||n>=160
   font.disabled=!allowed;restoreSize.disabled=!allowed||n===100
   typeButton.toggleAttribute('data-adjusted',n!==100&&allowed)
   typeButton.title=allowed?'当前对话字号 · '+n+'%':'当前对话字号'
   typeValue.textContent=allowed?n+'%':'—'
   footSize.textContent=allowed?(chat?'仅缩放本对话的回复正文 · 本窗口有效':'仅缩放本对话的回复正文'):'等待本地对话载入'
 }
 function toggleType(){
   if(typePop.matches(':popover-open')){typePop.hidePopover();return}
   api.clearEdge()
   if(popup.matches(':popover-open'))popup.hidePopover()
   readSync();typePop.showPopover();position()
   font.focus({preventScroll:true})
 }
 typePop.addEventListener('toggle',()=>{
   typeButton.setAttribute('aria-expanded',String(typePop.matches(':popover-open')))
   api.clearEdge()
 })
 readSync()
 const part=(ic,title,number,tip,extra)=>{
    const p=node('span','part');p.title=tip
    const lab=node('span','label',title);p.append(icon(ic))
    if(title)p.append(lab)
    p.append(node('strong','',number))
    if(extra)p.append(node('em','',extra))
    return p
 }
 // Counts and estimates never come from the local Codex usage packet.
 const chatMeter=chat?makeChatMeter(base,api,next=>{
   estimate=next
   meterData();updateDetails()
 }):null
 function countChat(){chatMeter?.sync()}
 function chatValues(){
   const {context,cache,rate,live}=estimate,limit=api.prefs.chatBudget*1000
   const have=Number.isFinite(context)
   const qty=have?'≈'+compact(context):'—'
   return {
     cache:cache==null?'待下轮':'≈'+share(cache,1),
     context:!have||!limit?qty:'≈'+share(context,limit),
     extra:limit&&have?compact(context)+' / '+compact(limit):'',
     speed:rate==null?(live?'测速中':'待测速'):'≈'+rate.toFixed(1)+' tok/s'
   }
 }
 function updateDetails(){
   if(!chat||active!=='chat')return
   const toggle=slot.querySelector('.chat-switch')
   if(!toggle)return
   const on=api.prefs.estimates,budget=api.prefs.chatBudget
   toggle.setAttribute('aria-checked',String(on))
   toggle.textContent=on?'已开启':'已关闭'
   slot.querySelector('.chat-metrics').hidden=!on
   const sel=slot.querySelector('.chat-budget')
   if(sel.value!==String(budget))sel.value=String(budget)
   const values=chatValues()
   const {shared,cache,prompt,context,rate,reference,live,counts}=estimate
   const details=[
      [values.cache,cache==null?'等待第二轮提问':shared===0?'前缀不足或已变化':int(shared)+' / '+int(prompt)+' Token'],
      [values.context,budget?int(context)+' / '+compact(budget*1000):int(context)+' Token'],
      [values.speed,rate==null?'等待连续输出':live?'本次回复 · 输出中':'最近一次连续输出']
   ]
   for(const [i,line] of slot.querySelectorAll('.chat-stat').entries()){
      const [v,note]=details[i]
      line.querySelector('strong').textContent=v
      line.querySelector('small').textContent=note
   }
   slot.querySelectorAll('.chat-count strong').forEach((a,i)=>{a.textContent=int(counts[i])})
   slot.querySelector('.chat-method').textContent=on?(reference?'o200k_base 分词':'字符粗估')+' · 仅在本窗口计算':'已关闭文字估算，仅统计本页条目'
 }
 function chatDetails(){
   const bar=node('div','chat-prefs')
   const intro=node('div','chat-intro')
   intro.append(node('strong','','本地估算'),node('small','chat-method'))
   const toggle=button('本地估算',null,()=>{
      api.save({estimates:!api.prefs.estimates})
      updateDetails();position()
   },'chat-switch')
   toggle.setAttribute('role','switch');bar.append(intro,toggle)
   const details=node('div','chat-metrics')
   const strip=node('div','chat-counts')
   for(const [label,ic] of [['缓存命中率参考','cache'],['上下文用量','ctx'],['输出速度','speed']]){
     const block=node('div','chat-stat')
     const name=node('span','',label);name.prepend(icon(ic))
     block.append(name,node('strong'),node('small'));strip.append(block)
   }
   const setting=node('label','chat-target')
   const budget=node('select','chat-budget')
   budget.setAttribute('aria-label','上下文参考上限')
   for(const n of [0,8,16,32,64,128,200,256,400,512,1000]){
     const opt=node('option','',n?compact(n*1000)+' Token':'只显示用量')
     opt.value=String(n);budget.append(opt)
   }
   budget.addEventListener('change',()=>{api.save({chatBudget:Number(budget.value)});updateDetails();meterData()})
   setting.append(node('span','','上下文参考上限'),budget)
   const note=node('div','chat-note')
   note.append(node('span','','缓存按相邻两轮输入开头可复用的文本比例估算，参考门槛为 1,024 Token。实际是否命中由服务端决定。'),
    node('span','','上下文只统计已加载的对话文字，不含草稿、图片和隐藏指令。百分比以自选上限为准。'),
    node('span','','速度按回复连续显示的文字增量计时。历史消息和一次显示完整的短回复无法测速。'))
   const guide=node('details','chat-guide')
   guide.open=host.getBoundingClientRect().top>=489
   guide.append(node('summary','','估算说明'),note)
   guide.addEventListener('toggle',()=>{if(guide.isConnected)position()})
   details.append(strip,setting,guide)
   const stats=node('div','chat-counts chat-mounted')
   ;['已加载轮次','已加载回复','待发图片'].forEach(label=>{
     const box=node('div','chat-count')
     box.append(node('span','',label),node('strong'));stats.append(box)
   })
   slot.append(bar,details,stats,node('div','chat-origin','标有 Codex 的用量、额度和任务均来自本机 Codex。'))
   updateDetails()
 }
 function meterData(){
   if(chat){
     const {counts,context,cache,live,rate}=estimate
     const values=chatValues(),budget=api.prefs.chatBudget*1000
     if(api.prefs.estimates){
       const ctx=part('ctx','上下文',values.context,'本页文字约 '+int(context)+' Token'+(budget?' · 参考上限 '+int(budget):''),values.extra)
       ctx.toggleAttribute('data-high',!!budget&&context>=budget*.8)
       const speed=part('speed','',values.speed,rate==null?'等待一段连续输出后估算 Token/s':(live?'本轮':'最近一轮')+'可见文字的平均输出速度')
       speed.toggleAttribute('data-live',!!live)
       metric.replaceChildren(
         part('cache','缓存',values.cache,cache==null?'至少需要两轮输入':'缓存命中率参考 · 仅估算可复用前缀比例，服务端命中未知'),
         ctx,speed,icon('show','open'))
     }else{
       metric.replaceChildren(
         part('session','本页',int(counts[0])+' 轮','已加载的对话轮次'),
         part('message','回复',int(counts[1])+' 条','已加载的回复'),
         part('image','待发',int(counts[2])+' 图','输入框中已显示的图片预览'),icon('show','open'))
     }
     metric.title=brand+(api.prefs.estimates?' · ≈ 本地估算，点击查看算法和参考上限':' · 查看本页统计和估算设置')
     metric.setAttribute('aria-label',metric.title+'。'+metric.textContent+'。待发图片 '+counts[2]+' 张')
     return
   }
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
   metric.title=t?'当前会话 · '+int(t.total)+' Token · 点击查看本机用量'+(api.prefs.rounds?'和每轮明细':''):'没有匹配的本地用量记录，缺失项显示为 —'
   metric.setAttribute('aria-label',metric.title+'。'+metric.textContent)
 }
 function paint(transition=false){
   roundMode()
   const p=snapshot?.periods?.[period]
   const editing=active==='options'
   popup.setAttribute('aria-label',editing?'背景、外观与输入':active==='chat'?brand+' 本页统计':'本机 Codex 用量面板')
   options.setAttribute('aria-pressed',String(editing))
   card.toggleAttribute('data-settings',editing)
   gear.setAttribute('aria-expanded',String(editing&&popup.matches(':popover-open')))
   back.hidden=restore.hidden=!editing
   tabs.hidden=options.hidden=editing
   terms.hidden=editing||active==='rounds'||active==='chat'
   tabs.sync(active==='options'?'overview':active);terms.sync(period)
   slot.replaceChildren()
   if(active==='options')settings()
   else if(active==='chat')chatDetails()
   else if(active==='rounds')roundView.render(snapshot?.rounds,api.id)
   else if(!p)slot.append(node('div','empty','正在读取本机用量…'))
   else if(active==='model')models(p)
   else if(active==='days')heat(p)
   else overview(p)
   alert.hidden=active==='chat'||!snapshot||snapshot.complete&&!(snapshot.issues||snapshot.recordErrors)
   if(!alert.hidden)alert.textContent=snapshot.complete?'部分记录不可读，已显示可用统计':'首次统计中，当前用量尚未汇总完整'
   if(transition&&!(matchMedia('(prefers-reduced-motion: reduce)').matches||api.prefs.eco))
     slot.animate([{opacity:.60,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:230,easing:'cubic-bezier(.2,.78,.25,1)'})
   api.layout()
 }
 function position(){
   desk.position()
   if(typePop.matches(':popover-open')){
     const r=typeButton.getBoundingClientRect(),box=host.getBoundingClientRect()
     const w=typePop.offsetWidth,h=typePop.offsetHeight
     const left=Math.max(10,Math.min(innerWidth-w-10,box.right-w,r.right-w*.66))
     const bottom=Math.min(innerHeight-h-10,innerHeight-r.top+10)
     typePop.style.setProperty('--left',Math.round(left)+'px')
     typePop.style.setProperty('--bottom',Math.max(10,Math.round(bottom))+'px')
   }
   if(!popup.matches(':popover-open'))return
   const box=host.getBoundingClientRect()
   const space=Math.floor(box.top-24)
   popup.toggleAttribute('data-short',space<409)
   popup.toggleAttribute('data-tiny',space<344)
   const below=innerHeight-box.bottom-24
   const low=active==='chat'&&space<186&&below>=186
   popup.style.setProperty('--space',Math.floor(low?below:space>=(active==='chat'?186:234)?space:innerHeight-40)+'px')
   const w=popup.offsetWidth
   const l=Math.max(12,Math.min(innerWidth-w-12,box.left+(box.width-w)/2))
   let b=Math.max(14,innerHeight-box.top+9)
   if(low)b=Math.max(14,innerHeight-box.bottom-9-popup.offsetHeight)
   if(b+popup.offsetHeight>innerHeight-11)b=Math.max(12,Math.round((innerHeight-popup.offsetHeight)*.5))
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
   if(active==='rounds')roundView.start()
   paint()
   popup.showPopover();position();metric.setAttribute('aria-expanded','true')
   close.title='关闭用量';close.setAttribute('aria-label',close.title)
 }
 function toggle(){
   if(active==='options'){
     active=firstTab
     if(popup.matches(':popover-open')){paint(true);position();return}
   }
   if(popup.matches(':popover-open'))popup.hidePopover()
   else{if(chat)active=firstTab;open()}
 }
 function refresh(force=false){
   roundMode()
   host.toggleAttribute('data-eco',api.prefs.eco||api.reduced()||api.auto)
   source.hidden=!api.prefs.unified
   desk.sync()
   if(active==='options')syncControls()
   const now=home?(condensed||api.prefs.compact?'mini':'home'):'meter'
   if(finger!==now||force){
     finger=now
     if(popup.matches(':popover-open'))popup.hidePopover()
     if(now==='mini')miniLine.replaceChildren(mini,desk.tray)
     if(now==='home')group.insertBefore(desk.tray,terms)
     wrap.replaceChildren(now==='mini'?miniLine:now==='home'?card:meter)
     if(now==='home'){close.title='收起用量';close.setAttribute('aria-label',close.title);paint()}
     meterData()
   }
 }
 // Auto popovers dismiss between pointerdown and click when a trigger sits
 // outside the popover. Preserve the press intent so the second click closes.
 function toggleOnPress(trigger,view,armed){
   let closing=false
   trigger.addEventListener('pointerdown',e=>{
     closing=e.button===0&&view.matches(':popover-open')&&armed()
   })
   trigger.addEventListener('pointercancel',()=>{closing=false})
   trigger.addEventListener('click',e=>{
     const dismiss=closing&&e.detail>0
     closing=false
     if(!dismiss)return
     e.stopImmediatePropagation()
     if(view.matches(':popover-open'))view.hidePopover()
   },true)
 }
 toggleOnPress(gear,popup,()=>active==='options')
 toggleOnPress(metric,popup,()=>active!=='options')
 toggleOnPress(typeButton,typePop,()=>true)
 popup.addEventListener('toggle',()=>{
   const showing=popup.matches(':popover-open')
   if(!showing&&card.parentNode===popup&&active==='options'){
     // Recreated by paint() on next open. Release the five previews while reading.
     slot.replaceChildren()
   }
   metric.setAttribute('aria-expanded',String(showing))
   gear.setAttribute('aria-expanded',String(showing&&active==='options'))
   api.clearEdge()
 })
 mini.type='button';mini.addEventListener('click',open)
 refresh()
 return {host,open,readSync,desk,countChat,readingState(){if(active==='options')syncControls()},
   get rounds(){return active==='rounds'&&popup.matches(':popover-open')&&api.prefs.rounds?roundView.ticket:0},
   get editing(){return desk.editing||typePop.matches(':popover-open')||(active==='options'||active==='rounds')&&(popup.matches(':popover-open')||finger==='home')},
   get frames(){return [card,metric,shortcuts,mini,typeCard,...desk.frames]},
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
      const prev=snapshot?.rounds
      snapshot=data;meterData()
      if(active==='rounds'){
        if(popup.matches(':popover-open')&&JSON.stringify(prev)!==JSON.stringify(data?.rounds)){paint();position()}
        return
      }
      const k=String(data?.updated)+'/'+data?.complete+'/'+data?.issues
      if(k!==lastPlot&&(finger==='home'||popup.matches(':popover-open'))&&active!=='options'&&active!=='chat'){
        lastPlot=k;paint()
      }
   },
   sync(){refresh();if(chat){countChat();meterData();updateDetails()}},
   destroy(){
     chatMeter?.destroy()
     desk.destroy()
     if(typePop.matches(':popover-open'))typePop.hidePopover()
     if(popup.matches(':popover-open'))popup.hidePopover()
     host.remove()
   }
 }
}
