"""Compare two self-contained releases on one browser, with no saved images.

Use a verified pre-edit page for --before. Only use public/synthetic fixtures
for --samples and --raw. The optional mesh audit works entirely in memory.
"""
from pathlib import Path
from statistics import median
import argparse
import json
from playwright.sync_api import sync_playwright
from sitecheck import public_url, guard, visit, loaded

parser = argparse.ArgumentParser()
parser.add_argument('--before', required=True, type=Path)
parser.add_argument('--after', type=Path, default=Path('颌面图谱.html'))
parser.add_argument('--site',type=public_url,help='compare --before to the published site')
parser.add_argument('--repeat', type=int, default=3)
parser.add_argument('--gpu', action='store_true')
parser.add_argument('--samples', type=Path)
parser.add_argument('--raw',type=Path)
parser.add_argument('--ct-drag',action='store_true',help='also measure S5 bone slider inputs through the last indexed draw')
args = parser.parse_args()
assert args.repeat>0 and (not (args.raw or args.ct_drag) or args.samples)
urls = [args.before.resolve().as_uri(), args.site or args.after.resolve().as_uri()]
samples = {}
if args.samples:
    available = {f.stem.split('_')[0]:f for f in args.samples.rglob('*.dcm')}
    for tag in ['S5','01','02','C1','C2','S1','S2','S3','S4']:
        samples[tag]=available[tag]
    if args.raw:
        samples['raw']=args.raw
errors=[]
results=[[],[]]
baseline={}
def check(name,data):
    if name in baseline:
        assert baseline[name]==data, f'Different result in {name}'
    else:
        baseline[name]=data

# Count the first draw submission, not the time when the monitor presents it.
instrumentation="""(()=>{
 const proto=WebGL2RenderingContext.prototype,draw=proto.drawElements,raf=window.requestAnimationFrame
 let callbacks=0
 window.requestAnimationFrame=f=>raf(t=>{callbacks++;f(t)})
 proto.drawElements=function(...args){
   if(!window.firstDraw)window.firstDraw=performance.now()
   return draw.apply(this,args)
 }
 window.counters=()=>[Math.round(window.firstDraw),Math.round(performance.memory.usedJSHeapSize/1e5)/10,callbacks]
 const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
   n=>n.toString(16).padStart(2,'0')).join('')
 window.screenDigest=async()=>{
   const canvas=document.querySelector('#view')
   const gl=canvas.getContext('webgl2')
   const bytes=new Uint8Array(4*canvas.width*canvas.height)
   gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
   if(!bytes.some(v=>v>0))throw Error('blank render')
   return digest(bytes)
 }
 window.Worker=class extends Worker{
   constructor(...args){
     super(...args)
     this.addEventListener('message',async({data})=>{
       if(!data.bone)return
       const now=performance.now()
       const elapsed=Math.round(now-this.start)
       const total=Math.round(now-this.indexStart)
       const hashes=[]
       for(const mesh of [data.bone,data.skin].filter(Boolean)){
         hashes.push(await digest(mesh.vertices),await digest(mesh.faces))
       }
       window.meshResult={elapsed,total,hashes}
     })
   }
   postMessage(msg,...args){
     if(msg.type==='index')this.indexStart=performance.now()
     if(msg.type==='build')this.start=performance.now()
     return super.postMessage(msg,...args)
   }
 }
})()"""

def measure_ct_drag(p,metrics):
    """Include deferred geometry work and scheduling in input-to-draw timing."""
    p.evaluate('window.meshResult=null')
    p.locator('#ctInput').set_input_files(samples['S5'].resolve())
    p.wait_for_function('!!window.meshResult',polling=100)
    p.wait_for_selector('#ctPlan')
    assert p.get_attribute('#ctBone','aria-pressed')=='true'
    # Each previous adjustment stays enabled at 100% on this same scan.
    for mode in ['chin','angle','jaw','cheek']:
        p.click(f'[data-ct-mode="{mode}"]')
        readings=p.evaluate("""async()=>{
            const gl=document.getElementById('ctCanvas').getContext('webgl2')
            const slider=document.getElementById('ctAmount')
            const frame=()=>new Promise(requestAnimationFrame)
            const draw=gl.drawElements
            const times=[]
            let last=0
            gl.drawElements=function(...args){
                const value=draw.apply(this,args)
                last=performance.now()
                return value
            }
            try{
                await frame()
                for(const x of [20,40,60,80,100,120,140,160,180,200,100]){
                    slider.value=x
                    last=0
                    const start=performance.now()
                    slider.dispatchEvent(new Event('input',{bubbles:true}))
                    await frame()
                    if(!last||document.getElementById('ctPercent').textContent!==x+'%')
                        throw Error('Missing CT draw or stale progress at '+x)
                    if(x!==20)times.push(last-start)
                }
                return times
            }finally{
                delete gl.drawElements
            }
        }""")
        assert len(readings)==10
        metrics['ct_'+mode+'_ms']=round(median(readings),2)

