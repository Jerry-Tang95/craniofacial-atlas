"""Time a real site with no request interception or local response replay.

The timing window ends before waiting for a service worker. Network totals
are page navigation + HTTP(S) resources in the performance timeline. They
exclude the browser's own checks for updates to the service worker script.
"""
import argparse
import json
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from sitecheck import public_url

parser=argparse.ArgumentParser()
parser.add_argument('url',type=public_url)
parser.add_argument('--repeat',type=int,default=1)
parser.add_argument('--disk',action='store_true',help='test a new dedicated, persistent Chrome profile and restart')
parser.add_argument('--offline',action='store_true',help='also open a new tab without a network after installation')
parser.add_argument('--require-cache',action='store_true',help='fail if a repeat visit transfers site assets')
parser.add_argument('--browser',default='chrome',choices=['chrome','msedge'])
parser.add_argument('--report',type=Path,help='optional JSON report outside the release')
args=parser.parse_args()
assert args.repeat>0

probe="""(()=>{
 const gl=WebGL2RenderingContext.prototype, draw=gl.drawElements
 gl.drawElements=function(...args){
   const first=!window.atlasFirstDraw && this.canvas?.id==='view'
   if(first)window.atlasFirstDraw=performance.now()
   const result=draw.apply(this,args)
   if(first)requestAnimationFrame(()=>requestAnimationFrame(()=>{window.atlasFrame=performance.now()}))
   return result
 }
})()"""

metrics="""()=>{
 const nav=performance.getEntriesByType('navigation')[0]
 const list=performance.getEntriesByType('resource').filter(x=>/^https?:/.test(x.name))
 const gl=document.querySelector('#view').getContext('webgl2')
 const ext=gl.getExtension('WEBGL_debug_renderer_info')
 return {
   release:document.querySelector('meta[name="atlas-release"]')?.content,
   renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
   first_byte_ms:Math.round(nav.responseStart),
   html_end_ms:Math.round(nav.responseEnd),
   content_ms:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime),
   draw_ms:Math.round(atlasFirstDraw),
   two_frames_ms:Math.round(atlasFrame),
   html_bytes:nav.transferSize,
   transfer_bytes:nav.transferSize+list.reduce((n,x)=>n+x.transferSize,0),
   assets:list.map(x=>[x.name.split('/').pop(),x.transferSize,Math.round(x.responseEnd)]),
   source:nav.deliveryType||'network'
 }
}"""

def measure(ctx,kind,index):
    p=ctx.new_page()
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)[:160]))
    p.on('console',lambda m:errors.append(m.text[:160]) if m.type=='error' else None)
    p.add_init_script(probe)
    response=p.goto(args.url,timeout=180000,wait_until='load')
    assert response.status==200 and p.url==args.url
    p.wait_for_function("""window.atlasFrame>0 && !document.getElementById('startup')
        || document.body.classList.contains('inLesson')""",polling=100,timeout=150000)
    assert not p.is_visible('#lesson'),p.inner_text('#lessonReason')
    p.wait_for_timeout(750)
    info=p.evaluate(metrics)
    info.update(kind=kind,run=index,worker=response.from_service_worker)
    if info.get('release') and (args.require_cache or args.offline):
        p.wait_for_function('!!navigator.serviceWorker?.controller',timeout=45000,polling=100)
    if kind!='cold' and args.require_cache:
        assert info['worker'] and info['transfer_bytes']==0,info
    p.click('#nerve')
    assert p.get_attribute('#xray','aria-pressed')=='true'
    p.wait_for_timeout(250)
    assert not errors,errors
    p.close()
    print(index,kind,info['draw_ms'],'ms',info['transfer_bytes'],'bytes',info['source'],flush=True)
    return info

def run(pw,folder,index):
    launch=dict(channel=args.browser)
    options=dict(viewport={'width':1440,'height':900},device_scale_factor=1)
    if args.disk:
        ctx=pw.chromium.launch_persistent_context(folder,**launch,**options)
    else:
        browser=pw.chromium.launch(**launch)
        ctx=browser.new_context(**options)
    version=ctx.browser.version
    results=[measure(ctx,'cold',index),measure(ctx,'reopen',index)]
    if args.disk:
        ctx.close()
        ctx=pw.chromium.launch_persistent_context(folder,**launch,**options)
        results.append(measure(ctx,'restart',index))
    if args.offline:
        ctx.set_offline(True)
        results.append(measure(ctx,'offline',index))
    ctx.close()
    if not args.disk:browser.close()
    for row in results:row['browser']=version
    return results

records=[]
with sync_playwright() as pw:
    for i in range(args.repeat):
        with TemporaryDirectory(prefix='atlas-speed-') as work:
            records.extend(run(pw,work,i+1))
            if args.report:
                args.report.write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding='utf8')
print(records[0]['browser'],records[0]['renderer'])
for kind in dict.fromkeys(r['kind'] for r in records):
    data=[r for r in records if r['kind']==kind]
    print(kind,'medians',{k:median(row[k] for row in data) for k in
                           ('first_byte_ms','content_ms','draw_ms','two_frames_ms','transfer_bytes')})
