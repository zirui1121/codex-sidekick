"""Long Chat fixture. Counts reads of old text, including when estimates are off."""
from composer import here,setup,opt,launch,fixture,sync_playwright,expect
import subprocess,re
vocabulary=subprocess.check_output(['node','-e',"process.stdout.write(require('./skin/bundle.cjs').vocabulary())"],cwd=here.parent).decode()

def exercise(browser):
    page=browser.new_page(offline=True,viewport={'width':1080,'height':790})
    get,js=page.locator,page.evaluate
    page.set_default_timeout(10000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:errors.append('network') if r.url.startswith('http') else None)
    page.set_content(fixture)
    js(setup)
    js("renderPage('work')")
    page.add_style_tag(content="article{overflow:auto;min-height:0}section{flex:none}.old{content-visibility:auto;contain-intrinsic-size:auto 62px}")
    js(launch)
    assert js(vocabulary)
    page.wait_for_timeout(400)
    numbers=get('.meter .part strong')
    expect(numbers.nth(1)).to_have_text('≈17')
    js("""()=>{
       const {get,set}=Object.getOwnPropertyDescriptor(CharacterData.prototype,'data')
       const old=new WeakSet()
       window.reads=0;window.slow=[]
       new PerformanceObserver(ls=>slow.push(...ls.getEntries().map(e=>Math.round(e.duration)))).observe({type:'longtask'})
       Object.defineProperty(CharacterData.prototype,'data',{configurable:true,get(){if(old.has(this))reads++;return get.call(this)},set})
       let index=0
       window.addTurn=(history=false,reply='')=>{
          const turn=document.createElement('div'), user=document.createElement('div'), result=document.createElement('div')
          const text=document.createElement('p')
          turn.dataset.chatgptConversationTurn='true';turn.dataset.chatgptConversationTurnId='longturn'+index
          if(history)turn.className='old'
          user.dataset.userMessageBubble='true'
          user.textContent='数据结构与算法。'.repeat(20)
          result.dataset.chatgptAssistantResponse=''
          result.dataset.chatgptSearchMessageIds='long'+index++
          if(history)result.dataset.finalResponse=''
          text.dataset.markdownTextStyle='assistant-message'
          text.textContent=reply||'数据结构与算法。'.repeat(80)
          if(history){old.add(text.firstChild);old.add(user.firstChild)}
          result.append(text);turn.append(user,result)
          return {turn,result,text}
       }
       const body=document.querySelector('article'),fragment=document.createDocumentFragment()
       for(let i=0;i<240;i++)fragment.append(addTurn(true).turn)
       window.body=body;window.started=performance.now()
       body.replaceChildren(fragment);body.scrollTop=body.scrollHeight
    }""")
    expect(numbers.nth(1)).to_have_text('≈120K',timeout=10000)
    load=js("Math.round(performance.now()-started)")
    baseline=js("reads")
    assert baseline>=480,(baseline,load)
    print('120,000 text tokens, 240 turns. Initial estimate (ms), old text reads:',load,baseline,'long tasks',js('slow'),flush=True)
    js("""()=>{
       window.slow=[]
       const {turn,result,text}=addTurn(false,'第一步。')
       result.dataset.finalResponse=''
       window.live=!!result
       body.append(turn)
       window.result=result;window.text=text
       window.stopButton=document.createElement('button')
       stopButton.type='button';stopButton.dataset.testid='stop-button'
       refs.root.append(stopButton)
       body.scrollTop=body.scrollHeight
    }""")
    expect(numbers.last).to_have_text('测速中')
    js("""async()=>{
       const start=performance.now()
       window.gaps=[]
       let last=start
       for(let i=0;i<28;i++){
          text.firstChild.appendData('数据结构与算法。')
          refs.edit.firstChild.textContent='未发送的草稿'+i
          refs.edit.dispatchEvent(new InputEvent('input',{bubbles:true,data:'文'}))
          await new Promise(r=>setTimeout(r,48))
          const now=performance.now()
          gaps.push(Math.round(now-last));last=now
       }
       stopButton.remove()
    }""")
    page.wait_for_timeout(420)
    expect(numbers.last).to_have_text(re.compile(r'≈\d+\.\d tok/s'))
    assert js('reads')==baseline,js('reads')
    print('28 stream updates plus edits. Old reads',js('reads')-baseline,'long tasks',js('slow'),'speed',numbers.last.text_content(),flush=True)
    first=numbers.last.text_content()
    js("document.dispatchEvent(new Event('visibilitychange'))")
    page.wait_for_timeout(540)
    expect(numbers.last).to_have_text(first)
    assert js('reads')==baseline
    get('.meter>button').click()
    get('.chat-switch').click()
    expect(numbers).to_have_text(['241 轮','241 条','0 图'])
    assert not js("skin().state().prefs.estimates")
    page.keyboard.press('Escape')
    frozen=js('reads')
    js("""()=>{
      body.firstChild.firstChild.firstChild.appendData('此时不应分词')
      body.prepend(addTurn(true).turn)
    }""")
    expect(numbers).to_have_text(['242 轮','242 条','0 图'])
    assert js('reads')==frozen
    get('.meter>button').click()
    get('.chat-switch').click()
    page.keyboard.press('Escape')
    expect(numbers.nth(1)).to_have_text(re.compile(r'≈120\.\d+K'),timeout=7500)
    js("""()=>{
       const mark=refs.root.querySelector('[data-above-composer-conversation-id]')
       mark.dataset.aboveComposerConversationId='empty'
       body.replaceChildren()
       skin().state()
    }""")
    expect(numbers).to_have_text(['待下轮','≈0','待测速'])
    assert js("!JSON.stringify(skin().state()).includes('未发送的草稿')&&submitted===0")
    assert not errors,errors
    js('skin().dispose()')
    page.close()
    print('PASS clock isolation, off switch, long text, streaming and idle history',flush=True)

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel=opt.channel)
        try: exercise(browser)
        finally: browser.close()
