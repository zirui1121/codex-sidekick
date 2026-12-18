"""Capture the running renderer, without ever capturing the user's actual desktop.
Playwright performs ordinary input and pointer interactions on a sample-only page.
"""
from gallery import *
import subprocess,base64,bisect,statistics
def film(p):
 client=p.context.new_cdp_session(p)
 client.send('Page.enable')
 camera=[]
 def frame(item):
    client.send('Page.screencastFrameAck',{'sessionId':item['sessionId']})
    camera.append((item['metadata']['timestamp'],base64.b64decode(item['data'])))
 client.on('Page.screencastFrame',frame)
 # Headless Chromium omits the system pointer, so draw one at real event coordinates.
 p.evaluate("""()=>{
 const pointer=document.createElement('div');pointer.id='demoCursor';
 pointer.innerHTML='<svg width="21" height="26" viewBox="0 0 21 26"><path d="M2 2 L18 15.25 L11 15.25 L15.1 22.3 L11.3 24.1 L7.6 17.1 L2 22 Z" stroke="#051630" stroke-width="1.45" stroke-linejoin="round" fill="#fff"/></svg>';
 pointer.style.cssText='position:fixed;z-index:1000;top:0;left:0;transform:translate(-100px,-100px);filter:drop-shadow(0 2px 3px #001029ab);pointer-events:none;transition:opacity .12s';
 document.body.append(pointer);
 addEventListener('pointermove',e=>{pointer.style.transform='translate3d('+(e.clientX-2)+'px,'+(e.clientY-2)+'px,0)';pointer.style.opacity=1},{passive:true});
 addEventListener('keydown',()=>pointer.style.opacity=0);
 addEventListener('beforeinput',()=>pointer.style.opacity=0);
 addEventListener('pointerdown',e=>{
   pointer.firstChild.animate([{transform:'scale(1)'},{transform:'scale(.79)'},{transform:'scale(1)'}],{duration:215});
   const circle=document.createElement('div');
   circle.style.cssText='height:14px;width:14px;position:fixed;z-index:995;border-radius:50%;border:1px solid #dbfaffc7;pointer-events:none;top:'+(e.clientY-7)+'px;left:'+(e.clientX-7)+'px';
   document.body.append(circle);circle.animate([{transform:'scale(.65)',opacity:.88},{transform:'scale(2.9)',opacity:0}],{duration:390,easing:'ease-out'}).onfinish=()=>circle.remove()
 })
 }""")
 client.send('Page.startScreencast',{'format':'jpeg','quality':96,'maxWidth':2200,'maxHeight':1500,'everyNthFrame':1})
 point=[1060,205]
 def wait(ms):p.wait_for_timeout(ms)
 def move(x,y,ms=560):
    x0,y0=point
    start=time.perf_counter()
    while True:
       t=min(1,(time.perf_counter()-start)*1000/ms)
       a=t*t*(3-2*t)
       point[:]=[x0+(x-x0)*a,y0+(y-y0)*a]
       p.mouse.move(*point)
       if t>=1:break
       wait(5)
 def aim(sel,ms=620,rx=.5,ry=.5):
    box=p.locator(sel).first.bounding_box()
    assert box,sel
    move(box['x']+box['width']*rx,box['y']+box['height']*ry,ms)
 def tap(sel=None,ms=550):
    if sel:aim(sel,ms)
    wait(100);p.mouse.down();wait(72);p.mouse.up();wait(200)
 def type_text(text):
    for i,ch in enumerate(text):
        p.keyboard.insert_text(ch)
        wait(76+round(8*math.sin(i*2.1))+(125 if ch in '，。' else 0))
 wait(1060)
 aim('#draft',810,.18,.27);tap()
 type_text('让光线沿着玻璃边缘流动，保留文字的清晰度。')
 wait(810)
 aim('#sizeGrip',530);p.mouse.down();move(point[0],point[1]-58,625);p.mouse.up()
 wait(410)
 aim('#sideGrip',670);p.mouse.down();move(point[0]-68,point[1],590);p.mouse.up()
 wait(340)
 tap('#quickPeriod button[data-key="30"]',610);wait(420)
 tap('#quickPeriod button[data-key="7"]',400)
 aim('#quickChart',470,.68,.5);wait(550);move(point[0]+122,point[1]-10,690);wait(380)
 tap('.thread[data-id=test2] .go',850);p.wait_for_selector('.message .katex')
 move(952,565,790);wait(850)
 tap('#focusMode',590);wait(970)
 tap('#focusMode',390)
 tap('#usageNav',920);wait(1100)
 tap('#statsPage button[data-key="models"]',590);wait(940)
 tap('#homeNav',545);wait(520)
 tap('#openStyle',920);wait(560)
 aim('[data-slider=brightness]',520,.61);p.mouse.down();move(point[0]+48,point[1],590);move(point[0]-48,point[1],550);p.mouse.up()
 wait(690)
 tap('#dismiss',410);move(1100,213,660)
 wait(1200)
 client.send('Page.stopScreencast')
 assert not p.evaluate("fakeCalls.some(o=>o.action==='start')")
 frames=sorted(camera,key=lambda x:x[0])
 stamps=[x[0]-frames[0][0] for x in frames]
 duration=stamps[-1]+.9
 assert duration>12 and len(frames)>80,(duration,len(frames))
 print('recorded',len(frames),'frames',round(duration,2),'seconds','median active rate',round(1/statistics.median(b-a for a,b in zip(stamps,stamps[1:]))),flush=True)
 return frames,stamps,duration
def encode(frames,stamps,duration):
 dest=out/'Lumi-Typing.mp4'
 args=['ffmpeg','-hide_banner','-loglevel','error','-y','-threads','2','-r','60','-f','mjpeg','-i','pipe:0','-an','-vf','scale=iw:ih:in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p','-c:v','libx264','-threads','4','-preset','fast','-crf','16','-movflags','+faststart','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-metadata','title=Lumi 2.0 / Deep Blue',str(dest)]
 with subprocess.Popen(args,stdin=subprocess.PIPE) as proc:
    for k in range(round(duration*60)):
        i=bisect.bisect_right(stamps,k/60)-1
        proc.stdin.write(frames[max(0,i)][1])
    proc.stdin.close()
    if proc.wait(timeout=100):raise RuntimeError('encode failed')
 print(dest,dest.stat().st_size,flush=True)
if __name__=='__main__':
 with sync_playwright() as api:
  b=api.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
  p=preview(b,scale=1.25,w=1376,h=864,aggregate='--aggregate' in sys.argv)
  movie=film(p)
  b.close()
 encode(*movie)