def run(browser,side,round_index):
    site=args.site if side else None
    p=browser.new_page(viewport={'width':1440,'height':900},offline=not site,service_workers='block',device_scale_factor=1)
    p.set_default_timeout(90000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    guard(p,site,errors)
    p.on('console',lambda msg:errors.append(msg.text[:160]) if msg.type=='error' else None)
    p.add_init_script(instrumentation)
    visit(p,urls[side])
    p.wait_for_function('!!window.firstDraw',polling=100)
    p.wait_for_timeout(1800)
    p.request_gc()
    draw,heap,calls=p.evaluate('counters()')
    p.wait_for_timeout(1500)
    metrics={'draw_ms':draw,'main_heap_MB':heap,'idle_callbacks':p.evaluate('counters()[2]')-calls}
    if not round_index:
        print('device',p.evaluate("""()=>{
          const gl=document.querySelector('#view').getContext('webgl2')
          const ext=gl.getExtension('WEBGL_debug_renderer_info')
          return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)
        }"""))
        for name,actions in [
            ('anatomy',[]),('nerve',['#nerve']),('angle',['[data-mode="1"]','[data-step="3"]']),
            ('cheek',['[data-mode="3"]','[data-step="4"]']),
            ('upper',['[data-mode="2"]','[data-proc="1"]','[data-step="4"]']),
            ('lower',['[data-proc="2"]','[data-step="4"]']),
            ('both',['[data-proc="3"]','[data-step="4"]']),
            ('combined',['[data-proc="6"]','[data-step="4"]']),
            ('anterior',['[data-proc="7"]','[data-step="4"]']),
            ('chin',['[data-mode="5"]','[data-step="4"]','[data-chin="long"]']),
            ('graft',['[data-graft="1"]']),
        ]:
            for selector in actions:
                p.locator(selector).first.click()
                if site:loaded(p)
            p.wait_for_timeout(1600)
            check(name,p.evaluate('screenDigest()'))
    p.click('[data-mode="4"]')
    if site:loaded(p)
    p.wait_for_timeout(1600)
    if not round_index:
        check('appearance',p.evaluate('screenDigest()'))
    for mode,display in [(0,0),(1,0),(1,1),(6,1),(7,0),(3,2)]:
        p.click(f'[data-scenario="{mode}"]')
        if display:
            p.click(f'[data-display="{display}"]')
        p.wait_for_timeout(750)
        label=f'sim{mode}_{display}'
        # Synchronous input work in isolation. Drawing happens after this
        # burst. Use perfcheck.py separately for animation frame timings.
        timings,values=p.evaluate("""()=>{
          const el=document.querySelector('#amount'),time=[],output=[]
          for(let i=0;i<=30;i++){
             el.value=Math.round(i/30*100)
             const t=performance.now()
             el.dispatchEvent(new Event('input',{bubbles:true}))
             time.push(performance.now()-t)
             output.push(document.querySelector('#measure').textContent)
          }
          return [time,output]
        }""")
        check(label,values)
        metrics[label+'_ms']=round(median(timings),2)
        if not round_index:
            p.wait_for_timeout(1250)
            check(label+'_screen',p.evaluate('screenDigest()'))
    p.close()
    if samples:
        p=browser.new_page(viewport={'width':1280,'height':820},offline=not site,service_workers='block')
        p.set_default_timeout(90000)
        p.on('pageerror',lambda e:errors.append(str(e)))
        guard(p,site,errors)
        p.on('console',lambda msg:errors.append(msg.text[:160]) if msg.type=='error' else None)
        p.add_init_script(instrumentation)
        visit(p,urls[side])
        p.wait_for_selector('#startup',state='detached')
        p.click('#ctOpen')
        p.wait_for_selector('#ct[open]')
        elapsed=total=0
        for tag,path in samples.items():
            p.evaluate('window.meshResult=null')
            p.locator('#ctDir' if tag=='raw' else '#ctInput').set_input_files(path.resolve())
            p.wait_for_function('!!window.meshResult',polling=100)
            result=p.evaluate('meshResult')
            elapsed+=result['elapsed']
            total+=result['total']
            if tag in ('raw','S5'):
                metrics[tag+'_index_to_mesh_ms']=result['total']
            check('mesh_'+tag,result['hashes'])
            if tag=='S5':
                p.wait_for_timeout(650)
                p.request_gc()
                metrics['S5_main_heap_MB']=p.evaluate('counters()[1]')
            p.click('#ctReset')
        metrics['worker_build_ms']=elapsed
        metrics['index_to_mesh_ms']=total
        if args.ct_drag:
            measure_ct_drag(p,metrics)
        p.close()
    assert not errors,errors
    print(round_index+1,['before','after'][side],json.dumps(metrics),flush=True)
    results[side].append(metrics)

with sync_playwright() as pw:
    flags=['--enable-precise-memory-info']
    if not args.gpu:
        flags+=['--enable-unsafe-swiftshader','--use-angle=swiftshader']
    b=pw.chromium.launch(channel='chrome',args=flags)
    print('Chrome',b.version,flush=True)
    for i in range(args.repeat):
        for side in ([0,1] if i%2==0 else [1,0]):
            run(b,side,i)
    b.close()
    print('identical',len(baseline),'render, measurement and mesh checks')
    for key in results[0][0]:
        print(key,*[median(r[key] for r in runs) for runs in results])
