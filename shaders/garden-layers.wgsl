// The two rear crowns move on separate periodic fields. Their drawn colours
// and optical depths are cached together; the near two groups remain 3-D.
fn rearLayers(uv: vec2f) -> vec4f {
    let crop: vec2f=vec2f(min(1.7,max(1.0,1.5625/view.x)),min(1.7,max(1.0,view.x/1.5625)));
    let tips: f32=smoothstep(0.0,1.0,1.0-artUv(uv,view.x).y);
    let far: vec4f=sharpAt(uv+breeze.xy*crop*(.22+.78*tips));
    let middle: vec4f=blurA(uv+breeze.zw*crop*(.16+.84*tips*tips));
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
