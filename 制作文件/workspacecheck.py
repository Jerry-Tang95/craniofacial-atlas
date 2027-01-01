"""Offline acceptance tests for search, views, export and mobile panels."""
from pathlib import Path
from io import BytesIO
import argparse
import re
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from sitecheck import public_url, guard, visit, loaded

parser = argparse.ArgumentParser()
parser.add_argument('html', nargs='?', default='颌面图谱.html', type=Path)
parser.add_argument('--site',type=public_url)
parser.add_argument('--browser', default='chrome',help='chrome, msedge, firefox or webkit')
parser.add_argument('--samples', type=Path,help='optional external fixtures for the S5 CT browser smoke test')
parser.add_argument('--screens', type=Path)
parser.add_argument('--gpu', action='store_true', help='use the default graphics device')
args = parser.parse_args()
errors = []
with sync_playwright() as pw:
    chromium=args.browser not in ('firefox','webkit')
    if chromium:
        browser=pw.chromium.launch(channel=args.browser,args=[] if args.gpu else [
            '--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    else:
        browser=getattr(pw,args.browser).launch()

    def new_page(**options):
        # In Playwright WebKit for Windows, offline=True also blocks file://
        # navigation. Deny both HTTP and HTTPS and count attempted requests.
        webkit=args.browser=='webkit'
        page=browser.new_page(offline=not webkit and not args.site,service_workers='block',**options)
        if webkit and not args.site:
            page.route(re.compile('^https?://'),lambda route:route.abort())
        page.set_default_timeout(35000)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text[:180]) if m.type=='error' else None)
        guard(page,args.site,errors)
        return page

    p=new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
    p.add_init_script("""let frames=0; const raf=window.requestAnimationFrame
        window.requestAnimationFrame=callback=>raf(time=>{frames++;callback(time)})
        window.frameCount=()=>frames
        // Windows WebKit has a separate WebGL drawing buffer after resize.
        const get=HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext=function(type,...args){
            const context=get.call(this,type,...args)
            if(type==='webgl2'&&context&&!window.firstGraphics)window.firstGraphics=context
            return context
        }""")
    url=args.site or args.html.resolve().as_uri()
    visit(p,url)
    p.wait_for_selector('#startup', state='detached')

    def click(selector):
        p.locator(selector).first.click()
        if args.site:loaded(p)

    def shot(name):
        p.wait_for_timeout(450)
        if args.screens:
            p.screenshot(path=args.screens / f'{name}.png')

    def canvas(selector='#view'):
        p.wait_for_timeout(450)
        return np.array(Image.open(BytesIO(p.locator(selector).screenshot())).convert('RGB'))

    def search(text):
        p.keyboard.press('/')
        p.fill('#query', text)
        assert p.locator('#hits button').count() > 0, text
        p.keyboard.press('Enter')
        if args.site:loaded(p)
        assert not p.locator('#finder').is_visible()

    def save():
        click('#bookmarks')
        click('#saveView')
        p.wait_for_timeout(250)

    def recall():
        click('#bookmarks')
        click('#savedViews button:first-child')
        p.wait_for_timeout(250)

    def download(selector):
        with p.expect_download() as event:
            click(selector)
        with Image.open(event.value.path()) as image:
            assert image.format == 'PNG'
            result = np.array(image.convert('RGB'))
            assert result.std() > 12
            return result

    def printed_pages():
        # Chrome and Edge expose print-to-PDF in headless mode. Count leaf
        # pages, not the /Pages node, to catch a viewport clipping the handout.
        pdf=p.pdf(format='A4',display_header_footer=False)
        return len(re.findall(rb'/Type\s*/Page\b',pdf))

    def unique_ids():
        assert p.evaluate("""()=>{const ids=Array.from(document.querySelectorAll('[id]'),e=>e.id)
            return new Set(ids).size===ids.length}""")

    # Wait for first shader compilation and the initial ResizeObserver.
    p.wait_for_function('frameCount() >= 2', polling=100)
    def wait_for_idle():
        for _ in range(10):
            count = p.evaluate('frameCount()')
            p.wait_for_timeout(800)
            if p.evaluate('frameCount()') == count:
                return
        raise AssertionError('render loop did not settle')
    wait_for_idle()
    print(args.browser, browser.version, 'idle passed')
    unique_ids()
    logo=p.get_by_role('img',name='广大医院 · 口腔颌面外科')
    assert logo.evaluate("img=>img.complete && img.naturalWidth>0 && img.src.startsWith('data:image/png;base64,')")
    original = canvas()
    assert original.std() > 20
    click('#help')
    click('#guideLesson')
    assert p.locator('#lesson').is_visible()
    assert p.locator('#lesson section:visible').count()==24
    p.select_option('#lessonType','surgery')
    assert p.locator('#lesson section:visible').count()==10
    p.fill('#lessonSearch','颏成形术')
    assert p.locator('#lesson section:visible').count() and p.locator('#lesson .caution:visible').count()
    p.emulate_media(media='print')
    assert p.locator('#lessonPrint').is_hidden() and p.locator('#view').is_hidden()
    assert p.locator('#lessonTitle').is_visible() and p.locator('#lesson .caution:visible').first.is_visible()
    if chromium:
        assert printed_pages()==1
    p.emulate_media(media='screen')
    p.fill('#lessonSearch','无匹配的关键词')
    assert p.locator('#lessonEmpty').is_visible() and p.locator('#lessonPrint').is_disabled()
    click('#lessonBack')
    assert np.array_equal(original,canvas())
    click('#help')
    click('#guideSources')
    unique_ids()
    p.keyboard.press('Escape')
    click('#find')
    p.fill('#query', '无效结构')
    assert not p.locator('#hits button').count()
    for term in ['CT','ct 重建','CT导入','DICOM','ＣＴ']:
        p.fill('#query', term)
        assert p.locator('#hits button').all_text_contents()==['导入 CT本地影像'],term
    p.keyboard.press('Enter')
    p.wait_for_selector('#ct[open]')
    assert not p.is_visible('#finder')
    p.keyboard.press('Escape')
    p.wait_for_selector('#ct',state='hidden')
    p.keyboard.press('/')
    p.fill('#query', '牙')
    expected = {side+jaw+name for side in ['左','右'] for jaw in ['上','下']
                for name in ['第一磨牙','第一前磨牙','第二磨牙','第二前磨牙','中切牙','侧切牙','尖牙']}
    hits=p.locator('#hits button').evaluate_all('els=>els.map(el=>el.firstChild.textContent)')
    assert expected.issubset(hits) and all(hits.count(name)==1 for name in expected)
    p.keyboard.press('ArrowDown')
    assert p.locator('#hits button.current').count() == 1
    shot('finder')
    p.keyboard.press('Escape')
    search('深覆合')
    assert p.inner_text('#adjust h1')=='深覆合'
    assert p.locator('[data-display="2"].on').count()
    for layer in ['2','1']:
        click(f'[data-display="{layer}"]')
        assert p.get_attribute('#simGum','aria-pressed')=='false'
        click('#simGum')
        assert p.get_attribute('#simGum','aria-pressed')=='true'
        click('#simGum')
        assert p.get_attribute('#simGum','aria-pressed')=='false'
    for term,proc,alternative in [('长曲线截骨',8,0),('L 型截骨',9,4)]:
        search(term)
        assert term in p.inner_text('#info h1')
        click('[data-step="2"]')
        if proc==8:
            volumes=[]
            for level in range(1,9):
                p.locator('#cutLevel').fill(str(level))
                volumes.append(float(p.inner_text('#volume').split()[0]))
            assert all(a<b for a,b in zip(volumes,volumes[1:]))
        wait_for_idle()
        cut=canvas().astype('int16')
        click(f'[data-proc="{alternative}"]')
        wait_for_idle()
        difference=np.abs(cut-canvas()).max(axis=2)
        assert (difference>12).sum()>300,term
        click(f'[data-proc="{proc}"]')
        assert p.locator('[data-step="2"][aria-current="step"]').count()
        wait_for_idle()
        # The ambient occlusion pass can round isolated pixels differently.
        assert np.abs(cut-canvas()).mean()<.01,term
    search('正颌手术')
    assert p.locator('[data-mode="2"].on').count()
    search('ＢＳＳＯ')
    assert p.inner_text('#info h1')=='下颌截骨'
    search('右上第一前磨牙')
    assert p.inner_text('#info h1') == '右上第一前磨牙'
    assert '退出' in p.inner_text('#isolate')
    shot('tooth')
    save()
    search('Mandible')
    assert p.inner_text('#info h1') == '下颌骨'
    recall()
    assert p.inner_text('#info h1') == '右上第一前磨牙'
    click('#showAll')
    assert not p.locator('[data-eye=gum]').evaluate("e=>e.closest('.layer').classList.contains('hidden')")
    click('#nav [data-mode="0"]')
    assert p.locator('[data-eye=gum]').evaluate("e=>e.closest('.layer').classList.contains('hidden')")
    p.keyboard.press('f')
    assert not p.locator('#left').is_visible()
    p.keyboard.press('Escape')
    assert p.locator('#left').is_visible()
    p.locator('#zoomIn').focus()
    p.keyboard.press('h')
    assert p.is_hidden('#tools') and p.is_hidden('#dock')
    assert p.is_visible('#left') and p.is_visible('#right')
    assert p.get_attribute('#toggleTools','aria-expanded')=='false'
    assert p.evaluate("document.activeElement.id==='toggleTools'")
    p.keyboard.press('f')
    assert p.is_hidden('#left') and p.is_hidden('#dock')
    p.keyboard.press('Escape')
    assert p.is_visible('#left') and p.is_hidden('#tools')
    click('#toggleTools')
    assert p.get_attribute('#toggleTools','aria-expanded')=='true'
    assert p.is_visible('#tools') and p.is_visible('#dock')
    click('#zoomIn')
    assert not np.array_equal(original, canvas())
    p.keyboard.press('r')
    p.keyboard.press('1')
    shot('front')
    front=canvas()
    p.locator('#view').press('ArrowLeft')
    assert not np.array_equal(front,canvas())
    p.keyboard.press('1')
    assert download('#snapshot').shape[0] > original.shape[0]
    search('下牙槽神经')
    assert p.locator('#xray').get_attribute('aria-pressed') == 'true'
    search('颏成形术')
    p.keyboard.press(']')
    assert p.locator('[data-step="1"]').get_attribute('aria-current') == 'step'
    click('[data-step="3"]')
    click('[data-chin="long"]')
    click('#chinGhost')
    p.fill('#move', '65')
    shot('chin')
    save()
    click('#nav [data-mode="4"]')
    click('[data-scenario="0"]')
    p.wait_for_timeout(800)
    click('#brush')
    if args.browser=='webkit':
        # The native Windows WebKit context menu captures subsequent
        # Playwright input. Suppress just the OS menu for this negative test.
        p.locator('#view').evaluate("e=>e.addEventListener('contextmenu',ev=>ev.preventDefault(),{once:true})")
    p.mouse.click(986,500,button='right')
    assert p.is_disabled('#undo')
    p.mouse.click(986,500)
    assert p.is_enabled('#undo') and p.is_enabled('#quickUndo')
    click('#focusView')
    assert p.is_visible('#endBrush') and p.is_visible('#quickUndo')
    p.keyboard.press('Control+z')
    assert p.is_disabled('#undo') and p.is_disabled('#quickUndo')
    p.keyboard.press('Escape')
    assert p.get_attribute('#brush','aria-pressed')=='false'
    assert p.get_attribute('#focusView','aria-pressed')=='true'
    click('#focusView')
    click('[data-scenario="7"]')
    unique_ids()
    click('[data-chin-sim="back"]')
    p.fill('#amount', '78')
    save()
    click('#nav [data-mode="0"]')
    recall()
    assert p.input_value('#amount') == '78'
    assert p.locator('[data-chin-sim="back"].on').count()
    click('#bookmarks')
    shot('library')
    click('#savedViews > div:nth-child(2) button')
    assert p.input_value('#move') == '65'
    assert p.locator('#chinGhost').get_attribute('aria-pressed') == 'true'
    assert p.locator('[data-chin="long"].on').count()
    print('search, shortcuts, teaching image and bookmark round trips passed')
    click('#nav [data-mode="0"]')
    search('三视图模拟')
    sample = Path(__file__).resolve().parent.parent / '女性三视图.png'
    with p.expect_file_chooser() as chooser:
        click('#triptych')
    chooser.value.set_files(sample)
    p.wait_for_selector('#originalPhoto')
    p.fill('[data-level="1"]', '80')
    p.keyboard.press('Control+z')
    assert p.input_value('[data-level="1"]') == '0'
    click('#photoRedo')
    assert p.input_value('[data-level="1"]') == '80'
    click('#photoUndo')
    assert p.is_disabled('#photoUndo')
    p.keyboard.press('Control+y')
    assert p.input_value('[data-level="1"]') == '80'
    p.keyboard.press('Control+z')
    p.keyboard.press('Control+Shift+z')
    assert p.input_value('[data-level="1"]') == '80'
    marker = p.locator('.photoPoint').first
    before = marker.get_attribute('style')
    marker.press('ArrowLeft')
    assert marker.get_attribute('style') != before
    click('#photoUndo')
    assert marker.get_attribute('style') == before
    combined = download('#photoAll')
    assert combined.shape[0] > combined.shape[1]
    assert p.input_value('[data-level="1"]') == '80'
    for width,height in [(390,844),(568,320)]:
        p.set_viewport_size({'width':width,'height':height})
        click('#photoTargets button')
        click('#photoCompare')
        assert p.evaluate("""()=>['#originalPhoto','#alteredPhoto','#photoCompare'].every(id=>{
            const el=document.querySelector(id),r=el.getBoundingClientRect()
            return r.width>0&&r.top>=0&&r.bottom<=innerHeight+1
        })"""), ('lost photo preview while comparing',width)
        assert p.locator('.photoPoint:visible').count()==1
    p.set_viewport_size({'width':1440,'height':900})
    click('#forgetPhotos')
    assert p.locator('#photoUndo').is_disabled() and p.locator('#photoAll').is_disabled()
    click('#photoExit')
    print('photo undo, redo, keyboard calibration and combined PNG passed')
    for width, height in [(320, 480), (320, 640), (390, 844), (420, 310), (461, 320), (568, 320), (650, 360), (844, 390), (1024, 460), (768, 1024), (960, 700), (961, 720), (1024, 768), (1164, 740), (1280, 720), (1321, 800), (1366, 768)]:
        p.set_viewport_size({'width': width, 'height': height})
        click('#nav [data-mode="4"]')
        p.wait_for_timeout(400)
        assert p.evaluate("""()=>['nav','#dock','#tools','.actions'].every(s=>{
            const el=document.querySelector(s),r=el.getBoundingClientRect()
            return r.left>=-1&&r.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1
        })"""), ('toolbar overflow',width)
        assert logo.evaluate("""img=>{
            const logo=img.getBoundingClientRect()
            const brand=img.parentElement.getBoundingClientRect()
            const nav=document.querySelector('#nav').getBoundingClientRect()
            const actions=document.querySelector('.actions').getBoundingClientRect()
            return logo.width>0 && logo.height>0 && logo.left>=0 && logo.top>=0
                && brand.right<=actions.left && (brand.bottom<=nav.top || brand.right<=nav.left)
                && (actions.bottom<=nav.top || nav.right<=actions.left)
        }"""), ('header controls overlap',width)
        if width <= 960 or (width <= 1180 and height <= 540):
            assert p.evaluate("""()=>{
                const a=document.querySelector('#dock').getBoundingClientRect()
                const b=document.querySelector('#mobile').getBoundingClientRect()
                return a.bottom<=b.top||a.right<=b.left
            }"""), ('view controls overlap',width)
            if height<=540:
                for hidden in (False,True):
                    if hidden:click('#toggleTools')
                    p.wait_for_function("""()=> {
                        const r=document.querySelector('#view').getBoundingClientRect()
                        return r.height>=110&&['#tools','#dock','#mobile'].every(id=>{
                            const b=document.querySelector(id).getBoundingClientRect()
                            return !b.width||b.right<=r.left+1||r.right<=b.left+1||r.bottom<=b.top+1||b.bottom<=r.top+1
                        })
                    }""",timeout=3000)
                click('#toggleTools')
            click('#showInfo')
            shot(f'adjust{width}')
            box = p.locator('#adjust').bounding_box()
            rect = p.locator('#view').bounding_box()
            assert rect['y']+rect['height'] <= box['y']+1 or rect['x']+rect['width'] <= box['x']+1, width
            pair = canvas()
            axis = 0 if pair.shape[1]/pair.shape[0] < .85 else 1
            for side in np.array_split(pair, 2, axis):
                assert (side[:,:,0] > 130).sum() > 500, (width, 'model hidden')
            click('#showInfo')
        click('#nav [data-mode="0"]')
        if width <= 960 or (width <= 1180 and height <= 540):
            click('#showInfo')
            assert p.locator('#info .en+p').is_visible()
            click('#showInfo')
            click('#showLayers')
            shot(f'layers{width}')
            for group in ['#left', '#layers', '#left .heading']:
                assert p.locator(group).evaluate("""e=>{
                    const r=e.getBoundingClientRect()
                    return r.left>=0&&r.right<=innerWidth+1&&e.scrollWidth<=e.clientWidth+1
                }"""), (group, width)
            click('#showLayers')
    print('responsive layouts passed')
    if args.samples:
        click('#ctOpen')
        p.locator('#ctInput').set_input_files(next(args.samples.rglob('S5*.dcm')).resolve())
        p.wait_for_selector('#ctAvailability:not(:empty),#ctStatus.ctError',timeout=90000)
        assert p.is_visible('#ctPlan') and p.is_enabled('#ctSkin'),p.inner_text('#ctStatus')
        click('[data-ct-mode="angle"]')
        click('[data-progress="100"]')
        click('#ctSkin')
        assert p.is_checked('#ctIncluded') and p.get_attribute('#ctSkin','aria-pressed')=='true'
        for w,h in [(390,844),(568,320)]:
            p.set_viewport_size({'width':w,'height':h})
            view=canvas('#ctCanvas')
            for side in np.array_split(view[:-48],2,axis=0 if w==390 else 1):
                model=(side[:,:,0]>140)&(side[:,:,1]>80)&(side[:,:,0]>side[:,:,2])
                assert model.sum()>500, ('CT not visible',w)
        click('#ctExpand')
        assert p.is_hidden('#ctPanels')
        p.keyboard.press('Escape')
        assert p.is_visible('#ctPanels') and p.is_visible('#ctCanvas')
        click('#ctExit')
        print('CT Worker, reconstruction and layers passed')

    # Real device-loss recovery and capability fallbacks, with no network.
    p.set_viewport_size({'width':1440,'height':900})
    click('#nav [data-mode="0"]')
    initial = canvas()
    can_lose=p.evaluate("""()=>{
        const c=window.firstGraphics.canvas
        window.contextTest=window.firstGraphics.getExtension('WEBGL_lose_context')
        if(!contextTest)return false
        c.addEventListener('webglcontextlost',()=>window.lost=true,{once:true})
        c.addEventListener('webglcontextrestored',()=>window.restored=true,{once:true})
        contextTest.loseContext()
        return true
    }""")
    if can_lose:
        p.wait_for_function('window.lost')
        p.wait_for_timeout(150)
        p.evaluate('contextTest.restoreContext()')
        p.wait_for_function('window.restored')
        p.wait_for_timeout(1000)
        restored=canvas()
        assert np.mean(np.abs(restored.astype('int16')-initial))<2
        print('WebGL context restored')
    p.close()
    if chromium:
        # A touch-enabled Chromium page. Exercise tap, drag and pinch through
        # actual browser touch input, not desktop clicks on a narrow viewport.
        p=new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,
                   device_scale_factor=1,reduced_motion='reduce')
        visit(p,url)
        p.wait_for_selector('#startup',state='detached')
        session=p.context.new_cdp_session(p)
        def touch(action,points):
            session.send('Input.dispatchTouchEvent',{'type':'touch'+action,'touchPoints':[
                {'id':i,'x':x,'y':y} for i,(x,y) in enumerate(points)]})
        initial=canvas()
        touch('Start',[(140,410)])
        for x in [160,180,200,220,240]:touch('Move',[(x,410)])
        touch('End',[])
        p.wait_for_timeout(900)
        dragged=canvas()
        assert np.mean(np.abs(dragged.astype('int16')-initial))>1
        assert p.is_hidden('#right')
        p.locator('#reset').tap()
        p.wait_for_timeout(900)
        base=canvas()
        touch('Start',[(150,410),(240,410)])
        for dist in [6,10,16,25,35]:touch('Move',[(150-dist,410),(240+dist,410)])
        touch('End',[])
        p.wait_for_timeout(450)
        enlarged=canvas()
        assert (enlarged[:,:,0]>145).sum()>(base[:,:,0]>145).sum()*1.1
        assert p.is_hidden('#right')
        p.locator('#showLayers').tap()
        assert p.is_visible('#left')
        p.locator('#showLayers').tap()
        p.locator('#focusView').tap()
        assert p.is_hidden('#mobile')
        p.locator('#focusView').tap()
        p.locator('#find').tap()
        p.fill('#query','右上第一前磨牙')
        p.locator('#hits button').first.tap()
        assert p.inner_text('#info h1')=='右上第一前磨牙'
        p.locator('#nav [data-mode="4"]').tap()
        if args.site:loaded(p)
        height=p.locator('#view').bounding_box()['height']
        p.locator('#toggleTools').tap()
        p.wait_for_function('height=>document.getElementById("view").clientHeight>height',arg=height)
        assert p.is_hidden('#tools') and p.is_hidden('#dock')
        p.locator('#showInfo').tap()
        p.locator('#brush').tap()
        assert p.is_visible('#endBrush') and p.is_disabled('#quickUndo') and p.is_hidden('#adjust')
        p.locator('#endBrush').tap()
        assert p.is_hidden('#tools') and p.is_hidden('#dock')
        p.locator('#toggleTools').tap()
        assert p.is_hidden('#endBrush') and p.is_visible('#find')

        # Zoom before rotating. Hiding the toolbars keeps the mobile panel
        # buttons on screen, so a centre hit alone misses partial occlusion.
        click('#nav [data-mode="0"]')
        p.wait_for_selector('#pins [data-pick="angle"]')
        p.locator('#zoomIn').tap()
        for w,h,hidden in [(844,390,True), (844,390,False), (568,320,False), (568,320,True)]:
            p.set_viewport_size({'width':w,'height':h})
            if p.is_hidden('#dock')!=hidden:
                p.locator('#toggleTools').tap()
            shot(f'pins{w}{"Hidden" if hidden else "Shown"}')
            assert p.is_hidden('#tools')==p.is_hidden('#dock')==hidden and p.is_visible('#mobile')
            assert p.locator('#pins button:visible').evaluate_all("""pins=>{
                const stage=document.querySelector('#stage').getBoundingClientRect()
                const controls=[...document.querySelectorAll('#mobile,#dock,#tools')]
                    .flatMap(el=>[...el.getClientRects()])
                return ['upper','angle'].every(key=>pins.some(pin=>pin.dataset.pick===key))
                    && pins.every(pin=>{
                        const r=pin.getBoundingClientRect()
                        return r.left>=stage.left && r.right<=stage.right && r.top>=stage.top && r.bottom<=stage.bottom
                            && controls.every(c=>r.right<=c.left || r.left>=c.right || r.bottom<=c.top || r.top>=c.bottom)
                            && pin.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
                    })
            }"""), ('landscape pin obscured or missing',w,h,hidden)
        p.locator('#pins [data-pick="angle"]').tap()
        assert p.is_visible('#right') and p.inner_text('#info h1')=='下颌角'
        p.locator('#showInfo').tap()
        assert p.is_hidden('#right')
        # The first contact can land on a moving label. A gesture must not
        # trigger the detail action or degrade into a single-finger rotation.
        p.locator('#toggleTools').tap()
        p.locator('#reset').tap()
        base=canvas()
        angle=p.locator('#pins [data-pick="angle"]')
        r=angle.bounding_box()
        x,y=r['x']+r['width']/2,r['y']+r['height']/2
        touch('Start',[(x,y),(x-120,y)])
        for d in range(8,54,8):touch('Move',[(x,y),(x-120-d,y)])
        touch('End',[])
        assert (canvas()[:,:,0]>145).sum()>(base[:,:,0]>145).sum()*1.15
        assert p.is_hidden('#right')
        p.locator('#reset').tap()
        p.locator('#focusView').tap()
        angle.tap()
        assert p.is_visible('#right') and p.is_visible('#mobile')
        assert p.get_attribute('#focusView','aria-pressed')=='false'
        print('emulated single-touch drag, pinch zoom, landscape labels and tap passed')

        def reachable(selector):
            return p.locator(selector).evaluate("""el=>{
                const r=el.getBoundingClientRect()
                return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
            }""")
        click('#nav [data-mode="1"]')
        click('#showInfo')
        for w,h in [(568,320),(390,844),(461,320)]:
            p.set_viewport_size({'width':w,'height':h})
            p.locator('#info').evaluate('e=>e.scrollTop=e.scrollHeight')
            assert reachable('#next')
            p.locator('#next').tap()
            assert reachable('.stepTitle') and reachable('#next')
        p.locator('#risk').tap()
        p.locator('#modal').evaluate('e=>e.scrollTop=e.scrollHeight')
        assert reachable('#close')
        p.locator('#close').tap()
        click('#showInfo')
        click('#nav [data-mode="3"]')
        click('#showInfo')
        assert reachable('#info h1') and p.locator('#info').evaluate('e=>e.scrollTop')==0
        p.close()
        print('mobile procedure navigation, dialog and panel scrolling passed')
    for js in (True,False):
        p=new_page(viewport={'width':320,'height':640},java_script_enabled=js)
        if js:
            p.add_init_script("""const get=HTMLCanvasElement.prototype.getContext
                HTMLCanvasElement.prototype.getContext=function(name,...args){
                    return name==='webgl2'?null:get.call(this,name,...args)
                }""")
        visit(p,url)
        p.wait_for_selector('#lesson')
        assert p.locator('#lesson section:visible').count()==24 and p.locator('#view').is_hidden()
        assert p.locator('#lesson').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        if chromium:
            assert printed_pages()>=3, 'full handout was cut off'
        if js:
            assert 'WebGL 2' in p.inner_text('#lessonReason')
            p.fill('#lessonSearch','Mandible')
            assert p.locator('#lesson section:visible').count()>=1
        shot('reader' if js else 'reader-nojs')
        p.close()
    print('print styles and WebGL/JS fallbacks passed')
    assert not errors, errors
    browser.close()
