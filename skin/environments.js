// Local environment maps provide the distant sky and the baked reflection field.
// Surface normals, light transport, glints, the underwater shafts, the auroral
// folds, and the pointer wake are evaluated at render time, behind the native UI.
const environmentGLSL=`
 uniform int theme;
 uniform vec4 wake;     // XY in CSS pixels, elapsed seconds, strength
 uniform vec4 reading;  // active text column center, half width, active chat, dim
 vec2 screenUV(vec2 v){
    // Keep the surface visible on ultrawide displays, crop toward the light on portrait.
    float aspect=viewport.x/viewport.y;
    float span=clamp(.39+.61*aspect*texSize.y/texSize.x,.48,1.);
    float anchor=theme==1||theme==3?.94:(theme==2?.77:.60);
    vec2 uv=vec2(mix(anchor,v.x,span),v.y);
    vec2 look=shift*vec2(1.2,.85);
    if(theme==1||theme==3){
      float layer=smoothstep(.48,1.,v.x)*smoothstep(.05,.67,theme==3?v.y:1.-v.y);
      look*=.42+layer*1.45;
    }else if(theme==4){
      look*=.22+.76*(1.-smoothstep(.18,.85,v.y));
    }else look*=.35+.73*(1.-smoothstep(.08,.88,v.y));
    return (uv-.5)*.979+.5+look;
 }
 vec3 balance(vec3 col){
    float l=dot(col,vec3(.2126,.7152,.0722));
    float edge=smoothstep(.068,.46,l);
    vec3 low=col*vec3(.86,.94,1.02)+vec3(.004,.008,.019);
    vec3 high=col*(.31+.61*ocean.y);
    return mix(low,high,edge)*light.x;
 }
 // A gravity wave on the air/water interface. Spatial derivatives, not the
 // colour of the artwork, determine the refraction normal.
 vec2 gradientWave(vec2 pos,vec2 dir,float waveNumber,float steepness,float time){
    return dir*(steepness*cos(waveNumber*dot(pos,dir)-sqrt(9.81*waveNumber)*time));
 }
 vec3 seaLight(vec2 v,vec2 coord,vec3 base){
    float t=ocean.x;
    float source=theme==2?.84:.692;
    float u=v.x-source;
    float depth=v.y;
    float water=1.-smoothstep(.116,theme==3?.205:.244,depth);
    vec3 shade=base;
    float l=dot(base,vec3(.21,.72,.07));
    if(water>0.){
      float aspect=clamp(viewport.x/viewport.y,.72,2.55);
      vec3 ray=normalize(vec3((v.x-.5)*aspect,.334-depth,.72));
      vec2 at=ray.xz/max(ray.y,.065);
      float clock=t*.20;
      vec2 slope=gradientWave(at,vec2(.96,.28),3.8,.106,clock)
           +gradientWave(at,vec2(-.6,.8),6.9,.092,clock)
           +gradientWave(at,vec2(.28,-.96),11.5,.068,clock)
           +gradientWave(at,vec2(.8,.6),20.7,.042,clock)
           +gradientWave(at,vec2(-.96,.28),32.6,.021,clock);
      vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
      vec3 beam=normalize(vec3((source-.5)*aspect,.24,.72));
      float cosIn=clamp(dot(ray,n),.001,1.);
      float f=.0204+.9796*pow(1.-cosIn,5.);
      // Compare the incoming and outgoing refracted directions on the interface.
      vec3 transmitted=refract(-beam,n,1./1.333);
      vec3 toEye=refract(-ray,vec3(0.,1.,0.),1./1.333);
      float lightCone=max(.0,dot(transmitted,toEye));
      float pool=exp(-9.*u*u);
      float glint=pow(lightCone,245.)*(1.-f);
      float caustic=smoothstep(-.11,.14,dot(slope,vec2(.62,.78)));
      float strength=water*(.45+.55*pool);
      shade*=1.+strength*((caustic-.48)*.73+f*.18);
      vec3 glimmer=vec3(.55,.92,1.)*(glint*.23+.068*caustic*caustic);
      shade+=glimmer*strength*ocean.y*light.x*(.32+smoothstep(.055,.45,l));
    }
    // The beams share the surface light source. Distance controls spread and extinction.
    if(depth>.072&&depth<.79){
      float h=max(.04,depth-.065);
      float axis=(u+h*.73)/(h+.128);
      float cap=exp(-1.94*axis*axis)*smoothstep(.075,.236,depth)*(1.-smoothstep(.2,.77,depth));
      float rays=pow(.54+.46*cos(16.3*axis+.74*sin(t*.71+axis*5.)),3.);
      float thin=sq(.5+.5*cos(axis*39.-.53*t+.96*sin(6.36*axis+t*.8)));
      shade+=vec3(.034,.108,.149)*cap*(.17+.58*rays+.25*thin)*ocean.y*light.x;
    }
    if(theme==2&&depth>.937){
      float r=.5+.5*sin(25.*v.x-t*.82+sin(106.*depth+t*.63));
      shade+=vec3(.016,.101,.15)*r*r*ocean.y*light.x*smoothstep(.937,.995,depth)*min(1.,l*15.);
    }
    return shade;
 }
 vec3 crystalLight(vec2 v,vec2 coord,vec3 base){
    float t=ocean.x;
    float region=theme==1?smoothstep(.45,.93,v.x+.15*(1.-v.y)):smoothstep(.64,1.32,v.x+.58*v.y)*smoothstep(.065,.293,v.y);
    float l=dot(base,vec3(.2126,.7152,.0722));
    if(region>.01){
      // The high frequency part of the polished edge catches the key light.
      float edge=textureLod(scene,coord,.5).b-textureLod(scene,coord,4.32).b;
      vec2 dir=normalize(vec2(.85,theme==1?.70:-.60));
      vec2 c=v-vec2(.5);
      float s=dot(c,dir);
      float bend=theme==1?c.y+.87*c.x:c.y-1.5*c.x;
      vec3 n=normalize(vec3(dir*(bend*.83+edge*.55),1.));
      vec3 key=normalize(vec3(.74*sin(.63*t),-.51+.24*cos(t*.37),.94));
      vec3 eye=normalize(vec3((pointer/viewport-.5)*.43,1.1));
      float spec=pow(max(.0,dot(reflect(-key,n),eye)),13.);
      float streak=pow(.5+.5*cos(14.3*s-1.07*t+.7*sin(t*.4)),5.);
      float violet=.5+.5*sin(t*.29+s*6.);
      vec3 ice=mix(vec3(.36,.82,1.),vec3(.70,.58,1.),violet);
      float lightPath=(.17+.79*streak+.17*spec)*max(.0,edge);
      base*=1.+region*(.16*streak+.13*spec-.06);
      base+=ice*region*ocean.y*light.x*(lightPath+.115*spec*smoothstep(.045,.29,l));
    }
    if(v.x<.59&&v.y>.52)base+=vec3(.016,.045,.091)*sq(.5+.5*cos(v.x*14.+t*.69))*ocean.y*light.x*min(1.,l*13.)*(1.-smoothstep(.30,.59,v.x))*smoothstep(.52,.76,v.y);
    return base;
 }
 vec3 polarLight(vec2 v,vec2 coord,vec3 base){
    float t=ocean.x;
    if(v.y<.59){
      float right=smoothstep(.10,.98,coord.x);
      float height=.075+.24*right;
      float soft=exp(-sq((v.y-height)/.118));
      float energy=0.;
      // View through five filament sheets at different distances. A tiny camera
      // displacement has a larger effect on the nearest fold.
      for(int i=0;i<5;i++){
        float z=.65+float(i)*.143;
        float x=(coord.x-.53)*z+.52+shift.x/z;
        float wave=sin(x*7.16-z+t*.44)+.47*cos(x*15.1-t*.31+z*3.);
        float d=v.y-height+.034*wave+(z-.97)*.083;
        float filament=sq(.55+.45*sin(x*83.+wave*6.4-z*8.+.62*t));
        energy+=exp(-sq((d+.026)/.084))*(.25+.75*filament)*(.48+.52*cos(x*9.-.69*t+z*4.));
      }
      vec3 col=mix(vec3(.31,.17,.86),vec3(.084,.91,.71),right);
      base*=1.+soft*(.21*cos(coord.x*11.-t*.54)+.11*sin(coord.x*33.+t*.77));
      base+=col*energy*.086*ocean.y*light.x;
    }
    if(v.y>.92){
      float bands=sin(510.*v.y+.61*t+sin(v.x*35.-.62*t));
      base*=1.+.095*bands*smoothstep(.92,.97,v.y);
    }
    return base;
 }
 // Damped circular wave in screen space. No history buffers or texture copies.
 vec3 rippleLight(vec2 p,vec3 col){
    if(wake.w<=.0||wake.z>1.65)return col;
    vec2 d=(p-wake.xy)*vec2(1.,1.26);
    float r=length(d);
    if(r>213.)return col;
    vec2 norm=d/max(1.,r);
    float wobble=1.85*sin(.049*d.y+2.3*wake.z)+.97*cos(d.x*.057-.54*wake.z);
    float distanceFromFront=r-(wake.z*106.+7.)+wobble;
    float fade=1.-smoothstep(.26,1.65,wake.z);
    float envelope=exp(-sq(distanceFromFront/18.))*fade;
    float crest=sin(.237*distanceFromFront);
    float focus=crest*envelope*wake.w;
    float angle=dot(norm,vec2(-.56,-.829));
    float reflected=pow(max(.0,angle*crest),3.)*envelope*wake.w;
    col*=1.+focus*.17;
    return col+vec3(.14,.31,.46)*(.18*max(0.,focus)+.61*reflected)*(.26+.32*ocean.y);
 }
 vec3 environment(vec2 p,vec2 uv){
    vec2 v=p/viewport;
    vec3 col=balance(textureLod(scene,uv,.08).rgb);
    if(theme==2||theme==3)col=seaLight(v,uv,col);
    if(theme==1||theme==3)col=crystalLight(v,uv,col);
    if(theme==4)col=polarLight(v,uv,col);
    col=rippleLight(p,col);
    // Keep moving specular peaks out of the reading column. Edge light remains
    // visible on the header, sidebar and the lower glass behind the composer.
    float zone=1.-smoothstep(reading.y*.72,reading.y*1.11,abs(p.x-reading.x));
    float chatWeight=smoothstep(.035,.25,v.y)*(1.-smoothstep(.77,1.,v.y));
    float shade=zone*chatWeight*reading.z;
    float l=dot(col,vec3(.2126,.7152,.0722));
    // Soft rolloff retains separation between the glints on bright wave crests.
    // Slight cool transmission prevents white specular peaks turning grey in shadow.
    float head=1.-smoothstep(19.,55.,p.y);
    float roof=mix(1.08,.46,shade);
    float knee=roof*.56;
    float excess=max(0.,l-knee);
    float range=roof-knee;
    float mapped=min(l,knee)+range*excess/(excess+range);
    col*=mapped/max(.0001,l);
    col*=1.-.14*shade;
    if(theme==2||theme==3){
      float cold=smoothstep(.43,.98,l)*(1.-smoothstep(.18,.31,v.y));
      col*=mix(vec3(1.),vec3(.64,1.024,1.13),cold);
    }
    col*=mix(vec3(1.),vec3(.34,.41,.46),head);
    return col;
 }
`
