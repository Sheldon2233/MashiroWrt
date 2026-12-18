//@@ plant-vs
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
struct PlantVertex{vec4 clip;vec3 color;vec4 info;};
// A real depth-tested, two-sided lamina. Rachises and five blade shapes share
// one indexed mesh. Changing the basis changes the leaf's position in 3-D.
// A real depth-tested, two-sided lamina. Rachises and five blade shapes share
// one indexed mesh. Changing the basis changes the leaf's position in 3-D.
PlantVertex plantVertex(vec2 param, vec4 base, vec4 axis, vec4 wing, vec4 ink, vec4 rootSeed) {
    float t=param.x;
    float side=param.y;
    float kind=base.w;
    float span=max(0.00003,length(wing.xyz));
    float axial=max(0.0001,length(axis.xyz));
    vec3 forward=axis.xyz/axial;
    vec3 across=wing.xyz/span;
    vec3 normal=normalize(cross(across,forward)+vec3(0.0,0.0,0.00001));
    float arch=sin(3.14159*t);
    float width=pow(max(0.0,sin(3.14159*pow(t,0.80))),0.73);
    float along=t;
    float ridge=0.26;
    if(kind<0.5){width=1.0-0.45*t;ridge=0.0;}
    else if(kind<1.5||kind>4.5){width=width*(0.95+0.05*cos(t*25.1+wing.w*2.1));}
    else if(kind<2.5){
        width=pow(smoothstep(0.0,0.82,t),0.72)*(1.0-0.14*smoothstep(0.82,1.0,t));
        along=t-0.24*t*t*side*side+t*t*t*(0.042*cos(side*9.42+wing.w*0.6)+0.020*cos(side*6.28));ridge=0.15;
    }else if(kind<3.5){
        width=pow(max(0.0,sin(t*3.14159)),0.62)*(0.94+0.06*sin(16.0*t+wing.w*4.0));ridge=0.42;
    }else{width=pow(max(0.0,sin(pow(t,0.72)*3.14159)),0.80);ridge=0.32;}
    vec3 world=base.xyz+axis.xyz*along+wing.xyz*width*side;
    world=world+normal*(ridge*span*(1.0-abs(side))*arch+axis.w*axial*arch*0.29);
    if(kind>2.5&&kind<3.5){world.y=world.y+axial*0.22*arch;world.z=world.z+span*side*0.18*sin(t*14.0+wing.w*4.0);}
    vec3 rel=world-rootSeed.xyz;
    float flex=smoothstep(0.0,0.65,length(rel))*step(.06,rootSeed.z);
    // The scroll pose persists when the gust dies. Three foreground crowns
    // lean along different arcs while their bases stay attached to the soil.
    float pose=ink.w*flex*view.y;
    world=world+vec3((.092+.041*view.y)*pose,.077*pose,(-.038+.071*sin(rootSeed.w))*pose);
    float near=clamp((world.z+0.8)*0.9,0.0,1.0);
    float phase=rootSeed.w+world.y*3.8+world.x*2.2;
    float breath=sin(motion.x*2.1+phase)*0.010*min(1.0,abs(motion.y)*1.35+abs(motion.z))*view.z;
    float gust=mix(motion.z*0.58,motion.y,near)*mix(.76,1.55,smoothstep(.14,.32,rootSeed.z));
    world.x=world.x+flex*(gust*0.068+breath+0.009*(motion.y-motion.z)*sin(phase*2.1));
    world.y=world.y+flex*(gust*0.018*sin(rootSeed.w+rel.x*4.0)-abs(gust)*0.009);
    world.z=world.z+flex*(gust*0.021*cos(rootSeed.w)+breath*0.38);
    float eye=max(1.1,2.75-world.z);
    vec2 art=vec2(0.5+world.x*2.75/(eye*1.5625),0.5-world.y*2.75/eye);
    vec2 cover=vec2(min(1.0,view.x/1.5625),min(1.0,1.5625/view.x));
    vec2 screen=(art-(vec2(1.0)-cover)*vec2(0.77,0.48))/cover;
    float optical=clamp((0.64-world.z)/1.62,0.035,0.98);
    vec3 n=normalize(normal+across*side*ridge+forward*(t-0.5)*axis.w*0.9);
    vec3 sunDir=normalize(vec3(-0.52,0.72,0.46));
    float lambert=dot(n,sunDir);
    float gap=0.50+0.50*sin(world.x*5.4+world.y*3.1+0.78*sin(world.z*3.6-world.y*4.2));
    float sunlight=0.34+0.66*smoothstep(0.08,0.94,gap);
    float lighting=0.58+sunlight*(0.42+0.54*max(0.0,lambert))+0.24*max(0.0,-lambert);
    float thinEdge=(0.35+0.65*abs(side))*(0.45+0.55*t)*step(0.5,kind);
    float sss=pow(max(0.0,-lambert)*0.65+0.35,1.25)*thinEdge*sunlight;
    float wax=pow(max(0.0,dot(n,normalize(vec3(-0.32,0.44,0.84)))),22.0)*sunlight;
    vec3 green=ink.xyz*lighting+ink.xyz*0.30*sss+vec3(0.115,0.175,0.042)*sss+vec3(0.065,0.085,0.072)*wax;
    // The light sources stay in world space as the blades turn with the wind.
    // Bake their contribution at vertices, once per plant redraw.
    vec3 toLamp= vec3(-0.58,-0.34,0.29) - world;
    vec3 toMoon= vec3(0.63,0.42,0.34) - world;
    float lantern= 1.0/(1.0+8.5*dot(toLamp,toLamp));
    float moon= 1.0/(1.0+3.3*dot(toMoon,toMoon));
    float lit= 0.16+0.84*abs(dot(n,normalize(toLamp)));
    float rim= 0.45+thinEdge*0.94+wax*0.50;
    vec3 warm= vec3(0.56,0.34,0.094)*lantern*lit*rim;
    vec3 cool= vec3(0.092,0.245,0.186)*moon*rim*(0.48+0.52*abs(dot(n,normalize(toMoon))));
    vec3 nightColour= green*vec3(0.43,0.54,0.64)+warm+cool;
    PlantVertex r;
    r.clip=vec4((screen.x*2.0-1.0)*eye,(1.0-screen.y*2.0)*eye,optical*eye,eye);
    r.color=mix(green,nightColour,motion.w);r.info=vec4(t,side,kind,optical);return r;
}

