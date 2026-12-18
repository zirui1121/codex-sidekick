"""Offline UI regression tests. The fixtures use neither real sessions nor a real clipboard."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

here = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('--channel', default='chrome')
parser.add_argument('--quick', action='store_true')
opt = parser.parse_args()
expect.set_options(timeout=3500)


def exercise(browser, w, h, dpi, light):
    context = browser.new_context(locale='zh-CN', offline=True, viewport={'width': w, 'height': h}, device_scale_factor=dpi)
    page = context.new_page()
    page.set_default_timeout(4700)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: errors.append('unexpected network') if r.url.startswith('http') else None)
    page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>window.copied=t}})")
    page.goto((here / 'clippings.html').as_uri(), wait_until='networkidle')
    js, get = page.evaluate, page.locator

    def click(q):
        expect(get(q)).to_be_visible()
        get(q).click()

    def select(q):
        js("getSelection().removeAllRanges()")
        page.wait_for_timeout(55)
        get(q).scroll_into_view_if_needed()
        get(q).evaluate("e=>getSelection().selectAllChildren(e)")
        expect(get('.tray')).to_be_visible()

    def visible(q):
        expect(get(q)).to_be_visible()
        assert get(q).evaluate("""e=>{const r=e.getBoundingClientRect()
            return r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1}"""), q

    try:
        js("""theme=>{
            document.documentElement.setAttribute('data-lumi','3')
            document.documentElement.dataset.theme=theme
            Object.assign(api.prefs,{reference:true,compare:true,figures:true,rounds:true})
            clips.sync()
        }""", 'light' if light else 'dark')
        # Both the simulated ChatGPT layout and the local Codex layout.
        for i in [0, 1]:
            js("i=>{change(i);side.sync();clips.schedule()}", i)
            page.wait_for_timeout(130)
            select('.first')
            visible('.tray')
            click('.pick-paper')
            visible('.paper')
            if w < 540:
                expect(get('.paper-content')).to_be_hidden()
                click('.paper-toggle')
            expect(get('.paper-content')).to_contain_text('矩形近似')
            click('.paper-toggle')
            expect(get('.paper-content')).to_be_hidden()
            click('.paper-remove')
            expect(get('.paper')).to_be_hidden()
            select('.program')
            click('.pick-paper')
            assert js("document.querySelector('lumi-clips').shadowRoot.querySelector('.paper-text').textContent===sampleCode")
            js("api.prefs.reference=false;clips.sync()")
            expect(get('.paper')).to_be_hidden()
            js("api.prefs.reference=true;clips.sync()")
            js(r"""()=>{
               const node=clipEl('div','derivation')
               for(const t of ['y=x^2+3','y=x^3-1']){
                 const n=clipEl('div')
                 katex.render(t,n,{displayMode:true,output:'mathml',trust:false})
                 node.append(n)
               }
               get('.first').replaceWith(node)
            }""")
            select('.derivation')
            click('.pick-math')
            visible('dialog[data-kind=compare]')
            expect(get('.pair-side')).to_have_count(2)
            expect(get('.side-0 [data-changed]')).to_have_count(3)
            expect(get('.side-1 [data-changed]')).to_have_count(3)
            expect(get('.side-0 [data-changed]')).to_have_text(['2', '+', '3'])
            click('.pair-switch')
            expect(get('.pair-code').first).to_have_value('y=x^3-1')
            click('.edit-pair summary')
            first, second = get('.pair-code').first, get('.pair-code').last
            first.fill(r'\href{https://invalid.test}{x}')
            expect(first).to_have_attribute('aria-invalid', 'true')
            expect(get('.ask-pair')).to_be_disabled()
            expect(get('.copy-pair')).to_be_disabled()
            first.fill(r'\frac{1}{x}')
            second.fill(r'\frac{x}{1}')
            expect(get('.ask-pair')).to_be_enabled()
            expect(get('.side-0 [data-changed]')).to_have_count(2)
            expect(get('.side-1 [data-changed]')).to_have_count(2)
            click('.copy-pair')
            assert js(r"window.copied.includes('\\frac{1}{x}') && window.copied.includes('\\frac{x}{1}')")
            click('.ask-pair')
            expect(get('.question')).to_have_value('从上一步到这一步，变化的项是怎样推导出来的？请把中间步骤写出来。')
            expect(get('.quote')).to_contain_text(r'\frac{x}{1}')
            assert js('deliveries===0&&forces===0')
            click('.trash')
            js('getSelection().removeAllRanges()')
            get('.derivation .katex').last.click()
            click('.pair-start')
            visible('dialog[data-kind=compare]')
            js("get('#profile').setAttribute('aria-label','账户菜单 '+mode);side.sync()")
            expect(get('dialog')).to_be_hidden()
            js("api.prefs.compare=false;clips.sync()")
            get('.derivation .katex').first.click()
            expect(get('dialog[data-kind=math]')).to_be_visible()
            expect(get('.pair-hold')).to_have_count(0)
            click('.exit')
            js("api.prefs.compare=true;clips.sync()")
            print('PASS',w,h,dpi,i,'paper, two-step math, edit, copy, account reset',flush=True)
        js("""()=>{
          window.notices=[]
          api.notice=t=>notices.push(t)
          const row=clipEl('div','attachments')
          row.dataset.composerAttachmentsRow=''
          row.style.cssText='display:flex;gap:8px'
          for(let i=0;i<3;i++){
            const surface=clipEl('div','composer-attachment-surface'),img=clipEl('img')
            img.src='../skin/abyss.webp'
            img.style.cssText='width:100%;height:100%'
            Object.assign(surface.style,{position:'relative',width:'66px',height:'65px'})
            surface.setAttribute('aria-label','image '+i)
            surface.setAttribute('role','button')
            surface.append(img);row.append(surface)
          }
          composer.prepend(row)
          window.figs=makeFigures(composer,get('.ProseMirror'),api)
        }""")
        expect(get('[data-lumi-figure]')).to_have_count(3)
        js("""()=>{
           const n=get('.ProseMirror')
           n.focus()
           getSelection().setBaseAndExtent(n.querySelector('p').firstChild,2,n.querySelector('p').firstChild,4)
           n.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
        }""")
        get('[data-lumi-figure]').last.click()
        expect(get('lumi-figure-tools')).to_have_count(0)
        assert js("notices.at(-1).includes('输入法')")
        js("get('.ProseMirror').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))")
        get('[data-lumi-figure]').last.click()
        get('[data-lumi-figure]').first.click()
        get('.lumi-fig-chip').first.click()
        get('.lumi-fig-name').fill('题目')
        get('.lumi-fig-name').dispatch_event('keydown',{'key':'Enter','isComposing':True})
        expect(get('.lumi-fig-name')).to_be_visible()
        get('.lumi-fig-name').press('Enter')
        visible('lumi-figure-tools')
        click('.lumi-fig-insert')
        expect(get('lumi-figure-tools')).to_have_count(0)
        assert js("deliveries===1&&forces===0&&drafts[1]==='请沿用上图 1（题目） 和图 3次的排版。'"), js('drafts[1]')
        js("get('.attachments').prepend(get('.attachments').lastElementChild)")
        expect(get('[data-lumi-figure]').first).to_have_text('图 1')
        assert js("notices.at(-1).includes('换序')")
        assert js("deliveries===1&&forces===0")
        get('[data-lumi-figure]').first.click()
        # Cursor movement between restoring the range and the editor consuming
        # a paste must cancel the write without consuming the selection.
        js("""document.addEventListener('click',()=>{
            setTimeout(()=>getSelection().collapse(get('.ProseMirror').firstElementChild,0),0)
        },{once:true,capture:true})""")
        click('.lumi-fig-insert')
        page.wait_for_timeout(130)
        assert js("deliveries===1&&forces===0&&notices.at(-1).includes('光标')")
        expect(get('lumi-figure-tools')).to_be_visible()
        js("get('.attachments img').src='../skin/aurora.webp'")
        expect(get('lumi-figure-tools')).to_have_count(0)
        js("api.prefs.figures=false;figs.sync()")
        expect(get('[data-lumi-figure]')).to_have_count(0)
        assert js("document.querySelectorAll('.attachments img').length===3")
        assert not js("""async()=>{
          const editor=get('.ProseMirror')
          setTimeout(()=>getSelection().collapse(editor.firstElementChild,0),0)
          return await appendClip(editor,'intentional cancellation',()=>true)
        }""")
        assert js("deliveries===1&&forces===0")
        js("figs.destroy();clips.destroy();side.destroy()")
        assert js("!document.querySelector('lumi-clips,[data-lumi-figure],lumi-figure-tools')")
        # Exercise the numeric renderer independently of the native host.
        js("""()=>{
           const slot=document.createElement('div')
           document.body.prepend(slot)
           const button=(s,i,c,k)=>{const n=clipEl('button',k);n.setAttribute('aria-label',s);n.onclick=c;return n}
           const num=n=>n===null?'—':String(n)
           const record={state:'ready',ticket:1,rows:[
             {fresh:12,cached:88,output:14,state:'done',at:1712345678},
             {fresh:null,cached:null,output:null,state:'recorded'},
             {fresh:5,cached:0,output:2,state:'stopped'}
           ]}
           const draw=()=>{slot.replaceChildren();rv.render(record,uid(1))}
           const rv=makeRoundView({node:clipEl,button,slot,int:num,compact:num,share:(v,n)=>v/n*100+'%',request:draw})
           rv.start();draw()
        }""")
        expect(get('.round-total strong')).to_have_text('114')
        expect(get('.round-hit')).to_contain_text('88%')
        get('.round-row').nth(1).click()
        expect(get('.round-total strong')).to_have_text('—')
        expect(get('.round-parts strong')).to_have_text(['—','—','—'])
        get('.round-row').last.click()
        expect(get('.round-summary')).to_contain_text('已中断')
        expect(get('.round-parts strong')).to_have_text(['5','0','2'])
        click('.refresh-rounds')
        expect(get('.rounds-blank')).to_contain_text('正在读取')
        assert not errors, errors
        print('PASS', w, h, dpi, 'figure insertion, composition guard, order change, stale metrics, cleanup', flush=True)
    except Exception:
        print('Fixture errors', errors, flush=True)
        raise
    finally:
        context.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=opt.channel, headless=True)
    try:
        runs = [(1280, 840, 1, False), (880, 630, 1.25, True), (390, 825, 1.5, False), (330, 534, 2, True)]
        for case in (runs[:1] if opt.quick else runs):
            exercise(browser, *case)
    finally:
        browser.close()
