"""Offline Chat and Dot coverage for the installed bundle, never a personal account."""
import re
import subprocess
from composer import fixture, setup, here, launch, opt, expect, sync_playwright

def check(browser, width, dot):
    ctx = browser.new_context(offline=True, locale='zh-CN', viewport={'width':width,'height':765})
    page=ctx.new_page()
    page.set_default_timeout(3800)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('request',lambda r:errors.append('network') if r.url.startswith('http') else None)
    js,get=page.evaluate,page.locator
    def shot(name):
        if opt.shots:
            opt.shots.mkdir(parents=True,exist_ok=True)
            page.screenshot(path=opt.shots/('%s-%d.png'%(name,width)))
    try:
        if dot:
            page.set_content((here/'dot.html').read_text(encoding='utf8'))
        else:
            page.set_content(fixture)
            js(setup)
            js("renderPage('work')")
        state=js(launch)
        page.wait_for_timeout(200)
        print(('Dot' if dot else 'Chat'),width,'meter',get('lumi-meter').count(),'grip',get('lumi-grip').count(),get('.meter').all_text_contents(),errors,flush=True)
        if dot: js("scroller.scrollTop=scroller.scrollHeight")
        shot('dot-base' if dot else 'chat-base')
        expect(get('lumi-meter')).to_have_count(1)
        expect(get('.source-badge')).to_have_text('Dot' if dot else 'ChatGPT')
        expect(get('lumi-grip')).to_have_count(1)
        expect(get('.meter>button')).to_contain_text('缓存')
        expect(get('.meter>button')).to_contain_text('上下文')
        assert state['id']=='' and state['needsVocabulary']
        assert js(subprocess.check_output(['node','-e',"process.stdout.write(require('./skin/bundle.cjs').vocabulary())"],cwd=here.parent).decode())
        page.wait_for_function("!skin().state().needsVocabulary")
        page.wait_for_timeout(280)
        for x in ['.meter .part','.source-badge','.desk-tools button','.type-button','.appearance']:
            for el in get(x).all():
                b=el.bounding_box()
                assert b and -1<=b['x'] and b['x']+b['width']<=width+1 and b['y']>=0 and b['y']+b['height']<=766,(x,b)
        if dot:
            check_dot(page, width, shot)
        else:
            check_chat(page, width, shot)
        assert js("skin().state().id")=='' and not errors,errors
        js("skin().dispose()")
        assert js("!document.querySelector('lumi-meter,lumi-grip,lumi-caret,[data-lumi-dot],[data-lumi-dot-shell],[data-lumi-chat-pane],[data-lumi-chat-root],[data-lumi-pin]')&&!CSS.highlights.has('lumi-dot-emphasis')")
        print('PASS', 'Dot' if dot else 'Chat',width,flush=True)
    finally:
        ctx.close()

