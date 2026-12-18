// Figure references are plain text. The two native composers share the same
// image tiles but differ in their scroll wrapper, preview action and role.
const figureRegion=':is([data-composer-attachments-row],[data-composer-attachments],[data-composer-attachments-scroll-container])'
const figureTile=':is(.composer-attachment-surface,[data-attachment-transition-target])'
const figurePath=figureRegion+' '+figureTile
function figureImages(base){
 const seen=new Set(),slots=[]
 for(const el of base.querySelectorAll(figurePath)){
   if(seen.has(el)||el.closest('[hidden],[inert],[aria-hidden=true],[data-visible-attachments=false],[contenteditable=true]'))continue
   const img=el.querySelector('img')
   if(!img&&!el.querySelector('[role=progressbar]'))continue
   if(!el.getClientRects().length||img&&(!img.getClientRects().length||img.closest('[hidden],[inert],.file-icon,[data-file-icon]')))continue
   if(img&&img.offsetWidth&&img.offsetHeight&&Math.max(img.offsetWidth,img.offsetHeight)<29)continue
   // A tile may contain a second span.composer-attachment-surface.
   seen.add(el);for(const child of el.querySelectorAll(figureTile))seen.add(child)
   slots.push({img,surface:el})
 }
 return slots
}
function figureWords(list){
 const items=list.map(({no,alias,custom})=>{
   const hints=[custom&&custom!==no?'第 '+no+' 张':'',alias].filter(Boolean)
   return '图 '+(custom||no)+(hints.length?'（'+hints.join('，')+'）':'')
 })
 return items.length<2?items.join(''):items.slice(0,-1).join('、')+' 和'+items.at(-1)
}
function makeFigures(base,editor,ui){
 const ctrl=new AbortController(),signal=ctrl.signal
 const fieldEditor=editor.localName==='textarea'
 const current=()=>ui.route??ui.id
 const draft=()=>fieldEditor?editor.value:editor.textContent
 const tag=(kind,cls,text)=>{const n=document.createElement(kind);n.className=cls;if(text)n.textContent=text;return n}
 const items=new Map(),rail=tag('lumi-figure-tools',''),chips=tag('div','lumi-fig-list')
 const picker=tag('lumi-figure-list',''),actions=tag('div','lumi-fig-actions')
 const label=tag('span','lumi-fig-hint','点蓝色图号可编辑')
 const heading=tag('span','lumi-fig-prompt','图号')
 picker.setAttribute('role','group');picker.setAttribute('aria-label','选择要引用的图片')
 rail.setAttribute('role','group');rail.setAttribute('aria-label','引用所选图片')
 let user='',busy=false,caret=null,editing=null,composing=false,frame=0,loaded=-1
 const inside=n=>n===editor||editor.contains(n)
 const active=()=>!signal.aborted&&editor.isConnected&&(fieldEditor?!editor.disabled&&!editor.readOnly:editor.isContentEditable)&&editor.offsetWidth&&
   !base.closest('[data-app-shell-active-page=false],[inert],[hidden],[aria-hidden=true]')&&ui.prefs.figures&&current()===user&&(!ui.sameRoute||ui.sameRoute())
 function action(title,cls,onClick,txt=title){
   const b=tag('button',cls,txt)
   b.type='button';b.setAttribute('aria-label',title);b.title=title
   b.addEventListener('pointerdown',e=>{e.stopPropagation();if(e.pointerType==='mouse')e.preventDefault()})
   b.addEventListener('mousedown',e=>{e.stopPropagation();e.preventDefault()})
   for(const ev of ['pointerup','mouseup','dblclick'])b.addEventListener(ev,e=>e.stopPropagation())
   for(const ev of ['keydown','keyup'])b.addEventListener(ev,e=>e.stopPropagation())
   b.addEventListener('click',e=>{
     e.stopPropagation();e.preventDefault()
     if(e.isTrusted&&active()&&!busy)onClick()
   })
   return b
 }
 function remember(){
   if(!items.size||busy||composing||document.activeElement!==editor)return
   if(fieldEditor){caret=editor.selectionEnd;return}
   const s=getSelection()
   if(!s?.rangeCount||!inside(s.focusNode))return
   // A selected passage is not consent to overwrite it. Keep it and place
   // the insertion immediately after it, regardless of selection direction.
   const r=s.getRangeAt(0)
   if(!inside(r.startContainer)||!inside(r.endContainer))return
   caret=r.cloneRange();caret.collapse(false)
 }
 function selected(){return [...items.values()].filter(x=>x.selected).sort((a,b)=>a.no-b.no)}
 function style(x){
   const text='图 '+(x.custom||x.no)
   x.b.textContent=text
   x.b.setAttribute('aria-pressed',String(x.selected))
   x.b.title=(x.selected?'取消选择':'选择')+figureWords([x])+'，可一次插入多个图号'
   x.b.setAttribute('aria-label','引用'+text+(x.alias?' '+x.alias:''))
 }
 function resetChoice(){
   editing=null
   for(const x of items.values()){x.selected=false;style(x)}
   render()
 }
 const cancel=action('取消选择','lumi-fig-clear',resetChoice,'取消')
 const insert=action('插入图号','lumi-fig-insert',insertHere)
 const insertAll=action('按顺序插入全部图号','lumi-fig-all',()=>{
   if(composing){ui.notice('请先结束输入法选词');return}
   remember()
   for(const x of items.values()){x.selected=true;style(x)}
   render();insertHere()
 },'全部插入')
 actions.append(cancel,insert)
 function choose(x){
   if(!items.has(x.img)||composing){if(composing)ui.notice('请先结束输入法选词');return}
   if(editing){ui.notice('请先保存或取消编辑');return}
   remember();x.selected=!x.selected;style(x);render()
 }
 function mount(n){
   if(n.isConnected)return
   const meter=base.querySelector(':scope>lumi-meter')
   if(meter)meter.after(n);else base.prepend(n)
 }
 function render(){
   const sel=selected()
   const all=[...items.values()].sort((a,b)=>a.no-b.no)
   if(!all.length){
     editing=null;chips.replaceChildren();rail.replaceChildren();rail.remove();picker.remove()
     return
   }
   if(!sel.length){
     editing=null;rail.replaceChildren();rail.remove();mount(picker)
   }else{
     picker.remove();mount(rail)
   }
   if(editing&&sel.includes(editing)&&rail.querySelector('input'))return
   const left=chips.scrollLeft
   editing=null;chips.replaceChildren()
   for(const x of all){
     const b=x.selected? action('修改图 '+(x.custom||x.no)+' 的编号和名称','lumi-fig-chip',()=>rename(x),figureWords([x])):
       action('选中'+figureWords([x]),'lumi-fig-pick',()=>choose(x),figureWords([x]))
     b.setAttribute('aria-pressed',String(x.selected))
     b.title=x.selected?'点按修改编号和名称，点缩略图角标取消':('选中'+figureWords([x])+'，可多选')
     chips.append(b)
   }
   insert.title='在光标处插入「'+figureWords(sel)+'」'
   if(!sel.length)picker.replaceChildren(heading,chips,tag('span','lumi-fig-hint','点图号多选 · 再点可编辑'),insertAll)
   else rail.replaceChildren(chips,label,actions)
   chips.scrollLeft=left
 }
 function rename(x){
   editing=x
   const num=tag('input','lumi-fig-num')
   num.type='text';num.inputMode='numeric';num.autocomplete='off';num.maxLength=4;num.value=String(x.custom||x.no)
   num.setAttribute('aria-label','图片编号');num.title='输入 1 到 9999，输入已有图号可对调'
   const field=tag('input','lumi-fig-name')
   field.type='text';field.maxLength=18;field.autocomplete='off';field.value=x.alias;field.placeholder='短名称（可选）'
   field.setAttribute('aria-label','图 '+x.no+' 的短名称')
   const other=index=>[...items.values()].find(y=>x!==y&&(y.custom||y.no)===index)
   const done=save=>{
     if(editing!==x||!active())return
     if(save){
       const v=num.value.normalize('NFKC').trim(),index=Number(v)
       if(!/^[0-9]{1,4}$/.test(v)||index<1){
         ui.notice('请输入 1 到 9999 之间的图号。')
         num.setAttribute('aria-invalid','true');num.focus();num.select();return
       }
       const swap=other(index)
       if(swap){
         const prior=x.custom||x.no
         swap.custom=prior===swap.no?0:prior
         style(swap)
       }
       x.custom=index===x.no?0:index
       x.alias=field.value.trim().replace(/\s+/g,' ').slice(0,18)
       if(x.used||swap?.used)ui.notice('图号或名称已修改，请核对草稿中的已有引用。',4300)
     }
     editing=null;style(x);render()
     chips.children[[...items.values()].sort((a,b)=>a.no-b.no).indexOf(x)]?.focus({preventScroll:true})
   }
   const no=action('取消命名','lumi-fig-clear',()=>done(false),'取消')
   const yes=action('保存图名','lumi-fig-insert',()=>done(true),'保存')
   num.addEventListener('input',()=>{
     if(num.hasAttribute('aria-invalid'))ui.notice('',0)
     num.removeAttribute('aria-invalid')
     const i=Number(num.value.normalize('NFKC').trim()),swap=other(i)
     yes.textContent=swap?'对调图号':'保存'
     yes.title=swap?'交换图 '+(x.custom||x.no)+' 和图 '+i+' 的编号，不移动原图':'保存编号和短名称'
     yes.setAttribute('aria-label',yes.title)
   })
   for(const input of [field,num]){
     input.addEventListener('keydown',e=>{
       e.stopPropagation()
       if(e.isComposing||e.keyCode===229)return
       if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();done(e.key==='Enter')}
     })
     for(const t of ['keyup','input','paste','pointerdown','mousedown','click'])input.addEventListener(t,e=>e.stopPropagation())
   }
   rail.replaceChildren(tag('span','lumi-fig-prompt','图'),num,field,no,yes)
   field.focus({preventScroll:true});field.select()
 }
 const imageKey=surface=>surface.getAttribute('data-attachment-transition-target')||surface.getAttribute('aria-label')||
   surface.querySelector('button:has(img)')?.getAttribute('aria-label')
 function remove(x){
   x.b.remove()
   x.surface.removeAttribute('data-lumi-figure-host')
 }
 function scan(){
   frame=0
   if(signal.aborted)return
   if(!ui.prefs.figures&&!ui.chat)return
   const slots=figureImages(base)
   if(ui.chat){
     const now=slots.filter(({img})=>img?.complete&&img.naturalWidth).length
     if(loaded!==now){loaded=now;ui.chatCount?.()}
   }
   if(!ui.prefs.figures||!active())return
   const exists=new Map(slots.map(s=>[s.img,s.surface]))
   let changed=false,warn=false
   for(const [img,x] of items){
     const surface=exists.get(img)
     if(x.surface===surface&&x.id===imageKey(surface)&&x.src===img.currentSrc&&img.complete&&img.naturalWidth)continue
     if(x.used||x.selected||x.custom)warn=true
     remove(x);items.delete(img);changed=true
   }
   slots.forEach(({img,surface},i)=>{
     if(!img?.complete||img.naturalWidth<1)return
     let x=items.get(img)
     if(!x){
       x={no:i+1,selected:false,alias:'',custom:0,surface,id:imageKey(surface),src:img.currentSrc,img,used:false}
       // A native HTML button cannot contain another interactive button.
       // Its badge is a label and the separate number strip handles picking.
       x.b=surface.closest('button,a[href]')?tag('span','lumi-fig-number'):
         action('图 '+x.no,'lumi-fig-number',()=>choose(x))
       x.b.setAttribute('data-lumi-figure','')
       items.set(img,x);style(x);changed=true
     }else if(x.no!==i+1){
       warn||=x.used||x.selected||!!x.custom;x.no=i+1;style(x);changed=true
     }
     if(!surface.contains(x.b)){
       if(getComputedStyle(surface).position==='static')surface.setAttribute('data-lumi-figure-host','')
       surface.append(x.b)
     }
   })
   const assigned=[...items.values()].map(x=>x.custom||x.no)
   if(new Set(assigned).size<assigned.length){
     // A newly attached image may now occupy a manually assigned number.
     // Recover unambiguous physical numbering. Never rewrite an existing draft.
     for(const x of items.values())if(x.custom){x.custom=0;style(x)}
     warn=true;changed=true
   }
   if(items.size&&!(selected().length?rail:picker).isConnected)changed=true
   if(changed){
     if(warn){
       editing=null
       if(items.size||draft().trim())ui.notice('图片已变更或换序，请核对草稿里的图号。',5300)
     }
     if(!items.size)caret=null
     render()
   }
 }
 function queue(){if(!frame&&(ui.prefs.figures||ui.chat)&&!signal.aborted)frame=requestAnimationFrame(scan)}
 function clear(){
   cancelAnimationFrame(frame);frame=0
   for(const x of items.values())remove(x)
   items.clear();editing=null;caret=null;composing=false;loaded=-1
   chips.replaceChildren();rail.replaceChildren();rail.remove();picker.replaceChildren();picker.remove()
 }
 function sync(){
   if(user!==current()||!ui.prefs.figures){clear();user=current()}
   queue()
 }
 async function insertHere(){
   const picked=selected(),token=user
   if(composing){ui.notice('请先结束输入法选词，再插入图号。');return}
   const valid=()=>{
     if(composing||token!==user||!active())return false
     const slots=figureImages(base)
     return picked.length>0&&picked.every(x=>slots[x.no-1]?.img===x.img&&slots[x.no-1]?.surface===x.surface&&items.get(x.img)===x&&x.img.complete&&x.img.naturalWidth>0&&x.src===x.img.currentSrc&&x.id===imageKey(x.surface))
   }
   if(!valid()){ui.notice('图片已变化，请重新核对图号。');queue();return}
   const text=figureWords(picked),prior=draft()
   busy=true
   try{
     const r=caret?.startContainer?.isConnected&&inside(caret.startContainer)?caret.cloneRange():null
     const check=()=>valid()&&draft()===prior&&document.activeElement===editor
     editor.focus({preventScroll:true})
     if(!check()){if(active())ui.notice('输入框已变化，请重新定位光标。');return}
     if(fieldEditor){
       const at=Number.isInteger(caret)?caret:prior.length
       if(at>prior.length||editor.maxLength>=0&&prior.length+text.length>editor.maxLength){
         ui.notice('输入位置已改变或内容过长，请重新定位光标。');return
       }
       editor.setRangeText(text,at,at,'end')
       editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertFromPaste',data:text}))
       await Promise.resolve()
       if(active()&&user===token&&valid()&&draft()===prior.slice(0,at)+text+prior.slice(at)){
         for(const x of picked)x.used=true
         resetChoice();caret=null
       }else if(active())ui.notice('请先核对输入框里的图号，流光不会自动重试。')
       return
     }
     const dest=r||document.createRange()
     if(!r){
       let tail=editor.lastElementChild
       if(tail?.localName!=='p')tail=editor
       const last=tail.lastChild
       if(last?.nodeName==='BR'&&(last===tail.firstChild||last.classList.contains('ProseMirror-trailingBreak')))dest.setStartBefore(last)
       else{dest.selectNodeContents(tail);dest.collapse(false)}
     }
     const prefix=document.createRange()
     prefix.selectNodeContents(editor);prefix.setEnd(dest.startContainer,dest.startOffset)
     const at=prefix.toString().length,s=getSelection()
     s.removeAllRanges();s.addRange(dest)
     await new Promise(resolve=>setTimeout(resolve,36))
     if(!s.isCollapsed||!inside(s.anchorNode)||!check()){ui.notice('未能定位光标，未插入图号。');return}
     prefix.setEnd(s.anchorNode,s.anchorOffset)
     if(prefix.toString().length!==at){ui.notice('光标已改变，未插入图号。');return}
     const clipboardData=new DataTransfer()
     clipboardData.setData('text/plain',text)
     editor.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}))
     await Promise.resolve()
     if(editor.textContent===prior)await new Promise(ok=>setTimeout(ok,150))
     if(!active()||user!==token)return
     const clean=t=>t.replace(/[\s\u200b]+/g,'')
     if(valid()&&clean(editor.textContent)===clean(prior.slice(0,at)+text+prior.slice(at))){
       for(const x of picked)x.used=true
       resetChoice();caret=null
     }else ui.notice('请先核对输入框里的图号，流光不会自动重试。',5200)
   }catch{if(active())ui.notice('图号插入未确认，请检查输入框。')}
   finally{busy=false;if(active())remember()}
 }
 const layout=new ResizeObserver(()=>{if(items.size||base.querySelector(figurePath))queue()})
 layout.observe(base)
 const changes=new MutationObserver(records=>{
   if(!ui.prefs.figures&&!ui.chat)return
   for(const m of records){
     if(inside(m.target)||rail.contains(m.target)||picker.contains(m.target)||m.target.closest?.('[data-lumi-figure]'))continue
     if(m.target.closest?.(figureRegion)){queue();return}
     if(m.type==='attributes')continue
     if([...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n===rail||n===picker||n.matches(figureRegion)||n.querySelector(figureRegion)))){queue();return}
   }
 })
 changes.observe(base,{subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset','aria-label','aria-hidden','hidden','data-visible-attachments','data-attachment-transition-target']})
 for(const type of ['load','error'])base.addEventListener(type,e=>{if(e.target.matches?.(figurePath+' img'))queue()},{signal,capture:true})
 editor.addEventListener('compositionstart',()=>{composing=true},{signal,capture:true})
 editor.addEventListener('compositionend',()=>{composing=false;remember()},{signal,capture:true})
 editor.addEventListener('input',()=>{
   if(items.size&&!busy&&!draft().trim())for(const x of items.values())x.used=false
 },{signal})
 document.addEventListener('selectionchange',remember,{signal})
 sync()
 return {sync,reset(){clear();sync()},destroy(){ctrl.abort();changes.disconnect();layout.disconnect();clear()}}
}
