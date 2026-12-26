"""Render the shipped LuCI components against an isolated, fictional data set."""
import io
import os
import argparse
from pathlib import Path
import base64
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'root/www/luci-static/resources'
DOC = ROOT / 'docs'
DOC.mkdir(exist_ok=True)
ORIGIN = 'http://demo.invalid'
SHELL = """<!doctype html><html lang="zh-CN" class="mg-garden-theme" data-argon-mode="light">
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>*{box-sizing:border-box}body{margin:0;font:14px system-ui}a{text-decoration:none;color:inherit}
.main{display:flex;height:100vh}.main-left{width:230px;flex-shrink:0}.main-right{flex:1;min-width:0;overflow:auto;scrollbar-width:none}
header .container{display:flex;align-items:center}.flex1{flex:1}header{padding:12px 18px}
.main-right>main>.container{padding:14px 20px 30px}h1,h2,h3,p{margin:0}button{font:inherit;cursor:pointer}
@media(max-width:768px){.main-left{display:none}}</style>
<link id="mashiro-assets" rel="stylesheet" href="/mashiro/glass.css">
<link id="mashiro-canopy" rel="stylesheet" href="/mashiro/canopy.css">
<body class="logged-in" data-page="admin-status-glass"><div class="main"><div class="main-left" id="mainmenu"></div>
<div class="main-right"><header class="bg-primary"><div class="fill"><div class="container"><div class="flex1"><button class="showSide" aria-label="菜单"></button></div><div class="header-actions">
<div id="argon-appearance" data-mode="light"><button class="argon-appearance-trigger" type="button" aria-label="主题外观" title="主题外观"></button>
<div id="argon-appearance-options" class="argon-appearance-panel" hidden></div></div></div></div></div></header>
<main id="maincontent"><div class="container"><div id="view"></div></div></main></div></div></body></html>"""


def serve(route):
    path = route.request.url.removeprefix(ORIGIN)
    if path == '/':
        return route.fulfill(content_type='text/html; charset=utf-8', body=SHELL)
    file = (WEB / path.split('?')[0].lstrip('/')).resolve()
    if file.is_relative_to(WEB) and file.is_file():
        return route.fulfill(path=file)
    route.abort()


def settle(page, ms=350):
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(ms)


def theme(page, mode):
    page.emulate_media(color_scheme=mode)
    page.evaluate("mode => window.setDemoMode(mode)", mode)
    settle(page, 850)
    page.evaluate("""async()=>{
        for(const animation of document.getAnimations()){
            if(animation.effect.getTiming().iterations !== Infinity)animation.finish();
        }
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    }""")


def screenshot(page, name):
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    page.screenshot(path=DOC/name)


def full_height(page, width=1440):
    page.set_viewport_size({'width':width,'height':1000})
    for _ in range(5):
        settle(page)
        height=page.evaluate("""()=>{
            const pane=document.querySelector('.main-right');
            const bottom=document.querySelector('.mg-ui').getBoundingClientRect().bottom;
            return Math.ceil(Math.max(pane.scrollHeight+pane.getBoundingClientRect().top, bottom))+1;
        }""")
        if height<=page.viewport_size['height']+2:
            break
        assert height<6000
        page.set_viewport_size({'width':width,'height':height})
    settle(page,550)
    assert page.evaluate("(()=>{const e=document.querySelector('.main-right');return e.scrollHeight<=e.clientHeight+2})()")


def motion(page, name):
    row=page.locator('.mg-metrics')
    area=row.bounding_box()
    frames=[]
    page.evaluate("""async()=>{
        const {surfaces}=await import('/mashiro/garden-faces.js');
        window.masks=surfaces(()=>{});
    }""")
    clip={'x':area['x']-4,'y':area['y']-8,'width':area['width']+8,'height':area['height']+19}
    for y in [0,*range(20,320,15),365]:
        page.evaluate("y=>document.querySelector('.main-right').scrollTop=y", y)
        page.wait_for_timeout(72 if y<365 else 430)
        page.evaluate("""()=>{
            masks.invalidate();
            masks.prepare(innerWidth,innerHeight,innerWidth,innerHeight);
        }""")
        png=page.screenshot(clip=clip)
        frames.append(Image.open(io.BytesIO(png)).convert('RGB'))
    assert row.get_attribute('data-fold')=='compact'
    page.evaluate("masks.dispose()")
    sequence=frames+frames[-2:0:-1]
    durations=[1150 if i in (0,len(frames)-1) else 60 for i in range(len(sequence))]
    sequence[0].save(DOC/name,save_all=True,append_images=sequence[1:],duration=durations,loop=0,optimize=True)
    page.evaluate("document.querySelector('.main-right').scrollTop=0")
    settle(page,450)

