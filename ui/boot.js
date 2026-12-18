'use strict';
paintIcons();$('#homeSlot').append($('#composer'));
async function start(){
 try{
  const initial=await request('bootstrap',{},16000);
  Object.assign(state.options,initial.options||{});state.native=initial.native||{};
  state.pins=new Set(state.options.pins||[]);
  state.usage=initial.usage||state.usage;state.model=state.options.model||'';state.effort=state.options.effort||'';
  state.width=state.options.width||0;state.height=state.options.height||0;
  document.documentElement.style.setProperty('--ui',Number(state.options.font||16)+'px');
  app.classList.toggle('fold',!!state.options.fold);
  Optics.config(state.options);windows();navigation();setupData();setupEditor();
  switchPage('home');showThreadList();
  if(initial.view==='dashboard')statsPage();else if(initial.view==='thread'&&initial.id)openThread(initial.id);
  signal('ready');await connect();
 }catch(e){connection(false);showError(e)}
}
async function connect(){
 connection(false,'连接中');
 try{
  const d=await request('connect',{},30000);connection(true);updateThreads(d);
  try{const r=await request('models',{},25000);state.models=r.models;
      state.defaultModel=state.models.find(m=>m.default)?.id||state.models[0]?.id;
      if(typeof updatePicks==='function')updatePicks();else $('#model span').textContent=codeName(state.defaultModel);
  }catch{}
 }catch(e){
   connection(false);showError(e);
   state.threads=state.usage.threads.filter(t=>!t.sub);showThreadList()
 }
}
listen('disconnected',()=>{connection(false);if(running()){state.pending=null;state.sending=false;signal('busy',{value:false});sendState();toast('连接已断开，请核对最新回复后再操作')}});
start();
