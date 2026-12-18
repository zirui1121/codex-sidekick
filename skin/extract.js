// Selection stays in this renderer. The host receives neither excerpts nor drafts.
const clipBody='[data-markdown-text-style="assistant-message"],[data-markdown-text-tone="user-message"],[data-user-message-bubble],[data-chatgpt-conversation-turn],[data-chatgpt-assistant-response],[data-chatgpt-selection-message-id],[data-message-author-role="user"],[data-message-author-role="assistant"]'
const clipMath='.katex,.katex-error,math'
// Work conversations use the same native form as ChatGPT, but intentionally
// omit data-chatgpt-composer. Restrict its fallback to actual composer forms.
const codexComposer='[data-codex-composer-root]:is([data-composer-placement=thread],[data-composer-placement=home])'
const dotComposer='[data-codex-composer-root][data-dot-composer]'
const chatComposer=':is([data-chatgpt-composer],form[data-thread-find-composer=true]:is([data-composer-placement=thread],[data-composer-placement=home])):not([data-codex-composer-root])'
const composerRoot=codexComposer+','+chatComposer+','+dotComposer
const chatEditor=':is(.ProseMirror[contenteditable]:not([contenteditable=false]),textarea:not([disabled],[readonly]))'
const clipEditor=codexComposer+' .ProseMirror[data-codex-composer=true][contenteditable=true],'+
  codexComposer+' [data-composer-body] .ProseMirror[contenteditable]:not([contenteditable=false]),'+chatComposer+' '+chatEditor+','+dotComposer+' '+chatEditor
