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
    let pose: f32=ink.w*flex*view.y;
    world=world+vec3f((.092+.041*view.y)*pose,.077*pose,(-.038+.071*sin(rootSeed.w))*pose);
    let near: f32=clamp((world.z+0.8)*0.9,0.0,1.0);
    let phase: f32=rootSeed.w+world.y*3.8+world.x*2.2;
    let breath: f32=sin(motion.x*2.1+phase)*0.010*min(1.0,abs(motion.y)*1.35+abs(motion.z))*view.z;
    let gust: f32=mix(motion.z*0.58,motion.y,near)*mix(.76,1.55,smoothstep(.14,.32,rootSeed.z));
    world.x=world.x+flex*(gust*0.068+breath+0.009*(motion.y-motion.z)*sin(phase*2.1));
    world.y=world.y+flex*(gust*0.018*sin(rootSeed.w+rel.x*4.0)-abs(gust)*0.009);
    world.z=world.z+flex*(gust*0.021*cos(rootSeed.w)+breath*0.38);
    let eye: f32=max(1.1,2.75-world.z);
    let art: vec2f=vec2f(0.5+world.x*2.75/(eye*1.5625),0.5-world.y*2.75/eye);
    let cover: vec2f=vec2f(min(1.0,view.x/1.5625),min(1.0,1.5625/view.x));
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
    r.color=mix(green,nightColour,motion.w);r.info=vec4f(t,side,kind,optical);return r;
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
    return vec4f(mix(day,dusk,motion.w),v.w);
}
