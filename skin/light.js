// One event-driven WebGL2 pass. Only the packaged navy artwork is ever sampled.
// Snell refraction is drawn behind chrome. Text and image previews remain native.
function glassLayer(shell,artURL){
 const canvas=document.createElement('canvas')
 canvas.setAttribute('data-lumi-canvas','');canvas.setAttribute('aria-hidden','true');canvas.hidden=true
 shell.prepend(canvas)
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

 const clean=new AbortController()
 const opts={signal:clean.signal}
 let ended=false,failed=false,enabled=false
 const art=new Image()
 const measured=new Set(),resizer=new ResizeObserver(changed)
 function changed(){kick()}
 function kick(){
   if(ended||document.hidden||!enabled||frame||failed||!ready)return
   frame=requestAnimationFrame(render)
 }
 function compile(t,src){
    const shader=gl.createShader(t);gl.shaderSource(shader,src);gl.compileShader(shader)
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('shader')
    return shader
 }
 function init(){
   if(ended||!enabled||failed||!art.naturalWidth||ready)return
   try{
     gl=canvas.getContext('webgl2',{alpha:false,depth:false,stencil:false,antialias:false,preserveDrawingBuffer:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true})
     if(!gl)throw Error('unavailable')
     prog=gl.createProgram()
     for(const [type,source] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]){
       const shader=compile(type,source);gl.attachShader(prog,shader);gl.deleteShader(shader)
     }
     gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error('link')
     gl.useProgram(prog)
     for(const k of ['viewport','shift','pointer','texSize','rect','opt','tint','light','scene'])a[k]=gl.getUniformLocation(prog,k)
     texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.MIRRORED_REPEAT)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.MIRRORED_REPEAT)
     gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,art)
     gl.generateMipmap(gl.TEXTURE_2D);gl.uniform1i(a.scene,0)
     gl.uniform2f(a.texSize,art.width,art.height)
     gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
     ready=true;changed()
   }catch{failed=true;canvas.hidden=true}
 }
 function tile(x,y,w,h,rad,k){
    const mat=materials[k]||materials.panel
    gl.uniform4f(a.rect,x,y,w,h)
    gl.uniform4f(a.opt,rad,mat[0],mat[1],mat[2])
    gl.uniform4f(a.tint,mat[3],mat[4],mat[5],mat[6])
    gl.uniform4f(a.light,1.03,1,1.08,mat[7])
    gl.drawArrays(gl.TRIANGLES,0,3)
 }
 function render(now){
   frame=0
   if(ended||!enabled||!ready||document.hidden||failed)return
   if(now-last<32){kick();return}
   last=now
   try{
     const base=shell.getBoundingClientRect(),w=base.width,h=base.height
     if(!w||!h)return
     ratio=Math.min(devicePixelRatio,1.5,Math.sqrt(1800000/(w*h)))
     const pw=Math.max(1,Math.round(w*ratio)),ph=Math.max(1,Math.round(h*ratio))
     if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph}
     gl.viewport(0,0,pw,ph)
     gl.uniform2f(a.viewport,w,h);gl.uniform2f(a.shift,0,0)
     gl.uniform2f(a.pointer,.64*w,.34*h)
     tile(0,0,w,h,-1,'panel')
     const edge=shell.querySelector('[data-app-shell-surface-backing]')?.getBoundingClientRect().left
     for(const [el,key,rad] of entries){
       if(!el.isConnected||!el.offsetWidth)continue
       const r=el.getBoundingClientRect()
       if(key==='rail'&&(r.left<base.left-1||r.right>edge+3||r.width<42))continue
       if(r.width<20||r.height<12||r.left>base.right||r.bottom<base.top)continue
       tile(r.left-base.left,r.top-base.top,r.width,r.height,rad,key)
     }
     frames++;canvas.hidden=false
   }catch{canvas.hidden=true;failed=true}
 }
 function update(active,targets){
   enabled=active
   if(!active){
     if(frame)cancelAnimationFrame(frame)
     frame=0;canvas.hidden=true;resizer.disconnect();measured.clear();entries=[]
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
   ended=true;clean.abort();cancelAnimationFrame(frame);resizer.disconnect()
   art.onload=null;canvas.remove()
   try{if(gl){gl.deleteTexture(texture);gl.deleteProgram(prog);gl.getExtension('WEBGL_lose_context')?.loseContext()}}catch{}
 }
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();ready=false;canvas.hidden=true},opts)
 canvas.addEventListener('webglcontextrestored',init,opts)
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)changed()},opts)
 window.addEventListener('resize',changed,opts)
 // A native sidebar transition changes positions without necessarily resizing a lens.
 shell.addEventListener('transitionend',ev=>{
   if(/^(width|left|margin-left|padding-left|grid-template-columns)$/.test(ev.propertyName))changed()
 },opts)
 art.onload=init;art.src=artURL
 return {update,changed,destroy:release,get ready(){return ready&&enabled&&!failed&&!canvas.hidden},get frames(){return frames}}
}