function isChatEditor(editor,side){
 const root=editor.closest('[data-codex-composer-root]')
 if(!root)return !!editor.closest(chatComposer)
 if(root.matches(dotComposer))return true
 // ChatGPT Work can reuse the Codex editor on its new-chat screen. A
 // transcript's own source wins over a menu that was just switched.
 const home=root.dataset.composerPlacement==='home'
 const pane=root.closest('.thread-scroll-container,[data-app-action-timeline-scroll],[data-app-shell-active-page=true],main')
 if(!home&&pane){
   if(pane.querySelector('[data-response-update-thread]'))return false
   if(pane.querySelector('[data-chatgpt-conversation-turn],[data-chatgpt-assistant-response]'))return true
 }
 const mode=side?.sourceMode?.()
 if(home&&mode)return mode==='ChatGPT'
 if(!home&&side?.selectedSource?.())return side.selectedSource()==='ChatGPT'
 const hint=editor.querySelector('[data-placeholder]')?.getAttribute('data-placeholder')||editor.getAttribute('aria-label')||editor.getAttribute('data-placeholder')||''
 return /\bChatGPT\b/i.test(hint)||!mode&&root.hasAttribute('data-lumi-chat-root')
}
function nativeEditors(scope){
 return [...scope.querySelectorAll(clipEditor)].filter(e=>{
   if(e.closest(clipInactive+',lumi-figure-tools,dialog,[role=search]')||!e.getClientRects().length||e.offsetWidth<=1)return false
   const r=e.closest(composerRoot)
   if(r?.matches(dotComposer)&&e.closest('.reply-chain-composer,.reply-chain-panel,[data-floating],.reply-chain-focus-panel'))return false
   if(!r||r.matches(chatComposer)&&e.closest('[data-codex-composer-root]'))return false
   if(r.querySelector('[data-composer-body]')&&!e.closest('[data-composer-body]'))return false
   if(!r.matches('[data-chatgpt-composer]')&&!e.closest('[data-composer-body]')&&r.matches(chatComposer))return false
   if(e.localName==='textarea'&&r.querySelector('.ProseMirror[contenteditable]:not([contenteditable=false])')?.offsetWidth)return false
   return true
 })
}
const clipHomes=new WeakMap()
const clipInactive='[data-app-shell-active-page=false],[inert],[hidden],[aria-hidden=true]'
const clipLimit=24000
function clipRoute(shell,side,full=false,anchor=null){
 const info=side.clipInfo(full)
 const visible=nativeEditors(shell)
 const options=[]
 for(const editor of visible){
   const root=editor.closest(composerRoot)
   if(root.matches(dotComposer))continue
   const scope=root.closest('.thread-scroll-container,[data-app-action-timeline-scroll],[data-app-shell-active-page=true],main')||shell
   const pane=root.closest('[data-app-shell-active-page=true],[data-app-shell-main-pane],main')||scope
   if(anchor&&!scope.contains(anchor)&&!(visible.length===1&&pane.contains(anchor)))continue
   const chat=isChatEditor(editor,side)
   const source=chat?'ChatGPT':'Codex'
   const prop=chat?'data-chatgpt-selection-conversation-id':'data-response-update-thread'
   const response=anchor?.closest('['+prop+']')||scope.querySelector('['+prop+']')
   const raw=response?.getAttribute(prop)||(chat&&root.querySelector('[data-above-composer-conversation-id]')?.dataset.aboveComposerConversationId)||''
   const id=chat?raw.replace(/^chatgpt:/i,''):raw.replace(/^local:/i,'').toLowerCase()
   const active=info.keys.length===1?info.keys[0]:''
   // No conversation id exists on the native new-chat page. Only allow an
   // explicit manual destination bound to this one mounted editor instance.
   if(!anchor&&!info.keys.length&&!raw&&visible.length===1&&root.closest('[data-composer-placement=home]')){
     if(!clipHomes.has(editor))clipHomes.set(editor,Object.freeze({}))
     options.push({address:clipHomes.get(editor),source,title:'新聊天',editor,root,scope,pane,account:info.account,targets:info.targets,verified:true})
     continue
   }
   let address=''
   if(id&&id.length<=256&&(chat||/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)))address=source+'|'+id
   else if(!raw&&active.startsWith(source+'|')&&visible.length===1)address=active
   // A highlighted sidebar row can change before the transcript does.
   if(!address||info.keys.length>1||(active&&active!==address&&visible.length===1))continue
   const title=info.targets.find(t=>t.address===address)?.title||''
   options.push({address,source,title,editor,root,scope,pane,account:info.account,targets:info.targets,verified:!!id&&!!address})
 }
 return options.length===1?options[0]:null
}
function clipElement(n){return n?.nodeType===1?n:n?.parentElement}
function clipMessage(shell,node){
 const el=clipElement(node),start=el?.closest('.katex,.katex-error,math')||el
 if(!start||start.closest('input,textarea,[contenteditable=true],[data-codex-composer-root],'+chatComposer+',.sidebar-foreground,button,[role=button],lumi-clips,'+clipInactive))return null
 const region=start.closest(clipBody)
 return region&&shell.contains(region)?region:null
}
function clipRange(shell){
 const s=document.getSelection()
 if(!s||s.isCollapsed||s.rangeCount!==1)return
 const range=s.getRangeAt(0)
 const a=clipMessage(shell,range.startContainer),b=clipMessage(shell,range.endContainer)
 if(!a||!b||!(a===b||a.contains(b)||b.contains(a)))return
 return range
}
function clipFormula(el){
 if(!el)return null
 const node=el.closest('.katex,.katex-error')||el.closest('math')
 if(!node)return null
 const src=node.querySelector('annotation[encoding="application/x-tex" i],annotation[encoding="application/tex" i]')?.textContent
 if(src)return {text:src,known:true}
 if(node.classList.contains('katex-error'))return {text:node.textContent,known:true}
 return {text:node.querySelector('semantics>mrow')?.textContent||node.textContent,known:false}
}
// Walk only the selected message. Rendered math has two DOM representations,
// so export one TeX annotation for each intersected formula. Never clone images.
function clipText(range){
 const first=clipElement(range.startContainer),end=clipElement(range.endContainer)
 const whole=first?.closest(clipMath)
 if(whole&&whole.contains(end))return clipFormula(whole)
 const common=range.commonAncestorContainer
 const root=clipElement(common)?.closest('.katex,.katex-error,math')||common
 let text='',nodes=0,stop=false,unknown=false
 const newline=()=>{if(text&&!text.endsWith('\n'))text+='\n'}
 function collect(n){
   if(stop||!range.intersectsNode(n))return
   if(++nodes>12000||text.length>clipLimit){stop=true;return}
   if(n.nodeType===3){
     const a=range.startContainer===n?range.startOffset:0
     const b=range.endContainer===n?range.endOffset:n.length
     if(b-a>clipLimit){stop=true;return}
     text+=n.data.slice(a,b);return
   }
   if(n.nodeType!==1||n.matches('button,style,script,noscript,template,textarea,svg,select,input,[role=button],[hidden],[data-lumi-pin]'))return
   if(n.matches(clipMath)){
     const formula=clipFormula(n)
     if(!formula?.known)unknown=true
     if(formula?.text)text+=formula.known?'\\('+formula.text+'\\)':formula.text
     return
   }
   if(n.matches('[aria-hidden=true]'))return
   if(n.localName==='br'){text+='\n';return}
   const block=/^(p|div|li|h[1-6]|pre|tr|blockquote)$/.test(n.localName)
   if(block)newline()
   for(let c=n.firstChild;c&&!stop;c=c.nextSibling)collect(c)
   if(block)newline()
   else if(n.matches('td,th'))text+='\t'
 }
 collect(root)
 if(stop||text.length>clipLimit)return {error:'选段太长，请缩小范围后再试。'}
 return {text:text.replace(/^\n+|\n+$/g,''),uncertain:unknown}
}
function clipQuestions(entries){
 return entries.map(({quote,question},i)=>'【第 '+(i+1)+' 处】\n'+quote.replace(/^/gm,'> ')+'\n提问：'+question.trim()).join('\n\n')
}
// Deliberately use the native plain-text paste transaction. No system clipboard
// read/write, submit click, key simulation, text replacement, or retry on failure.
async function appendClip(editor,body,valid){
 if(!editor?.isConnected||!body.trim()||!valid())return false
 const field=editor.localName==='textarea'
 if(field?editor.disabled||editor.readOnly:!editor.isContentEditable)return false
 const before=field?editor.value:editor.textContent
 const occupied=!!before||!field&&editor.querySelector('[contenteditable=false],img,br:not(.ProseMirror-trailingBreak)')
 const addition=(occupied?'\n\n':'')+body
 editor.focus({preventScroll:true})
 if(!valid()||document.activeElement!==editor)return false
 if(field){
   if(editor.maxLength>=0&&before.length+addition.length>editor.maxLength)return false
   if(before!==editor.value)return false
   editor.setRangeText(addition,before.length,before.length,'end')
   editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertFromPaste',data:addition}))
 }else{
   const s=getSelection(),r=document.createRange()
   let tail=editor.lastElementChild
   if(tail?.localName!=='p')tail=editor
   const last=tail.lastChild
   if(last?.nodeName==='BR'&&(last.classList.contains('ProseMirror-trailingBreak')||last===tail.firstChild)){
     r.setStartBefore(last);r.collapse(true)
   }else{r.selectNodeContents(tail);r.collapse(false)}
   s.removeAllRanges();s.addRange(r)
   // ProseMirror updates its internal selection on selectionchange. After a
   // window snap, pasting in the same task can still use the old caret.
   await new Promise(resolve=>setTimeout(resolve,36))
   if(!valid()||document.activeElement!==editor||!s.isCollapsed||!editor.contains(s.anchorNode)||before!==editor.textContent)return false
   const prefix=document.createRange()
   prefix.selectNodeContents(editor);prefix.setEnd(s.anchorNode,s.anchorOffset)
   if(prefix.toString()!==before)return false
   const data=new DataTransfer()
   data.setData('text/plain',addition)
   editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,cancelable:true,bubbles:true}))
 }
 const normalize=t=>t.replace(/[\s\u200b]+/g,'')
 const expected=normalize(before+addition)
 const matches=()=>normalize(field?editor.value:editor.textContent)===expected
 // Most ProseMirror transactions are synchronous. Only keep the pending
 // state for asynchronous paste handlers when the edit isn't visible yet.
 await Promise.resolve()
 if(!matches())await new Promise(resolve=>setTimeout(resolve,160))
 return editor.isConnected&&valid()&&matches()
}