layout(location=0)in vec2 param;layout(location=1)in vec4 b;layout(location=2)in vec4 a;layout(location=3)in vec4 w;layout(location=4)in vec4 c;layout(location=5)in vec4 g;
out vec3 pc;out vec4 pi;
void main(){PlantVertex p=plantVertex(param,b,a,w,c,g);gl_Position=vec4(p.clip.xy,p.clip.z*2.-p.clip.w,p.clip.w);pc=p.color;pi=p.info;}
//@@ plant-fs
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
vec4 leafPixel(vec3 colour, vec4 v) {
    float large=smoothstep(1.7,2.9,v.z)*(1.0-smoothstep(4.4,5.0,v.z));
    float vein=(1.0-smoothstep(0.014,0.068,abs(v.y)))*sin(v.x*3.14159);
    float veinlets=pow(max(0.0,cos((v.x*13.0-abs(v.y)*2.1)*6.2832)),10.0)*large;
    float lamina=0.84+0.16*smoothstep(0.0,0.72,v.x)+0.052*(1.0-v.y*v.y);
    float fanVein=pow(max(0.0,cos(v.y*16.0/(0.56+v.x))),8.0)*(1.0-smoothstep(0.03,0.17,length(fwidth(v.xy))));
    float fan=(1.0-smoothstep(0.15,0.42,abs(v.z-2.0)))*fanVein;
    float tipGlow=smoothstep(0.45,1.0,v.x)*step(0.5,v.z)*0.085;
    vec3 hue=colour*(lamina+0.034*veinlets+0.075*fan+tipGlow)+vec3(0.082,0.095,0.032)*vein*(0.30+0.70*large);
    float atmosphere=smoothstep(0.32,0.98,v.w);
    vec3 day=mix(hue,vec3(0.56,0.70,0.64),atmosphere*0.54);
    vec3 duskBase=hue+vec3(0.037,0.018,0.057);
    vec3 dusk=mix(duskBase,vec3(0.23,0.193,0.302),atmosphere*0.57);
    return vec4(mix(day,dusk,motion.w),v.w);
}

