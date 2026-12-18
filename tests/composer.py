"""Offline integration test for the bundled skin. No account, native profile or clipboard."""
from pathlib import Path
import re
import argparse
import subprocess
from playwright.sync_api import sync_playwright, expect

here = Path(__file__).resolve().parent
args = argparse.ArgumentParser()
args.add_argument('--channel', default='chrome')
args.add_argument('--quick', action='store_true')
args.add_argument('--shots', type=Path)
opt = args.parse_args()
expect.set_options(timeout=3200)
source = subprocess.check_output(
    ['node','-e',"process.stdout.write(require('./skin/bundle.cjs').init({scene:'aurora',eco:true}))"],
    cwd=here.parent).decode('utf8')
# A lexical location in this offline document only. No changes to the production origin check.
launch = """()=>{const location={origin:'app://-',pathname:'/index.html'};return """ + source + "}"
fixture = """<!doctype html>
<html lang="zh-CN" data-codex-window-type="electron" data-theme="dark">
<head><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;background:#0b162b;color:#ecf3fd;font:15px/1.65 "Segoe UI Variable Text","Microsoft YaHei UI",sans-serif}
main{margin:auto;width:min(760px,95vw);padding-block:25px;display:flex;flex-direction:column;height:100vh;justify-content:end}
h2{font-weight:600;font-size:21px;margin:14px 0}p{margin:0}
aside{font-size:12px;color:#b6cbe0;margin:0 0 auto;padding-bottom:15px}
button,textarea{color:inherit;background:none;font:inherit;cursor:pointer;border:none}
[data-composer-placement]{flex:none;display:flex;flex-direction:column;gap:6px;position:relative;min-width:0}
[data-composer-body]{padding:13px 16px;position:relative}
[data-composer-surface-variant]{background:#283448;border-radius:23px}
[data-composer-input-layout]{padding-top:4px;min-height:36px}
[contenteditable],textarea{outline:0;min-height:28px;width:100%;display:block;font-size:15px;white-space:pre-wrap}
.foot{display:flex;justify-content:space-between;align-items:center;font-size:13px}
.send{width:30px;height:30px;background:#e9f2ff;color:#16253a;font-size:20px;border-radius:50%;line-height:1}
.reply{margin:10px 0 26px} [data-markdown-text-style]{font-size:var(--markdown-font-size,15px);line-height:var(--markdown-line-height,1.6);--markdown-host-font-size:15px}
.turn-action-controls{display:flex;align-items:center;height:30px;color:#afc4df;font-size:13px;margin-top:8px}
[hidden]{display:none!important} [data-composer-attachments]{display:flex;gap:10px;overflow-x:auto;scrollbar-width:none}
[data-composer-attachments-row]{display:flex;gap:10px}
.composer-attachment-surface{display:block;position:relative;width:92px;height:78px;flex:none;padding:0}
.composer-attachment-surface img{display:block;width:100%;height:100%;border-radius:12px;object-fit:cover}
.remove{position:absolute;right:0;top:0;background:#163048;color:white;border-radius:50%;font-size:14px;padding:0;width:20px;height:20px}
</style></head>
<body><div class="shell-debug-panel-margins"><main class="thread-scroll-container" data-app-shell-active-page="true">
<aside>流光 · 离线测试样例</aside><article></article><section></section>
</main></div></body></html>"""
setup = r"""()=>{
const $=s=>document.querySelector(s),el=(t,attrs={},text='')=>{
 const n=document.createElement(t)
 for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v)
 if(text)n.textContent=text
 return n
}
window.submitted=0;window.opened=0;window.pasted=0
window.uid='a0a0a0a0-0000-4111-8444-012345678910'
window.skin=()=>window.__lumiNativeStyle3
window.renderPage=(mode,kind='modern')=>{
 const chat=mode!=='codex',field=mode==='textarea'
 const reply=el('div',chat?{'data-chatgpt-assistant-response':'','data-final-response':'','data-chatgpt-search-message-ids':'msg1'}:
 {'data-response-update-thread':uid,'data-response-update-turn':'turn1','data-response-update-item':'msg1','data-completed-response-item':'','data-final-response':'true'})
 const body=el('div',chat?{'data-chatgpt-selection-conversation-id':uid,'data-chatgpt-selection-message-id':'msg1'}:{})
 const markdown=el('div',{'data-markdown-text-style':'assistant-message',class:'markdown'})
 markdown.append(el('p',{},'先对照两张图中的取值范围，再逐步检查计算过程。'))
 body.append(markdown)
 const bar=el('div',{class:'turn-action-controls'})
 bar.append(el('button',{type:'button'},'复制'),el('button',{type:'button'},'朗读'))
 reply.append(body,bar)
 const turn=el('div',chat?{'data-chatgpt-conversation-turn':'true','data-chatgpt-conversation-turn-id':'turn1'}:{})
 turn.append(reply)
 $('article').replaceChildren(el('h2',{},'看图复习'),turn)
 const root=el('form',{'data-composer-placement':'thread',...(chat?
 {'data-thread-find-composer':'true',...(mode==='work'?{}:{'data-chatgpt-composer':''})}:{'data-codex-composer-root':''})})
 root.onsubmit=e=>{e.preventDefault();submitted++}
 if(chat)root.append(el('div',{'data-above-composer-conversation-id':uid}))
 const surface=el('div',{'data-composer-surface-variant':'default'})
 const container=el('div',{'data-composer-body':''})
 const area=el('div',{'data-composer-attachments':'','data-visible-attachments':'true'})
 const row=el('div',{'data-composer-attachments-row':''})
 if(kind!=='flat')area.append(row)
 const layout=el('div',{'data-composer-input-layout':'default'})
 const edit=field?el('textarea',{},'原有草稿'):el('div',{class:'ProseMirror',contenteditable:'true',...(!chat?{'data-codex-composer':'true'}:{})})
 if(!field)edit.append(el('p',{},'原有草稿'))
 edit.addEventListener('paste',e=>{
   const text=e.clipboardData?.getData('text/plain')
   if(!text)return
   e.preventDefault();pasted++
   const r=getSelection().getRangeAt(0)
   if(!edit.contains(r.startContainer)||!r.collapsed)throw Error('unsafe paste')
   const n=document.createTextNode(text)
   r.insertNode(n);r.setStartAfter(n);r.collapse(true)
   edit.dispatchEvent(new InputEvent('input',{bubbles:true,data:text}))
 })
 const foot=el('div',{class:'foot'})
 foot.append(el('button',{type:'button'},'＋'),el('span',{},'6.3 Astra  ·  Pro'),el('button',{type:'submit',class:'send'},'↑'))
 layout.append(edit);container.append(area,layout,foot);surface.append(container);root.append(surface)
 $('section').replaceChildren(root)
 window.refs={root,edit,row:kind==='flat'?area:row,reply,body,bar,area,layout}
}
window.addImage=(style='modern',i=1)=>{
 const outer=el(style==='button'?'button':'div',{class:'composer-attachment-surface',...(style==='legacy'?{role:'button','aria-label':'预览 '+i}:{'data-attachment-transition-target':String(i)})})
 if(style==='button')outer.type='button'
 const img=el('img',{alt:'题目 '+i})
 img.src=window.images[i%2]
 if(style==='modern'){
   outer.removeAttribute('data-attachment-transition-target')
   const preview=el('button',{type:'button','aria-label':'image-'+i+'.webp',style:'padding:0;display:block;width:100%;height:100%'})
   const box=el('span',{class:'composer-attachment-surface'})
   box.append(img);preview.append(box);outer.append(preview)
 }
 else outer.append(img)
 outer.addEventListener('click',()=>opened++)
 if(style!=='button'){
   const del=el('button',{type:'button',class:'remove','aria-label':'删除图片 '+i},'×')
   del.onclick=e=>{e.stopPropagation();outer.remove()}
   outer.append(del)
 }
 refs.row.append(outer)
}
window.at=(a=2,b=2)=>{
 const e=refs.edit;e.focus()
 if(e.localName==='textarea')e.setSelectionRange(a,b)
 else getSelection().setBaseAndExtent(e.firstChild.firstChild,a,e.firstChild.firstChild,b)
}
}"""


