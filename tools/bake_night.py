"""Generate the selected sky texture and first-paint posters on the development PC."""
import argparse
import base64
import hashlib
import os
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "root/www/luci-static/resources/mashiro"
ORIGIN = "https://garden.invalid/"


def respond(route):
    resource = route.request.url.removeprefix(ORIGIN).split('?')[0]
    if not resource:
        return route.fulfill(content_type="text/html", body="<!doctype html><body></body>")
    file = (ASSETS / resource).resolve()
    if file.is_relative_to(ASSETS) and file.is_file():
        return route.fulfill(path=file)
    return route.abort()


def bake(browser, mode):
    page = browser.new_page()
    page.route("**/*", respond)
    page.goto(ORIGIN)
    script = 'starfield.js' if mode == 'dark' else 'spring-sky.js'
    sky = page.evaluate((ROOT / 'tools' / script).read_text('utf8'))
    (ASSETS / f'sky-{mode}.webp').write_bytes(base64.b64decode(sky))
    posters = page.evaluate("""async night => {
        const core = await import('./garden-render.js');
        const plants = (await import('./garden-plants.js')).makeGarden();
        const load = async name => (await fetch(name)).text();
        const render = navigator.gpu ? core.gpu : core.gl2;
        const canvas = document.createElement('canvas');
        const width = canvas.width = 3840;
        const height = canvas.height = 2458;
        const renderer = await render(canvas,load,{plants,panes:true},()=>{});
        const frame = {width,height,count:0,revision:1,vertices:new Float32Array(256)};
        const state = new Float32Array([0,0,0,night,width/height,0,1,height,0,0,0,0]);
        const image = document.createElement('canvas');
        function encode(w,h,quality) {
            image.width=w; image.height=h;
            const ctx=image.getContext('2d',{alpha:false});
            ctx.imageSmoothingQuality='high';
            ctx.drawImage(canvas,0,0,w,h);
            return image.toDataURL('image/webp',quality).split(',')[1];
        }
        if(!renderer.draw(state,frame)) throw Error('Failed to draw night poster');
        const result = [encode(width,height,.91), encode(width/2,height/2,.90)];
        await renderer.firstFrame();
        renderer.dispose();
        return result;
    }""", int(mode == 'dark'))
    for name, data in zip((f"garden-{mode}-hd.webp", f"garden-{mode}.webp"), posters):
        (ASSETS / name).write_bytes(base64.b64decode(data))
    page.close()


def update_url(match):
    path = ASSETS / match[1]
    return match[1] + '?v=' + hashlib.sha256(path.read_bytes()).hexdigest()[:10]


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', nargs='?', choices=('dark','light'), default='dark')
    mode = parser.parse_args().mode
    with sync_playwright() as api:
        browser = api.chromium.launch(executable_path=os.getenv("CHROME_PATH"), headless=True)
        bake(browser,mode)
        browser.close()
    sheet = ASSETS / 'glass.css'
    css = re.sub(r'(garden-'+mode+r'(?:-hd)?\.webp)\?v=[a-f0-9]+', update_url, sheet.read_text('utf8'))
    sheet.write_text(css, encoding='utf8', newline='\n')
