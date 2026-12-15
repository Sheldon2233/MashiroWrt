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
    let density: f32=clamp(sceneSize().y/max(1.0,view.w),1.0,2.5);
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
