// The host only receives a serial number while the local conversation tab is open.
function makeRoundView({node,button,slot,int,compact,share,request}){
 let serial=0
 const num=v=>Number.isSafeInteger(v)&&v>=0
 const date=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
 const time=v=>num(v)&&v>0&&v<8640000000000?date.format(v*1000):'—'
 const total=row=>{
   const a=[row?.fresh,row?.cached,row?.output]
   const n=a.reduce((s,v)=>s+v,0)
   return a.every(num)&&num(n)&&n>0?n:null
 }
 function start(){serial++}
 function render(record,id){
   const data=record?.ticket===serial?record:null
   const root=node('div','rounds'),cap=node('div','turns-cap')
   const rows=(Array.isArray(data?.rows)?data.rows:[]).slice(0,12)
   const pending=id&&(!data||data.state==='loading')
   const refresh=button('刷新本对话的每轮用量',null,()=>{start();request()},'refresh-rounds')
   refresh.textContent='刷新';refresh.disabled=!id||pending
   cap.append(node('strong','','本对话 · 每轮 Token'),node('span','',rows.length?'最近 '+rows.length+' 轮':''),refresh)
   root.append(cap);slot.append(root)
   if(!rows.length){
     const msg=!id?'当前对话没有可核对的本机标识。':pending?'正在读取本对话的本机用量…':
       data?.state==='limited'?'最近的日志片段中没有可核对的轮次。':
       ['failed','changed'].includes(data?.state)?'本机记录暂时不可读。请稍后刷新。':'没有可按轮次核对的本机用量记录。'
     const blank=node('div','rounds-blank',msg);blank.setAttribute('role','status');root.append(blank);return
   }
   const detail=node('div','round-detail'),cards=node('div','round-list')
   detail.setAttribute('aria-live','polite')
   cards.setAttribute('role','group');cards.setAttribute('aria-label','选择查看的轮次')
   const legend=['新输入','缓存输入','输出'],values=r=>[r.fresh,r.cached,r.output]
   const format=(r,i)=>[i?'往前 '+i+' 轮':'最近一轮',time(r.at),r.state==='stopped'?'已中断':r.state==='done'?'已完成':'已记录'].join('  ·  ')
   const segment=(row,n)=>{
     const graph=node('div','breakdown')
     graph.setAttribute('aria-hidden','true')
     if(n)values(row).forEach((v,k)=>{
       if(v){const band=node('i','series-'+k);band.style.flex=String(v);graph.append(band)}
     })
     return graph
   }
   function pick(i){
     const row=rows[i],amount=total(row),head=node('div','round-major'),parts=node('div','round-parts')
     const title=node('div','round-summary'),totalLine=node('div','round-total')
     title.append(node('span','',format(row,i)))
     totalLine.append(node('strong','',int(amount)),node('span','','Token'))
     title.append(totalLine)
     const rate=node('span','round-hit',amount?'命中 '+share(row.cached,row.fresh+row.cached):'明细不足')
     head.append(title,rate)
     values(row).forEach((v,k)=>{
       const sub=node('div'),label=node('span')
       label.append(node('i','series-'+k),node('span','',legend[k]))
       sub.append(label,node('strong','',int(amount?v:null)));parts.append(sub)
     })
     detail.replaceChildren(head,segment(row,amount),parts)
     for(const [j,b] of [...cards.children].entries())b.setAttribute('aria-pressed',String(j===i))
   }
   rows.forEach((row,i)=>{
     const n=total(row)
     const b=button(format(row,i)+' · '+int(n)+' Token',null,()=>pick(i),'round-row')
     b.append(node('span','',i?'往前 '+i+' 轮':'最近一轮'),node('span','',time(row.at)),segment(row,n),node('strong','',compact(n)))
     cards.append(b)
   })
   pick(0)
   const help=node('div','round-hint','总量 = 新输入 + 缓存输入 + 输出。仅统计本对话已记录的请求，不含其他会话与子代理。'+(data.limited?' 本次仅查看日志末尾的 128 MiB。':''))
   root.append(detail,cards,help)
 }
 return {render,start,get ticket(){return serial}}
}
