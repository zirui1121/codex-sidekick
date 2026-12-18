'use strict';
function settings(page='style'){
 if(state.asking)return;
 dialog('设置','SlidersHorizontal',`<div class="tabs" id="settingsPage"></div><div id="settingsBody"></div>`,()=>{
   tabs($('#settingsPage'),[['style','外观'],['session','对话'],['local','本机']],page,body,'设置分类');body(page)
 });
 function sw(k,label,info,locked=false){
  return `<div class="setting"><div><strong>${label}</strong>${info?`<small>${info}</small>`:''}</div><button role="switch" class="switch" aria-label="${label}" data-opt="${k}" aria-checked="${!!state.options[k]}" ${locked?'disabled':''}></button></div>`
 }
 function range(k,label,min,max,unit='',lock=false){
  let v=state.options[k];
  return `<div class="setting"><strong>${label}</strong><label class="slider"><input type="range" min="${min}" max="${max}" value="${v}" data-slider="${k}" aria-label="${label}" ${lock?'disabled':''}><output data-unit="${unit}">${v}${unit}</output></label></div>`
 }
 function body(k){
   const host=$('#settingsBody');Lenses.refresh();
   if(k==='style'){
    host.innerHTML=`<div class="palette"><img src="lumi.png" alt=""><div><b>深海蓝</b><small>${!Optics.ready||state.options.simple?'简化材质':'液态玻璃'}</small></div><div class="paletteDots"><i></i><i></i><i></i></div></div>
    <div class="fields">${range('refraction','边缘折射',0,170,'%',state.options.simple||!Optics.ready)}${range('brightness','背景亮度',55,125,'%')}${range('font','对话字号',14,21,' px')}</div>
    <div class="caption">动效与性能</div><div class="fields">${sw('still','减少动态效果','关闭视差、弹性过渡及平滑光标，跟随系统限制。')}${sw('simple','简化材质','关闭实时折射，降低图形开销。')}</div>
    <div class="endActions"><button class="pill" id="defaults">${ic('RotateCcw')}恢复外观默认值</button></div>`;
    $('#defaults').onclick=()=>{Object.assign(state.options,{refraction:100,brightness:100,font:16,still:false,simple:false});sync();body(k)};
   }else if(k==='session'){
    host.innerHTML=`<div class="caption">编辑与发送</div><div class="fields">${sw('enter','按 Enter 发送','开启时 Shift + Enter 换行。关闭后使用 Ctrl + Enter 发送。')}
    <div class="setting"><div><strong>输入框尺寸</strong><small>拖动上沿调整高度，右侧可调整宽度。</small></div><button id="resetSize" class="pill">还原尺寸</button></div></div>
    <div class="caption">下一次任务</div><div class="fields">${sw('readOnly','只读工作区','默认允许项目内写入，额外权限按请求确认。')}
    <div class="setting"><div><strong>当前工作区</strong><small>${esc(state.folder||'未选文件夹时，将在本机新建独立的任务目录。')}</small></div></div></div>
    <p class="fine" style="margin:13px 4px">在此工作台发送会直接使用已登录的 Codex。关闭前请保存未发送的草稿。涉及专用工具、原生审批或当前被占用的会话，可切回原生窗口。</p>`;
    $('#resetSize').onclick=()=>{state.width=state.height=state.options.width=state.options.height=0;adjustEditor();Optics.changed();prefs();$('#resetSize').textContent='已还原'}
   }else{
    host.innerHTML=`<div class="caption">本机连接</div><div class="fields">
     <div class="setting"><div><strong>Codex</strong><small>${state.network?'已连接本地 App Server':'连接已断开'}</small></div><button id="reconnect" class="pill">${ic('RefreshCw')}刷新</button></div>
     <div class="setting"><div><strong>本机统计</strong><small>${state.usage.complete?'已建立索引':'正在读取'} · ${state.usage.threads?.filter(t=>!t.sub).length||0} 个可统计对话</small></div><button id="viewStats" class="pill">查看用量</button></div></div>
     <div class="caption">原生 Codex 外观</div><div class="fields"><div class="setting"><div><strong>原生深色主题</strong><small id="themeText">正在检查…</small></div><button class="pill" id="themeAction" disabled>请稍候</button></div></div>
     <div class="caption">关于此版本</div><div class="fields"><div class="setting"><div><strong>Lumi 流光 2.0</strong><small>本机工作台 · Windows · ${Optics.ready?'WebGL 2':'兼容模式'}<br>完整折射在此视图呈现。原生窗口使用单独的深蓝配色。</small></div></div></div>`;
    $('#viewStats').onclick=()=>{modal.close();statsPage()};
    $('#reconnect').onclick=async()=>{if(running()){toast('请在任务结束后刷新');return}let b=$('#reconnect');b.disabled=true;b.textContent='正在刷新…';await connect();if(b.isConnected)body('local')};
    let btn=$('#themeAction'),msg=$('#themeText');
    request('theme',{mode:'status'}).then(d=>{
      if(!btn.isConnected)return;msg.textContent=d.active?'深海蓝已应用。重新打开原生客户端后可见。':'保留当前原生主题。';btn.textContent=d.active?'还原原主题':'应用深海蓝';btn.disabled=d.active&&!d.saved;
      btn.onclick=async()=>{
        btn.disabled=true;
        try{await request('theme',{mode:d.active?'restore':'apply'});if(btn.isConnected)body('local')}catch(e){msg.textContent=e.message;btn.disabled=false}
      }
    }).catch(()=>{msg.textContent='无法读取原生主题。';btn.hidden=true})
   }
   $$('[data-opt]',host).forEach(b=>b.onclick=()=>{
     const name=b.dataset.opt;state.options[name]=!state.options[name];b.setAttribute('aria-checked',String(state.options[name]));sync();
     if(name==='simple'){let s=$('[data-slider=refraction]');s.disabled=state.options.simple||!Optics.ready;$('.palette small').textContent=s.disabled?'简化材质':'液态玻璃'}
   });
   $$('input[type=range]',host).forEach(r=>{
     const track=()=>{r.style.setProperty('--progress',100*(r.value-r.min)/(r.max-r.min)+'%');let out=r.nextElementSibling;out.value=r.value+out.dataset.unit};
     track();r.oninput=()=>{state.options[r.dataset.slider]=+r.value;track();sync()}
   });
 }
 function sync(){
   root.style.setProperty('--ui',Number(state.options.font)+'px');
   Optics.config(state.options);sendState();placeCaret();prefs()
 }
}
let asks=[];
function answerNext(){
 if(state.asking||!asks.length)return;
 let {kind,d}=asks.shift();state.asking=true;
 let filed=false;
 async function answer(payload){
   if(filed)return;filed=true;modal.close();
   try{await request('decide',{key:d.key,...payload})}catch(e){showError(e)}
 }
 const close=()=>{if(!filed)answer({accept:false,answers:{}});state.asking=false;setTimeout(answerNext,60)};
 if(kind==='approval'){
  let type=d.kind==='file'?'文件改动':'终端命令';
  dialog('确认'+type,'ShieldAlert',`<div class="fine">${esc(d.reason||'此操作需要你的确认。')}<br>${esc(d.cwd||'')}</div>
    <pre class="approvalText">${esc(d.subject||'缺少完整操作说明，请在原生窗口处理。')}</pre>
    ${d.can?'':'<p class="fine">此请求无法在当前视图完整确认，请使用原生窗口。</p>'}
    <div class="endActions"><button class="pill" id="decline">拒绝</button>${d.can?'<button class="primary" id="approve">仅允许本次</button>':''}</div>`,()=>{
      $('#decline').onclick=()=>answer({accept:false});
      if($('#approve'))$('#approve').onclick=()=>answer({accept:true});
    },close)
 }else{
  dialog('需要你的选择','MessageCircle',d.items.map((q,i)=>`<div class="caption">${esc(q.header||'问题')}</div><p>${esc(q.question)}</p><div class="answers" data-num="${i}">${(q.options||[]).map((o,n)=>`<button class="option" data-idx="${n}"><span>${esc(o.label)}<small class="fine">${esc(o.description)}</small></span></button>`).join('')}<textarea class="answer" aria-label="回答" placeholder="输入你的回答"></textarea></div>`).join('')+'<div class="endActions"><button class="primary" id="reply">提交</button></div>',()=>{
   $$('.answers').forEach(b=>{b.onclick=e=>{let op=e.target.closest('[data-idx]');if(op)$('textarea',b).value=d.items[+b.dataset.num].options[+op.dataset.idx].label}});
   $('#reply').onclick=()=>{let out={};d.items.forEach((q,i)=>out[q.id]=$$('textarea.answer')[i].value);answer({answers:out})}
  },close)
 }
}
for(const kind of ['question','approval'])listen(kind,d=>{asks.push({kind,d});answerNext()});
