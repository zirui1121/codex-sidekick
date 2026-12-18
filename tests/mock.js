// In-memory fixture injected only by automated tests. No simulated content in deployment.
const titles=['深海蓝 · 桌面交互设计','光与玻璃的折射效果','缓存命中率与上下文用量','星图可视化工具','设计图标的光影层次','为实验报告整理数据','摄影作品集交互设计','复习提纲与错题整理','深色界面设计探索','整理本周学习笔记','交互组件状态整理','流体动画的缓动曲线','夜空与星轨的拍摄','偏振光实验记录','读取本地数据'];
const items=titles.map((name,i)=>({name,id:'test'+i,model:'gpt-6.3-astra',updated:Math.floor(Date.now()/1000)-[60,160,320,960,92000,94000,98000,170000,230000,250000,270000,400000,490000,620000,709000][i]}));
let modelList=[{id:'gpt-6.3-astra',name:'GPT-6.3-Astra',default:true,efforts:['low','medium','high','xhigh'],defaultEffort:'high'},{id:'gpt-6.2-sol',name:'GPT-6.2-Sol',efforts:['medium','high'],defaultEffort:'medium'}]
const daily=Array.from({length:120},(_,i)=>{let d=new Date();d.setDate(d.getDate()+i-119);return {date:[d.getFullYear(),d.getMonth()+1,d.getDate()].map(i=>String(i).padStart(2,'0')).join('-'),total:i>=113?[24200000,59100000,42900000,82100000,61800000,101500000,85300000][i-113]:Math.round(1e6*(Math.cos(i*.64)+1.48)*(Math.sin(i*.464)+1.1))}});
const test=Object.fromEntries(['7','30','all'].map((k,j)=>{let days=daily.slice(-(isNaN(k)?120:+k)),total=days.reduce((s,d)=>s+d.total,0);return [k,{total,input:total*.96,cached:Math.round(total*.96*(.9294-j*.03)),output:total*.04,messages:1040+j*245,sessions:35+j*30,activeDays:days.length,requests:1182,subTokens:total*.25,reviewTokens:0,models:modelList.map(({id:model},i)=>({model,total:(i?.39:.61)*total,input:500000,cached:485000}))}]}))
window.usageMock={complete:true,updated:Date.now()/1000,daily,threads:items.map((t,i)=>({...t,total:132444+i*1723499,input:150000,cached:124525,context:48931,window:258400,tps:42.12})),periods:test};
window.fakeCalls=[];
let listeners=[];
window.feed=o=>{listeners.forEach(f=>f({data:o}))};
window.chrome=window.chrome||{};
window.chrome.webview={addEventListener:(evt,fn)=>listeners.push(fn),postMessage:({rid,action,payload:p})=>{
 window.fakeCalls.push({action,p});
 const replies={bootstrap:{options:{},native:{active:true},view:'home',usage:window.usageMock},connect:{threads:items},models:{models:modelList},list:{threads:items},history:{thread:items.find(i=>i.id===p.id)||items[0],messages:[{role:'user',text:'帮我解释一下，如何理解缓存命中率？'},{role:'assistant',text:'**缓存命中率**衡量的是输入中，能复用已有计算的部分。\n\n当两次请求有相同的开头时，后一次请求就可能复用前缀。\n\n```python\nratio = cached_input / input_tokens\nprint(f"{ratio:.1%}")\n```\n\n例如本轮输入 10,000 个 Token，其中 8,000 个可复用，命中率就是 $80\\%$。'}]},start:{id:p.id||'new-session',turn:'turn1'},chooseFolder:{path:'E:\\Projects\\Moon'},attach:{files:[{token:'x',name:'demo.txt'}]}};
 if(rid)setTimeout(()=>window.feed({rid,data:replies[action]||{}}),15);
}};
