'use strict'
// Runs only when the user chooses the themed Windows shortcut. The registered
// Store alias preserves package identity. No profile override and no TCP port.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),rl=require('node:readline')
const {NativeSkin}=require('./paint.cjs')
const base=path.dirname(__dirname),data=path.join(base,'..','data','native')
const alias=path.join(process.env.LOCALAPPDATA,'Microsoft','WindowsApps','OpenAI.Codex_2p2nqsd0c76g0','chatgpt-desktop.exe')
const report=state=>{
  try{fs.writeFileSync(path.join(data,'native-status.json'),JSON.stringify({version:'3.0.0',status:state,at:Date.now()}))}catch{}
  try{if(!process.stdout.destroyed)process.stdout.write(state+'\n')}catch{}
}
process.stdout.on('error',()=>{})
process.stdin.on('error',()=>{})
fs.mkdirSync(data,{recursive:true})
// Windows app execution aliases are APPEXECLINK reparse points. The Win32 launcher
// checks them. Node's existsSync can report false even when CreateProcess works.
const env={...process.env}
for(const name of Object.keys(env)){
  if(/^(CODEX_THREAD_ID|CODEX_ELECTRON_USER_DATA_PATH|NODE_OPTIONS|NODE_PATH|ELECTRON_RUN_AS_NODE)$/i.test(name))delete env[name]
}
const child=cp.spawn(alias,['--remote-debugging-pipe'],{
 stdio:['ignore','ignore','ignore','pipe','pipe'],cwd:process.env.USERPROFILE,env,windowsHide:false,
 windowsVerbatimArguments:false,shell:false
})
child.once('error',()=>{report('launch-error');process.exit(5)})
if(!child.pid)return
const skin=new NativeSkin(child,data,report)
let stats=null,readers=0
function read(){
  if(skin.ended||readers>=3)return
  try{
    const python=fs.readFileSync(path.join(base,'python.txt'),'utf8').trim()
    if(!path.isAbsolute(python)||!fs.existsSync(python))return
    stats=cp.spawn(python,['-I','-B',path.join(base,'watch.py'),String(process.pid),data],{windowsHide:true,cwd:base,stdio:'ignore',shell:false})
    readers++
    stats.on('error',()=>{})
    stats.once('exit',()=>{if(!skin.ended)setTimeout(read,15000).unref()})
  }catch{}
}
const control=rl.createInterface({input:process.stdin,terminal:false})
control.on('line',key=>skin.dispatch(key))
child.once('exit',()=>{
  skin.stop();control.close();process.stdin.pause();report('closed')
  setTimeout(()=>process.exit(0),200)
})
// A local theme failure must never request closing the user's window.
process.on('uncaughtException',()=>{report('paused-error')})
process.on('unhandledRejection',()=>{report('paused-error')})
report('starting');read();void skin.poll()
