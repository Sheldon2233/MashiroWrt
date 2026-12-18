
struct State { motion: vec4f, view: vec4f, breeze:vec4f }
@group(0) @binding(0) var<uniform> state: State;
@group(0) @binding(6) var linearSampler: sampler;
struct Vertex { @builtin(position) position:vec4f, @location(0) uv:vec2f }
struct PlantVertex { clip:vec4f, color:vec3f, info:vec4f }
struct PlantOut { @builtin(position) position:vec4f,@location(0) color:vec3f,@location(1) info:vec4f }
struct PanelOut { @builtin(position) position:vec4f,@location(0) screen:vec2f,@location(1) local:vec2f,@location(2) shape:vec4f }
@vertex fn vs(@builtin(vertex_index) i:u32)->Vertex {
 let q=vec2f(f32((i<<1u)&2u),f32(i&2u));var v:Vertex;
 v.position=vec4f(q*2.0-1.0,0.0,1.0);v.uv=vec2f(q.x,1.0-q.y);return v;
}
@group(0) @binding(1) var scene:texture_2d<f32>;
fn sharpAt(p:vec2f)->vec4f {return textureSampleLevel(scene,linearSampler,clamp(p,vec2f(.0005),vec2f(.9995)),0.0);}
@group(0) @binding(2) var levelA:texture_2d<f32>;
fn blurA(p:vec2f)->vec4f {return textureSampleLevel(levelA,linearSampler,clamp(p,vec2f(.0005),vec2f(.9995)),0.0);}
@group(0) @binding(3) var levelB:texture_2d<f32>;
fn blurB(p:vec2f)->vec4f {return textureSampleLevel(levelB,linearSampler,clamp(p,vec2f(.0005),vec2f(.9995)),0.0);}
@group(0) @binding(4) var levelC:texture_2d<f32>;
fn blurC(p:vec2f)->vec4f {return textureSampleLevel(levelC,linearSampler,clamp(p,vec2f(.0005),vec2f(.9995)),0.0);}
@group(0) @binding(5) var levelD:texture_2d<f32>;
fn blurD(p:vec2f)->vec4f {return textureSampleLevel(levelD,linearSampler,clamp(p,vec2f(.0005),vec2f(.9995)),0.0);}
fn sceneSize()->vec2f{return vec2f(textureDimensions(scene));}
// Dry, depth-aware blur glass. Bare pixels use the antialiased 3-D colour directly.
fn artUv(uv: vec2f, aspect: f32) -> vec2f {
    let span: vec2f=vec2f(min(1.0,aspect/1.5625),min(1.0,1.5625/aspect));
    return uv*span+(vec2f(1.0)-span)*vec2f(0.77,0.48);
}
fn bare(uv: vec2f) -> vec3f {
    let c: vec3f=sharpAt(uv).rgb;
    let px: vec2f=vec2f(1.0)/sceneSize();
    let weights: vec3f=vec3f(.2126,.7152,.0722);
    let dx: f32=dot(sharpAt(uv+vec2f(px.x,0.0)).rgb-sharpAt(uv-vec2f(px.x,0.0)).rgb,weights);
    let dy: f32=dot(sharpAt(uv+vec2f(0.0,px.y)).rgb-sharpAt(uv-vec2f(0.0,px.y)).rgb,weights);
    let edge: f32=abs(dx)+abs(dy);
    if(edge<.042){return c;}
    let along: vec2f=normalize(vec2f(-dy,dx)+vec2f(.00001))*px*.76;
    return mix(c,(sharpAt(uv+along).rgb+sharpAt(uv-along).rgb)*.5,.65*smoothstep(.042,.18,edge));
}
fn transmitted(lensUv: vec2f) -> vec4f {
    let source: vec4f=sharpAt(lensUv);
    let stepUv: vec2f=vec2f(1.6)/sceneSize();
    let nearest: f32=min(source.a,min(sharpAt(lensUv+vec2f(stepUv.x,0.0)).a,sharpAt(lensUv+vec2f(0.0,stepUv.y)).a));
    let near: f32=1.0-smoothstep(.16,.46,nearest);
    let depth: f32=mix(mix(source.a,blurA(lensUv).a,.30),nearest,near);
    let density: f32=clamp(sceneSize().y/max(1.0,state.view.w),1.0,2.5);
    let lod: f32=clamp(1.13+3.37*pow(depth,.92)+.15*log2(density),0.0,4.0);
    var col: vec3f=source.rgb;
    if(lod<1.0){col=mix(col,blurA(lensUv).rgb,smoothstep(0.0,1.0,lod));}
    else if(lod<2.0){col=mix(blurA(lensUv).rgb,blurB(lensUv).rgb,smoothstep(1.0,2.0,lod));}
    else if(lod<3.0){col=mix(blurB(lensUv).rgb,blurC(lensUv).rgb,smoothstep(2.0,3.0,lod));}
    else{col=mix(blurC(lensUv).rgb,blurD(lensUv).rgb,smoothstep(3.0,4.0,lod));}
    return vec4f(col,lod/4.0);
}
fn cardGlass(uv: vec2f, px: vec2f, panel: vec4f, viewport: vec2f) -> vec3f {
    return transmitted(clamp(uv,vec2f(.001),vec2f(.999))).rgb;
}
fn cardCoverage(px: vec2f, panel: vec4f) -> f32 {
    let radius: f32=min(panel.w,.5*min(panel.x,panel.y));
    let q: vec2f=abs(px-panel.xy*.5)-panel.xy*.5+radius;
    let inside: f32=radius-length(max(q,vec2f(0.0)))-min(max(q.x,q.y),0.0);
    return smoothstep(-.8,.8,inside);
}
// A real depth-tested, two-sided lamina. Rachises and five blade shapes share
// one indexed mesh. Changing the basis changes the leaf's position in 3-D.
fn plantVertex(param: vec2f, base: vec4f, axis: vec4f, wing: vec4f, ink: vec4f, rootSeed: vec4f) -> PlantVertex {
    let t: f32=param.x;
    let side: f32=param.y;
    let kind: f32=base.w;
    let span: f32=max(0.00003,length(wing.xyz));
    let axial: f32=max(0.0001,length(axis.xyz));
    let forward: vec3f=axis.xyz/axial;
    let across: vec3f=wing.xyz/span;
    let normal: vec3f=normalize(cross(across,forward)+vec3f(0.0,0.0,0.00001));
    let arch: f32=sin(3.14159*t);
    var width: f32=pow(max(0.0,sin(3.14159*pow(t,0.80))),0.73);
    var along: f32=t;
    var ridge: f32=0.26;
    if(kind<0.5){width=1.0-0.45*t;ridge=0.0;}
    else if(kind<1.5||kind>4.5){width=width*(0.95+0.05*cos(t*25.1+wing.w*2.1));}
    else if(kind<2.5){
        width=pow(smoothstep(0.0,0.82,t),0.72)*(1.0-0.14*smoothstep(0.82,1.0,t));
        along=t-0.24*t*t*side*side+t*t*t*(0.042*cos(side*9.42+wing.w*0.6)+0.020*cos(side*6.28));ridge=0.15;
    }else if(kind<3.5){
        width=pow(max(0.0,sin(t*3.14159)),0.62)*(0.94+0.06*sin(16.0*t+wing.w*4.0));ridge=0.42;
    }else{width=pow(max(0.0,sin(pow(t,0.72)*3.14159)),0.80);ridge=0.32;}
    var world: vec3f=base.xyz+axis.xyz*along+wing.xyz*width*side;
    world=world+normal*(ridge*span*(1.0-abs(side))*arch+axis.w*axial*arch*0.29);
    if(kind>2.5&&kind<3.5){world.y=world.y+axial*0.22*arch;world.z=world.z+span*side*0.18*sin(t*14.0+wing.w*4.0);}
    let rel: vec3f=world-rootSeed.xyz;
    let flex: f32=smoothstep(0.0,0.65,length(rel))*step(.06,rootSeed.z);
    // The scroll pose persists when the gust dies. Three foreground crowns
    // lean along different arcs while their bases stay attached to the soil.
    let pose: f32=ink.w*flex*state.view.y;
    world=world+vec3f((.092+.041*state.view.y)*pose,.077*pose,(-.038+.071*sin(rootSeed.w))*pose);
    let near: f32=clamp((world.z+0.8)*0.9,0.0,1.0);
    let phase: f32=rootSeed.w+world.y*3.8+world.x*2.2;
    let breath: f32=sin(state.motion.x*2.1+phase)*0.010*min(1.0,abs(state.motion.y)*1.35+abs(state.motion.z))*state.view.z;
    let gust: f32=mix(state.motion.z*0.58,state.motion.y,near)*mix(.76,1.55,smoothstep(.14,.32,rootSeed.z));
    world.x=world.x+flex*(gust*0.068+breath+0.009*(state.motion.y-state.motion.z)*sin(phase*2.1));
    world.y=world.y+flex*(gust*0.018*sin(rootSeed.w+rel.x*4.0)-abs(gust)*0.009);
    world.z=world.z+flex*(gust*0.021*cos(rootSeed.w)+breath*0.38);
    let eye: f32=max(1.1,2.75-world.z);
    let art: vec2f=vec2f(0.5+world.x*2.75/(eye*1.5625),0.5-world.y*2.75/eye);
    let cover: vec2f=vec2f(min(1.0,state.view.x/1.5625),min(1.0,1.5625/state.view.x));
    let screen: vec2f=(art-(vec2f(1.0)-cover)*vec2f(0.77,0.48))/cover;
    let optical: f32=clamp((0.64-world.z)/1.62,0.035,0.98);
    let n: vec3f=normalize(normal+across*side*ridge+forward*(t-0.5)*axis.w*0.9);
    let sunDir: vec3f=normalize(vec3f(-0.52,0.72,0.46));
    let lambert: f32=dot(n,sunDir);
    let gap: f32=0.50+0.50*sin(world.x*5.4+world.y*3.1+0.78*sin(world.z*3.6-world.y*4.2));
    let sunlight: f32=0.34+0.66*smoothstep(0.08,0.94,gap);
    let lighting: f32=0.58+sunlight*(0.42+0.54*max(0.0,lambert))+0.24*max(0.0,-lambert);
    let thinEdge: f32=(0.35+0.65*abs(side))*(0.45+0.55*t)*step(0.5,kind);
    let sss: f32=pow(max(0.0,-lambert)*0.65+0.35,1.25)*thinEdge*sunlight;
    let wax: f32=pow(max(0.0,dot(n,normalize(vec3f(-0.32,0.44,0.84)))),22.0)*sunlight;
    let green: vec3f=ink.xyz*lighting+ink.xyz*0.30*sss+vec3f(0.115,0.175,0.042)*sss+vec3f(0.065,0.085,0.072)*wax;
    // The light sources stay in world space as the blades turn with the wind.
    // Bake their contribution at vertices, once per plant redraw.
    let toLamp:vec3f = vec3f(-0.58,-0.34,0.29) - world;
    let toMoon:vec3f = vec3f(0.63,0.42,0.34) - world;
    let lantern:f32 = 1.0/(1.0+8.5*dot(toLamp,toLamp));
    let moon:f32 = 1.0/(1.0+3.3*dot(toMoon,toMoon));
    let lit:f32 = 0.16+0.84*abs(dot(n,normalize(toLamp)));
    let rim:f32 = 0.45+thinEdge*0.94+wax*0.50;
    let warm:vec3f = vec3f(0.56,0.34,0.094)*lantern*lit*rim;
    let cool:vec3f = vec3f(0.092,0.245,0.186)*moon*rim*(0.48+0.52*abs(dot(n,normalize(toMoon))));
    let nightColour:vec3f = green*vec3f(0.43,0.54,0.64)+warm+cool;
    var r: PlantVertex;
    r.clip=vec4f((screen.x*2.0-1.0)*eye,(1.0-screen.y*2.0)*eye,optical*eye,eye);
    r.color=mix(green,nightColour,state.motion.w);r.info=vec4f(t,side,kind,optical);return r;
}
fn leafPixel(colour: vec3f, v: vec4f) -> vec4f {
    let large: f32=smoothstep(1.7,2.9,v.z)*(1.0-smoothstep(4.4,5.0,v.z));
    let vein: f32=(1.0-smoothstep(0.014,0.068,abs(v.y)))*sin(v.x*3.14159);
    let veinlets: f32=pow(max(0.0,cos((v.x*13.0-abs(v.y)*2.1)*6.2832)),10.0)*large;
    let lamina: f32=0.84+0.16*smoothstep(0.0,0.72,v.x)+0.052*(1.0-v.y*v.y);
    let fanVein: f32=pow(max(0.0,cos(v.y*16.0/(0.56+v.x))),8.0)*(1.0-smoothstep(0.03,0.17,length(fwidth(v.xy))));
    let fan: f32=(1.0-smoothstep(0.15,0.42,abs(v.z-2.0)))*fanVein;
    let tipGlow: f32=smoothstep(0.45,1.0,v.x)*step(0.5,v.z)*0.085;
    let hue: vec3f=colour*(lamina+0.034*veinlets+0.075*fan+tipGlow)+vec3f(0.082,0.095,0.032)*vein*(0.30+0.70*large);
    let atmosphere: f32=smoothstep(0.32,0.98,v.w);
    let day: vec3f=mix(hue,vec3f(0.56,0.70,0.64),atmosphere*0.54);
    let duskBase: vec3f=hue+vec3f(0.037,0.018,0.057);
    let dusk: vec3f=mix(duskBase,vec3f(0.23,0.193,0.302),atmosphere*0.57);
    return vec4f(mix(day,dusk,state.motion.w),v.w);
}
fn sky(uv:vec2f) -> vec4f {
    let p:vec2f=artUv(uv,state.view.x);
    let d:vec2f=p-vec2f(0.16,0.08);
    let glow:f32=exp(-dot(d*vec2f(1.35,1.25),d*vec2f(1.35,1.25))*1.35);
    let heightMix:f32=smoothstep(0.04,0.96,p.y*0.82+p.x*0.24);
    let rayProj:f32=d.x*0.68-d.y*0.73;
    let rayFade:f32=smoothstep(0.0,0.45,d.x+d.y*0.85+0.25)*(1.0-smoothstep(0.45,1.35,length(d)));
    let beamA:f32=exp(-pow((rayProj-0.06)*5.5,2.0))*rayFade;
    let beamB:f32=exp(-pow((rayProj+0.24)*4.2,2.0))*rayFade*0.72;
    let bokehA:f32=exp(-dot((p-vec2f(0.38,0.22))*vec2f(3.8,3.2),(p-vec2f(0.38,0.22))*vec2f(3.8,3.2)))*0.55;
    let bokehB:f32=exp(-dot((p-vec2f(0.56,0.34))*vec2f(3.2,2.8),(p-vec2f(0.56,0.34))*vec2f(3.2,2.8)))*0.35;
    let shafts:f32=clamp(beamA*0.22+beamB*0.16+bokehA*0.16+bokehB*0.12,0.0,0.48);

    let mistDeep:vec3f=mix(vec3f(0.28,0.44,0.39),vec3f(0.09,0.21,0.18),heightMix);
    let mistMid:vec3f=mix(vec3f(0.58,0.72,0.66),mistDeep,smoothstep(0.18,0.92,heightMix));
    let mistLight:vec3f=mix(mistMid,vec3f(0.83,0.89,0.84),smoothstep(0.18,0.95,glow));

    let nightDeep:vec3f=mix(vec3f(0.19,0.14,0.24),vec3f(0.09,0.075,0.13),heightMix);
    let nightGlow:vec3f=mix(nightDeep,vec3f(0.36,0.27,0.36),smoothstep(0.22,0.95,glow));

    let texDay:vec4f=sharpAt(p);
    let texNight:vec4f=blurA(p);
    let dayBase:vec3f=mix(mistLight,texDay.rgb,texDay.a);
    let nightBase:vec3f=mix(nightGlow,texNight.rgb,texNight.a);
    let day:vec3f=clamp(dayBase+vec3f(0.95,0.92,0.80)*shafts*0.12,vec3f(0.0),vec3f(0.96));
    let dusk:vec3f=clamp(nightBase+vec3f(0.58,0.43,0.26)*shafts*0.045,vec3f(0.0),vec3f(1.0));
    return vec4f(mix(day,dusk,state.motion.w),0.995);
}
fn downsample(uv:vec2f) -> vec4f {
    let tap:vec2f=vec2f(1.10)/sceneSize();
    let flip:vec2f=vec2f(tap.x,-tap.y);
    return sharpAt(uv)*0.28+(sharpAt(uv+tap)+sharpAt(uv-tap)+sharpAt(uv+flip)+sharpAt(uv-flip))*0.18;
}
// The two rear crowns move on separate periodic fields. Their drawn colours
// and optical depths are cached together; the near two groups remain 3-D.
fn rearLayers(uv: vec2f) -> vec4f {
    let crop: vec2f=vec2f(min(1.7,max(1.0,1.5625/state.view.x)),min(1.7,max(1.0,state.view.x/1.5625)));
    let tips: f32=smoothstep(0.0,1.0,1.0-artUv(uv,state.view.x).y);
    let far: vec4f=sharpAt(uv+state.breeze.xy*crop*(.22+.78*tips));
    let middle: vec4f=blurA(uv+state.breeze.zw*crop*(.16+.84*tips*tips));
    if(middle.a<far.a){return middle;}
    return far;
}
fn forest(uv: vec2f) -> vec4f {
    let fronds: vec4f=blurB(uv);
    if(fronds.a<.18){return fronds;}
    let back: vec4f=rearLayers(uv);
    if(fronds.a<back.a){return fronds;}
    return back;
}