def check_dot(page,width,shot):
    js,get=page.evaluate,page.locator
    js('scroller.scrollTop=scroller.scrollHeight')
    page.wait_for_timeout(100)
    expect(get('lumi-meter[data-dot]')).to_have_count(1)
    expect(get('.meter .part strong').first).to_have_text('≈0.0%')
    expect(get('.meter .part strong').last).to_have_text('待测速')
    assert js("list.lastElementChild.querySelector('.message-text').textContent.includes('**周五上午 9 点**')")
    assert js("CSS.highlights.get('lumi-dot-emphasis')?.size===1")
    assert js("""()=>{
      const rect=s=>$(s).getBoundingClientRect()
      return rect('.messages-scroll').top>=rect('.dot-banner').bottom&&
        getComputedStyle($('section')).backgroundColor==='rgba(0, 0, 0, 0)'&&
        getComputedStyle($('.messaging-root')).backgroundColor==='rgba(0, 0, 0, 0)'&&
        rect('.message-list>.message-row:last-child').bottom<rect('lumi-meter').top&&
        rect('lumi-meter').bottom<=rect('[data-composer-surface-variant]').top
    }""")
    shot('dot')
    get('.dot-banner button').click()
    get('[aria-label="通话"]').click()
    get('[aria-label="听写"]').click()
    get('[aria-label="添加附件"]').click()
    assert js("clicks.join('|')==='Dot ›|通话|听写|添加附件'")
    last=get('.message-row.assistant').last
    last.hover()
    last.locator('[data-lumi-dot-pin]').click()
    expect(last.locator('[data-lumi-pin]')).to_have_attribute('aria-pressed','true')
    expect(get('.desk-notice')).to_contain_text('Dot')
    page.wait_for_timeout(145)
    assert get('.desk-notice').bounding_box()['y']>=js('list.lastElementChild.getBoundingClientRect().bottom')
    assert not js("skin().state().tools.changes.length")
    original=js("getComputedStyle(list.lastElementChild.querySelector('.message-text')).fontSize")
    own=js("getComputedStyle($('.self .message-text')).fontSize")
    get('.type-button').click()
    get('button[aria-label="增大回复字号"]').click()
    page.keyboard.press('Escape')
    assert js("getComputedStyle(list.lastElementChild.querySelector('.message-text')).fontSize")!=original
    assert js("getComputedStyle($('.self .message-text')).fontSize")==own
    js("scroller.scrollTop=scroller.scrollHeight")
    page.wait_for_timeout(150)
    grip=get('lumi-grip')
    b=grip.bounding_box()
    initial=get('[data-composer-input-layout]').bounding_box()['height']
    page.mouse.move(b['x']+b['width']/2,b['y']+b['height']/2)
    page.mouse.down()
    page.mouse.move(b['x']+b['width']/2,b['y']-74,steps=8)
    page.mouse.up()
    page.wait_for_timeout(300)
    assert get('[data-composer-input-layout]').bounding_box()['height']>=initial+60
    assert js("list.lastElementChild.getBoundingClientRect().bottom<document.querySelector('lumi-meter').getBoundingClientRect().top")
    assert js("document.querySelector('[data-composer-body] button:last-of-type').getBoundingClientRect().bottom<=innerHeight")
    get('.ProseMirror').click()
    page.keyboard.press('End')
    page.wait_for_timeout(100)
    expect(get('lumi-caret')).to_be_visible()
    before=get('.meter .part strong').all_text_contents()
    session=page.context.new_cdp_session(page)
    session.send('Input.imeSetComposition',{'text':'zhong','selectionStart':5,'selectionEnd':5})
    expect(get('lumi-caret')).to_have_attribute('data-ime','')
    session.send('Input.insertText',{'text':'中'})
    session.detach()
    expect(get('.ProseMirror')).to_contain_text('中')
    page.wait_for_timeout(230)
    assert get('.meter .part strong').all_text_contents()==before
    shot('dot-resize')
    grip.focus()
    page.keyboard.press('Home')
    page.wait_for_timeout(130)
    assert get('[data-composer-input-layout]').bounding_box()['height']<=initial+2
    js("""()=>{
       const text=$('.ProseMirror p')
       text.textContent='多行输入\\n'.repeat(4)+'最后一行'
       const r=document.createRange();r.selectNodeContents(text);r.collapse(false)
       $('.ProseMirror').focus();getSelection().removeAllRanges();getSelection().addRange(r)
       text.dispatchEvent(new InputEvent('input',{bubbles:true}))
    }""")
    page.wait_for_timeout(225)
    assert js("list.lastElementChild.getBoundingClientRect().bottom<document.querySelector('lumi-meter').getBoundingClientRect().top")
    js("scroller.scrollTop=300")
    page.wait_for_timeout(220)
    before=js("scroller.scrollTop")
    js("post(false,'一条新的进度消息。')")
    page.wait_for_timeout(300)
    assert abs(js("scroller.scrollTop")-before)<4
    get('.meter>button').click()
    expect(get('.chat-stat')).to_have_count(3)
    expect(get('.chat-mounted strong')).to_have_text(['11','13','0'])
    page.keyboard.press('Escape')
    # Reusing a dot root must not reuse bookmarks or font preferences of another dot.
    js("document.querySelector('[data-dot-composer]').dataset.dotComposer='another';skin().state()")
    expect(get('[data-lumi-pin][aria-pressed=true]')).to_have_count(0)
    expect(get('.type-value')).to_have_text('100%')
    assert js("!clicks.includes('发送消息')&&!skin().state().id")
    js("$('.composer-wrap').inert=true")
    expect(get('lumi-meter')).to_have_count(0)
    js("$('.composer-wrap').inert=false")
    expect(get('lumi-meter')).to_have_count(1)
    expect(get('lumi-grip')).to_have_count(1)
    page.set_viewport_size({'width':width,'height':508})
    page.wait_for_timeout(220)
    js('scroller.scrollTop=scroller.scrollHeight')
    grip.focus()
    page.keyboard.press('End')
    page.wait_for_timeout(300)
    assert js('footer.getBoundingClientRect().top-scroller.getBoundingClientRect().top>=118')
    assert js('list.lastElementChild.getBoundingClientRect().top>=scroller.getBoundingClientRect().top')
    assert js('list.lastElementChild.getBoundingClientRect().bottom<document.querySelector("lumi-meter").getBoundingClientRect().top')
    page.keyboard.press('Home')

