"""Offline UI regression for the project's external, non-patient CT fixtures.

Use --samples for the nine public/synthetic examples. --raw accepts the
original 517-slice JPEG Extended series, not a converted multi-frame file.
No imported pixels, filenames or DICOM metadata are written to disk.
"""
from pathlib import Path
from io import BytesIO
import argparse
import subprocess
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from sitecheck import public_url, guard, visit

parser = argparse.ArgumentParser()
parser.add_argument('html', type=Path, nargs='?', default=Path('颌面图谱.html'))
parser.add_argument('--site',type=public_url)
parser.add_argument('--samples', type=Path, required=True)
parser.add_argument('--raw', type=Path)
parser.add_argument('--formats',type=Path,help='optional external synthetic DICOM format fixtures')
parser.add_argument('--geometry', action='store_true', help='probe mesh and front surface statistics in memory')
parser.add_argument('--cycles', type=int, default=0, help='repeat S5 import, edit and release checks')
parser.add_argument('--gpu', action='store_true')
parser.add_argument('--browser', default='chrome')
args = parser.parse_args()
samples = {p.stem.split('_')[0]: p for p in args.samples.rglob('*.dcm')}
assert all(tag in samples for tag in ['01','02','S1','S2','S3','S4','S5','C1','C2'])
errors = []
with sync_playwright() as pw:
    flags=[] if args.gpu else ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    if args.cycles:
        flags.append('--enable-precise-memory-info')
    b = pw.chromium.launch(channel=args.browser, args=flags)
    p = b.new_page(offline=not args.site,service_workers='block',viewport={'width':1280,'height':820})
    p.set_default_timeout(120000)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text[:160]) if m.type=='error' else None)
    guard(p,args.site,errors)
    if args.geometry:
        script = subprocess.check_output(['node','--input-type=module','-e',"""
            import {build} from 'esbuild'
            const r=await build({entryPoints:['ctgeometry.js'],bundle:true,write:false,format:'iife'})
            process.stdout.write(r.outputFiles[0].text)
        """],cwd=Path(__file__).resolve().parent,encoding='utf8')
        p.add_init_script(script)
    visit(p,args.site or args.html.resolve().as_uri())
    p.wait_for_selector('#startup', state='detached')

    def click(selector):
        p.locator(selector).first.click()

    def mode(key):
        click(f'[data-ct-mode="{key}"]')

    def amount(value):
        p.fill('#ctAmount', str(value))

    def settle():
        p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))')

    def ready():
        p.wait_for_function("""()=>document.querySelector('#ctStatus').classList.contains('ctError')
            || document.querySelector('#ctAvailability').textContent!==''""")
        assert p.locator('#ctPlan').is_visible(),p.inner_text('#ctStatus')
        assert p.get_attribute('#ctBone','aria-pressed')=='true'
        settle()

    def load(tag):
        if p.locator('#ctReplace').is_visible():
            click('#ctReplace')
        if tag=='raw':
            p.locator('#ctDir').set_input_files(args.raw.resolve())
        else:
            p.locator('#ctInput').set_input_files(samples[tag].resolve())
        ready()
        assert p.input_value('#ctAmount')=='50'
        assert not p.is_checked('#ctIncluded')
        if tag!='raw':
            assert p.locator('#ctSkin').is_enabled()==(tag in ('S1','S2','S3','S4','S5'))
        print('loaded',tag,flush=True)
        if args.geometry:
            stats=p.evaluate('window.ctMetrics')
            print(tag,stats,flush=True)
            assert bool(stats)==(tag!='C2')
            if stats:
                assert not stats['anterior']['overlap']
                for band,direction in (('upper',1),('lower',-1)):
                    row=stats['anterior'][band]
                    assert row['n']>0 and row['median']*direction>0 and not row['reversed']
                for key in ('bone','skin'):
                    if key in stats:
                        assert not stats[key]['folds'] and stats[key]['min']>0

    def capture():
        settle()
        a = np.asarray(Image.open(BytesIO(p.locator('#ctCanvas').screenshot())))[:,:,:3]
        # Exclude labels, the divider, the keyboard focus outline and the
        # fixed camera controls. Preserve image offsets for brush targeting.
        w = a.shape[1]//2
        center = a[60:-80].astype('int16')
        center[:,:3]=0
        center[:,-3:]=0
        return center[:,:w-2],center[:,w+2:]

    def diff(before,after):
        return [int((np.abs(a-b).max(axis=2)>8).sum()) for a,b in zip(before,after)]

    def play():
        click('#ctPlay')
        p.wait_for_function("document.querySelector('#ctPlay').textContent!=='结束播放'")
        settle()

    def check_contours(tag,original):
        prior=original
        for key,method in [('cheek','malar'),('angle','curve')]:
            mode(key)
            assert p.get_attribute('[data-ct-method=contour]','aria-pressed')=='true'
            click(f'[data-ct-method={method}]')
            assert p.is_checked('#ctIncluded') and p.input_value('#ctAmount')=='50'
            if key=='angle':
                p.fill('#ct-lateral','0')
            half=capture()
            amount(200)
            change=diff(half,capture())
            assert change[0]==0 and change[1]>30,(tag,method,change)
            amount(0)
            assert max(diff(prior,capture()))<10,(tag,method,'zero')
            amount(100)
            current=capture()
            change=diff(prior,current)
            assert change[0]==0 and change[1]>30,(tag,method,change)
            click('#ctCutPreview')
            change=diff(current,capture())
            assert change[0]==0 and change[1]>30,(tag,method,'preview',change)
            click('#ctCutPreview')
            if tag=='S5':
                play()
                click('#ctOverview')
            assert max(diff(current,capture()))<10,(tag,method,'restore')
            prior=current
        mode('summary')
        assert p.locator('#ctCombined input:checked').count()==2
        assert all(s in p.inner_text('#ctCombined') for s in ['L 型截骨','长曲线截骨'])
        assert max(diff(prior,capture()))<10
        if tag=='S5':
            click('#ctSkin')
            skin=capture()
            for box in p.locator('#ctCombined input').all()[:2]:
                box.click()
                change=diff(skin,capture())
                assert change[0]==0 and change[1]>30,(tag,'skin',change)
                box.click()
            click('#ctBone')
            assert max(diff(prior,capture()))<10
        for key in ['angle','cheek']:
            mode(key)
            click('#ctRestore')
        assert max(diff(original,capture()))<10
        print(tag,'L and long curve overlays passed',flush=True)

    click('#ctOpen')
    p.wait_for_selector('#ct[open]')
    p.locator('#ctInput').set_input_files({'name':'bad.dcm','mimeType':'application/dicom','buffer':b'bad'})
    p.wait_for_selector('#ctStatus.ctError')
    assert p.locator('#ctWork').is_hidden()
    click('#ctReset')
    if args.formats:
        directory=args.formats.resolve()
        fixture=directory/'ctdatasets'/'precision'
        for name in ['wrong-spacing','wrong-direction','no-position','tilt','bad-frame','bad-pixel','oversize']:
            p.locator('#ctInput').set_input_files(fixture/(name+'.dcm'))
            p.wait_for_selector('#ctStatus.ctError')
            assert p.is_hidden('#ctPlan') and '请选择骨骼影像' not in p.inner_text('#ctStatus')
            click('#ctReset')
        for tag in ['missing','duplicate']:
            p.locator('#ctDir').set_input_files(directory/tag)
            p.wait_for_selector('#ctOptions .ctError')
            assert p.is_hidden('#ctPlan')
            click('#ctReset')
        # This cropped test volume contains no bone at its initial threshold.
        p.locator('#ctDir').set_input_files(directory/'be')
        p.wait_for_selector('#ctBuildError')
        assert p.locator('#ctScan').evaluate('s=>s.open') and p.is_hidden('#ctCanvas')
        click('#ctReplace')
        p.keyboard.press('Escape')
        assert p.is_visible('#ctBuildError') and p.is_visible('#ctStatus.ctError')
        click('#ctReset')
        for tag in ['raw-be','raw-le','implicit-le','rle-multi','jls','j2k','soft','softshift','crop',
                    'base','flipped','padding','invert','pitch5','pitch10','pitch15','rotated','sagittal',
                    'missing-scale','regular-gap']:
            if (fixture/(tag+'.dcm')).is_file():
                p.locator('#ctInput').set_input_files(fixture/(tag+'.dcm'))
            else:
                p.locator('#ctDir').set_input_files(directory/tag)
            ready()
            if tag in ('soft','softshift'):
                assert p.is_enabled('#ctSkin')
                click('#ctSkin')
                mode('cheek')
                click('[data-progress="100"]')
                assert p.is_checked('#ctIncluded')
            if tag in ('crop','missing-scale'):
                assert p.is_disabled('#ctSkin')
            click('#ctReset')
        print('synthetic formats, orientation and error handling passed',flush=True)
    # Deliver a browser File via the drop target. Cancel once in the same
    # task as the drop so that even very fast machines test in-flight work.
    for cancel in (True,False):
        p.evaluate("""()=>{
            const file=document.createElement('input')
            file.id='dropFixture'
            file.type='file'
            file.hidden=true
            document.body.append(file)
        }""")
        p.locator('#dropFixture').set_input_files(samples['S5'].resolve())
        busy=p.evaluate("""cancel=>{
            const dataTransfer=new DataTransfer(),input=document.querySelector('#dropFixture')
            dataTransfer.items.add(input.files[0])
            input.remove()
            const el=document.querySelector('#ctImport')
            for(const type of ['dragover','drop']){
              el.dispatchEvent(new DragEvent(type,{dataTransfer,bubbles:true,cancelable:true}))
            }
            const busy=document.querySelector('#ct').ariaBusy
            if(cancel)document.querySelector('#ctReset').click()
            return busy
        }""",cancel)
        assert busy=='true'
        if cancel:
            assert p.is_visible('#ctImport') and p.get_attribute('#ct','aria-busy')=='false'
        else:
            ready()
            assert p.is_enabled('#ctSkin')
            click('#ctReset')
    print('CT file drop, cancel and reimport passed',flush=True)
    # File, folder, multi-series selection, cancellation, and re-import.
    p.locator('#ctDir').set_input_files(samples['01'].parent.resolve())
    p.wait_for_function("document.querySelectorAll('#ctOptions button').length===2")
    click('#ctOptions button')
    ready()
    mode('angle')
    p.fill('#ct-arc','6')
    click('#ctReplace')
    click('#ctOptions button')
    assert p.input_value('#ct-arc')=='6' and p.is_checked('#ctIncluded')
    click('#ctReplace')
    p.keyboard.press('Escape')
    assert p.input_value('#ct-arc')=='6' and p.is_checked('#ctIncluded')
    for tag in ['02','S1','S2','S3','S4','C1','C2','01']:
        load(tag)
        assert p.get_attribute('[data-ct-mode=angle]','aria-pressed')=='true'
        assert p.input_value('#ct-arc')=='8'
        for key in ['cheek','jaw','chin','summary','angle']:
            mode(key)
            assert p.locator('#ctPlan').evaluate('el=>el.disabled')==(tag=='C2')
            if tag=='C2':
                assert p.locator('#ctPlay').is_disabled()
            if key in ('cheek','angle'):
                method='malar' if key=='cheek' else 'curve'
                button=p.locator(f'[data-ct-method={method}]')
                assert button.is_visible()
                if tag=='C2':
                    assert button.is_disabled()
                elif button.is_disabled():
                    assert p.is_visible('#ctMethodHint')
            if key in ('angle','chin'):
                field = '#ct-arc' if key=='angle' else '#ct-cut'
                assert p.locator(field).is_visible()
                assert p.locator(field).is_disabled()==(tag=='C2')
                assert p.locator('#ctPlay').is_enabled()==(tag!='C2')
        if tag=='02':
            click('#ctCutPreview')
            assert p.is_checked('#ctIncluded')
            p.keyboard.press('Escape')
            assert p.get_attribute('#ctCutPreview','aria-pressed')=='false' and p.is_visible('#ct')
            click('#ctPlay')
            assert p.inner_text('#ctPlay')=='结束播放'
            p.keyboard.press('Escape')
            assert p.inner_text('#ctPlay')=='播放截骨演示' and p.is_visible('#ct')
            amount(0)
            assert p.is_disabled('#ctCutPreview') and p.is_disabled('#ctPlay')
    for tag in (['raw','S5'] if args.raw else ['S5']):
        load(tag)
        if tag=='raw':
            meta = p.text_content('#ctMeta')
            print('source and working grids',meta,flush=True)
            assert '640 × 640 × 517' in meta and '320 × 320 × 259' in meta
        previous = capture()
        assert (previous[0][:,:,0]>150).sum()>1000
        check_contours(tag,previous)
        if tag=='S5':
            click('#ctZoomIn')
            assert min(diff(previous,capture()))>1000
            p.keyboard.press('-')
            assert max(diff(previous,capture()))<10
            p.locator('#ctCanvas').press('ArrowRight')
            assert min(diff(previous,capture()))>1000
            p.keyboard.press('r')
            assert max(diff(previous,capture()))<10
        for key in ['cheek','angle','jaw','chin']:
            mode(key)
            assert max(diff(previous,capture()))<10, ('switch',key)
            amount(100)
            current = capture()
            change = diff(previous,current)
            print(tag,key,'pixel change',change,flush=True)
            assert change[0]==0 and change[1]>30
            if tag=='S5':
                if key=='chin':
                    # Target a visible changed vertex region, not an assumed
                    # percentage of head height that varies with cropping.
                    delta = np.abs(previous[1]-current[1]).max(axis=2)
                    y,x = np.nonzero((delta>12)&(current[1][:,:,0]>140))
                    assert x.size>0
                    j = ((x-np.median(x))**2+(y-np.median(y))**2).argmin()
                    box = p.locator('#ctCanvas').bounding_box()
                    click('#ctBrush')
                    # A click well above the moving fragment must not consume
                    # an undo step or alter the model.
                    p.mouse.click(box['x']+box['width']*.75,box['y']+box['height']*.4)
                    p.mouse.move(2,2)
                    assert p.is_disabled('#ctUndo')
                    assert max(diff(current,capture()))<10
                    p.mouse.click(box['x']+box['width']/2+2+int(x[j]),box['y']+60+int(y[j]))
                    p.mouse.move(2,2)
                    change = diff(current,capture())
                    print('chin erase',change,flush=True)
                    assert change[0]==0 and change[1]>0 and p.is_enabled('#ctUndo')
                    click('#ctUndo')
                    assert max(diff(current,capture()))<10
                    p.keyboard.press('Escape')
                    assert p.get_attribute('#ctBrush','aria-pressed')=='false' and p.is_visible('#ct')
                click('[data-progress="0"]')
                assert max(diff(previous,capture()))<10, ('zero',key)
                click('#ctReference')
                half = capture()
                click('[data-progress="200"]')
                assert p.is_visible('#ctHigh')
                change = diff(half,capture())
                assert change[0]==0 and change[1]>30
                click('[data-progress="100"]')
                assert p.is_hidden('#ctHigh')
                play()
                click('#ctOverview')
                assert max(diff(current,capture()))<10, ('play',key)
            previous=current
        mode('summary')
        assert p.locator('#ctCombined input:checked').count()==4
        assert max(diff(previous,capture()))<10
        if tag=='raw':
            click('#ctScan summary')
            p.select_option('#ctQuality','1.3')
            click('#ctRebuild')
            ready()
            assert p.locator('#ctCombined input:checked').count()==4
            continue
        for box in p.locator('#ctCombined input').all():
            box.click()
            change = diff(previous,capture())
            assert change[0]==0 and change[1]>30
            box.click()
        play()
        assert max(diff(previous,capture()))<10
        click('#ctSkin')
        skin = capture()
        assert diff(previous,skin)[1]>1000
        mode('jaw')
        click('#ctBrush')
        box = p.locator('#ctCanvas').bounding_box()
        # Pick the lower central portion of the actual visible skin.
        y,x = np.nonzero((skin[1][:,:,0]>160)&(skin[1][:,:,1]>110))
        row = int(np.percentile(y,78))
        col = int(np.median(x[abs(y-row)<4]))
        x0 = box['x']+box['width']/2+2+col
        y0 = box['y']+60+row
        p.mouse.move(x0,y0)
        p.mouse.down()
        p.mouse.move(x0+8,y0+8,steps=3)
        p.mouse.up()
        p.mouse.move(2,2)
        brush = diff(skin,capture())
        assert p.is_enabled('#ctUndo') and brush[0]==0 and brush[1]>0, brush
        p.keyboard.press('Control+z')
        assert max(diff(skin,capture()))<10
        # The queue has 12 undo steps. Older strokes must remain clearable.
        for n in range(14):
            p.mouse.click(x0+(n%5-2)*3,y0+(n//5-1)*4)
        for n in range(12):
            assert p.is_enabled('#ctUndo'), n
            click('#ctUndo')
        assert p.is_disabled('#ctUndo') and p.is_enabled('#ctClearBrush')
        click('#ctClearBrush')
        assert p.is_disabled('#ctClearBrush')
        assert max(diff(skin,capture()))<10
        click('#ctBrush')
        click('#ctBone')
        assert max(diff(previous,capture()))<10
        # A restored context must redraw the left side as well as the right.
        lose=p.evaluate("""()=>{
            const c=document.querySelector('#ctCanvas')
            window.glTest=c.getContext('webgl2').getExtension('WEBGL_lose_context')
            if(!glTest)return false
            c.addEventListener('webglcontextrestored',()=>window.glRestored=true,{once:true})
            glTest.loseContext()
            return true
        }""")
        if lose:
            p.wait_for_selector('#ctStatus.ctError')
            p.wait_for_timeout(150)
            p.evaluate('glTest.restoreContext()')
            p.wait_for_function('window.glRestored')
            assert max(diff(previous,capture()))<10
        mode('chin')
        p.fill('#ct-cut','10')
        for i in range(4):
            click(f'[data-ct-direction="{i}"]')
            assert p.input_value('#ct-cut')=='10'
        p.fill('#ct-cut','0')
        assert p.is_disabled('#ctPlay')
        click('#ctRestore')
        assert p.input_value('#ct-cut')=='8' and not p.is_checked('#ctIncluded')
        def mobile_capture():
            settle()
            img=Image.open(BytesIO(p.locator('#ctCanvas').screenshot()))
            return np.array(img.convert('RGB'),dtype='int16')

        for w,h in [(320,480),(320,640),(390,844),(461,320),(568,320),(667,375),(844,390),(961,720)]:
            p.set_viewport_size({'width':w,'height':h})
            settle()
            assert p.locator('#ctViews').evaluate("""e=>e.scrollWidth<=e.clientWidth+1&&
                new Set([...e.children].map(b=>Math.round(b.getBoundingClientRect().y))).size===1"""), ('ct toolbar',w)
            assert p.evaluate("""()=>['#ct','#ct header','#ctCases','#ctControls','#ctPanels',
                '.ctEnds','#ctScenarios'].every(s=>{
                    const e=document.querySelector(s)
                    return e.scrollWidth<=e.clientWidth+1
                })"""), ('panel overflow',w)
            if w in (390,568):
                # Verify hit coordinates after changing the split direction.
                click('#ctOverview')
                click('[data-progress="0"]')
                before=mobile_capture()
                click('[data-progress="100"]')
                moved=mobile_capture()
                delta=np.abs(before-moved).max(axis=2)
                xhalf,yhalf=delta.shape[1]//2,(delta.shape[0]-48)//2
                def original(a):
                    return a[:yhalf-1] if w==390 else a[:,:xhalf-1]
                assert original(delta).max()<9, ('original changed',w)
                y,x=np.nonzero((delta>12)&(moved[:,:,0]>140))
                assert x.size>0, ('no chin movement',w)
                j=((x-np.median(x))**2+(y-np.median(y))**2).argmin()
                click('#ctBrush')
                rect=p.locator('#ctCanvas').bounding_box()
                p.mouse.click(rect['x']+int(x[j]),rect['y']+int(y[j]))
                p.mouse.move(1,1)
                edited=mobile_capture()
                change=np.abs(moved-edited).max(axis=2)
                assert p.is_enabled('#ctUndo') and change.max()>8 and original(change).max()<9, ('brush',w)
                click('#ctUndo')
                p.keyboard.press('Escape')
                assert np.abs(moved-mobile_capture()).max()<9, ('undo',w)
                print('mobile CT brush, original and undo passed',w,flush=True)
        p.set_viewport_size({'width':390,'height':844})
        p.locator('#ct-cut').scroll_into_view_if_needed()
        settle()
        canvas = p.locator('#ctCanvas').bounding_box()
        assert p.locator('#ct-cut').bounding_box()['y']>=canvas['y']+canvas['height']
        click('#ctExpand')
        assert p.locator('#ctCanvas').bounding_box()['height']>canvas['height']
        p.keyboard.press('Escape')
        assert p.locator('#ct').is_visible() and p.locator('#ctPanels').is_visible()
        assert p.evaluate("document.querySelector('#ct').scrollWidth<=390")
        p.set_viewport_size({'width':1280,'height':820})
    click('#ctReset')
    assert p.locator('#ctImport').is_visible()
    click('#ctExit')

    def resources():
        # Chrome heap counters exclude Worker and GPU memory. Avoid drawing
        # conclusions about total process memory from these figures.
        p.wait_for_timeout(300)
        p.request_gc()
        heap,storage,dims=p.evaluate("""()=>[performance.memory.usedJSHeapSize/1e6,
            [localStorage.length,sessionStorage.length,
             ...['ctInput','ctDir'].map(id=>document.getElementById(id).files.length)],
            [document.querySelector('#ctCanvas').width,document.querySelector('#ctCanvas').height]]""")
        return round(heap,1),len(p.workers),storage,dims

    for n in range(args.cycles):
        if n%2==0:
            click('#ctOpen')
        p.locator('#ctInput').set_input_files(samples['S5'].resolve())
        ready()
        click('#ctSkin')
        for key in ['cheek','angle','jaw','chin']:
            mode(key)
            click('[data-progress="100"]')
        mode('summary')
        click('#ctBone')
        active=resources()
        click('#ctReset' if n%2==0 else '#ctExit')
        for _ in range(20):
            if not p.workers:
                break
            p.wait_for_timeout(80)
        cleared=resources()
        print('release cycle',n+1,'active',active,'cleared',cleared,flush=True)
        assert active[1]==1 and cleared[1:]==(0,[0,0,0,0],[1,1])
    if p.is_visible('#ct'):
        click('#ctExit')
    click('#nav [data-mode="4"]')
    p.wait_for_selector('#amount')
    assert not errors,errors
    b.close()
    print('online CT passed' if args.site else 'offline CT passed')
