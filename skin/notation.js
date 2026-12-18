// MathML is typeset offline by the bundled KaTeX. Source and preview are
// separate: a failed parse never changes the selected message or its original.
function clipTeX(raw){
 let s=String(raw).trim()
 const code=/^```(?:math|latex|tex)?[ \t]*\n([\s\S]+?)\n```$/i.exec(s)
 if(code)s=code[1].trim()
 else if(/^`[^`]+`$/.test(s))s=s.slice(1,-1).trim()
 for(const [lead,end] of [['\\[','\\]'],['\\(','\\)'],['$$','$$'],['$','$']]){
    if(!s.startsWith(lead))continue
    let at=lead.length
    while((at=s.indexOf(end,at))!==-1){
       let escapes=0
       for(let j=at-1;j>=0&&s[j]==='\\';j--)escapes++
       if(escapes%2){at+=end.length;continue}
       return {tex:s.slice(lead.length,at).trim(),extra:!!s.slice(at+end.length).trim()}
    }
    break
 }
 return {tex:s,extra:false}
}
function clipRender(tex,zone){
 const error=t=>{zone.replaceChildren();return t}
 if(!tex.trim())return error('输入要试排的公式。')
 if(tex.length>6000)return error('公式超过 6,000 个字符，请分段试排。')
 if(/\\(?:includegraphics|href|url|html\w*|class|style|require|unicodechar|(?:x|e|g)?def|(?:re)?newcommand|providecommand|let|futurelet|global|catcode|csname|loop|write|input|label|tag|ref)(?![a-zA-Z])/.test(tex))
   return error('试排仅支持数学内容，请移除外部引用、标签或自定义命令。')
 try{
   const out=document.createElement('div')
   lumiTeX().render(tex,out,{output:'mathml',displayMode:true,trust:false,throwOnError:true,
     strict:'ignore',maxExpand:320,maxSize:18,globalGroup:false,macros:Object.create(null)})
   const math=out.querySelector('math')
   if(!math||math.querySelector('annotation-xml,[href],[src],merror'))return error('这条公式需要其他排版方式。可修改下方源码重试。')
   // Chromium can give APPLY FUNCTION zero spacing, so the x in x sin x
   // touches the operator. Preserve MathML arity and all original annotations.
   for(const op of math.querySelectorAll('mrow>mo')){
     if(op.textContent!=='\u2061')continue
     const fn=op.previousElementSibling
     if(fn?.localName!=='mi')continue
     if(fn.previousElementSibling?.localName==='mi'){
       const gap=document.createElementNS(math.namespaceURI,'mspace')
       gap.setAttribute('width','0.16em');fn.before(gap)
     }
     op.setAttribute('rspace','0.15em')
   }
   math.setAttribute('display','block')
   zone.replaceChildren(math);return ''
 }catch(e){
   const at=Number.isSafeInteger(e?.position)?'第 '+(e.position+1)+' 个字符附近':'这段源码'
   return error(at+'无法排版，请检查括号和命令。原文仍可复制。')
 }
}
function makeNotation(ui,source){
 const {inner,bar,footer,button,copy,ask}=ui
 const raw=source.text,original=clipTeX(raw)
 const zone=clipEl('div','equation'),view=clipEl('div','viewport')
 const warn=clipEl('p','math-error'),zoom=clipEl('div','zoom'),num=clipEl('output','amount')
 warn.setAttribute('role','status')
 view.tabIndex=0;view.setAttribute('role','region');view.setAttribute('aria-label','放大的公式，可左右滚动')
 view.append(zone,warn)
 const field=clipEl('textarea','tex')
 field.value=original.tex;field.spellcheck=false;field.rows=3;field.wrap='soft'
 field.setAttribute('aria-label','LaTeX 源码，修改仅作用于预览')
 const scale=clipEl('input','scale')
 Object.assign(scale,{type:'range',min:'80',max:'320',step:'10',value:'160'})
 scale.setAttribute('aria-label','公式预览缩放')
 let rendering=0,panning=null,clean=false,modified=false
 const less=button('缩小','minus',()=>set(scale.valueAsNumber-20),'icon'),more=button('放大','plus',()=>set(scale.valueAsNumber+20),'icon')
 const reset=button('还原',null,()=>set(160),'quiet')
 function set(value){
    const w=view.scrollWidth,center=(view.scrollLeft+view.clientWidth*.5)/Math.max(w,1)
    scale.value=String(value);const pct=scale.valueAsNumber
    num.textContent=pct+'%';scale.setAttribute('aria-valuetext',num.textContent)
    zone.style.setProperty('--formula-size',(pct*.18)+'px');less.disabled=pct<=80;more.disabled=pct>=320
    if(w>view.clientWidth+1)view.scrollLeft=Math.max(0,center*view.scrollWidth-view.clientWidth*.5)
    view.toggleAttribute('data-wide',view.scrollWidth>view.clientWidth+1)
    if(!original.extra)hint.textContent=view.hasAttribute('data-wide')?'拖动公式可横向查看。修改源码只影响预览。':'可直接修改源码试排，原回复保持不变。'
 }
 scale.addEventListener('input',()=>set(scale.valueAsNumber))
 zoom.append(less,scale,more,num,reset)
 view.addEventListener('pointerdown',e=>{
   if(e.button||view.scrollWidth<=view.clientWidth||e.pointerType!=='mouse')return
   e.preventDefault();view.setPointerCapture(e.pointerId);panning=[e.clientX,view.scrollLeft]
 })
 view.addEventListener('lostpointercapture',()=>{panning=null})
 view.addEventListener('pointermove',e=>{if(panning&&view.hasPointerCapture(e.pointerId))view.scrollLeft=panning[1]+panning[0]-e.clientX})
 const sub=clipEl('div','subhead'),restore=button('恢复原文','reset',()=>{
    field.value=original.tex;modified=false;draw();field.focus()
 },'quiet')
 sub.append(clipEl('span','','LaTeX 源码'),restore)
 const hint=clipEl('p','hint')
 const latex=button('复制 LaTeX','copy',()=>copy(field.value.trim(),latex),'primary')
 const originalCopy=button('复制原文',null,()=>copy(raw,originalCopy))
 const question=button('追问公式','ask',()=>ask('\\['+field.value.trim()+'\\]'))
 const pairActions=clipEl('div','pair-actions')
 if(ui.compare){
   const {previous,start,hold}=ui.compare
   pairActions.append(
     button(previous?'与上一步对照':'输入另一式','compare',()=>start(field.value.trim()),'pair-start'),
     button('设为上一步','pin',()=>hold(field.value.trim()),'quiet pair-hold'))
 }
 function blockQuestions(flag){
   question.disabled=flag
   for(const control of pairActions.children)control.disabled=flag
 }
 function draw(){
   clearTimeout(rendering)
   clean=source.known!==false||modified
   const error=clean?clipRender(field.value,zone):'没有找到原始 LaTeX。下面只显示可见文字，请核对后自行编辑。'
   if(!clean)zone.replaceChildren()
   warn.textContent=error;warn.hidden=!error;zone.hidden=!!error
   field.setAttribute('aria-invalid',String(!!error))
   latex.disabled=!clean||!field.value.trim()
   blockQuestions(!!error)
   restore.disabled=field.value===original.tex&&!modified
   hint.textContent=original.extra?'只试排第一个完整公式。复制原文会保留选中的其余文字。':'可直接修改源码试排，原回复保持不变。'
   set(scale.valueAsNumber)
 }
 field.addEventListener('input',e=>{
    modified=true;clearTimeout(rendering);blockQuestions(true)
    if(!e.isComposing)rendering=setTimeout(draw,140)
 })
 field.addEventListener('compositionend',()=>{clearTimeout(rendering);rendering=setTimeout(draw,110)})
 inner.append(view,zoom)
 if(ui.compare)inner.append(pairActions)
 inner.append(sub,field,hint)
 if(ask)bar.append(question)
 footer.append(originalCopy,latex)
 draw()
 return ()=>clearTimeout(rendering)
}
