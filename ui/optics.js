'use strict';
// One render context. Refraction uses the *same* source image as the background.
// Positions stay in CSS pixels; framebuffer resolution is capped separately.
window.Optics=(()=>{
 const canvas=document.getElementById('scene'),root=document.documentElement;
 const mq=matchMedia('(prefers-reduced-motion: reduce)'),transparent=matchMedia('(prefers-reduced-transparency: reduce)');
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
 uniform vec4 rect; // top-left, size
 uniform vec4 opt; // radius, tint, roughness, depth
 uniform vec4 tint;
 uniform vec4 light; // brightness, contrast, refraction, specular gain
 uniform sampler2D scene;
 out vec4 result;
 float sat(float x){return clamp(x,0.,1.);}
 float sq(float x){return x*x;}
 vec2 coords(vec2 uv){
    vec2 scale=max(viewport/texSize,vec2(0.));
    vec2 ratio=scale/max(scale.x,scale.y);
    return (uv/viewport-.5)*ratio*.974+.5 + shift;
 }
 vec3 capture(vec2 coord,float lod){
    vec3 col=textureLod(scene,coord,lod).rgb;
    return col*light.x;
 }
 void main(){
    vec2 p=uvPx;
    if(opt.x<0.){
        result=vec4(capture(coords(p),.14),1.);return;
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
    if(rim>.012&&light.z>.01){
       c.r=capture(tc-duv,lod*.82).r;
       c.b=capture(tc+duv,lod*.82).b;
    }
    float h=local.y/halfSize.y;
    float l=dot(c,vec3(.2126,.7152,.0722));
    c=mix(vec3(l),c,1.16);
    vec2 delta=(pointer-p);
    float spot=exp(-dot(delta,delta)/44000.);
    vec3 ice=vec3(.74,.89,1.);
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
    c+=vec3(.24,.64,1.)*(rim*.081+spot*.016)*tint.a;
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
 let gl=null,prog,texture,a={},ready=false,frame=0,frames=0,last=0,ratio=1,entries=[];
 let enabled=true,motion=true,amount=1,luma=1,visible=true,dirty=true,
     x=.56,y=.32,tx=x,ty=y,dx=0,dy=0,light=1,goal=1;
 function changed(){dirty=true;kick()}
 let watched=new Set();let watch=new ResizeObserver(changed);
 function compile(t,src){
    let s=gl.createShader(t);gl.shaderSource(s,src);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    return s;
 }
 const art=new Image();
 function init(){
  try{
    gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power',preserveDrawingBuffer:false});
    if(!gl)return;
    prog=gl.createProgram();gl.attachShader(prog,compile(gl.VERTEX_SHADER,vert));gl.attachShader(prog,compile(gl.FRAGMENT_SHADER,frag));gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);for(const k of ['viewport','shift','pointer','texSize','rect','opt','tint','light','scene'])a[k]=gl.getUniformLocation(prog,k);
    texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.MIRRORED_REPEAT);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,art);
    gl.generateMipmap(gl.TEXTURE_2D);gl.uniform1i(a.scene,0);
    gl.uniform2f(a.texSize,art.width,art.height);
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.SCISSOR_TEST);
    ready=true;dirty=true;kick();
  }catch(e){ready=false;console.warn(String(e));root.classList.remove('refracting')}
 }
 function kick(){if(!ready||!visible||document.hidden||!enabled||frame)return;frame=requestAnimationFrame(render)}
 function measure(){
    let next=new Set();
    let r=Math.min(devicePixelRatio||1,1.65,Math.sqrt(3300000/(innerWidth*innerHeight)));
    let w=Math.max(1,Math.round(innerWidth*r)),h=Math.max(1,Math.round(innerHeight*r));
    if(w!==canvas.width||h!==canvas.height){canvas.width=w;canvas.height=h}
    ratio=r;gl.viewport(0,0,w,h);
    gl.uniform2f(a.viewport,innerWidth,innerHeight);
    entries=[];
    document.querySelectorAll('[data-glass]').forEach(e=>{
       if(!e.offsetWidth||e.closest('[hidden]'))return;
       let b=e.getBoundingClientRect();
       if(b.right<=0||b.bottom<=0||b.x>=innerWidth||b.y>=innerHeight)return;
       let rad=parseFloat(getComputedStyle(e).borderTopLeftRadius)||1;
       let clip=e.closest('#home,#stats')?.getBoundingClientRect();
       entries.push([b.x,b.y,b.width,b.height,rad,e.dataset.glass,clip?.top??0,clip?.bottom??innerHeight]);
       if(!watched.has(e))watch.observe(e);next.add(e);
    });
    watched.forEach(el=>{if(!next.has(el))watch.unobserve(el)});watched=next;dirty=false;
 }
 function tile(x,y,w,h,rad,k,clipTop=0,clipBottom=innerHeight){
    const mat=materials[k]||materials.panel;
    const top=Math.max(y,clipTop),bottom=Math.min(y+h,clipBottom);
    if(bottom<=top)return;
    gl.scissor(Math.floor(x*ratio),Math.floor(canvas.height-bottom*ratio),Math.ceil(w*ratio)+1,Math.ceil((bottom-top)*ratio)+1);
    gl.uniform4f(a.rect,x,y,w,h);gl.uniform4f(a.opt,rad,mat[0],mat[1],mat[2]);
    gl.uniform4f(a.tint,mat[3],mat[4],mat[5],mat[6]);
    gl.uniform4f(a.light,luma*light,1,amount,mat[7]);
    gl.drawArrays(gl.TRIANGLES,0,3);
 }
 function render(now){
    frame=0;
    if(!ready||!visible||!enabled||document.hidden)return;
    const dt=Math.min(.04,Math.max(.008,(now-last)*.001));last=now;
    if(dirty)measure();
    let ease=motion?1.-Math.exp(-dt*13):1;
    x+=(tx-x)*ease;y+=(ty-y)*ease;light+=(goal-light)*ease;
    if(Math.abs(x-tx)<.0011)x=tx;
    if(Math.abs(y-ty)<.0011)y=ty;
    if(Math.abs(light-goal)<.005)light=goal;
    gl.uniform2f(a.shift,(x-.5)*.017,(y-.5)*.018);
    gl.uniform2f(a.pointer,x*innerWidth,y*innerHeight);
    tile(0,0,innerWidth,innerHeight,-1);
    for(let ent of entries)tile(...ent);
    root.classList.add('refracting');frames++;
    if(tx!=x||ty!=y||light!=goal)kick();
 }
 function config(v){
    enabled=!v.simple&&!transparent.matches;
    motion=!mq.matches&&!v.still&&!document.getElementById('app').classList.contains('focus');
    amount=Math.max(0,Math.min(2,(v.refraction??100)/100));
    luma=Math.max(.45,Math.min(1.35,(v.brightness??100)/100));
    root.style.setProperty('--luma',luma);
    root.classList.toggle('simple',!enabled);
    root.classList.toggle('still',mq.matches||!!v.still);
    window.Lenses?.config(v);
    if(!motion){tx=.56;ty=.32}
    if(!enabled)root.classList.remove('refracting');
    else changed();
 }
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();ready=false;root.classList.remove('refracting')});
 canvas.addEventListener('webglcontextrestored',init);
 let opts={};
 [mq,transparent].forEach(q=>q.addEventListener('change',()=>config(opts)));
 document.addEventListener('pointermove',e=>{
    if(!motion||e.pointerType=='touch')return;
    tx=Math.max(0,Math.min(1,e.clientX/innerWidth));ty=Math.max(0,Math.min(1,e.clientY/innerHeight));kick()
 },{passive:true});
 addEventListener('resize',changed);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)changed()});
 art.onload=init;art.src='abyss.webp';
 return {changed,config:v=>{opts=v;config(v)},scene:mode=>{goal=document.getElementById('app').classList.contains('focus')?.43:mode==='chat'?.56:mode==='stats'?.82:1;changed()},
         pause:v=>{visible=!v;if(visible)changed()},get frames(){return frames},get ready(){return ready}};
})();
