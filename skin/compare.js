// Select TeX from the same visible reply. Ignore MathML's hidden fallback so
// one formula cannot be its own predecessor. No transcript text leaves the view.
function precedingTeX(shell,element){
 const message=clipMessage(shell,element)
 const main=element?.closest('.katex,.katex-error')||element?.closest('math')
 if(!message||!main)return ''
 let previous='',block=''
 const display=n=>!!n.closest('.katex-display,[data-math-display]')||n.matches('math[display=block]')
 for(const n of message.querySelectorAll(clipMath)){
   if(n===main)break
   if(n.parentElement?.closest(clipMath)||n.closest('[hidden],button,[aria-hidden=true]'))continue
   const source=clipFormula(n)
   if(!source?.known||!source.text?.trim()||source.text.length>6000)continue
   previous=clipTeX(source.text).tex
   if(display(n))block=previous
 }
 return display(main)?block||previous:previous
}
function selectedPair(text){
 const matches=[]
 const delimiter=/(?<!\\)(?:\\\[|\\\(|\$\$)/g
 let mark
 while((mark=delimiter.exec(text))){
   const end=mark[0]==='\\['?'\\]':mark[0]==='\\('?'\\)':'$$'
   const i=text.indexOf(end,delimiter.lastIndex)
   if(i<0)return null
   const value=text.slice(delimiter.lastIndex,i).trim()
   delimiter.lastIndex=i+end.length
   if(value)matches.push(value)
   if(matches.length>2)return null
 }
 if(matches.length===1||!matches.length){
   // Only split an explicit two-line alignment. Do not break nested matrices
   // or assume arbitrary lines of selected prose are a derivation.
   const source=matches[0]||text.trim()
   const alignment=/^\\begin\{(aligned|gathered|split|align\*?)\}([\s\S]+)\\end\{\1\}$/.exec(source)
   if(!alignment||/\\(?:begin|end)\{/.test(alignment[2]))return null
   const rows=alignment[2].split(/\\\\(?:\[[^\]]{1,20}\])?/).map(s=>s.replace(/(?<!\\)&/g,'').trim()).filter(Boolean)
   return rows.length===2&&rows.every(x=>x.length<=6000)?rows:null
 }
 return matches.length===2&&matches.every(x=>x.length<=6000)?matches:null
}
// Mark visible mathematical symbols, including their role in fractions,
// powers, indices, radicals and tables. This does not test equivalence.
function comparableMath(zone){
 const math=zone.querySelector('math')
 if(!math)return []
 const pieces=[]
 for(const el of math.querySelectorAll('mi,mn,mo,mtext,ms,mglyph')){
   const token=el.textContent.replace(/[\s\u2061-\u2064]/gu,'')
   if(!token||el.closest('annotation-xml,annotation,mphantom'))continue
   let suffix='',n=el
   while(n.parentElement&&n.parentElement!==math){
     const up=n.parentElement,kind=up.localName
     if(!['mrow','semantics','mstyle','mpadded'].includes(kind)){
       suffix+='/'+kind
       if(kind!=='msqrt')suffix+='.'+Array.prototype.indexOf.call(up.children,n)
     }
     n=up
   }
   pieces.push({el,key:el.localName+':'+token+'#'+(el.getAttribute('mathvariant')||'')+suffix})
 }
 return pieces
}
function compareSymbols(a,b){
 const m=a.length,n=b.length
 const left=new Uint8Array(m).fill(1),right=new Uint8Array(n).fill(1)
 let from=0,l=m,r=n
 while(from<l&&from<r&&a[from]===b[from]){left[from]=right[from]=0;from++}
 while(l>from&&r>from&&a[l-1]===b[r-1])left[--l]=right[--r]=0
 const rows=l-from,cols=r-from,stride=cols+1
 // Bound the dynamic program. For very large expressions retain the two
 // unchanged ends and show the entire changed middle as a single region.
 const broad=rows*cols>175000
 if(!broad&&rows&&cols){
   const table=new Uint16Array((rows+1)*stride)
   for(let i=1;i<=rows;i++)for(let j=1;j<=cols;j++){
     const at=i*stride+j
     table[at]=a[from+i-1]===b[from+j-1]?1+table[at-stride-1]:Math.max(table[at-stride],table[at-1])
   }
   let i=rows,j=cols
   while(i&&j){
     if(a[from+i-1]===b[from+j-1]){left[from+--i]=0;right[from+--j]=0}
     else if(table[(i-1)*stride+j]>=table[i*stride+j-1])i--
     else j--
   }
 }
 return {left,right,broad}
}
function makeComparison({inner,bar,footer,button,copy,ask},before,after){
 let timeout=0,valid=false
 const rows=[]
 const fallback=!before||!after
 const details=clipEl('details','edit-pair'),summary=clipEl('summary','','编辑两式的 LaTeX')
 details.append(summary)
 const hint=clipEl('p','hint pair-hint')
 hint.setAttribute('role','status')
 const view=clipEl('div','diff-view')
 for(const [i,title,value] of [[0,'上一步',before],[1,'这一步',after]]){
   const card=clipEl('section','pair-side side-'+i)
   const header=clipEl('div','section'),name=clipEl('strong','',title)
   const caption=clipEl('span','pair-state')
   header.append(name,caption)
   const viewport=clipEl('div','viewport'),zone=clipEl('div','equation'),error=clipEl('div','math-error')
   viewport.tabIndex=0;viewport.setAttribute('aria-label',title+'的公式，可横向滚动')
   viewport.setAttribute('role','region');viewport.append(zone,error);card.append(header,viewport);view.append(card)
   const field=clipEl('textarea','tex pair-code'),label=clipEl('label','pair-label',title)
   field.value=value;field.spellcheck=false;field.rows=2
   field.placeholder='在这里粘贴'+title+'的公式源码'
   field.setAttribute('aria-label',title+'的 LaTeX')
   field.addEventListener('input',e=>{
     clearTimeout(timeout);disable(true)
     if(!e.isComposing)timeout=setTimeout(draw,150)
   })
   field.addEventListener('compositionend',()=>{clearTimeout(timeout);timeout=setTimeout(draw,100)})
   label.append(field);details.append(label)
   rows.push({card,caption,zone,viewport,error,field})
 }
 const zoom=clipEl('div','zoom'),out=clipEl('output','amount'),scale=clipEl('input','scale')
 Object.assign(scale,{type:'range',min:'80',max:'320',value:'150',step:'10'})
 scale.setAttribute('aria-label','两式缩放')
 const smaller=button('缩小','minus',()=>resize(scale.valueAsNumber-20),'icon')
 const larger=button('放大','plus',()=>resize(scale.valueAsNumber+20),'icon')
 const reset=button('还原',null,()=>resize(150),'quiet')
 function resize(n){
   scale.value=String(n);const pct=scale.valueAsNumber
   for(const {zone} of rows)zone.style.setProperty('--formula-size',(pct*.18)+'px')
   out.textContent=pct+'%';scale.setAttribute('aria-valuetext',out.textContent)
   smaller.disabled=pct<=80;larger.disabled=pct>=320
 }
 scale.addEventListener('input',()=>resize(scale.valueAsNumber))
 zoom.append(smaller,scale,larger,out,reset)
 const switchOrder=button('交换顺序','move',()=>{
   const [x,y]=rows.map(z=>z.field.value)
   rows[0].field.value=y;rows[1].field.value=x;draw()
 },'quiet pair-switch')
 const text=()=>rows.map((row,i)=>(i?'这一步':'上一步')+'：\n\\['+clipTeX(row.field.value).tex+'\\]').join('\n\n')
 const send=button('追问变化项','ask',()=>{if(valid&&ask)ask(text())},'primary ask-pair')
 const copyPair=button('复制两式','copy',()=>{if(valid)copy(text(),copyPair)},'copy-pair')
 if(ask){
   view.setAttribute('data-ask','')
   view.addEventListener('click',e=>{
     if(!valid||!e.isTrusted||!e.target.closest?.('[data-changed]')||!getSelection()?.isCollapsed)return
     ask(text())
   })
 }
 function disable(flag){valid=!flag;copyPair.disabled=send.disabled=flag}
 function draw(){
   clearTimeout(timeout)
   let error=false
   for(const row of rows){
     const parsed=clipTeX(row.field.value)
     const issue=parsed.extra?'每个输入框只放一条公式。':clipRender(parsed.tex,row.zone)
     error||=!!issue
     row.error.textContent=issue;row.error.hidden=!issue;row.zone.hidden=!!issue
     row.field.setAttribute('aria-invalid',String(!!issue));row.caption.textContent=''
   }
   disable(error)
   if(error){hint.textContent='请在下方检查两条公式。修正后会自动对照。';details.open=true;return}
   const pairs=rows.map(r=>comparableMath(r.zone))
   const diff=compareSymbols(...pairs.map(set=>set.map(t=>t.key)))
   let matches=true
   for(const [i,mask] of [diff.left,diff.right].entries()){
     const pieces=pairs[i]
     let changed=0
     for(let j=0;j<mask.length;j++)if(mask[j]){
       pieces[j].el.setAttribute('data-changed','')
       if(ask)pieces[j].el.setAttribute('title','把两式带进逐段追问')
       changed++
     }
     rows[i].caption.textContent=changed?(i?'新式变化':'原式变化')+' · '+changed+' 个符号':'无新增标记'
     if(changed)matches=false
   }
   hint.textContent=diff.broad?'长公式仅标出首尾共同部分之间的变化范围。':matches?
     '可识别的符号与结构相同。仅供对照，不判断数学等价性。':
     (ask?'点彩色符号，可带着两式追问。':'暖色和青色分别标出两步的变化。')+'仅比较符号与结构，不判断推导正误。'
 }
 inner.append(view,zoom,hint,details)
 bar.append(switchOrder);footer.append(copyPair)
 if(ask)footer.append(send)
 draw();resize(150)
 if(fallback){details.open=true;rows[before?1:0].field.focus()}
 return ()=>clearTimeout(timeout)
}
