// In Dot, punctuation next to a date can leave literal paired ** markers.
// Custom highlights preserve the selectable text, React nodes and clipboard.
function dotEmphasis(scroll){
 if(!scroll||!globalThis.Highlight||!globalThis.CSS?.highlights||matchMedia('(forced-colors:active)').matches)return
 const text='lumi-dot-emphasis',mark='lumi-dot-marker',words=new Highlight(),markers=new Highlight()
 const targets='.message-row:not(.self) .message-text'
 const tracked=new Map(),visible=new Set()
 let timer=0
 CSS.highlights.set(text,words);CSS.highlights.set(mark,markers)
 function drop(el){
   for(const [group,range] of tracked.get(el)||[])group.delete(range)
   tracked.delete(el)
 }
 function paint(el){
   drop(el)
   if(!scroll.contains(el)||!visible.has(el))return
   const ranges=[],walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
   function add(group,node,start,len){
     const range=document.createRange()
     range.setStart(node,start);range.setEnd(node,start+len)
     ranges.push([group,range]);group.add(range)
   }
   let node
   while((node=walker.nextNode())&&ranges.length<90){
     if(!node.data.includes('**')||node.parentElement.closest('pre,code,kbd,a,math,.katex,button,[contenteditable=true],strong,[hidden]'))continue
     for(const m of node.data.matchAll(/(^|[^*\\])\*\*([^\r\n*]{1,120})\*\*(?!\*)/gu)){
       if(!m[2].trim()||ranges.length>=90)continue
       const i=m.index+m[1].length
       add(markers,node,i,2);add(words,node,i+2,m[2].length);add(markers,node,i+2+m[2].length,2)
     }
   }
   if(ranges.length)tracked.set(el,ranges)
 }
 const view=new IntersectionObserver(list=>{
   for(const {target,isIntersecting} of list){
     if(isIntersecting&&scroll.contains(target)){visible.add(target);paint(target)}
     else{visible.delete(target);drop(target)}
   }
 },{root:scroll,rootMargin:'120px'})
 function visit(n,joining){
   if(n.nodeType!==1||n.matches('[data-lumi-pin]'))return
   const group=n.matches('.message-text')?[n]:n.querySelectorAll('.message-text')
   for(const el of group){
     if(joining&&el.matches(targets))view.observe(el)
     else{visible.delete(el);view.unobserve(el);drop(el)}
   }
 }
 visit(scroll,true)
 const queue=new Set()
 const observer=new MutationObserver(records=>{
   for(const m of records){
     if(m.type==='childList'){
       for(const n of m.removedNodes)visit(n,false)
       for(const n of m.addedNodes)visit(n,true)
     }
     const el=(m.target.nodeType===1?m.target:m.target.parentElement)?.closest('.message-text')
     if(visible.has(el))queue.add(el)
   }
   if(!timer&&queue.size)timer=setTimeout(()=>{timer=0;queue.forEach(paint);queue.clear()},220)
 })
 observer.observe(scroll,{subtree:true,childList:true,characterData:true})
 return ()=>{
   clearTimeout(timer);observer.disconnect();view.disconnect();tracked.clear();queue.clear();visible.clear()
   CSS.highlights.delete(text);CSS.highlights.delete(mark)
 }
}
// Dot owns two nested thread panes. Its scrollport and the composer footer
// can be siblings, and the native header can float above the scrollport.
function attachDot(room,pane,root){
 const shells=[]
 for(let parent=room.parentElement;parent&&!parent.matches('.shell-debug-panel-margins');parent=parent.parentElement){
   if(parent.matches('.messaging-root')){
     shells.push(parent);parent.setAttribute('data-lumi-dot-shell','')
   }
   if(parent.matches('[data-app-shell-active-page],[data-app-shell-main-pane]'))break
 }
 const footer=root.closest('.conversation-footer')||root.closest('.composer-wrap')||root
 const scroll=pane.matches('.messages-scroll,[data-role=messages-scroll]')?pane:null
 const view=scroll?.closest('.conversation-viewport')
 const clearEmphasis=dotEmphasis(scroll)
 let frame=0,list=null,extra=0,nearEnd=false,closed=false,delta=0
 room.setAttribute('data-lumi-dot','')
 root.setAttribute('data-lumi-dot-input','')
 footer.setAttribute('data-lumi-dot-footer','')
 if(scroll){
   nearEnd=scroll.scrollHeight-scroll.clientHeight-scroll.scrollTop<28
   scroll.setAttribute('data-lumi-dot-scroll','')
 }
 function atEnd(){return scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<28}
 function remember(){if(scroll)nearEnd=atEnd()}
 function layout(){
   frame=0
   if(closed||!scroll?.isConnected||!footer.isConnected||document.hidden)return
   const next=scroll.querySelector('.message-list')
   if(next!==list){
     if(list)sizes.unobserve(list)
     list=next
     if(list)sizes.observe(list)
   }
   // Clip only the overlap. Native builds that already place the composer
   // below the scrollport have no overlap and receive no extra gap.
   const r=scroll.getBoundingClientRect(),f=footer.getBoundingClientRect()
   const scale=r.height/Math.max(1,scroll.offsetHeight)||1
   const overlap=Math.max(0,Math.min(scroll.clientHeight-28,Math.ceil((r.bottom-f.top)/scale)))
   const end=nearEnd||atEnd()
   if(overlap!==delta){
     delta=overlap
     scroll.style.setProperty('--lumi-dot-cover',overlap+'px')
   }
   const tail=list?.lastElementChild
   let needed=0
   if(tail&&overlap){
     // Subtract existing native padding. Never double a host-provided inset.
     const after=scroll.scrollHeight-scroll.scrollTop+(r.top-tail.getBoundingClientRect().bottom)/scale-extra
     needed=Math.max(0,Math.min(overlap+12,Math.round(overlap+12-after)))
   }
   if(extra!==needed){
     extra=needed
     scroll.style.setProperty('--lumi-dot-gap',extra+'px')
   }
   if(end&&!atEnd()&&document.getSelection()?.isCollapsed!==false)scroll.scrollTop=scroll.scrollHeight
   remember()
 }
 function queue(){if(!frame&&!closed)frame=requestAnimationFrame(layout)}
 const sizes=new ResizeObserver(queue)
 const watch=new MutationObserver(queue)
 if(scroll){
   sizes.observe(scroll);sizes.observe(footer)
   if(view)sizes.observe(view)
   scroll.addEventListener('scroll',remember,{passive:true})
   watch.observe(scroll,{childList:true})
   document.addEventListener('visibilitychange',queue)
   queue()
 }
 return {destroy(){
   closed=true;cancelAnimationFrame(frame);sizes.disconnect();watch.disconnect();clearEmphasis?.()
   scroll?.removeEventListener('scroll',remember)
   document.removeEventListener('visibilitychange',queue)
   room.removeAttribute('data-lumi-dot')
   for(const parent of shells)parent.removeAttribute('data-lumi-dot-shell')
   root.removeAttribute('data-lumi-dot-input')
   footer.removeAttribute('data-lumi-dot-footer')
   scroll?.removeAttribute('data-lumi-dot-scroll')
   scroll?.style.removeProperty('--lumi-dot-cover')
   scroll?.style.removeProperty('--lumi-dot-gap')
 }}
}
