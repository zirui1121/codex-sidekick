// Offline studio render. UV is top down, scene-linear light.
const header = '#version 300 es\n'+String.raw`
precision highp float;
#define PI 3.14159265359
uniform vec2 size;
out vec4 outPix;
float sat(float x){return clamp(x,0.,1.);}
float bell(float x,float w){return exp(-x*x/(w*w));}
float noise2(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float n(vec2 p){vec2 k=floor(p),f=fract(p); f=f*f*(3.-2.*f);return mix(mix(noise2(k),noise2(k+vec2(1,0)),f.x),mix(noise2(k+vec2(0,1)),noise2(k+vec2(1)),f.x),f.y);}
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
`;
const waves=header+String.raw`
float crest(float x,float t){
  return .68-.25*x+.21*sin(5.15*x-.18+.38*t)+.016*sin(x*10.+.4*t)+.114*t*sin(3.7*x+1.9)+.022*t*t;
}
vec3 veil(vec3 bg,float d,float width,float x,float j,vec3 light,float opacity){
  float t=d/width;
  float shade=smoothstep(-.002,.001,d)*bell(t,.84);
  vec3 c=mix(bg,bg*.24+vec3(.008,.022,.055),opacity*shade);
  c+=light*(.12*bell(t,1.4)+.17*bell(t-.08,.19)+.17*bell(t+.25,.48));
  float sp=pow(abs(cos(6.9*x + j*.88)),3.);
  c+=light*((.31+.24*sp)*bell(d,.0013)+.26*bell(d,.004)+.08*bell(d,.013));
  float band=abs(t)*80.+j*1.1;
  float f=pow(max(0.,cos(band+.45*cos(band*.5))),8.);
  c+=light*(.042*f+.016*cos(t*155.+j))*bell(t,.57);
  return c;
}
vec3 ocean(vec2 p){
  float x=p.x, y=p.y;
  float ax=abs(x-.57);
  vec3 c=vec3(.013,.036,.086);
  c+=vec3(.027,.084,.183)*bell(length((p-vec2(.55,.42))*vec2(.98,1.12)),.64);
  c+=vec3(.02,.068,.165)*bell(length((p-vec2(.88,.1))*vec2(.93,1.)),.4);
  c+=vec3(.043,.078,.16)*bell(length((p-vec2(.075,.68))*vec2(.85,.9)),.46);
  float h0=crest(x,0.);
  float fog=(n(vec2(x*3.8,y*4.))*.82+.21)*(n(vec2(x*6.,y*5.))*.24+.9);
  c+=vec3(.0,.09,.29)*fog*bell(y-h0+.10,.31);
  float lift=.37+.63*cos(x*5.75+1.2)*cos(x*5.75+1.2);
  vec3 l1=mix(vec3(.04,.34,.94),vec3(.25,.71,1.),sat(.55+.6*sin(6.5*x+.2)));
  vec3 l2=mix(vec3(.21,.25,.87),vec3(.05,.5,.97),sat(.3+.6*sin(x*10.+.8)));
  // Several folded caustic planes intersect, grazing light stays on the bevels.
  c=veil(c,y-(.34+.58*x-.11*cos(x*4.3+.6)),.12,x,2.,l2*.48,.91);
  c=veil(c,y-(.47+.31*sin(x*4.9-.2)),.14,x,4.,l1*.39,1.);
  c=veil(c,y-(h0-.073+.063*cos(x*6.+.5)),.185,x,2.,l2*(.22+.39*lift),.94);
  float star=bell(x-.84,.125);
  c+=vec3(.053,.23,.52)*bell(y-h0+.015,.061)*star;
  vec3 comb=vec3(0.);
  for(int i=0;i<44;i++){
      float j=float(i)/43.;
      float u=y-crest(x,-.84+.82*j);
      float w=.00045+.0017*(.5+.5*cos(j*32.+4.*x));
      comb+=(.004+.026*j*j)*l1*bell(u,w)*(.7+.3*sin(j*81.));
  }
  c+=comb;
  c=veil(c,y-h0,.17,x,.5,mix(l1,l2,.28)*(.79+.33*star),1.);
  c+=vec3(.31,.50,.74)*bell(y-h0,.00065)*(.15+.7*bell(x-.795,.085)+.6*bell(x-.23,.092));
  c=veil(c,y-crest(x,.28),.19,x,1.,l2*.56,.82);
  c=veil(c,y-crest(x,.75),.145,x,3.,l1*(.42+.24*lift),1.);
  c=veil(c,y-crest(x,1.55),.17,x,5.,l2*.33,.65);
  float alt=.61+.17*sin(5.2*x+.4)+.035*x;
  float d2=y-alt;
  c=veil(c,d2,.155,x,2.,l1*(.22+.7*bell(x-.96,.135)+.3*bell(x-.34,.13)),.95);
  c=veil(c,d2-.07*sin(x*7.+.8)-.075,.12,x,2.1,l2*.29,.9);
  c=veil(c,y-(.93-.22*sin(4.4*x-1.85)+.095*cos(5.*x)),.24,x,3.,l1*.14,.45);
  c*=1.-.42*smoothstep(.68,1.1,y);
  c=mix(c,vec3(.017,.046,.116),.41*bell(x-.56,.29)*bell(y-.38,.36));
  c+=vec3(.17,.34,.75)*bell(x-.60,.18)*bell(y-.18,.14)*.28;
  c+=vec3(.1,.23,.56)*bell(x-.01,.18)*bell(y-.55,.24)*.28;
  c*=1.-.31*smoothstep(.44,.81,length(p-vec2(.54,.48)));
  c=1.-exp(-c*1.13);
  return c;
}
void main(){
 vec2 px=gl_FragCoord.xy;vec2 p=vec2(px.x,size.y-px.y)/size;
 vec3 c=ocean(p);
 float grain=noise2(px)-.5;
 c+=grain*.009;
 outPix=vec4(c,1.);
}
`;
const gem=header+String.raw`
vec3 spin(vec3 p){
 p.xy=rot(-.33)*p.xy;p.yz=rot(.5)*p.yz;p.xz=rot(-.25)*p.xz;
 return p;
}
float sdf(vec3 at){
 vec3 p=spin(at);
 float a=atan(p.y,p.x);
 vec2 q=vec2(length(p.xy)-.615-.023*cos(a*3.),p.z-.104*sin(a*3.-.7));
 q=rot(1.5*a+.62)*q;
 vec2 b=abs(q)-vec2(.218,.064);
 return length(max(b,0.))+min(max(b.x,b.y),0.)-.064;
}
vec3 normal(vec3 p){
 vec2 d=vec2(.0006,0);
 return normalize(vec3(sdf(p+d.xyy)-sdf(p-d.xyy),sdf(p+d.yxy)-sdf(p-d.yxy),sdf(p+d.yyx)-sdf(p-d.yyx)));
}
float hit(vec3 o,vec3 d,float k){
 float dist=.0014;
 for(int i=0;i<128;i++){
  vec3 p=o+d*dist;
  float f=sdf(p)*k;
  if(f<.00042)return dist;
  if(dist>4.)break;
  dist+=f*.67;
 }
 return 12.;
}
vec3 env(vec3 d){
 d=normalize(d);
 vec3 c=vec3(.018,.052,.18)+vec3(.054,.19,.43)*smoothstep(-.45,.36,d.y);
 float h=d.y-.4*d.x;
 c+=vec3(2.4,4.6,7.)*bell(h-.58,.102);
 c+=vec3(8.6,9.6,10.)*bell(h-.44,.025);
 c+=vec3(.42,1.2,3.1)*bell(d.x+.85,.087);
 c+=vec3(.45,.29,2.1)*bell(h+.63,.205);
 c+=vec3(.32,1.6,3.2)*bell(h+.47,.047);
 c+=vec3(3.5,4.2,5.2)*bell(d.x-.66,.027)*smoothstep(-.8,.3,-d.y);
 c+=vec3(8.,7.,7.)*bell(dot(d,normalize(vec3(-.35,.68,.6)))-1.,.032);
 c*=1.-.84*bell(d.z+.46,.13)*smoothstep(.01,.24,-d.x);
 return c;
}
vec4 glass(vec2 xy){
 vec3 o=vec3(xy,2.);
 vec3 d=vec3(0.,0.,-1.);
 float t=hit(o,d,1.);
 if(t>4.)return vec4(0.);
 vec3 p=o+d*t;
 vec3 n=normal(p);
 float fr=.067+.91*pow(1.-abs(dot(n,d)),4.);
 vec3 c=env(reflect(d,n))*fr;
 vec3 throughput=vec3(1.-fr);
 d=refract(d,n,1./1.495);
 for(int i=0;i<6;i++){
  p+=d*.0022;
  float l=hit(p,d,-1.);
  if(l>4.)break;
  p+=l*d;
  n=-normal(p);
  vec3 trans=refract(d,n,1.495);
  float f=.068+.93*pow(1.-max(0.,-dot(n,d)),4.);
  throughput*=exp(-vec3(2.75,1.27,.18)*l);
  if(dot(trans,trans)>.5){
    c+=throughput*(1.-f)*env(trans)*.86;
    throughput*=f;
  }
  else c+=throughput*env(reflect(d,n))*.08;
  if(length(throughput)<.03)break;
  d=reflect(d,n);
 }
 c+=vec3(.005,.04,.16);
 c=pow(1.-exp(-c*1.24),vec3(.69));
 return vec4(c,1.);
}
void main(){
 vec2 v=(gl_FragCoord.xy/size-.5)*1.97;
 outPix=glass(v);
}
`;
function art(kind,w,h){
 const canvas=document.querySelector('canvas');canvas.width=w;canvas.height=h;
 const gl=canvas.getContext('webgl2',{preserveDrawingBuffer:true,alpha:true,premultipliedAlpha:false,antialias:false});
 if(!gl)throw new Error('WebGL 2 missing');
 function shader(type,src){let sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(sh));return sh}
 let prog=gl.createProgram();
 gl.attachShader(prog,shader(gl.VERTEX_SHADER,'#version 300 es\nvoid main(){gl_Position=vec4(float((gl_VertexID<<1)&2)*2.-1.,float(gl_VertexID&2)*2.-1.,0.,1.);}'));
 gl.attachShader(prog,shader(gl.FRAGMENT_SHADER,kind=='gem'?gem:waves));gl.linkProgram(prog);
 if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(prog));
 gl.useProgram(prog);gl.uniform2f(gl.getUniformLocation(prog,'size'),w,h);gl.viewport(0,0,w,h);
 gl.drawArrays(gl.TRIANGLES,0,3);
 return canvas.toDataURL(kind=='gem'?'image/png':'image/webp',.97).split(',')[1];
}

