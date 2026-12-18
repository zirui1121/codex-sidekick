'use strict';
// Refraction for foreground controls. Each filter samples the composed UI through
// its own rounded lens. Source pixels come from the actual backdrop in WebView2.
window.Lenses=(()=>{
 const NS='http://www.w3.org/2000/svg';
 function node(tag,attrs={}){
   let e=document.createElementNS(NS,tag);
   for(let [k,v] of Object.entries(attrs))e.setAttribute(k,v);
   return e
 }
 const svg=node('svg',{'width':'0','height':'0','aria-hidden':'true','focusable':'false'});
 svg.style.cssText='position:fixed;pointer-events:none';
 const defs=node('defs');svg.append(defs);document.body.append(svg);
 const hasRefraction=CSS.supports('backdrop-filter','url("#optic")');
 const cache=new Map(),observed=new Set();
 let level=1,counter=0,anim=0,active=true;
 const selector='.navLens,.tabs .lens,#attach,#send,.switch,.elevated,.primary,.pill,#original';
 // Map R,G to a sample offset in local pixels. Precompute the profile by
 // distance to the curved rim, then reuse it until the geometry changes.
 function make(w,h,r){
    const key=w+'_'+h+'_'+r;
    let old=cache.get(key);
    if(old)return old;
    const cap=Math.min(1,300/Math.max(w,h));
    const c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(w*cap));c.height=Math.max(1,Math.round(h*cap));
    const ctx=c.getContext('2d'),pix=ctx.createImageData(c.width,c.height),d=pix.data;
    const size=Math.min(r*.84,18),rad=Math.min(r,w/2,h/2),slope=[];
    const gain=Math.min(r*.57,13);
    for(let i=0;i<=128;i++){
        let a=1-i/128;
        slope.push(Math.tan(Math.asin(a)-Math.asin(a/1.48))*.89);
    }
    for(let j=0,k=0;j<c.height;j++)for(let i=0;i<c.width;i++,k+=4){
        let x=(i+.5)*w/c.width-w/2,y=(j+.5)*h/c.height-h/2;
        let u=Math.abs(x)-w/2+rad,v=Math.abs(y)-h/2+rad;
        let px=Math.max(0,u),py=Math.max(0,v),edge=Math.sqrt(px*px+py*py);
        const dist=rad-edge-Math.min(Math.max(u,v),0);
        let n=Math.min(128,Math.max(0,Math.round(dist*128/size)));
        const t=slope[n],nx=edge>0?px/edge:(u>v?1:0),ny=edge>0?py/edge:(v>u?1:0);
        d[k]=Math.round(127.5-127*t*Math.sign(x)*nx);
        d[k+1]=Math.round(127.5-127*t*Math.sign(y)*ny);
        d[k+2]=128;d[k+3]=255;
    }
    const name='lumiOptic'+ ++counter;
    let f=node('filter',{id:name,x:'0%',y:'0%',width:'100%',height:'100%','color-interpolation-filters':'sRGB'});
    let img=node('feImage',{x:0,y:0,width:'100%',height:'100%',href:c.toDataURL(),preserveAspectRatio:'none',result:'normals'});
    let shift=node('feDisplacementMap',{in:'SourceGraphic',in2:'normals',scale:(gain*2*level).toFixed(2),xChannelSelector:'R',yChannelSelector:'G'});
    f.append(img,shift);defs.append(f);
    const entry={name,f,shift,gain};cache.set(key,entry);return entry;
 }
 let sweep=0;
 function apply(list){
    if(!active||!hasRefraction)return;
    for(let item of list){
       let el=item.target||item;
       if(!el.isConnected||!el.offsetWidth||!el.offsetHeight)continue;
       const w=el.offsetWidth,h=el.offsetHeight;
       const raw=getComputedStyle(el).borderTopLeftRadius;
       let r=Math.round(Math.min(w/2,h/2,raw.endsWith('%')?h/2:parseFloat(raw)||10));
       let lens=make(w,h,r);
       if(el.dataset.lens!==lens.name){
          el.dataset.lens=lens.name;
          el.style.setProperty('--displace','url("#'+lens.name+'")');
       }
    }
    if(cache.size>18&&!sweep)sweep=requestAnimationFrame(()=>{
       sweep=0;
       const used=new Set([...observed].map(e=>e.dataset.lens));
       for(let [k,lens] of cache)if(!used.has(lens.name)){lens.f.remove();cache.delete(k)}
    });
 }
 let watch=new ResizeObserver(apply);
 function refresh(){
    if(anim)return;
    anim=requestAnimationFrame(()=>{
      anim=0;
      const els=new Set(active?[...document.querySelectorAll(selector)]:[]);
      for(let el of observed)if(!els.has(el)){watch.unobserve(el);observed.delete(el)}
      for(let el of els)if(!observed.has(el)){watch.observe(el);observed.add(el)}
      apply(els)
    })
 }
 function config(o){
    let enabled=!document.documentElement.classList.contains('simple')&&hasRefraction;
    const next=Math.max(0,Math.min(1.7,(o.refraction??100)/100));
    if(next!==level){
      level=next;
      for(let lens of cache.values())lens.shift.setAttribute('scale',(lens.gain*2*level).toFixed(2))
    }
    if(enabled!==active){active=enabled;refresh()}
 }
 // Only the pointed control updates. No polling and no per-button event loops.
 let current=null,cx=0,cy=0,glint=0;
 function unlight(){
   if(!current)return;
   current.style.removeProperty('--gx');current.style.removeProperty('--gy');current=null
 }
 document.addEventListener('pointermove',e=>{
    if(!active||e.pointerType!=='mouse'||document.documentElement.classList.contains('still'))return;
    let target=e.target.closest('button:not(:disabled),.elevated,.palette,.gem');
    if(target!==current){unlight();current=target}
    if(!target)return;
    cx=e.clientX;cy=e.clientY;
    if(!glint)glint=requestAnimationFrame(()=>{
       glint=0;if(!current?.isConnected)return;
       let rect=current.getBoundingClientRect();
       current.style.setProperty('--gx',(cx-rect.x).toFixed(1)+'px');
       current.style.setProperty('--gy',(cy-rect.y).toFixed(1)+'px');
    })
 },{passive:true});
 document.addEventListener('pointerleave',unlight);
 return {config,refresh,get count(){return cache.size}};
})();
