from pathlib import Path
import sys,base64
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here/'qa-lib'))
from playwright.sync_api import sync_playwright
with sync_playwright() as api:
 b=api.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
 p=b.new_page()
 p.on('pageerror',lambda e: print(e))
 for name,w,h in [('waves',2880,1800),('gem',640,640)]:
  p.goto((here/'art.html').as_uri())
  buf=base64.b64decode(p.evaluate(f"art('{name}',{w},{h})"))
  path=here.parent/'ui'/('abyss.webp' if name=='waves' else 'lumi.png')
  path.write_bytes(buf)
  print(path,len(buf))
 p.set_viewport_size({'width':1260,'height':790})
 p.set_content('<body style="margin:0;background:#07152b"><img style="display:block;width:100vw;height:100vh;" src="../ui/abyss.webp"><img style="position:absolute;width:160px;left:51%;top:10%;" src="../ui/lumi.png"></body>')
 p.wait_for_function("Array.from(document.images).every(el=>el.complete)")
 p.screenshot(path=str(here/'design.png'))
 b.close()
