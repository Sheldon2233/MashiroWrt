"""Render the shipped LuCI components against an isolated, fictional data set."""
import io
import os
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'root/www/luci-static/resources'
DOC = ROOT / 'docs'
DOC.mkdir(exist_ok=True)
ORIGIN = 'http://demo.invalid'
SHELL = """<!doctype html><html lang="zh-CN" class="mg-garden-theme" data-argon-mode="dark">
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>*{box-sizing:border-box}body{margin:0;font:14px system-ui}a{text-decoration:none;color:inherit}
.main{display:flex;height:100vh}.main-left{width:230px;flex-shrink:0}.main-right{flex:1;min-width:0;overflow:auto;scrollbar-width:none}
header .container{display:flex;align-items:center}.flex1{flex:1}header{padding:12px 18px}
.main-right>main>.container{padding:14px 20px 30px}h1,h2,h3,p{margin:0}button{font:inherit;cursor:pointer}
@media(max-width:768px){.main-left{display:none}}</style>
<link id="mashiro-assets" rel="stylesheet" href="/mashiro/glass.css">
<body class="logged-in" data-page="admin-status-glass"><div class="main"><div class="main-left" id="mainmenu"></div>
<div class="main-right"><header><div class="fill"><div class="container"><div class="flex1"></div><div class="header-actions"></div></div></div></header>
<main id="maincontent"><div class="container"><div id="view"></div></div></main></div></div></body></html>"""


def serve(route):
    path = route.request.url.removeprefix(ORIGIN)
    if path == '/':
        return route.fulfill(content_type='text/html; charset=utf-8', body=SHELL)
    file = (WEB / path.split('?')[0].lstrip('/')).resolve()
    if file.is_relative_to(WEB) and file.is_file():
        return route.fulfill(path=file)
    route.abort()


def render(page):
    page.route('**/*', serve)
    page.goto(ORIGIN+'/')
    page.evaluate((ROOT / 'tools/demo.js').read_text('utf8'))
    page.wait_for_function("document.querySelector('.mg-current-node')?.textContent === '••••••'")
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(620)
    assert page.locator('.mg-metric').count()==4
    assert page.locator('.mg-fourplots canvas').count()>=4
    assert page.locator('.mg-metrics .mg-plan-meter').get_attribute('data-known')=='true'
    page.screenshot(path=DOC/'dashboard.png')
    page.evaluate("document.documentElement.dataset.argonMode='light'")
    page.wait_for_timeout(500)
    page.screenshot(path=DOC/'day.png')
    page.evaluate("document.documentElement.dataset.argonMode='dark'")
    page.wait_for_timeout(450)
    area = page.locator('.mg-metrics').bounding_box()
    frames = []
    for y in [0, *range(20, 320, 15), 365]:
        page.evaluate("y=>document.querySelector('.main-right').scrollTop=y",y)
        page.wait_for_timeout(60 if y<365 else 430)
        png = page.screenshot(clip={'x':area['x']-3,'y':0,'width':area['width']+6,'height':area['y']+area['height']+12})
        frames.append(Image.open(io.BytesIO(png)).convert('RGB'))
    sequence = frames+frames[-2:0:-1]
    durations = [1050 if i in (0,len(frames)-1) else 55 for i in range(len(sequence))]
    sequence[0].save(DOC/'fold.gif',save_all=True,append_images=sequence[1:],duration=durations,loop=0,optimize=True)


if __name__ == '__main__':
    with sync_playwright() as api:
        browser = api.chromium.launch(executable_path=os.getenv('CHROME_PATH'),headless=True)
        page = browser.new_page(viewport={'width':1440,'height':938},device_scale_factor=1)
        errors = []
        page.on('pageerror',lambda exc:errors.append(str(exc)))
        render(page)
        browser.close()
        assert not errors, errors