@vertex fn pv(@location(0) param:vec2f,@location(1) b:vec4f,@location(2) a:vec4f,@location(3) w:vec4f,@location(4) c:vec4f,@location(5) g:vec4f)->PlantOut {
 let p=plantVertex(param,b,a,w,c,g);var o:PlantOut;o.position=p.clip;o.color=p.color;o.info=p.info;return o;
}
@fragment fn pf(p:PlantOut)->@location(0) vec4f{return leafPixel(p.color,p.info);}
@fragment fn sk(v:Vertex)->@location(0) vec4f{return sky(v.uv);}
@fragment fn farUnder(v:Vertex)->@location(0) vec4f{return vec4f(sharpAt(v.uv).rgb,1.0);}
@fragment fn nearUnder(v:Vertex)->@location(0) vec4f{return vec4f(rearLayers(v.uv).rgb,1.0);}
@fragment fn assemble(v:Vertex)->@location(0) vec4f{return forest(v.uv);}
// Optical depth stays intact in the blur pyramid. Only the final live
// surface opens up to the moving night sky behind it (leaves <= .98).
override openSky: bool = false;
fn canopyPixel(c:vec4f) -> vec4f {
 if(!openSky || state.motion.w<0.5){return vec4f(c.rgb,1.0);}
 let coverage:f32=1.0-smoothstep(0.981,0.995,c.a);
 return vec4f(c.rgb*coverage,coverage);
}
@fragment fn animateRear(v:Vertex)->@location(0) vec4f{return canopyPixel(forest(v.uv));}
@fragment fn ds(v:Vertex)->@location(0) vec4f{return downsample(v.uv);}
@fragment fn raw(v:Vertex)->@location(0) vec4f{return canopyPixel(sharpAt(v.uv));}
@vertex fn panelVS(@builtin(vertex_index) i:u32,@location(0) box:vec4f,@location(1) sceneBox:vec4f,@location(2) localBox:vec4f,@location(3) shape:vec4f)->PanelOut {
 let q=vec2f(f32(i&1u),f32((i>>1u)&1u));let xy=box.xy+q*box.zw;var o:PanelOut;
 o.position=vec4f(xy.x*2.0-1.0,1.0-xy.y*2.0,0.0,1.0);o.screen=sceneBox.xy+q*sceneBox.zw;o.local=localBox.xy+q*localBox.zw;o.shape=shape;return o;
}
@fragment fn panelFS(p:PanelOut)->@location(0) vec4f {
 let alpha=cardCoverage(p.local,p.shape);if(alpha<.002){discard;}
 return vec4f(sharpAt(p.screen).rgb,alpha);
}
@fragment fn fs(v:Vertex)->@location(0) vec4f{
 let dims=vec2f(state.view.x*state.view.w,state.view.w);
 return vec4f(cardGlass(v.uv,v.uv*dims,vec4f(dims,7.0,20.0),dims),1.0);
}
