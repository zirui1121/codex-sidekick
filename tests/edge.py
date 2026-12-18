"""UI, timing, ergonomics and rendering regressions. Uses only generated fixtures."""
from view import *
import json
def ok(p,js):
 result=p.evaluate("()=>("+js+")")
 assert result,(js,result)
def drag(p,css,x,y):
 box=p.locator(css).bounding_box()
 startX=box['x']+box['width']/2;startY=box['y']+box['height']/2
 p.mouse.move(startX,startY);p.mouse.down()
 p.mouse.move(startX+x,startY+y,steps=14);p.mouse.up()
 p.wait_for_timeout(170)

def run(br):
 p=start(br,w=1440,h=900)
 p.set_default_timeout(7000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 ok(p,"state.network&&Optics.ready&&Lenses.count>0")
 p.keyboard.press("F11");p.wait_for_timeout(200)
 ok(p,"state.focus&&$('#rail').offsetWidth===0&&$('#activity').offsetWidth===0")
 p.keyboard.press('Escape');p.wait_for_timeout(150)
 ok(p,"!state.focus&&$('#rail').offsetWidth>0&&$('#activity').offsetWidth>0")
 p.click('#draft')
 x=p.locator('#composer').bounding_box()
 drag(p,'#sizeGrip',0,-46)
 y=p.locator('#composer').bounding_box()
 drag(p,'#sideGrip',-75,0)
 z=p.locator('#composer').bounding_box()
 assert y['height']>x['height']+25 and z['width']<x['width']-45,[x,y,z]
 print('resize',[(int(i['width']),int(i['height'])) for i in [x,y,z]])
 p.dblclick('#sizeGrip');p.dblclick('#sideGrip');p.wait_for_timeout(200)
 ok(p,'!state.height&&!state.width')
 p.fill('#draft','测试中文输入法')
 p.evaluate("""()=>{draft.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));draft.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true}))}""")
 p.wait_for_timeout(80)
 ok(p,"ime&&caret.hidden&&!fakeCalls.some(c=>c.action==='start')")
 p.evaluate("()=>draft.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))")
 p.wait_for_selector('#cursor')
 p.keyboard.press('Shift+Enter')
 p.keyboard.insert_text('第二行')
 ok(p,"draft.value.includes('\\n')&&document.activeElement===draft")
 p.keyboard.press('Shift+ArrowLeft');p.wait_for_timeout(100)
 ok(p,"caret.hidden&&!draft.classList.contains('smooth')")
 p.keyboard.press('End');p.wait_for_selector('#cursor')
 p.wait_for_timeout(480)
 ok(p,"+getComputedStyle(caret).opacity>0&&+getComputedStyle(caret).opacity<1")
 print('composition, multiline, selection and fading caret OK')
 p.emulate_media(reduced_motion='reduce')
 p.wait_for_selector("html.still");p.wait_for_timeout(90)
 p.wait_for_timeout(60)
 ok(p,"caret.hidden");p.emulate_media(reduced_motion='no-preference')
 p.click('#openStyle');p.click('[data-opt=simple]');p.wait_for_timeout(200)
 frames=p.evaluate('Optics.frames');p.mouse.move(50,70,steps=9);p.wait_for_timeout(210)
 assert frames==p.evaluate('Optics.frames')
 p.click('[data-opt=simple]');p.click('#dismiss')
 p.click('#usageNav')
 p.click('#statsPage button[data-key=threads]')
 p.click('button.listRow');p.click('#jump');p.wait_for_selector('.bubble.assistant')
 ok(p,"$$('.katex').length>0&&!$('.katex-error')")
 inj=r"""### 数学
\(\sqrt{1+x^2} < 3\)
$$\int_0^1 \frac{x}{2}\,dx=\frac14$$
```txt
$80\%$
```
<script>window.leak = 1</script>
<img src="https://no.example/x" onerror="window.leak = 1">
[点击](javascript:alert(1))
"""
 result=p.evaluate("""t=>{let el=document.createElement('div');rich(el,t);return [el.querySelectorAll('.katex').length,el.querySelectorAll('img,script,a[href],.katex-error').length,el.querySelector('pre code')?.innerText?.trim(),!!window.leak]}""",inj)
 print('math and sanitization',result)
 assert result==[2,0,r'$80\%$',False]
 for w,h in [(610,530),(680,590),(850,640),(861,599),(940,660),(1270,680),(1920,1080)]:
    p.set_viewport_size({'width':w,'height':h})
    p.wait_for_timeout(100)
    for mode in ('chat','stats','home'):
        p.evaluate("(mode)=>{if(mode==='chat'){openThread(state.threads[1].id)}else if(mode==='stats'){state.statsPage='total';statsPage()}else home()}",mode)
        p.wait_for_timeout(130)
        if mode=='chat':ok(p,"!!$('.bubble.assistant')&&!!$('.codeBox')")
        facts=p.evaluate("""()=>{let list=state.page==='home'?['#composer','#composeBar','#activity','#quickData','#home','#topbar']:state.page==='stats'?['#topbar','#stats','#statsContent','#heatmap']:['#topbar','#chat','#composer','#composeBar','#threadInfo','#history'];return list.map(id=>{let el=$(id),b=el.getBoundingClientRect();return [id,el.scrollWidth-el.clientWidth,Math.round(b.x),Math.round(b.right-innerWidth)]}).filter(x=>x[1]>2||x[2]<-1||x[3]>1)}""")
        assert not facts,(w,h,mode,facts)
    print('layout',w,h,'OK')
 p.set_viewport_size({'width':1320,'height':800});p.wait_for_timeout(230)
 p.evaluate("()=>openThread('test2')");p.wait_for_timeout(100)
 p.wait_for_selector('.bubble.assistant',timeout=1100)
 raw=("## 工作记录\n\n"+"这是一段用于测量历史对话加载的内容。\n"*50+"\n```python\n"+"print('hello')\n"*45+"```\n")
 test=p.evaluate("""t=>{let arr=Array.from({length:18},(_,i)=>[{role:'user',text:'测试 '+i},{role:'assistant',text:t+i}]).flat();const now=performance.now(); insertPage({messages:arr});return [Math.round(performance.now()-now),timeline.childElementCount,historyPane.scrollHeight,historyPane.scrollTop,historyPane.clientHeight]}""",raw)
 print('18-turn history initial render ms, nodes, scrollHeight/top, viewport',test)
 p.wait_for_timeout(420)
 ok(p,'atEnd()')
 p.evaluate("historyPane.scrollTop=0")
 p.wait_for_timeout(500)
 ok(p,"!!timeline.querySelector('.assistant .codeBox')")
 p.evaluate("home()")
 p.wait_for_timeout(200)
 ok(p,"state.page==='home'&&state.loadPending===false&&draft.value.includes('第二行')")
 assert not errors,errors
 p.close()
 print('PASS: layouts, compatibility and interactions')
if __name__=='__main__':
 with sync_playwright() as api:
  b=api.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
  run(b);b.close()