def exercise(browser, width):
    import base64
    ctx = browser.new_context(offline=True, locale='zh-CN', viewport={'width':width,'height':704})
    page = ctx.new_page()
    page.set_default_timeout(3800)
    js, get = page.evaluate, page.locator
    errors = []
    page.on('pageerror', lambda e:errors.append(str(e)))
    page.on('request',lambda r:errors.append('network') if r.url.startswith('http') else None)
    page.set_content(fixture)
    js(setup)
    js("x=>window.images=x",['data:image/webp;base64,'+base64.b64encode(
        (here.parent/'skin'/(x+'.webp')).read_bytes()).decode() for x in ('crystal','aurora')])
    js("renderPage('codex');addImage('legacy');addImage('modern',2)")
    js(launch)
    page.wait_for_timeout(290)
    counts = [get('lumi-meter').count(), get('[data-lumi-figure]').count()]
    js("renderPage('chat');addImage('modern');addImage('modern',2)")
    page.wait_for_timeout(290)
    counts.extend([get('lumi-meter').count(), get('[data-lumi-figure]').count()])
    print('Codex and ChatGPT [meter, image buttons]',counts,'errors',errors,flush=True)
    assert counts == [1,2,1,2] and not errors
    expect(get('.source-badge')).to_have_text('ChatGPT')
    expect(get('lumi-grip')).to_have_count(1)
    expect(get('.desk-pins')).to_be_visible()
    expect(get('.desk-tasks')).to_be_visible()
    expect(get('.desk-limits')).to_be_visible()
    expect(get('.type-button')).to_be_visible()
    expect(get('.appearance')).to_be_visible()
    def shot(name):
        if opt.shots:
            opt.shots.mkdir(exist_ok=True,parents=True)
            page.wait_for_timeout(170)
            page.screenshot(path=str(opt.shots/('%s-%s.png'%(name,width))))
    def click(q):
        get(q).click()
    def inside(q):
        assert get(q).evaluate("""e=>{
           const b=e.getBoundingClientRect()
           return b.left>=-1&&b.right<=innerWidth+1&&b.top>=-1&&b.bottom<=innerHeight+1
        }"""),q
    current=js("skin().state()")
    assert current['id']=='' and current['rounds']==0 and current['place']=='thread'
    assert js("""skin().extras({id:'',book:{items:[],ack:[]},limits:{state:'ready',values:[{minutes:10080,left:49}]},completed:{}})""")
    assert js("""skin().deliver({thread:{input:100,cached:99,tps:36.5,context:811,window:1000},rounds:{rows:[{at:12}]},complete:true},skin().state().revision)""")
    expect(get('.desk-limits')).to_contain_text('Codex')
    expect(get('.quota-val')).to_have_text('49%')
    expect(get('.meter .part strong')).to_have_count(3)
    expect(get('.meter>button')).to_have_attribute('aria-label',re.compile('待发图片 2 张'))
    assert '36.5' not in get('.meter').text_content() and '81.1%' not in get('.meter').text_content()
    for q in ['.meter','.desk-limits','.appearance','.type-button','.lumi-fig-all','.source-badge']:
        inside(q)
    shot('chat')
    click('.meter>button')
    expect(get('.chat-note')).to_contain_text('由服务端决定')
    expect(get('.chat-mounted strong')).to_have_text(['1','1','2'])
    popup=get('.popup').bounding_box()
    trigger=get('.meter>button').bounding_box()
    assert popup['y']+popup['height']<=trigger['y']+1 or popup['y']>=trigger['y']+trigger['height']-1
    expect(get('[data-id=rounds]')).to_have_count(0)
    shot('counts')
    click('.meter>button')
    expect(get('.popup')).to_be_hidden()
    click('.desk-limits')
    expect(get('.cycle')).to_contain_text('49%')
    page.keyboard.press('Escape')
    click('.desk-tasks')
    expect(get('.desk-foot')).to_contain_text('Codex')
    page.keyboard.press('Escape')
    click('.appearance')
    expect(get('[data-control=figures]')).to_have_attribute('aria-checked','true')
    click('[data-control=figures]')
    expect(get('[data-lumi-figure]')).to_have_count(0)
    expect(get('lumi-figure-list')).to_have_count(0)
    expect(get('.meter>button')).to_have_attribute('aria-label',re.compile('待发图片 2 张'))
    click('[data-control=figures]')
    expect(get('[data-lumi-figure]')).to_have_count(2)
    page.keyboard.press('Escape')
    before=js("getComputedStyle(refs.edit).fontSize")
    click('.type-button')
    click('button[aria-label="增大回复字号"]')
    expect(get('.type-value')).to_have_text('105%')
    assert js("getComputedStyle(refs.edit).fontSize")==before
    assert js("parseFloat(getComputedStyle(document.querySelector('.markdown')).fontSize)>15")
    assert js('skin().state().fontChanges.length===0')
    page.keyboard.press('Escape')
    click('[data-lumi-pin]')
    expect(get('[data-lumi-pin]')).to_have_attribute('aria-pressed','true')
    click('.desk-pins')
    expect(get('.desk-name')).to_contain_text('书签 1')
    click('button[aria-label*="命名"]')
    get('.pin-name').fill('私人标题')
    get('.pin-name').press('Enter')
    assert js("!JSON.stringify(skin().state()).includes('私人标题')&&skin().state().tools.changes.length===0")
    click('.desk-line-open')
    expect(get('[data-lumi-jumped]')).to_have_count(1)
    js("at(1,3);refs.edit.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))")
    expect(get('lumi-caret')).to_have_attribute('data-ime','')
    get('[data-lumi-figure]').first.click()
    expect(get('lumi-figure-tools')).to_have_count(0)
    expect(get('.desk-notice')).to_contain_text('输入法')
    js("refs.edit.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))")
    get('.lumi-fig-pick').nth(1).click()
    click('.lumi-fig-chip')
    inside('.lumi-fig-insert')
    get('.lumi-fig-num').fill('0')
    get('.lumi-fig-num').press('Enter')
    expect(get('.lumi-fig-num')).to_have_attribute('aria-invalid','true')
    get('.lumi-fig-num').fill('８')
    get('.lumi-fig-name').fill('参考图')
    get('.lumi-fig-name').dispatch_event('keydown',{'key':'Enter','isComposing':True})
    expect(get('.lumi-fig-name')).to_be_visible()
    shot('rename')
    get('.lumi-fig-name').press('Enter')
    expect(get('[data-lumi-figure]')).to_have_text(['图 1','图 8'])
    expect(get('.lumi-fig-chip')).to_have_text('图 8（第 2 张，参考图）')
    shot('selection')
    click('.lumi-fig-insert')
    expect(get('.ProseMirror')).to_have_text('原有草图 8（第 2 张，参考图）稿')
    assert js("opened===0&&pasted===1&&submitted===0")
    print('PASS',width,'meter, quota source, settings, Aa, pins, IME, custom numbers, range safety',flush=True)
    # Native controls are still operable outside of the new number badges.
    get('.composer-attachment-surface img').first.click()
    assert js('opened===1')
    get('.remove').first.click()
    expect(get('[data-lumi-figure]')).to_have_count(1)
    expect(get('.desk-notice')).to_contain_text('核对')
    expect(get('.meter>button')).to_have_attribute('aria-label',re.compile('待发图片 1 张'))
    assert js("submitted===0&&pasted===1")
    js("""()=>{refs.root.querySelector('[data-above-composer-conversation-id]').dataset.aboveComposerConversationId='next'
       refs.body.dataset.chatgptSelectionConversationId='next'}""")
    expect(get('[data-lumi-pin]')).to_have_attribute('aria-pressed','false')
    expect(get('.type-value')).to_have_text('100%')
    expect(get('[data-lumi-figure]')).to_have_text('图 1')
    assert not js("rev=>skin().deliver({thread:{tps:78}},rev)",current['revision'])
    js("renderPage('work','flat');addImage('button');addImage('modern',2)")
    expect(get('lumi-meter')).to_have_count(1)
    expect(get('[data-lumi-figure]')).to_have_count(2)
    expect(get('.source-badge')).to_have_text('ChatGPT')
    expect(get('.type-value')).to_have_text('105%')
    expect(get('[data-lumi-pin]')).to_have_attribute('aria-pressed','true')
    assert not js("!!refs.root.querySelector('button button')")
    js("at()")
    get('.lumi-fig-pick').first.click()
    click('.lumi-fig-chip')
    get('.lumi-fig-num').fill('2')
    expect(get('.lumi-fig-insert')).to_have_text('对调图号')
    click('.lumi-fig-insert')
    expect(get('[data-lumi-figure]')).to_have_text(['图 2','图 1'])
    click('.lumi-fig-clear')
    click('.lumi-fig-all')
    expect(get('.ProseMirror')).to_have_text('原有图 2（第 1 张） 和图 1（第 2 张）草稿')
    assert js('pasted===2&&submitted===0')
    # Simulate the native renderer replacing a child it does not own.
    js("document.querySelector('[data-lumi-figure]').remove();document.querySelector('lumi-figure-list').remove()")
    expect(get('[data-lumi-figure]')).to_have_count(2)
    expect(get('.lumi-fig-all')).to_be_visible()
    js("refs.root.inert=true")
    expect(get('lumi-meter')).to_have_count(0)
    js("refs.root.inert=false")
    expect(get('lumi-meter')).to_have_count(1)
    js("renderPage('textarea');addImage('modern')")
    expect(get('lumi-meter')).to_have_count(1)
    expect(get('[data-lumi-figure]')).to_have_count(1)
    js("at(1,3)")
    click('.lumi-fig-all')
    expect(get('form textarea')).to_have_value('原有草图 1稿')
    assert js('pasted===2&&submitted===0')
    js("renderPage('codex');addImage('legacy',1);addImage('modern',2)")
    expect(get('[data-lumi-figure]')).to_have_count(2)
    expect(get('.source-badge')).to_have_text('Codex')
    assert js("skin().state().id===uid&&skin().state().textSize===100&&skin().state().tools.changes.length===0")
    assert js("""skin().deliver({thread:{input:100,cached:99,tps:36.5,context:811,window:1000},complete:true},skin().state().revision)""")
    expect(get('.meter')).to_contain_text('36.5 tok/s')
    expect(get('[data-lumi-pin]')).to_have_attribute('aria-pressed','false')
    js("at(2)")
    click('.lumi-fig-all')
    expect(get('.ProseMirror')).to_have_text('原有图 1 和图 2草稿')
    assert js('pasted===3&&submitted===0')
    shot('codex')
    # Work may use a Codex home editor. Changing only the sidebar mode must
    # never relabel the local transcript that is still open.
    js("""()=>{
      const rail=document.createElement('div'),switcher=document.createElement('button')
      rail.className='sidebar-foreground'
      switcher.setAttribute('aria-label','切换模式');switcher.setAttribute('aria-haspopup','menu')
      switcher.id='switcher';switcher.textContent='ChatGPT Work';rail.append(switcher)
      document.querySelector('.shell-debug-panel-margins').prepend(rail)
      rail.style.position='absolute'
    }""")
    page.wait_for_timeout(160)
    expect(get('.source-badge')).to_have_text('Codex')
    assert js("skin().state().id===uid")
    js("""()=>{document.querySelector('article').replaceChildren()
       refs.root.dataset.composerPlacement='home'}""")
    expect(get('lumi-meter[data-chat]')).to_have_count(1)
    expect(get('.source-badge')).to_have_text('ChatGPT')
    expect(get('.meter>button')).to_have_attribute('aria-label',re.compile('待发图片 2 张'))
    expect(get('.meter .part strong')).to_have_text(['待下轮','≈0','待测速'])
    get('lumi-grip').press('ArrowUp')
    assert js('skin().state().prefs.height>=40')
    get('lumi-grip').press('Home')
    assert js('skin().state().prefs.height===0')
    js("document.querySelector('#switcher').textContent='Codex'")
    expect(get('lumi-home')).to_have_count(1)
    expect(get('lumi-meter')).to_have_count(0)
    js("document.querySelector('#switcher').textContent='ChatGPT Work'")
    expect(get('lumi-meter[data-chat]')).to_have_count(1)
    expect(get('lumi-home')).to_have_count(0)
    # Delayed sources, decorative aria-hidden on the img, hidden copies,
    # file icons, and row removal should not duplicate or renumber valid tiles.
    js("""()=>{
        const ghost=refs.row.lastElementChild.cloneNode(true)
        ghost.querySelector('[data-lumi-figure]').remove()
        ghost.hidden=true;refs.row.prepend(ghost)
        const tiny=refs.row.lastElementChild.cloneNode(true)
        tiny.querySelector('[data-lumi-figure]').remove()
        tiny.querySelector('img').style.cssText='width:18px;height:18px'
        refs.row.prepend(tiny)
        const tile=document.createElement('div'),img=document.createElement('img')
        tile.className='composer-attachment-surface';tile.append(img);refs.row.append(tile)
        img.setAttribute('aria-hidden','true')
        setTimeout(()=>{img.src=images[0]},130)
    }""")
    expect(get('[data-lumi-figure]')).to_have_text(['图 1','图 2','图 3'])
    js("refs.row.lastElementChild.remove();refs.row.firstElementChild.remove();refs.row.firstElementChild.remove()")
    expect(get('[data-lumi-figure]')).to_have_count(2)
    assert js('submitted===0&&pasted===3')
    print('PASS',width,'Work mode and home routing, native source priority, grip, async and hidden images',flush=True)
    js("skin().dispose()")
    assert js("""!document.querySelector('lumi-meter,lumi-figure-list,lumi-figure-tools,[data-lumi-figure],lumi-grip,lumi-caret,[data-lumi-chat-root],[data-lumi-chat-pane],[data-lumi-pin]') &&
      document.querySelectorAll('.composer-attachment-surface img').length===2""")
    print('PASS',width,'remove, route reuse, Work form, swapped numbers, remount, textarea, Codex, cleanup',flush=True)
    assert not errors,errors
    ctx.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel=opt.channel)
        try:
            for width in ([1040] if opt.quick else [1040,560,360]):
                exercise(browser,width)
        finally:
            browser.close()
