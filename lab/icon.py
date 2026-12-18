"""Draw the Windows application icon from the original procedural shader."""
from pathlib import Path
import sys,base64,struct
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here/'qa-lib'))
from playwright.sync_api import sync_playwright
with sync_playwright() as api:
 b=api.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
 p=b.new_page()
 p.goto((here/'art.html').as_uri())
 frames=p.evaluate("""()=>{
   art('gem',768,768);
   let g=document.querySelector('canvas');
   let frames=[];
   for(let size of [256,128,96,64,48,40,32,24,20,16]){
     let a=document.createElement('canvas');a.width=size;a.height=size;
     const c=a.getContext('2d');
     c.scale(size/256,size/256);
     let grad=c.createLinearGradient(38,6,199,240);
     grad.addColorStop(0,'#245989');grad.addColorStop(.5,'#102d5a');grad.addColorStop(1,'#061329');
     c.beginPath();c.roundRect(4,4,248,248,63);c.fillStyle=grad;c.fill();
     let edge=c.createLinearGradient(10,24,240,182);edge.addColorStop(0,'#c1edff');edge.addColorStop(.4,'#4f89cb');edge.addColorStop(.88,'#31669f');edge.addColorStop(1,'#b1ddff');
     c.strokeStyle=edge;c.lineWidth=3;c.stroke();
     c.shadowColor='#4b99fc';c.shadowBlur=size*.044;
     c.imageSmoothingQuality='high';c.drawImage(g,12,12,232,232);
     frames.push([size,a.toDataURL('image/png').split(',')[1]])
   }
   return frames
 }""")
 panel=p.evaluate("""()=>{art('waves',1280,600);return document.querySelector('canvas').toDataURL('image/jpeg',.94).split(',')[1]}""")
 (here.parent/'ui'/'panel.jpg').write_bytes(base64.b64decode(panel))
 b.close()
bytesOut=bytearray(struct.pack('<HHH',0,1,len(frames)))
data=bytearray()
for size,png in frames:
    image=base64.b64decode(png)
    bytesOut.extend(struct.pack('<BBBBHHII',size%256,size%256,0,0,1,32,len(image),6+len(frames)*16+len(data)))
    data.extend(image)
(here.parent/'lumi/lumi.ico').write_bytes(bytesOut+data)
