"""Sample the real desktop UI with test thread titles only. Local aggregates are opt-in."""
from view import *
import json
out=root/'lab/gallery'
out.mkdir(exist_ok=True,parents=True)
def preview(br,scale=1.5,w=1408,h=888,aggregate=False):
 p=start(br,w,h,scale=scale)
 p.set_default_timeout(6500)
 p.wait_for_selector('html.refracting')
 # Deliberately never load the names, ids or contents of the user's conversations.
 if aggregate:
    a=json.loads((Path(os.environ["LOCALAPPDATA"])/"CodexLumi/data/usage.json").read_bytes())
    safe={'periods':a['periods'],'daily':a['daily'],'updated':a['updated'],'complete':a['complete']}
    p.evaluate("(data)=>usage({...usageMock,...data})",safe)
 p.evaluate("""()=>{
   state.pins.add('test0');state.pins.add('test1');showThreadList();
   state.threads[2].folder='E:/Projects/Notebook'
 }""")
 p.mouse.move(w*.68,h*.26)
 p.wait_for_timeout(570)
 return p

def gallery(br,scale=1.5,real=False):
 p=preview(br,scale,aggregate=real)
 def export(name):
    p.wait_for_timeout(560)
    print(name,p.evaluate("()=>[Optics.ready,Lenses.count,document.body.scrollHeight,innerWidth,innerHeight]"))
    p.screenshot(path=str(out/(name+'.png')))
 export('Lumi-Dashboard')
 p.click('#usageNav');p.click('#statsPeriod button[data-key=all]');p.mouse.move(868,331)
 p.set_viewport_size({'width':1408,'height':988})
 export('Lumi-Insights')
 p.set_viewport_size({'width':1408,'height':888})
 p.click('#homeNav');p.click('#openStyle');p.mouse.move(948,134)
 export('Lumi-Style')
 p.click('#dismiss')
 p.click('.thread[data-id=test2] .go');p.wait_for_selector('.message .katex')
 p.mouse.move(1094,544)
 p.locator('#draft').fill('再举一个有 5 次请求的例子，帮我算一下整体命中率。')
 p.wait_for_timeout(70)
 export('Lumi-Conversation')
 p.keyboard.press('F11')
 export('Focus')
 p.keyboard.press('Escape');p.click('#homeNav')
 p.set_viewport_size({'width':1010,'height':688})
 export('Compact')
 p.close()
if __name__=='__main__':
 with sync_playwright() as api:
  b=api.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
  gallery(b,1 if '--small' in sys.argv else 1.5,'--aggregate' in sys.argv)
  b.close()
