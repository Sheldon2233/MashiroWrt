fn sky(uv:vec2f) -> vec4f {
    let p:vec2f=artUv(uv,view.x);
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

    let nightDeep:vec3f=mix(vec3f(0.045,0.105,0.125),vec3f(0.018,0.046,0.062),heightMix);
    let nightMid:vec3f=mix(vec3f(0.095,0.195,0.225),nightDeep,smoothstep(0.15,0.88,heightMix));
    let nightGlow:vec3f=mix(nightMid,vec3f(0.18,0.31,0.33),smoothstep(0.22,0.95,glow));

    let texDay:vec4f=sharpAt(p);
    let texNight:vec4f=blurA(p);
    let dayBase:vec3f=mix(mistLight,texDay.rgb,texDay.a);
    let nightBase:vec3f=mix(nightGlow,texNight.rgb,texNight.a);
    let day:vec3f=clamp(dayBase+vec3f(0.95,0.92,0.80)*shafts*0.12,vec3f(0.0),vec3f(0.96));
    let dusk:vec3f=clamp(nightBase+vec3f(0.26,0.42,0.44)*shafts*0.14,vec3f(0.0),vec3f(1.0));
    return vec4f(mix(day,dusk,motion.w),0.995);
}
