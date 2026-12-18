"""Compile the common materials using the existing GPU and GL pipeline layouts."""
import re
from pathlib import Path

work=Path(__file__).resolve().parents[1]
out=work/'root/www/luci-static/resources/mashiro'
src=work/'shaders'
glass=(src/'garden.wgsl').read_text('utf8')
plants=(src/'garden-plants.wgsl').read_text('utf8')
layers=(src/'garden-layers.wgsl').read_text('utf8')
sky=(src/'garden-sky.wgsl').read_text('utf8')
blur='''fn downsample(uv:vec2f) -> vec4f {
    let tap:vec2f=vec2f(1.10)/sceneSize();
    let flip:vec2f=vec2f(tap.x,-tap.y);
    return sharpAt(uv)*0.28+(sharpAt(uv+tap)+sharpAt(uv-tap)+sharpAt(uv+flip)+sharpAt(uv-flip))*0.18;
}
'''
types={'f32':'float','vec2f':'vec2','vec3f':'vec3','vec4f':'vec4','PlantVertex':'PlantVertex'}
def gl(text):
    def signature(m):
        args=[p.strip().split(':') for p in m[2].split(',') if p.strip()]
        return types[m[3]]+' '+m[1]+'('+', '.join(types[t.strip()]+' '+n.strip() for n,t in args)+')'
    text=re.sub(r'fn\s+(\w+)\(([^)]*)\)\s*->\s*(\w+)',signature,text)
    text=re.sub(r'\b(?:let|var)\s+(\w+)\s*:\s*(\w+)\s*([=;])',lambda m:types[m[2]]+' '+m[1]+m[3],text)
    for a,b in types.items():text=re.sub(r'\b'+a+r'\b',b,text)
    return text

compiled=(src/'garden-gpu.template').read_text('utf8').replace('@@SHARED@@',
    re.sub(r'\b(motion|view|breeze)\.',r'state.\1.',glass+plants+sky+blur+layers))
(out/'garden.wgsl').write_text(compiled,'utf8',newline='\n')
canopy=compiled[compiled.index('fn canopyPixel('):compiled.index('@fragment fn animateRear')].replace('state.motion','motion')
sections={'CANOPY':'uniform bool openSky;\n'+canopy,
          'GLASS':glass,'ART':glass[:glass.index('fn bare(')],'COVERAGE':glass[glass.index('fn cardCoverage'):],
          'VERTEX':plants[:plants.index('fn leafPixel')],'PIXEL':plants[plants.index('fn leafPixel'):],
          'SKY':sky,'BLUR':blur,'LAYERS':layers}
compiled=(src/'garden-gl.template').read_text('utf8')
for name,code in sections.items():compiled=compiled.replace('@@'+name+'@@',gl(code))
(out/'garden.glsl').write_text(compiled,'utf8',newline='\n')