def check_chat(page,width,shot):
    js,get=page.evaluate,page.locator
    numbers=get('.meter .part strong')
    expect(numbers).to_have_text(['待下轮','≈17','待测速'])
    initial=js("skin().state()")
    assert not initial['id'] and not initial['needsVocabulary']
    page.add_style_tag(content="""article{overflow-y:auto;min-height:0;scrollbar-width:none}aside{flex:none}
      [data-user-message-bubble]{width:fit-content;max-width:85%;margin:18px 0 22px auto;background:#27477c99;padding:9px 15px;border-radius:18px}
      .reply{margin:0 0 28px}aside{margin:0 0 15px}article{flex:1}main{gap:4px}""")
    js("""()=>{
      const el=(cls,text='')=>{const n=document.createElement('div');n.className=cls;n.textContent=text;return n}
      const body=document.querySelector('article')
      const first=refs.reply.parentElement
      const question=(text,id)=>{
        const r=el('user'),inner=el('question',text)
        r.dataset.messageAuthorRole='user';r.dataset.messageId='user'+id
        inner.dataset.userMessageBubble='true';inner.dataset.markdownTextTone='user-message';r.append(inner)
        return r
      }
      const old=el('extra','不应计入'.repeat(500));old.dataset.messageAuthorRole='assistant';old.hidden=true
      const bar=el('turn-action-controls','复制和分享'.repeat(500))
      first.prepend(question('这里是本周的数据结构复习笔记，帮我用数组举个例子。'+'数据结构与算法。'.repeat(316),1))
      refs.reply.append(bar)
      const current=el('turn')
      current.dataset.chatgptConversationTurn='true';current.dataset.chatgptConversationTurnId='t2'
      current.append(question('今天天气怎么样？',2))
      body.append(old,current)
      body.scrollTop=body.scrollHeight
      window.sample={el,body,first,current,question}
    }""")
    expect(numbers).to_have_text(['≈98.6%','≈1.62K','待测速'])
    get('.meter>button').click()
    expect(get('.chat-method')).to_contain_text('o200k_base')
    expect(get('.chat-stat small').nth(1)).to_have_text('1,622 Token')
    expect(get('.chat-mounted strong')).to_have_text(['2','1','0'])
    get('.chat-budget').select_option(value='32')
    expect(numbers.nth(1)).to_have_text('≈5.1%')
    assert js("skin().state().prefs.chatBudget===32")
    get('.chat-switch').click()
    expect(numbers).to_have_text(['2 轮','1 条','0 图'])
    expect(get('.chat-switch')).to_have_attribute('aria-checked','false')
    assert js("skin().state().prefs.estimates===false")
    get('.chat-switch').click()
    expect(numbers.nth(1)).to_have_text('≈5.1%')
    page.keyboard.press('Escape')
    # Handle a tool that inserts a new, already finished history item. No output clock.
    js("""()=>{
       const {el,body,current}=sample, reply=el('reply'),a=el('markdown','今天先看两道基础题。')
       refs.reply.lastChild.remove()
       reply.dataset.chatgptAssistantResponse='';reply.dataset.finalResponse=''
       reply.dataset.chatgptSearchMessageIds='prior'
       a.dataset.markdownTextStyle='assistant-message';reply.append(a);current.append(reply)
       body.scrollTop=body.scrollHeight
       refs.edit.append(document.createTextNode('草稿密钥ABCDE'.repeat(5)))
    }""")
    page.wait_for_timeout(300)
    expect(numbers.last).to_have_text('待测速')
    assert '草稿密钥' not in str(js("skin().state()"))
    js("""()=>{
       const {el,body,current,question}=sample
       const old=sample.first.querySelector('[data-user-message-bubble]')
       old.style.cssText='white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:310px'
       const title=document.createElement('h2')
       title.textContent='如何读懂数组下标？'
       sample.body.querySelector('h2')?.remove()
       sample.first.before(title)
       refs.body.querySelector('p').textContent='可以先画出每个位置，再把循环变量和下标放到一起检查。'
       current.firstChild.firstChild.textContent='把练习拆成三步，顺便解释一下每一步的作用。'
       refs.edit.firstChild.textContent='再给我一道类似的练习。'
       if(refs.edit.childNodes.length>1)refs.edit.lastChild.remove()
       const answer=current.lastChild, prompt=answer.firstChild
       prompt.textContent='先看数组。'
       answer.removeAttribute('data-final-response')
       const outer=el('author');outer.dataset.messageAuthorRole='assistant';outer.dataset.messageId='answer2'
       answer.replaceWith(outer);outer.append(answer)
       const stop=document.createElement('button')
       stop.type='button';stop.setAttribute('aria-label','停止生成');refs.root.append(stop)
       Object.assign(sample,{answer,stop,prompt})
       window.more=s=>{prompt.firstChild.appendData(s);body.scrollTop=body.scrollHeight}
       body.scrollTop=body.scrollHeight
    }""")
    expect(numbers.last).to_have_text('测速中')
    for s in ['第一步，先把下标从 0 写到 4。','第二步，画出每个元素的变化。','第三步，检查边界条件。',
              '如果最后一次循环还会访问下一个元素，','就要特别注意是否越界。','最后再用一个只有一个元素的数组做验证。']:
        page.wait_for_timeout(236)
        js('s=>more(s)',s)
    expect(numbers.last).to_have_text(re.compile(r'≈\d+\.\d tok/s'))
    js("sample.answer.dataset.finalResponse='';sample.stop.remove()")
    page.wait_for_timeout(310)
    measured=numbers.last.text_content()
    assert 4<float(measured[1:].split()[0])<350,measured
    before=numbers.all_text_contents()
    js("refs.edit.firstChild.textContent='不要统计这段未发文字。'.repeat(8)")
    page.wait_for_timeout(260)
    assert numbers.all_text_contents()==before
    js("refs.edit.firstChild.textContent='再给我一道类似的练习。';sample.body.scrollTop=sample.body.scrollHeight")
    shot('chat-speed')
    get('.meter>button').click()
    expect(get('.chat-mounted strong')).to_have_text(['2','2','0'])
    expect(get('.chat-stat strong').last).to_have_text(measured)
    shot('chat-details')
    page.keyboard.press('Escape')
    js("sample.first.firstChild.firstChild.textContent='新的前缀。'.repeat(20)")
    expect(numbers.first).to_have_text('≈0.0%')
    js("""()=>{
       refs.root.querySelector('[data-above-composer-conversation-id]').dataset.aboveComposerConversationId='other'
       sample.body.replaceChildren(sample.question('hello world',7))
       skin().state()
    }""")
    expect(numbers).to_have_text(['待下轮','≈0.0%','待测速'])
    assert js("skin().state().id===''&&!JSON.stringify(skin().state()).includes('hello world')")
    assert js("submitted===0")
    js("renderPage('codex')")
    expect(get('.source-badge')).to_have_text('Codex')
    assert js("skin().state().id===uid")
    js("""skin().deliver({thread:{input:100,cached:91,context:81,window:100,tps:26.7}},skin().state().revision)""")
    expect(numbers).to_have_text(['91.0%','81.0%','26.7 tok/s'])
    js("renderPage('chat')")
    expect(get('.source-badge')).to_have_text('ChatGPT')
    expect(numbers).to_have_text(['待下轮','≈0.1%','待测速'])
    assert not js("skin().state().needsVocabulary")

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel=opt.channel)
        try:
            failures=[]
            for w in ([1040] if opt.quick else [1040,710,560,360]):
                for dot in (False,True):
                    try: check(browser,w,dot)
                    except Exception as err:
                        if not opt.quick: raise
                        failures.append(err)
            if failures: raise ExceptionGroup('composer checks',failures)
        finally:
            browser.close()
