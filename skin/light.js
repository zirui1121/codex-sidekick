// A single capped WebGL2 canvas samples only the packaged navy artwork.
// Scaled render targets and cached lens boxes keep animation independent of the transcript.
// Snell refraction is drawn behind chrome. Text and image previews remain native.
function glassLayer(shell,chosen){
 const fallback=document.createElement('lumi-backdrop')
 fallback.setAttribute('aria-hidden','true');shell.prepend(fallback)
 const canvas=document.createElement('canvas')
 canvas.setAttribute('data-lumi-canvas','');canvas.setAttribute('aria-hidden','true');canvas.hidden=true
 fallback.after(canvas)
 const vert=`#version 300 es
 precision highp float;
 uniform vec2 viewport;
 uniform vec4 rect;
 out vec2 uvPx;
 void main(){
    vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
    uvPx=rect.xy+rect.zw*p;
    vec2 q=uvPx/viewport;
    gl_Position=vec4(q*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
 }`;
 const frag=`#version 300 es
 precision highp float;
 in vec2 uvPx;
 uniform vec2 viewport,shift,pointer,texSize;
 uniform vec3 ocean; // phase, highlight gain and ambient motion weight
 uniform vec4 rect; // top-left, size
 uniform vec4 opt; // radius, tint, roughness, depth
 uniform vec4 tint;
 uniform vec4 light; // brightness, composer prism, refraction, specular gain
 uniform sampler2D scene;
 out vec4 result;
 float sat(float x){return clamp(x,0.,1.);}
 float sq(float x){return x*x;}
 ${environmentGLSL}
 vec2 coords(vec2 uv){
    if(theme!=0)return screenUV(uv/viewport);
    vec2 scale=max(viewport/texSize,vec2(0.));
    vec2 ratio=scale/max(scale.x,scale.y);
    vec2 v=uv/viewport;
    float t=ocean.x;
    // Two long swells travel through the same field used by the glass lenses.
    float a=sin(4.65*v.x+2.67*v.y-.355*t);
    float b=sin(3.9*v.y-3.05*v.x+.286*t+a*.48);
    vec2 wave=vec2(.017*b+.009*a,.024*a+.012*b);
    return (v-.5)*ratio*.935+.5+shift+wave*ocean.z;
 }
 vec3 capture(vec2 coord,float lod){
    vec3 col=textureLod(scene,coord,lod).rgb;
    if(theme!=0)return balance(col);
    float lum=dot(col,vec3(.2126,.7152,.0722));
    float deep=smoothstep(.103,.322,lum);
    float bright=smoothstep(.202,.49,lum);
    vec3 abyss=col*vec3(.45,.49,.61)+vec3(.002,.004,.012);
    vec3 lit=col*(.87+.28*ocean.y);
    float phase=coord.x*5.8+coord.y*2.35-ocean.x*.53;
    float beam=sq(.5+.5*cos(phase+.58*sin(3.7*coord.y+ocean.x*.31)));
    vec3 c=mix(abyss,lit,deep);
    c+=vec3(.077,.174,.227)*ocean.y*bright*(.30+.70*beam);
    return c*light.x;
 }
 void main(){
    vec2 p=uvPx;
    if(opt.x<0.){
        vec2 uv=coords(p);
        if(theme!=0){result=vec4(environment(p,uv),1.);return;}
        vec3 c=capture(uv,.14);
        // Highlight existing crests. A second mip level separates the ridge from
        // the background, keeping light on the artwork instead of on the text.
        float ridge=max(0.,textureLod(scene,uv,.4).g-textureLod(scene,uv,5.15).g);
        float glint=.5+.5*cos(uv.x*8.5+uv.y*4.2-ocean.x*.62);
        c+=vec3(.44,.81,1.)*ridge*(.28+1.06*glint)*ocean.y*light.x;
        result=vec4(rippleLight(p,c),1.);return;
    }
    vec2 halfSize=.5*rect.zw;
    vec2 local=p-rect.xy-halfSize;
    float radius=min(opt.x,min(halfSize.x,halfSize.y));
    vec2 q=abs(local)-halfSize+radius;
    vec2 outside=max(q,0.);
    float dist=radius-length(outside)-min(max(q.x,q.y),0.);
    if(dist<-.85)discard;
    float aa=clamp(dist+.5,0.,1.);
    vec2 N=sign(local)*(length(outside)>.01?normalize(outside):(q.x>q.y?vec2(1.,0.):vec2(0.,1.)));
    float bevel=clamp(min(halfSize.x,halfSize.y)*.28,5.,20.);
    float f=sat(1.-max(0.,dist)/bevel);
    float cosA=max(.025,sqrt(max(.0,1.-f*f)));
    // Snell's law at a rounded air/glass interface, IOR 1.48.
    float sinB=f/1.48;
    float tanDelta=(f*sqrt(1.-sinB*sinB)-sinB*cosA)/max(.12,cosA*sqrt(1.-sinB*sinB)+f*sinB);
    float bend=opt.w*light.z*tanDelta*(.38+.62*cosA);
    vec2 axis=(N*bend+local*.013*light.z);
    vec2 tc=coords(p-axis);
    vec2 duv=(coords(p)-tc)*.038;
    float rim=f*f;
    float gleam=exp(-dot(pointer-p,pointer-p)/59000.);
    float fog=opt.z*(1.-.64*rim)*(1.-.23*gleam);
    float lod=max(.1,log2(1.+fog*1.22*max(texSize.x/viewport.x,texSize.y/viewport.y)));
    vec3 c=capture(tc,lod);
    if(light.y>.5&&rim>.012&&light.z>.01){
       c.r=capture(tc-duv,lod*.82).r;
       c.b=capture(tc+duv,lod*.82).b;
    }
    float h=local.y/halfSize.y;
    float l=dot(c,vec3(.2126,.7152,.0722));
    c=mix(vec3(l),c,1.16);
    vec2 delta=(pointer-p);
    float spot=exp(-dot(delta,delta)/44000.);
    vec3 ice=mix(vec3(1.),vec3(.74,.89,1.),light.y);
    float fres=.035+.965*pow(1.-cosA,3.);
    vec3 base=tint.rgb;
    c=mix(c,base,sat(opt.y-rim*.126));
    c+=ice*((1.-h)*.011+.008*spot)*tint.a;
    float diffuse=dot(normalize(vec2(-.52,-.84)),N);
    float spec=sq(max(0.,diffuse))+.62*pow(max(0.,-diffuse),4.);
    float hand=dot(N,normalize(delta+vec2(.001,.001)));
    float spec2=.72*spot*pow(max(.0,hand),3.);
    float hot=.58*exp(-sq((dist-.42)/.69))+.11*fres+.13*exp(-sq((dist-1.35)/1.55));
    c+=ice*(.13+spec+spec2)*hot*light.w;
    c+=mix(vec3(.27),vec3(.24,.64,1.),light.y)*(rim*.081+spot*.016)*tint.a;
    if(light.y<.5)c*=1.-.68*exp(-sq(dist/1.6));
    c*=1.-.060*exp(-sq((dist-2.35)/1.5));
    result=vec4(c,aa);
 }`;
 const materials={
  rail:[.58,10,36, .027,.072,.15, .8,.65],
  panel:[.53,7.2,37, .033,.088,.175,1.,.76],
  compose:[.40,4.5,47, .083,.168,.29,1.35,1.02],
  floating:[.42,7,34, .07,.16,.31,1.15,.86],
  focus:[.51,5.5,32, .075,.167,.35,1.3,.87],
  button:[.44,3,24, .121,.28,.56,1.02,.75],
  toolbar:[.54,6,19, .054,.104,.199,.95,.68]
 };
 let gl=null,prog,texture,a={},ready=false,frame=0,frames=0,last=0,entries=[]
 let dim=null,dirty=true,delay=0,phase=0,idle=false
 let brightness=.9,gain=1.3,flow=1,focused=document.hasFocus()
 let point=null,px=.64,py=.34,aimX=.64,aimY=.34,hot=0,activeUntil=0
 const now=()=>performance.now()

 const clean=new AbortController()
 const opts={signal:clean.signal}
 let ended=false,failed=false,enabled=false
 let art=null,pending=null,wanted='',current=null,transition=null
 let interactive=true,lowLight=false,chat=false,wave=null
 function upload(){
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,art)
   gl.generateMipmap(gl.TEXTURE_2D)
   gl.uniform2f(a.texSize,art.width,art.height)
   gl.uniform1i(a.theme,current.kind)
 }
 function endFade(){
   if(!transition)return
   const {fader,animation}=transition
   transition=null;animation.onfinish=null;animation.cancel();fader.remove()
 }
 function select(scene){
   if(wanted===scene.id)return
   wanted=scene.id
   if(pending){pending.onload=pending.onerror=null;pending=null}
   if(current===scene)return
   const next=new Image()
   pending=next;next.decoding='async'
   const paint=()=>{
     if(ended||pending!==next||scene.id!==wanted)return
     pending=null;next.onload=next.onerror=null
     endFade()
     if(current&&canFlow()&&!shell.closest('[data-lumi-eco]')){
       // Fade only our own previous bundled artwork. This layer never contains
       // rendered app content and is removed on rapid changes, blur or pause.
       const fader=fallback.cloneNode(false)
       fader.removeAttribute('data-move');fader.removeAttribute('hidden');fader.setAttribute('data-fade','')
       canvas.after(fader)
       const animation=fader.animate([{opacity:.85},{opacity:0}],{duration:320,easing:'cubic-bezier(.23,.72,.25,1)'})
       transition={fader,animation};animation.onfinish=()=>{if(transition?.fader===fader)endFade()}
     }
     current=scene;art=next;wave=null
     fallback.dataset.scene=scene.id
     fallback.style.setProperty('--lumi-art','url("'+scene.art+'")')
     if(ready&&!failed){
       try{upload();changed()}catch{failed=true;canvas.hidden=true;stop()}
     }else init()
     fallbackState()
   }
   next.onload=paint
   next.onerror=()=>{
     if(ended||pending!==next)return
     pending=null
     if(!current&&scene.kind!==0)select(chosen('classic'))
   }
   next.src=scene.art
 }
 function reading(value){
   if(lowLight===value)return
   lowLight=value
   fallback.toggleAttribute('data-reading',value);kick()
 }
 const measured=new Set(),resizer=new ResizeObserver(changed)
 function canFlow(){return enabled&&focused&&!document.hidden&&flow>0}
 function fallbackState(){
   fallback.hidden=ready&&!failed&&!canvas.hidden&&enabled
   fallback.toggleAttribute('data-move',canFlow()&&!fallback.hidden)
 }
 function stop(){
   if(frame)cancelAnimationFrame(frame)
   if(delay)clearTimeout(delay)
   frame=delay=0;last=0
 }
 function changed(){dirty=true;kick()}
 function kick(urgent=true){
   if(ended||!enabled||document.hidden||failed||!ready)return
   if(urgent&&delay){clearTimeout(delay);delay=0}
   if(!frame&&!delay)frame=requestAnimationFrame(render)
 }
 function limit(){return idle?98:(now()<activeUntil?38:lowLight?75:52)}
 function schedule(){
   if(!canFlow()||!ready||failed||ended||delay||frame)return
   delay=setTimeout(()=>{delay=0;kick(false)},Math.max(2,limit()-(now()-last)-5))
 }
 function pointer(x,y){
   if(!enabled||!interactive||!flow||!focused||document.hidden)return
   point=Number.isFinite(x)&&Number.isFinite(y)?[x,y]:null
   const stamp=now()
   if(point&&(!wave||(stamp-wave.time>425&&Math.hypot(x-wave.x,y-wave.y)>48))){
     wave={x,y,time:stamp}
   }
   activeUntil=stamp+500
   if(!delay&&!frame)kick()
 }
 function activity(){idle=true;hot=now()+550}
 function visibility(){
   focused=document.hasFocus()
   shell.toggleAttribute('data-lumi-front',focused&&!document.hidden)
   if(!focused||document.hidden){
     point=null;wave=null;stop();endFade()
   }else{dirty=true;kick()}
   fallbackState()
 }
 function compile(t,src){
    const shader=gl.createShader(t);gl.shaderSource(shader,src);gl.compileShader(shader)
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('shader')
    return shader
 }
 function init(){
   if(ended||!enabled||failed||!art?.naturalWidth||ready)return
   try{
     gl=canvas.getContext('webgl2',{alpha:false,depth:false,stencil:false,antialias:false,preserveDrawingBuffer:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true})
     if(!gl)throw Error('unavailable')
     prog=gl.createProgram()
     for(const [type,source] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]){
       const shader=compile(type,source);gl.attachShader(prog,shader);gl.deleteShader(shader)
     }
     gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error('link')
     gl.useProgram(prog)
     for(const k of ['viewport','shift','pointer','texSize','rect','opt','tint','light','scene','ocean','theme','wake','reading'])a[k]=gl.getUniformLocation(prog,k)
     texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.MIRRORED_REPEAT)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.MIRRORED_REPEAT)
     gl.uniform1i(a.scene,0);upload()
     gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
     ready=true;changed()
   }catch{failed=true;canvas.hidden=true;fallbackState()}
 }
 function tile(x,y,w,h,rad,k){
    const mat=materials[k]||materials.panel
    gl.uniform4f(a.rect,x,y,w,h)
    gl.uniform4f(a.opt,rad,mat[0],mat[1],mat[2])
    gl.uniform4f(a.tint,mat[3],mat[4],mat[5],mat[6])
    gl.uniform4f(a.light,brightness*(lowLight?.76:1),k==='compose'?1:0,1.08,mat[7]*gain)
    gl.drawArrays(gl.TRIANGLES,0,3)
 }
 function measure(){
   const base=shell.getBoundingClientRect(),w=base.width,h=base.height
   if(!w||!h)return null
   const ratio=Math.min(devicePixelRatio,1.5,Math.sqrt(1390000/(w*h)))
   const pw=Math.max(1,Math.round(w*ratio)),ph=Math.max(1,Math.round(h*ratio))
   if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph}
   gl.viewport(0,0,pw,ph)
   gl.uniform2f(a.viewport,w,h)
   const edge=shell.querySelector('[data-app-shell-surface-backing]')?.getBoundingClientRect().left
   const tiles=[]
   for(const [el,key,rad] of entries){
     if(!el.isConnected||!el.offsetWidth)continue
     const r=el.getBoundingClientRect()
     if(key==='rail'&&(r.left<base.left-1||r.right>edge+3||r.width<42))continue
     if(r.width<20||r.height<12||r.left>base.right||r.bottom<base.top)continue
     tiles.push([r.left-base.left,r.top-base.top,r.width,r.height,rad,key])
   }
   const composer=tiles.find(t=>t[5]==='compose')
   const center=composer?composer[0]+composer[2]/2:w*.6
   return {w,h,base,tiles,center,half:composer?composer[2]*.51:w*.34}
 }
 function render(time){
   frame=0
   if(ended||!enabled||!ready||document.hidden||failed)return
   idle=time<hot
   const elapsed=last?Math.min(135,Math.max(0,time-last)):0
   if(last&&elapsed<28&&canFlow()){schedule();return}
   last=time
   try{
     if(dirty||!dim){dim=measure();dirty=false}
     if(!dim)return
     const {w,h,base,tiles}=dim
     if(canFlow()){
       phase+=elapsed*.001*flow*(lowLight?.56:1)
       const a=1-Math.exp(-elapsed/190)
       aimX=point?Math.min(1,Math.max(0,(point[0]-base.left)/w)):.64
       aimY=point?Math.min(1,Math.max(0,(point[1]-base.top)/h)):.34
       px+=(aimX-px)*a;py+=(aimY-py)*a
     }
     gl.uniform2f(a.shift,(px-.64)*.013,(py-.34)*.013)
     gl.uniform2f(a.pointer,px*w,py*h)
     gl.uniform3f(a.ocean,phase,gain,1)
     gl.uniform4f(a.reading,dim.center,dim.half,chat?1:0,lowLight?1:0)
     const age=wave?(time-wave.time)*.001:5
     if(wave&&age>=0&&age<1.65&&interactive&&canFlow())gl.uniform4f(a.wake,wave.x-base.left,wave.y-base.top,age,lowLight?.36:.78)
     else gl.uniform4f(a.wake,0,0,2,0)
     tile(0,0,w,h,-1,'panel')
     for(const tileArgs of tiles)tile(...tileArgs)
     frames++
     if(canvas.hidden||!fallback.hidden){canvas.hidden=false;fallbackState()}
     schedule()
   }catch{canvas.hidden=true;failed=true;stop();fallbackState()}
 }
 function tune(prefs){
   brightness=prefs.brightness/100;gain=prefs.highlights/100;flow=prefs.flow/100
   interactive=prefs.interactive
   if(flow===0||!interactive){
     wave=point=null;px=aimX=.64;py=aimY=.34
     if(flow===0){stop();endFade()}
   }
   select(chosen(prefs.scene))
   fallback.style.setProperty('--lumi-bright',String(brightness))
   fallback.style.setProperty('--lumi-contrast',String(1.025+gain*.075))
   fallback.style.setProperty('--lumi-high',String(gain))
   fallback.style.setProperty('--lumi-tempo',(25/Math.max(.05,flow))+'s')
   fallbackState()
   kick()
 }
 function update(active,targets,inThread){
   chat=!!inThread
   enabled=active
   fallbackState()
   if(!active){
     stop();endFade();wave=point=null;dim=null;canvas.hidden=true;resizer.disconnect();measured.clear();entries=[]
     if(gl&&canvas.width>1){canvas.width=1;canvas.height=1}
     return
   }
   entries=targets.filter(([el])=>el)
   const next=new Set([shell,...entries.map(o=>o[0])])
   for(const el of measured)if(!next.has(el)){resizer.unobserve(el);measured.delete(el)}
   for(const el of next)if(!measured.has(el)){resizer.observe(el);measured.add(el)}
   init();changed()
 }
 function release(){
   ended=true;clean.abort();stop();resizer.disconnect()
   if(pending)pending.onload=pending.onerror=null
   pending=art=null;endFade();canvas.remove();fallback.remove()
   shell.removeAttribute('data-lumi-front')
   try{if(gl){gl.deleteTexture(texture);gl.deleteProgram(prog);gl.getExtension('WEBGL_lose_context')?.loseContext()}}catch{}
 }
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();ready=false;canvas.hidden=true;stop();fallbackState()},opts)
 canvas.addEventListener('webglcontextrestored',init,opts)
 document.addEventListener('visibilitychange',visibility,opts)
 window.addEventListener('blur',visibility,opts)
 window.addEventListener('focus',visibility,opts)
 shell.addEventListener('input',activity,{...opts,capture:true,passive:true})
 shell.addEventListener('wheel',activity,{...opts,capture:true,passive:true})
 window.addEventListener('resize',changed,opts)
 // A native sidebar transition changes positions without necessarily resizing a lens.
 shell.addEventListener('transitionend',ev=>{
   if(/^(width|left|margin-left|padding-left|grid-template-columns)$/.test(ev.propertyName))changed()
 },opts)
 shell.toggleAttribute('data-lumi-front',focused&&!document.hidden)
 return {update,tune,pointer,changed,reading,destroy:release,get current(){return current?.id},get ready(){return ready&&enabled&&!failed&&!canvas.hidden},get frames(){return frames}}
}