def port_motion(page, name):
    """Show the live port light and the selected port in the same recording."""
    row=page.locator('.mg-jacks')
    first=row.locator('[data-port="lan1"]')
    second=row.locator('[data-port="lan2"]')
    frames=[]
    for port in (first, second, second):
        port.evaluate("button => button.click()")
        for _ in range(12):
            page.wait_for_timeout(115)
            frames.append(Image.open(io.BytesIO(row.screenshot())).convert('RGB'))
    assert first.get_attribute('aria-pressed')=='false'
    frames[0].save(DOC/name,save_all=True,append_images=frames[1:],duration=155,loop=0,optimize=True)


def game_motion(page):
    """Check both directions using only demo.js and show the matching quick controls."""
    tile=page.locator('.mg-metric[data-metric=clash]')
    tile.click(button='right')
    popup=page.locator('.mg-mode-popup')
    switch=popup.locator('.mg-game-switch')
    switch.wait_for(state='visible')
    settle(page,280)
    y=tile.bounding_box()['y']
    bounds=popup.bounding_box()
    clip={'x':bounds['x']-12,'y':y-10,'width':bounds['width']+24,
          'height':bounds['y']+bounds['height']-y+22}
    frames=[]
    delays=[]
    def record(ms):
        frames.append(Image.open(io.BytesIO(page.screenshot(clip=clip))).convert('RGB'))
        delays.append(ms)
    def selected():
        return popup.locator('.mg-mode-choices [aria-pressed=true]').all_text_contents()
    previous=selected()
    assert previous==['规则','TUN'],previous
    record(1600)
    for enable in (True,False):
        switch.click()
        page.mouse.move(2,2)
        assert switch.get_attribute('aria-busy')=='true'
        record(580)
        popup.locator('.mg-game-switch[aria-busy=false]').wait_for(timeout=5000)
        settle(page,320)
        assert switch.get_attribute('aria-checked')==str(enable).lower()
        assert selected()==(['直连','关闭'] if enable else previous)
        assert popup.locator('.mg-mode-choices button:enabled').count()==(0 if enable else 6)
        record(2300 if enable else 800)
    frames[0].save(DOC/'game-mode.gif',save_all=True,append_images=frames[1:],
                   duration=delays,loop=0,optimize=True)
    page.keyboard.press('Escape')


def reveal(browser, origin):
    """Build the README animation from the two finished local PNGs only."""
    page = browser.new_page()
    page.route('**/*',lambda route:route.abort())
    try:
        def data(name):
            return 'data:image/png;base64,'+base64.b64encode((DOC/name).read_bytes()).decode()
        encoded = page.evaluate((ROOT/'tools/theme-reveal.js').read_text('utf8'), {
            'day':data('day.png'), 'night':data('dashboard.png'), **origin,
        })
        (DOC/'theme-reveal.png').write_bytes(base64.b64decode(encoded))
    finally:
        page.close()


def cover(browser):
    # Composite the two offline renders in CSS at identical physical coordinates.
    page=browser.new_page(viewport={'width':1440,'height':938})
    def data(name):
        return 'data:image/png;base64,'+base64.b64encode((DOC/name).read_bytes()).decode()
    page.set_content(f"""<style>
        body{{margin:0;background:#fff}}img,div{{position:absolute;inset:0;width:100%;height:100%}}
        div{{background:linear-gradient(150deg,#f8fff9,#b6dbcf);clip-path:polygon(61.5% 0,100% 0,100% 100%,29.5% 100%)}}
        #night{{clip-path:polygon(61.7% 0,100% 0,100% 100%,29.7% 100%)}}
        </style><img src="{data('day.png')}"><div></div><img id="night" src="{data('dashboard.png')}">""")
    page.evaluate("Promise.all([...document.images].map(i=>i.decode()))")
    screenshot(page,'day-night.png')
    page.close()


