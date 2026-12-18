'use strict'
// The renderer only chooses between these bundled, offline environments.
// Numeric ids are also used by the fragment shader, independent of presentation order.
const scenes=Object.freeze([
  {id:'classic',kind:0,title:'经典流光',short:'经典',file:'abyss.webp',hint:'深蓝光带 · 3.1 原版',defaults:{brightness:90,highlights:130,flow:100}},
  {id:'crystal',kind:1,title:'深海蓝晶',short:'蓝晶',file:'crystal.webp',hint:'蓝宝石切面 · 移动反光',defaults:{brightness:95,highlights:115,flow:90}},
  {id:'ocean',kind:2,title:'月下深海',short:'深海',file:'ocean.webp',hint:'水面波光 · 月光透射',defaults:{brightness:95,highlights:115,flow:95}},
  {id:'tide',kind:3,title:'琉璃潮汐',short:'潮汐',file:'tide.webp',hint:'水下光束 · 琉璃折射',defaults:{brightness:85,highlights:110,flow:90}},
  {id:'aurora',kind:4,title:'极夜之光',short:'极光',file:'aurora.webp',hint:'青紫极光 · 雪山倒影',defaults:{brightness:90,highlights:105,flow:85}}
])
const sceneOf=id=>scenes.find(s=>s.id===id)||scenes[0]
const pct=(n,min,max,standard)=>Number.isFinite(n)?Math.max(min,Math.min(max,Math.round(n))):standard
function values(source,fallback){
 return {brightness:pct(source?.brightness,45,145,fallback.brightness),
         highlights:pct(source?.highlights,0,200,fallback.highlights),
         flow:pct(source?.flow,0,200,fallback.flow)}
}
function options(p){
 const {id}=sceneOf(p?.scene)
 const looks=Object.fromEntries(scenes.map(s=>[s.id,values(p?.looks?.[s.id],s.defaults)]))
 // Old files had three global sliders. Treat those as the classic preset.
 looks[id]=values(p,looks[id])
 return {period:['7','30','all'].includes(p?.period)?p.period:'7',
   height:pct(p?.height,0,540,0),compact:p?.compact===true,smooth:p?.smooth!==false,eco:p?.eco===true,
   ...looks[id],spectrum:p?.spectrum!==false,scene:id,looks,
   interactive:p?.interactive!==false,dimLong:p?.dimLong!==false,respond:p?.respond!==false,
   follow:p?.follow!==false,autoEco:p?.autoEco!==false,quota:p?.quota!==false,
   paste:p?.paste!==false,pins:p?.pins!==false,unified:p?.unified!==false,
   questions:p?.questions!==false,transfer:p?.transfer!==false,formulas:p?.formulas!==false,
   reference:p?.reference!==false,figures:p?.figures!==false,compare:p?.compare!==false,rounds:p?.rounds!==false,
   estimates:p?.estimates!==false,chatBudget:[8,16,32,64,128,200,256,400,512,1000].includes(p?.chatBudget)?p.chatBudget:0}
}
// A secondary window can have a previous preference snapshot during a drag.
// Merge only edits made in that window, never the rest of its stale copy.
function mergeOptions(saved,before,after){
 const x=options(saved),a=options(before),b=options(after)
 for(const k of ['period','height','compact','smooth','eco','spectrum','scene','interactive','dimLong','respond','follow','autoEco','quota','paste','pins','unified','questions','transfer','formulas','reference','figures','compare','rounds','estimates','chatBudget']){
   if(b[k]!==a[k])x[k]=b[k]
 }
 for(const {id} of scenes)for(const k of ['brightness','highlights','flow']){
   if(b.looks[id][k]!==a.looks[id][k])x.looks[id][k]=b.looks[id][k]
 }
 return Object.assign(x,x.looks[x.scene])
}
module.exports={scenes,sceneOf,options,mergeOptions}
