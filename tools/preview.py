"""Build an offline review copy of the actual LuCI views. No device data is read."""
import base64
import json
import re
from pathlib import Path
from render_demo import ROOT, SHELL, WEB

ASSETS = WEB / 'mashiro'
TOOLS = ROOT / 'tools'
MODULES = ('designV2', 'selectUi', 'sharedUi', 'nodeCatalog', 'hardware', 'duskChart',
           'telemetry', 'measurements', 'proxyDesk', 'duskLayout', 'dusk')
GARDEN = ('garden-render', 'garden-plants', 'garden-faces', 'garden-engine', 'garden')


def asset(name):
    path = ASSETS / name.split('?')[0]
    assert path.resolve().is_relative_to(ASSETS)
    mime = {'.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
            '.glsl': 'text/plain', '.wgsl': 'text/plain'}[path.suffix]
    return 'data:' + mime + ';base64,' + base64.b64encode(path.read_bytes()).decode('ascii')


def stylesheet(name):
    css = (ASSETS / name).read_text('utf8')
    return re.sub(r'url\(([^)]+)\)', lambda m: 'url(' + asset(m[1]) + ')', css)


def script_data(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')


def build():
    html = SHELL.replace('<meta charset="UTF-8">', '''<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src data: blob:; worker-src blob:; frame-src 'self' blob:; script-src 'unsafe-inline' 'unsafe-eval' blob:; form-action 'none'; base-uri 'none'">
<title>MashiroWrt 1.2 · 离线预览</title><link rel="icon" href="data:,">''')
    for tag, name in [('mashiro-assets', 'glass.css'), ('mashiro-canopy', 'canopy.css')]:
        html = html.replace(f'<link id="{tag}" rel="stylesheet" href="/mashiro/{name}">',
                            f'<style id="{tag}">{stylesheet(name)}</style>')
    views = {k: ((WEB / 'view/mashiro' if k == 'dusk' else ASSETS) / (k + '.js')).read_text('utf8')
             for k in MODULES}
    files = {n: asset(n) for n in ('sky-light.webp', 'sky-dark.webp', 'garden.wgsl', 'garden.glsl')}
    sources = {}
    for name in GARDEN:
        text = (ASSETS / (name + '.js')).read_text('utf8')
        # Module imports cannot use relative paths from an in-memory document.
        text = re.sub(r'^const (url|skyUrl|asset)=name=>\{const u=new URL\(name,import.meta.url\);.*$',
                      r'const \1=name=>__localFiles[name];', text, flags=re.M)
        sources[name + '.js'] = text
    # File URLs have opaque origins. Bundle the two worker dependencies into
    # a classic worker so that no module fetch crosses the file origin.
    renderer = sources.pop('garden-render.js').replace('export async function ', 'async function ')
    plants = sources.pop('garden-plants.js').replace('export function ', 'function ')
    engine = sources['garden-engine.js']
    engine = re.sub(r'^ +const \[core,model\]=await Promise\.all.*$', '', engine, flags=re.M)
    engine = ('const core=(()=>{\n' + renderer + '\nreturn {gpu,gl2};})();\n' +
              'const model=(()=>{\n' + plants + '\nreturn {makeGarden};})();\n' + engine)
    sources['garden-engine.js'] = engine
    sources['offline-worker.js'] = engine.replace('export function createEngine', 'function createEngine')
    sources['garden.js'] = sources.pop('garden.js').replace(
        "new Worker(asset('garden-engine.js'),{type:'module',", "new Worker(asset('offline-worker.js'),{")
    page = '''
<style>
.preview-tip,.preview-question{border:0;color:var(--canopy-ink);background:var(--pop);border-radius:20px;
 box-shadow:0 9px 45px #051e3836;font:500 14px/1.6 var(--mw-font)}
.preview-tip{position:fixed;z-index:1000000;left:50%;bottom:32px;transform:translateX(-50%);padding:12px 22px;
 text-align:center;max-width:90vw;min-width:min(280px,85vw);pointer-events:none}
.preview-question{padding:24px;width:min(380px,92vw)}.preview-question::backdrop{background:#05202f61}
.preview-question p{margin:12px 0 20px}.preview-question .right{text-align:right}
.preview-question button{padding:7px 17px;background:var(--control);color:var(--canopy-ink);border:0;border-radius:50px}
.preview-question .cbi-button-apply{background:var(--pine);color:var(--pine-ink)}
</style>
<script>
window.previewSources=__VIEWS__;
async function garden(){
    const sources=__SOURCES__,files=__FILES__;
    for(const [name,code] of Object.entries(sources)){
        const deps=code.includes('__localFiles')?'const __localFiles='+JSON.stringify(files)+';\\n':'';
        files[name]=URL.createObjectURL(new Blob([deps,code],{type:'text/javascript'}));
    }
    (await import(files['garden.js'])).mount();
}
(__DEMO__)().then(()=>garden()).catch(err=>console.error(err));
</script>'''
    page = page.replace('__VIEWS__', script_data(views))
    page = page.replace('__SOURCES__', script_data(sources)).replace('__FILES__', script_data(files))
    page = page.replace('__DEMO__', (TOOLS / 'demo.js').read_text('utf8'))
    return html.replace('</body>', page + '</body>')


if __name__ == '__main__':
    out = ROOT.parent / 'MashiroWrt-1.2-preview.html'
    out.write_text(build(), encoding='utf8')
    print(out.name, out.stat().st_size)