def render(page):
    page.route('**/*',serve)
    page.goto(ORIGIN+'/')
    page.evaluate((ROOT/'tools/demo.js').read_text('utf8'))
    page.wait_for_function("document.querySelector('.mg-current-node')?.textContent.includes('晨光')",timeout=5000)
    assert page.locator('.mg-metric').count()==4
    assert page.locator('.mg-fourplots canvas').count()>=4
    assert page.locator('.mg-metrics .mg-plan-meter').get_attribute('data-known')=='true'
    for mode,still,gif in [('light','day.png','fold-day.gif'),('dark','dashboard.png','fold.gif')]:
        theme(page,mode)
        screenshot(page,still)
        motion(page,gif)
    center = page.locator('.mg-theme-switch').evaluate("""button=>{
        const b=button.getBoundingClientRect();
        return {x:b.left+b.width/2,y:b.top+b.height/2};
    }""")
    print('Theme transition origin',center,flush=True)
    reveal(page.context.browser, center)
    cover(page.context.browser)
    game_motion(page)
    page.evaluate("document.querySelectorAll('.mg-detail').forEach(e=>e.open=true)")
    full_height(page)
    page.locator('.mg-node-record').first.wait_for(timeout=6000)
    page.locator('.mg-log-entry').first.wait_for(timeout=6000)
    page.locator('.mg-col-latency').last.wait_for(state='attached',timeout=5000)
    assert page.locator('.mg-node-record').count()==16
    assert '46 ms' in page.locator('.mg-node-list').inner_text()
    assert page.locator('.mg-v6-tag[data-state=tcp]').count()>=10
    assert page.locator('.mg-endpoints tbody tr').count()==4
    assert '73.5 GB' in page.locator('.mg-sub-area').inner_text()
    assert '1970/' not in page.locator('.mg-sub-area').inner_text()
    assert '386.4' in page.locator('.mg-wan-test').inner_text()
    page.locator('th.mg-col-latency button').evaluate("el => el.click()")
    page.locator('.mg-node-list').evaluate("e=>e.scrollTop=0")
    for mode,suffix in [('dark','night'),('light','day')]:
        theme(page,mode)
        screenshot(page,'full-'+suffix+'.png')
        page.locator('#mg-proxy').screenshot(path=DOC/('openclash-'+suffix+'.png'))
        page.locator('.mg-link-row').screenshot(path=DOC/('network-'+suffix+'.png'))
        if mode=='dark':
            port_motion(page,'port-selection.gif')
    for route in ['settings','storage']:
        page.evaluate("route=>location.hash=route",route)
        settle(page)
        full_height(page)
        for mode in (['light','dark'] if route=='settings' else ['light']):
            theme(page,mode)
            screenshot(page,route+('-night' if mode=='dark' else '')+'.png')
    page.evaluate("location.hash='overview'")
    theme(page,'light')
    page.set_viewport_size({'width':390,'height':844})
    settle(page,700)
    screenshot(page,'mobile.png')


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--reveal-only',action='store_true',help='Reuse the 1440×938 offline theme plates')
    args=parser.parse_args()
    with sync_playwright() as api:
        browser=api.chromium.launch(executable_path=os.getenv('CHROME_PATH'),headless=True)
        if args.reveal_only:
            # 24 px margin and padding, two 40 px utilities, 4 px gaps.
            reveal(browser, {'x':1284,'y':52})
            browser.close()
            raise SystemExit(0)
        page=browser.new_page(viewport={'width':1440,'height':938},device_scale_factor=1,
                              timezone_id='Asia/Shanghai',locale='zh-CN')
        errors=[]
        page.on('pageerror',lambda exc:errors.append(str(exc)))
        render(page)
        browser.close()
        assert not errors,errors
