// Figure references are plain text in the current Codex draft. Track the
// native thumbnails by identity. Never rename, upload, or reorder attachments.
function figureWords(list){
 const items=list.map(({no,alias})=>'图 '+no+(alias?'（'+alias+'）':''))
 return items.length<2?items.join(''):items.slice(0,-1).join('、')+' 和'+items.at(-1)
}
function makeFigures(base,editor,ui){
 const ctrl=new AbortController(),signal=ctrl.signal
 const selector='[data-composer-attachments-row] .composer-attachment-surface[role=button] img'
 const tag=(kind,cls,text)=>{const n=document.createElement(kind);n.className=cls;if(text)n.textContent=text;return n}
 const items=new Map(),rail=tag('lumi-figure-tools',''),chips=tag('div','lumi-fig-list')
 const label=tag('span','lumi-fig-hint','点图号命名'),actions=tag('div','lumi-fig-actions')
 rail.setAttribute('role','group');rail.setAttribute('aria-label','引用所选图片')
 let user='',busy=false,caret=null,editing=null,composing=false,frame=0
 const inside=n=>n===editor||editor.contains(n)
 const active=()=>!signal.aborted&&editor.isConnected&&editor.isContentEditable&&editor.offsetWidth&&
   !base.closest('[data-app-shell-active-page=false],[inert],[aria-hidden=true]')&&ui.prefs.figures&&ui.id===user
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
   const text='图 '+x.no
   x.b.textContent=text
   x.b.setAttribute('aria-pressed',String(x.selected))
   x.b.title=(x.selected?'取消选择':'选择')+text+(x.alias?' · '+x.alias:'')+'，可一次插入多个图号'
   x.b.setAttribute('aria-label','引用'+text+(x.alias?' '+x.alias:''))
 }
 function resetChoice(){
   editing=null
   for(const x of items.values()){x.selected=false;style(x)}
   render()
 }
 const cancel=action('取消选择','lumi-fig-clear',resetChoice,'取消')
 const insert=action('插入图号','lumi-fig-insert',insertHere)
 actions.append(cancel,insert)
 function render(){
   const sel=selected()
   if(!sel.length){
     editing=null;chips.replaceChildren();rail.replaceChildren();rail.remove()
     return
   }
   if(!rail.isConnected){
     const meter=base.querySelector(':scope>lumi-meter')
     if(meter)meter.after(rail);else base.prepend(rail)
   }
   if(editing&&sel.includes(editing)&&rail.querySelector('input'))return
   editing=null;chips.replaceChildren()
   for(const x of sel){
     const b=action('为图 '+x.no+' 命名','lumi-fig-chip',()=>rename(x),figureWords([x]))
     b.title='为图 '+x.no+' 命名'
     chips.append(b)
   }
   insert.title='在光标处插入「'+figureWords(sel)+'」'
   rail.replaceChildren(chips,label,actions)
 }
 function rename(x){
   editing=x
   const field=tag('input','lumi-fig-name')
   field.type='text';field.maxLength=18;field.value=x.alias;field.placeholder='例如  题目、代码、报错'
   field.setAttribute('aria-label','图 '+x.no+' 的短名称')
   const done=save=>{
     if(save)x.alias=field.value.trim().replace(/\s+/g,' ').slice(0,18)
     editing=null;style(x);render()
     chips.children[selected().indexOf(x)]?.focus({preventScroll:true})
   }
   const no=action('取消命名','lumi-fig-clear',()=>done(false),'取消')
   const yes=action('保存图名','lumi-fig-insert',()=>done(true),'保存')
   field.addEventListener('keydown',e=>{
     e.stopPropagation()
     if(e.isComposing||e.keyCode===229)return
     if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();done(e.key==='Enter')}
   })
   for(const t of ['keyup','paste','pointerdown','mousedown','click'])field.addEventListener(t,e=>e.stopPropagation())
   rail.replaceChildren(tag('span','lumi-fig-prompt','图 '+x.no),field,no,yes)
   field.focus({preventScroll:true});field.select()
 }
 function list(){
   return [...base.querySelectorAll(selector)].filter(img=>img.closest('[role=button]')?.getClientRects().length&&!img.closest('[hidden],[aria-hidden=true]'))
 }
 function scan(){
   frame=0
   if(!ui.prefs.figures||signal.aborted)return
   const imgs=list(),exists=new Set(imgs)
   let changed=false,warn=false
   for(const [img,x] of items){
     const surface=img.closest('[role=button]')
     if(exists.has(img)&&x.surface===surface&&x.id===surface?.getAttribute('aria-label')&&x.src===img.currentSrc&&img.complete&&img.naturalWidth)continue
     if(x.used||x.selected)warn=true
     x.b.remove();items.delete(img);changed=true
   }
   imgs.forEach((img,i)=>{
     if(!img.complete||img.naturalWidth<1)return
     const surface=img.closest('[role=button]')
     let x=items.get(img)
     if(!x){
       x={no:i+1,selected:false,alias:'',surface,id:surface.getAttribute('aria-label'),src:img.currentSrc,img,used:false}
       x.b=action('图 '+x.no,'lumi-fig-number',()=>{
         if(!items.has(img)||composing){if(composing)ui.notice('请先结束输入法选词');return}
         if(editing){ui.notice('请先保存或取消图名');return}
         remember();x.selected=!x.selected;style(x);render()
       })
       x.b.setAttribute('data-lumi-figure','')
       items.set(img,x);style(x);changed=true
     }else if(x.no!==i+1){
       warn||=x.used||x.selected;x.no=i+1;style(x);changed=true
     }
     if(!surface.contains(x.b))surface.append(x.b)
   })
   if(changed){
     if(warn){
       editing=null
       if(editor.textContent.trim()||selected().length)ui.notice('图片已变更或换序，请核对草稿里的图号。',5300)
     }
     if(!items.size)caret=null
     render()
   }
 }
 function queue(){if(!frame&&ui.prefs.figures&&!signal.aborted)frame=requestAnimationFrame(scan)}
 function clear(){
   cancelAnimationFrame(frame);frame=0
   for(const x of items.values())x.b.remove()
   items.clear();editing=null;caret=null;composing=false
   chips.replaceChildren();rail.replaceChildren();rail.remove()
 }
 function sync(){
   if(user!==ui.id||!ui.prefs.figures){clear();user=ui.id}
   if(ui.prefs.figures)queue()
 }
 async function insertHere(){
   const picked=selected(),token=user
   if(composing){ui.notice('请先结束输入法选词，再插入图号。');return}
   const valid=()=>{
     if(composing||token!==user||!active())return false
     const images=list()
     return picked.length>0&&picked.every(x=>images[x.no-1]===x.img&&items.get(x.img)===x&&x.img.complete&&x.img.naturalWidth>0&&x.src===x.img.currentSrc&&x.id===x.surface.getAttribute('aria-label'))
   }
   if(!valid()){ui.notice('图片已变化，请重新核对图号。');queue();return}
   const text=figureWords(picked),prior=editor.textContent
   busy=true
   try{
     const r=caret?.startContainer?.isConnected&&inside(caret.startContainer)?caret.cloneRange():null
     const check=()=>valid()&&editor.textContent===prior&&document.activeElement===editor
     editor.focus({preventScroll:true})
     if(!check()){if(active())ui.notice('输入框已变化，请重新定位光标。');return}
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
 const changes=new MutationObserver(records=>{
   if(!ui.prefs.figures)return
   for(const m of records){
     if(inside(m.target)||rail.contains(m.target)||m.target.closest?.('[data-lumi-figure]'))continue
     if(m.type==='attributes'&&!m.target.closest('[data-composer-attachments-row]'))continue
     if(m.target.closest?.('[data-composer-attachments-row]')||[...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.matches('[data-composer-attachments-row]')||n.querySelector('[data-composer-attachments-row]')))){queue();return}
   }
 })
 changes.observe(base,{subtree:true,childList:true,attributes:true,attributeFilter:['src','aria-label']})
 for(const type of ['load','error'])base.addEventListener(type,e=>{if(e.target.matches?.(selector))queue()},{signal,capture:true})
 editor.addEventListener('compositionstart',()=>{composing=true},{signal,capture:true})
 editor.addEventListener('compositionend',()=>{composing=false;remember()},{signal,capture:true})
 editor.addEventListener('input',()=>{
   if(items.size&&!busy&&!editor.textContent.trim())for(const x of items.values())x.used=false
 },{signal})
 document.addEventListener('selectionchange',remember,{signal})
 sync()
 return {sync,reset(){clear();sync()},destroy(){ctrl.abort();changes.disconnect();clear()}}
}
