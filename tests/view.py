from pathlib import Path
import sys,os,math,time
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'lab/qa-lib'))
from playwright.sync_api import sync_playwright
def start(b,w=1390,h=890,fixture=True,scale=1):
 p=b.new_page(viewport={'width':w,'height':h},device_scale_factor=scale)
 p.on('pageerror',lambda e:print('ERROR',e))
 p.on('console',lambda e: print(e.type,e.text[:420]) if e.type in ['error','warning'] else None)
 if fixture:p.add_init_script(path=str(root/'tests/mock.js'))
 p.route('https://lumi.test/**',lambda r:r.fulfill(path=str(root/'ui'/r.request.url.split('lumi.test/')[1].split('?')[0])))
 p.goto('https://lumi.test/index.html')
 p.wait_for_load_state('networkidle')
 return p
def shot(p,name):
 p.wait_for_timeout(450)
 p.screenshot(path=str(root/'lab'/(name+'.png')))
 print(name,p.evaluate("()=>[Optics.ready,Optics.frames,document.documentElement.className,document.getElementById('home').scrollHeight,document.getElementById('home').clientHeight]"))
if __name__=='__main__':
 with sync_playwright() as api:
  br=api.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
  p=start(br)
  for idx,s in enumerate(sys.argv[1:] or ['1440x900','1280x740','800x640']):
   w,h=map(int,s.split('x'))
   p.set_viewport_size({'width':w,'height':h})
   shot(p,'home'+str(idx))
  br.close()