in vec3 pc;in vec4 pi;out vec4 pixel;
void main(){pixel=leafPixel(pc,pi);}
//@@ sky
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
in vec2 uv;out vec4 pixel;
uniform sampler2D scene,levelA;
vec4 sharpAt(vec2 p){return texture(scene,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurA(vec2 p){return texture(levelA,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
// Dry, depth-aware blur glass. Bare pixels use the antialiased 3-D colour directly.
vec2 artUv(vec2 uv, float aspect) {
    vec2 span=vec2(min(1.0,aspect/1.5625),min(1.0,1.5625/aspect));
    return uv*span+(vec2(1.0)-span)*vec2(0.77,0.48);
}

vec4 sky(vec2 uv) {
    vec2 p=artUv(uv,view.x);
    vec2 d=p-vec2(0.16,0.08);
    float glow=exp(-dot(d*vec2(1.35,1.25),d*vec2(1.35,1.25))*1.35);
    float heightMix=smoothstep(0.04,0.96,p.y*0.82+p.x*0.24);
    float rayProj=d.x*0.68-d.y*0.73;
    float rayFade=smoothstep(0.0,0.45,d.x+d.y*0.85+0.25)*(1.0-smoothstep(0.45,1.35,length(d)));
    float beamA=exp(-pow((rayProj-0.06)*5.5,2.0))*rayFade;
    float beamB=exp(-pow((rayProj+0.24)*4.2,2.0))*rayFade*0.72;
    float bokehA=exp(-dot((p-vec2(0.38,0.22))*vec2(3.8,3.2),(p-vec2(0.38,0.22))*vec2(3.8,3.2)))*0.55;
    float bokehB=exp(-dot((p-vec2(0.56,0.34))*vec2(3.2,2.8),(p-vec2(0.56,0.34))*vec2(3.2,2.8)))*0.35;
    float shafts=clamp(beamA*0.22+beamB*0.16+bokehA*0.16+bokehB*0.12,0.0,0.48);

    vec3 mistDeep=mix(vec3(0.28,0.44,0.39),vec3(0.09,0.21,0.18),heightMix);
    vec3 mistMid=mix(vec3(0.58,0.72,0.66),mistDeep,smoothstep(0.18,0.92,heightMix));
    vec3 mistLight=mix(mistMid,vec3(0.83,0.89,0.84),smoothstep(0.18,0.95,glow));

    vec3 nightDeep=mix(vec3(0.19,0.14,0.24),vec3(0.09,0.075,0.13),heightMix);
    vec3 nightGlow=mix(nightDeep,vec3(0.36,0.27,0.36),smoothstep(0.22,0.95,glow));

    vec4 texDay=sharpAt(p);
    vec4 texNight=blurA(p);
    vec3 dayBase=mix(mistLight,texDay.rgb,texDay.a);
    vec3 nightBase=mix(nightGlow,texNight.rgb,texNight.a);
    vec3 day=clamp(dayBase+vec3(0.95,0.92,0.80)*shafts*0.12,vec3(0.0),vec3(0.96));
    vec3 dusk=clamp(nightBase+vec3(0.58,0.43,0.26)*shafts*0.045,vec3(0.0),vec3(1.0));
    return vec4(mix(day,dusk,motion.w),0.995);
}

void main(){pixel=sky(uv);}
//@@ far-under
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
in vec2 uv;out vec4 pixel;
uniform sampler2D scene,levelA,levelB,levelC,levelD;
vec2 sceneSize(){return vec2(textureSize(scene,0));}
vec4 sharpAt(vec2 p){return texture(scene,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurA(vec2 p){return texture(levelA,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurB(vec2 p){return texture(levelB,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurC(vec2 p){return texture(levelC,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurD(vec2 p){return texture(levelD,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
void main(){pixel=vec4(sharpAt(uv).rgb,1.);}
//@@ near-under
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
in vec2 uv;out vec4 pixel;
uniform sampler2D scene,levelA,levelB,levelC,levelD;
vec2 sceneSize(){return vec2(textureSize(scene,0));}
vec4 sharpAt(vec2 p){return texture(scene,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurA(vec2 p){return texture(levelA,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurB(vec2 p){return texture(levelB,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurC(vec2 p){return texture(levelC,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurD(vec2 p){return texture(levelD,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
// Dry, depth-aware blur glass. Bare pixels use the antialiased 3-D colour directly.
vec2 artUv(vec2 uv, float aspect) {
    vec2 span=vec2(min(1.0,aspect/1.5625),min(1.0,1.5625/aspect));
    return uv*span+(vec2(1.0)-span)*vec2(0.77,0.48);
}

vec4 sky(vec2 uv) {
    vec2 p=artUv(uv,view.x);
    vec2 d=p-vec2(0.16,0.08);
    float glow=exp(-dot(d*vec2(1.35,1.25),d*vec2(1.35,1.25))*1.35);
    float heightMix=smoothstep(0.04,0.96,p.y*0.82+p.x*0.24);
    float rayProj=d.x*0.68-d.y*0.73;
    float rayFade=smoothstep(0.0,0.45,d.x+d.y*0.85+0.25)*(1.0-smoothstep(0.45,1.35,length(d)));
    float beamA=exp(-pow((rayProj-0.06)*5.5,2.0))*rayFade;
    float beamB=exp(-pow((rayProj+0.24)*4.2,2.0))*rayFade*0.72;
    float bokehA=exp(-dot((p-vec2(0.38,0.22))*vec2(3.8,3.2),(p-vec2(0.38,0.22))*vec2(3.8,3.2)))*0.55;
    float bokehB=exp(-dot((p-vec2(0.56,0.34))*vec2(3.2,2.8),(p-vec2(0.56,0.34))*vec2(3.2,2.8)))*0.35;
    float shafts=clamp(beamA*0.22+beamB*0.16+bokehA*0.16+bokehB*0.12,0.0,0.48);

    vec3 mistDeep=mix(vec3(0.28,0.44,0.39),vec3(0.09,0.21,0.18),heightMix);
    vec3 mistMid=mix(vec3(0.58,0.72,0.66),mistDeep,smoothstep(0.18,0.92,heightMix));
    vec3 mistLight=mix(mistMid,vec3(0.83,0.89,0.84),smoothstep(0.18,0.95,glow));

    vec3 nightDeep=mix(vec3(0.19,0.14,0.24),vec3(0.09,0.075,0.13),heightMix);
    vec3 nightGlow=mix(nightDeep,vec3(0.36,0.27,0.36),smoothstep(0.22,0.95,glow));

    vec4 texDay=sharpAt(p);
    vec4 texNight=blurA(p);
    vec3 dayBase=mix(mistLight,texDay.rgb,texDay.a);
    vec3 nightBase=mix(nightGlow,texNight.rgb,texNight.a);
    vec3 day=clamp(dayBase+vec3(0.95,0.92,0.80)*shafts*0.12,vec3(0.0),vec3(0.96));
    vec3 dusk=clamp(nightBase+vec3(0.58,0.43,0.26)*shafts*0.045,vec3(0.0),vec3(1.0));
    return vec4(mix(day,dusk,motion.w),0.995);
}

// The two rear crowns move on separate periodic fields. Their drawn colours
// and optical depths are cached together; the near two groups remain 3-D.
vec4 rearLayers(vec2 uv) {
    vec2 crop=vec2(min(1.7,max(1.0,1.5625/view.x)),min(1.7,max(1.0,view.x/1.5625)));
    float tips=smoothstep(0.0,1.0,1.0-artUv(uv,view.x).y);
    vec4 far=sharpAt(uv+breeze.xy*crop*(.22+.78*tips));
    vec4 middle=blurA(uv+breeze.zw*crop*(.16+.84*tips*tips));
    if(middle.a<far.a){return middle;}
    return far;
}
vec4 forest(vec2 uv) {
    vec4 fronds=blurB(uv);
    if(fronds.a<.18){return fronds;}
    vec4 back=rearLayers(uv);
    if(fronds.a<back.a){return fronds;}
    return back;
}

void main(){pixel=vec4(rearLayers(uv).rgb,1.);}
//@@ assemble
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
in vec2 uv;out vec4 pixel;
uniform sampler2D scene,levelA,levelB,levelC,levelD;
vec2 sceneSize(){return vec2(textureSize(scene,0));}
vec4 sharpAt(vec2 p){return texture(scene,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurA(vec2 p){return texture(levelA,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurB(vec2 p){return texture(levelB,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurC(vec2 p){return texture(levelC,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurD(vec2 p){return texture(levelD,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
// Dry, depth-aware blur glass. Bare pixels use the antialiased 3-D colour directly.
vec2 artUv(vec2 uv, float aspect) {
    vec2 span=vec2(min(1.0,aspect/1.5625),min(1.0,1.5625/aspect));
    return uv*span+(vec2(1.0)-span)*vec2(0.77,0.48);
}

vec4 sky(vec2 uv) {
    vec2 p=artUv(uv,view.x);
    vec2 d=p-vec2(0.16,0.08);
    float glow=exp(-dot(d*vec2(1.35,1.25),d*vec2(1.35,1.25))*1.35);
    float heightMix=smoothstep(0.04,0.96,p.y*0.82+p.x*0.24);
    float rayProj=d.x*0.68-d.y*0.73;
    float rayFade=smoothstep(0.0,0.45,d.x+d.y*0.85+0.25)*(1.0-smoothstep(0.45,1.35,length(d)));
    float beamA=exp(-pow((rayProj-0.06)*5.5,2.0))*rayFade;
    float beamB=exp(-pow((rayProj+0.24)*4.2,2.0))*rayFade*0.72;
    float bokehA=exp(-dot((p-vec2(0.38,0.22))*vec2(3.8,3.2),(p-vec2(0.38,0.22))*vec2(3.8,3.2)))*0.55;
    float bokehB=exp(-dot((p-vec2(0.56,0.34))*vec2(3.2,2.8),(p-vec2(0.56,0.34))*vec2(3.2,2.8)))*0.35;
    float shafts=clamp(beamA*0.22+beamB*0.16+bokehA*0.16+bokehB*0.12,0.0,0.48);

    vec3 mistDeep=mix(vec3(0.28,0.44,0.39),vec3(0.09,0.21,0.18),heightMix);
    vec3 mistMid=mix(vec3(0.58,0.72,0.66),mistDeep,smoothstep(0.18,0.92,heightMix));
    vec3 mistLight=mix(mistMid,vec3(0.83,0.89,0.84),smoothstep(0.18,0.95,glow));

    vec3 nightDeep=mix(vec3(0.19,0.14,0.24),vec3(0.09,0.075,0.13),heightMix);
    vec3 nightGlow=mix(nightDeep,vec3(0.36,0.27,0.36),smoothstep(0.22,0.95,glow));

    vec4 texDay=sharpAt(p);
    vec4 texNight=blurA(p);
    vec3 dayBase=mix(mistLight,texDay.rgb,texDay.a);
    vec3 nightBase=mix(nightGlow,texNight.rgb,texNight.a);
    vec3 day=clamp(dayBase+vec3(0.95,0.92,0.80)*shafts*0.12,vec3(0.0),vec3(0.96));
    vec3 dusk=clamp(nightBase+vec3(0.58,0.43,0.26)*shafts*0.045,vec3(0.0),vec3(1.0));
    return vec4(mix(day,dusk,motion.w),0.995);
}

// The two rear crowns move on separate periodic fields. Their drawn colours
// and optical depths are cached together; the near two groups remain 3-D.
vec4 rearLayers(vec2 uv) {
    vec2 crop=vec2(min(1.7,max(1.0,1.5625/view.x)),min(1.7,max(1.0,view.x/1.5625)));
    float tips=smoothstep(0.0,1.0,1.0-artUv(uv,view.x).y);
    vec4 far=sharpAt(uv+breeze.xy*crop*(.22+.78*tips));
    vec4 middle=blurA(uv+breeze.zw*crop*(.16+.84*tips*tips));
    if(middle.a<far.a){return middle;}
    return far;
}
vec4 forest(vec2 uv) {
    vec4 fronds=blurB(uv);
    if(fronds.a<.18){return fronds;}
    vec4 back=rearLayers(uv);
    if(fronds.a<back.a){return fronds;}
    return back;
}

void main(){pixel=forest(uv);}
//@@ animate-rear
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
in vec2 uv;out vec4 pixel;
uniform sampler2D scene,levelA,levelB,levelC,levelD;
vec2 sceneSize(){return vec2(textureSize(scene,0));}
vec4 sharpAt(vec2 p){return texture(scene,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurA(vec2 p){return texture(levelA,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurB(vec2 p){return texture(levelB,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurC(vec2 p){return texture(levelC,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurD(vec2 p){return texture(levelD,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
// Dry, depth-aware blur glass. Bare pixels use the antialiased 3-D colour directly.
vec2 artUv(vec2 uv, float aspect) {
    vec2 span=vec2(min(1.0,aspect/1.5625),min(1.0,1.5625/aspect));
    return uv*span+(vec2(1.0)-span)*vec2(0.77,0.48);
}

vec4 sky(vec2 uv) {
    vec2 p=artUv(uv,view.x);
    vec2 d=p-vec2(0.16,0.08);
    float glow=exp(-dot(d*vec2(1.35,1.25),d*vec2(1.35,1.25))*1.35);
    float heightMix=smoothstep(0.04,0.96,p.y*0.82+p.x*0.24);
    float rayProj=d.x*0.68-d.y*0.73;
    float rayFade=smoothstep(0.0,0.45,d.x+d.y*0.85+0.25)*(1.0-smoothstep(0.45,1.35,length(d)));
    float beamA=exp(-pow((rayProj-0.06)*5.5,2.0))*rayFade;
    float beamB=exp(-pow((rayProj+0.24)*4.2,2.0))*rayFade*0.72;
    float bokehA=exp(-dot((p-vec2(0.38,0.22))*vec2(3.8,3.2),(p-vec2(0.38,0.22))*vec2(3.8,3.2)))*0.55;
    float bokehB=exp(-dot((p-vec2(0.56,0.34))*vec2(3.2,2.8),(p-vec2(0.56,0.34))*vec2(3.2,2.8)))*0.35;
    float shafts=clamp(beamA*0.22+beamB*0.16+bokehA*0.16+bokehB*0.12,0.0,0.48);

    vec3 mistDeep=mix(vec3(0.28,0.44,0.39),vec3(0.09,0.21,0.18),heightMix);
    vec3 mistMid=mix(vec3(0.58,0.72,0.66),mistDeep,smoothstep(0.18,0.92,heightMix));
    vec3 mistLight=mix(mistMid,vec3(0.83,0.89,0.84),smoothstep(0.18,0.95,glow));

    vec3 nightDeep=mix(vec3(0.19,0.14,0.24),vec3(0.09,0.075,0.13),heightMix);
    vec3 nightGlow=mix(nightDeep,vec3(0.36,0.27,0.36),smoothstep(0.22,0.95,glow));

    vec4 texDay=sharpAt(p);
    vec4 texNight=blurA(p);
    vec3 dayBase=mix(mistLight,texDay.rgb,texDay.a);
    vec3 nightBase=mix(nightGlow,texNight.rgb,texNight.a);
    vec3 day=clamp(dayBase+vec3(0.95,0.92,0.80)*shafts*0.12,vec3(0.0),vec3(0.96));
    vec3 dusk=clamp(nightBase+vec3(0.58,0.43,0.26)*shafts*0.045,vec3(0.0),vec3(1.0));
    return vec4(mix(day,dusk,motion.w),0.995);
}

// The two rear crowns move on separate periodic fields. Their drawn colours
// and optical depths are cached together; the near two groups remain 3-D.
vec4 rearLayers(vec2 uv) {
    vec2 crop=vec2(min(1.7,max(1.0,1.5625/view.x)),min(1.7,max(1.0,view.x/1.5625)));
    float tips=smoothstep(0.0,1.0,1.0-artUv(uv,view.x).y);
    vec4 far=sharpAt(uv+breeze.xy*crop*(.22+.78*tips));
    vec4 middle=blurA(uv+breeze.zw*crop*(.16+.84*tips*tips));
    if(middle.a<far.a){return middle;}
    return far;
}
vec4 forest(vec2 uv) {
    vec4 fronds=blurB(uv);
    if(fronds.a<.18){return fronds;}
    vec4 back=rearLayers(uv);
    if(fronds.a<back.a){return fronds;}
    return back;
}

uniform bool openSky;
vec4 canopyPixel(vec4 c) {
 if(!openSky || motion.w<0.5){return vec4(c.rgb,1.0);}
 float coverage=1.0-smoothstep(0.981,0.995,c.a);
 return vec4(c.rgb*coverage,coverage);
}

void main(){pixel=canopyPixel(forest(uv));}
//@@ blur
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
in vec2 uv;out vec4 pixel;
uniform sampler2D scene,levelA,levelB,levelC,levelD;
vec2 sceneSize(){return vec2(textureSize(scene,0));}
vec4 sharpAt(vec2 p){return texture(scene,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurA(vec2 p){return texture(levelA,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurB(vec2 p){return texture(levelB,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurC(vec2 p){return texture(levelC,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurD(vec2 p){return texture(levelD,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}

vec4 downsample(vec2 uv) {
    vec2 tap=vec2(1.10)/sceneSize();
    vec2 flip=vec2(tap.x,-tap.y);
    return sharpAt(uv)*0.28+(sharpAt(uv+tap)+sharpAt(uv-tap)+sharpAt(uv+flip)+sharpAt(uv-flip))*0.18;
}

void main(){pixel=downsample(uv);}
//@@ raw
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
in vec2 uv;out vec4 pixel;
uniform sampler2D scene,levelA,levelB,levelC,levelD;
vec2 sceneSize(){return vec2(textureSize(scene,0));}
vec4 sharpAt(vec2 p){return texture(scene,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurA(vec2 p){return texture(levelA,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurB(vec2 p){return texture(levelB,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurC(vec2 p){return texture(levelC,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurD(vec2 p){return texture(levelD,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
uniform bool openSky;
vec4 canopyPixel(vec4 c) {
 if(!openSky || motion.w<0.5){return vec4(c.rgb,1.0);}
 float coverage=1.0-smoothstep(0.981,0.995,c.a);
 return vec4(c.rgb*coverage,coverage);
}

void main(){pixel=canopyPixel(sharpAt(uv));}
//@@ panel-vs
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
layout(location=0)in vec4 box;layout(location=1)in vec4 sceneBox;layout(location=2)in vec4 localBox;layout(location=3)in vec4 shape;
out vec2 surf,localPt;out vec4 panelShape;
void main(){vec2 q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1);vec2 xy=box.xy+q*box.zw;gl_Position=vec4(xy.x*2.-1.,1.-xy.y*2.,0.,1.);surf=sceneBox.xy+q*sceneBox.zw;localPt=localBox.xy+q*localBox.zw;panelShape=shape;}
//@@ panel-fs
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
uniform sampler2D scene,levelA,levelB,levelC,levelD;
vec2 sceneSize(){return vec2(textureSize(scene,0));}
vec4 sharpAt(vec2 p){return texture(scene,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurA(vec2 p){return texture(levelA,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurB(vec2 p){return texture(levelB,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurC(vec2 p){return texture(levelC,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurD(vec2 p){return texture(levelD,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
float cardCoverage(vec2 px, vec4 panel) {
    float radius=min(panel.w,.5*min(panel.x,panel.y));
    vec2 q=abs(px-panel.xy*.5)-panel.xy*.5+radius;
    float inside=radius-length(max(q,vec2(0.0)))-min(max(q.x,q.y),0.0);
    return smoothstep(-.8,.8,inside);
}

in vec2 surf,localPt;in vec4 panelShape;out vec4 pixel;
void main(){float opacity=cardCoverage(localPt,panelShape);if(opacity<.002)discard;pixel=vec4(sharpAt(surf).rgb,opacity);}
//@@ glass
#version 300 es
precision highp float;
uniform vec4 motion,view,breeze;
in vec2 uv;out vec4 pixel;
uniform sampler2D scene,levelA,levelB,levelC,levelD;
vec2 sceneSize(){return vec2(textureSize(scene,0));}
vec4 sharpAt(vec2 p){return texture(scene,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurA(vec2 p){return texture(levelA,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurB(vec2 p){return texture(levelB,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurC(vec2 p){return texture(levelC,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
vec4 blurD(vec2 p){return texture(levelD,clamp(vec2(p.x,1.-p.y),vec2(.0005),vec2(.9995)));}
// Dry, depth-aware blur glass. Bare pixels use the antialiased 3-D colour directly.
// Dry, depth-aware blur glass. Bare pixels use the antialiased 3-D colour directly.
vec2 artUv(vec2 uv, float aspect) {
    vec2 span=vec2(min(1.0,aspect/1.5625),min(1.0,1.5625/aspect));
    return uv*span+(vec2(1.0)-span)*vec2(0.77,0.48);
}
vec3 bare(vec2 uv) {
    vec3 c=sharpAt(uv).rgb;
    vec2 px=vec2(1.0)/sceneSize();
    vec3 weights=vec3(.2126,.7152,.0722);
    float dx=dot(sharpAt(uv+vec2(px.x,0.0)).rgb-sharpAt(uv-vec2(px.x,0.0)).rgb,weights);
    float dy=dot(sharpAt(uv+vec2(0.0,px.y)).rgb-sharpAt(uv-vec2(0.0,px.y)).rgb,weights);
    float edge=abs(dx)+abs(dy);
    if(edge<.042){return c;}
    vec2 along=normalize(vec2(-dy,dx)+vec2(.00001))*px*.76;
    return mix(c,(sharpAt(uv+along).rgb+sharpAt(uv-along).rgb)*.5,.65*smoothstep(.042,.18,edge));
}
vec4 transmitted(vec2 lensUv) {
    vec4 source=sharpAt(lensUv);
    vec2 stepUv=vec2(1.6)/sceneSize();
    float nearest=min(source.a,min(sharpAt(lensUv+vec2(stepUv.x,0.0)).a,sharpAt(lensUv+vec2(0.0,stepUv.y)).a));
    float near=1.0-smoothstep(.16,.46,nearest);
    float depth=mix(mix(source.a,blurA(lensUv).a,.30),nearest,near);
    float density=clamp(sceneSize().y/max(1.0,view.w),1.0,2.5);
    float lod=clamp(1.13+3.37*pow(depth,.92)+.15*log2(density),0.0,4.0);
    vec3 col=source.rgb;
    if(lod<1.0){col=mix(col,blurA(lensUv).rgb,smoothstep(0.0,1.0,lod));}
    else if(lod<2.0){col=mix(blurA(lensUv).rgb,blurB(lensUv).rgb,smoothstep(1.0,2.0,lod));}
    else if(lod<3.0){col=mix(blurB(lensUv).rgb,blurC(lensUv).rgb,smoothstep(2.0,3.0,lod));}
    else{col=mix(blurC(lensUv).rgb,blurD(lensUv).rgb,smoothstep(3.0,4.0,lod));}
    return vec4(col,lod/4.0);
}
vec3 cardGlass(vec2 uv, vec2 px, vec4 panel, vec2 viewport) {
    return transmitted(clamp(uv,vec2(.001),vec2(.999))).rgb;
}
float cardCoverage(vec2 px, vec4 panel) {
    float radius=min(panel.w,.5*min(panel.x,panel.y));
    vec2 q=abs(px-panel.xy*.5)-panel.xy*.5+radius;
    float inside=radius-length(max(q,vec2(0.0)))-min(max(q.x,q.y),0.0);
    return smoothstep(-.8,.8,inside);
}

void main(){vec2 dims=vec2(view.x*view.w,view.w);pixel=vec4(cardGlass(uv,uv*dims,vec4(dims,7.,20.),dims),1.0);}
