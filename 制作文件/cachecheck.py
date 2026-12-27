"""Run the real Pages build under a subdirectory, using a local HTTP server.

No routing, synthetic browser responses, uploads or user browser profiles.
Exercise integrity, cross-release replacement, offline use, and recovery.
"""
import argparse
import hashlib
import json
import re
import threading
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
from sitecheck import loaded

parser=argparse.ArgumentParser()
parser.add_argument('site',type=Path,nargs='?',default=Path('site'))
parser.add_argument('--persistent',choices=('chrome','msedge','firefox','webkit'),
                    help='restart a dedicated browser profile with the local server stopped')
args=parser.parse_args()
scope='/craniofacial-atlas/'
files={p.relative_to(args.site).as_posix():p.read_bytes()
       for p in args.site.rglob('*') if p.is_file() and not p.is_symlink()}
entry=files['index.html']
sw=files['sw.js']
manifest=json.loads(re.search(rb'<script id="atlasManifest"[^>]*>(.+?)</script>',entry).group(1))
release=manifest['release']
head=['index.html']+[manifest['files'][k]['path'] for k in ('vault','base','face')]
log=[]
faults={}
gate=threading.Event()

def digest(data):
    return hashlib.sha256(data).hexdigest().encode()

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        url=urlsplit(self.path)
        if not url.path.startswith(scope):
            return self.send_error(404)
        key=url.path[len(scope):] or 'index.html'
        if key not in files:
            return self.send_error(404)
        action=faults.get(key)
        data=files[key]
        log.append(key)
        if action=='wait':gate.wait(timeout=15)
        if action=='reject':return self.send_error(503)
        if action=='removed':return self.send_error(404)
        if action=='corrupt':
            faults.pop(key)
            data=bytes([data[0]^1])+data[1:]
        self.send_response(200)
        self.send_header('Content-Type',{'index.html':'text/html; charset=utf-8',
                         'sw.js':'text/javascript'}.get(key,'application/octet-stream'))
        self.send_header('Cache-Control','max-age=600')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        try:self.wfile.write(data)
        except ConnectionError:pass

def changed_entry():
    # Simulate a change to the UI without new model hashes.
    updated='234567890123456789012345'
    new=entry.replace(release.encode(),updated.encode()).replace(b'<title>',b'<title>V2 ')
    worker=sw.replace(release.encode(),updated.encode()).replace(digest(entry),digest(new))
    assert worker!=sw and digest(new) in worker
    return new,worker,updated

def run(browser,site):
    errors=[]
    def visit(ctx,expect='3d'):
        page=ctx.new_page()
        page.set_default_timeout(20000)
        page.on('pageerror',lambda error:errors.append(str(error)))
        result=page.goto(site)
        assert result.status==200
        if expect=='3d':
            page.wait_for_selector('#startup',state='detached')
            assert not page.is_visible('#lesson')
            narrow=page.is_visible('#showInfo')
            if narrow:page.tap('#showInfo')
            page.wait_for_selector('#nerve')
            if narrow:
                page.tap('#showInfo')
                page.wait_for_selector('#right',state='hidden')
        elif expect=='lesson':
            page.wait_for_selector('#lesson')
            assert page.is_visible('#lessonReason')
        return page
    def controlled(page):
        page.wait_for_function('!!navigator.serviceWorker.controller',polling=100)
    def name(key):return manifest['files'][key]['path']
    ctx=browser.new_context()
    p=visit(ctx)
    controlled(p)
    assert sorted(k for k in log if k!='sw.js')==sorted(head),log
    print('single download of each initial asset, no secondary models',flush=True)
    p.click('#help')
    p.click('#close')
    assert not p.is_visible('#reading')
    # A delayed response must never switch modes after an Escape.
    faults[name('angle')]='wait'
    p.click('#nav [data-mode="1"]')
    p.wait_for_selector('#atlasLoad[open]')
    p.keyboard.press('Escape')
    p.wait_for_selector('#atlasLoad',state='hidden')
    gate.set()
    faults.clear()
    p.click('#nav [data-mode="5"]')
    loaded(p)
    p.wait_for_selector('#nav [data-mode="5"].on')
    p.click('[data-step="4"]')
    p.click('[data-chin="long"]')
    p.click('[data-graft="1"]')
    assert p.is_visible('#chinGhost')
    p.wait_for_timeout(200)
    assert p.is_visible('#nav [data-mode="5"].on')
    print('cancel and immediate navigation preserve the new scene',flush=True)
    p.click('#nav [data-mode="0"]')
    faults[name('ct')]='reject'
    p.click('#ctOpen')
    p.wait_for_selector('#loadRetry')
    assert not p.is_visible('#ct')
    faults.clear()
    p.click('#loadRetry')
    p.wait_for_selector('#ct[open]')
    p.click('#ctExit')
    assert log.count(name('ct'))==2
    print('unavailable CT code leaves the atlas intact, retry opens CT',flush=True)
    p.close()
    ctx.set_offline(True)
    p=visit(ctx)
    p.click('#nav [data-mode="5"]')
    loaded(p)
    assert p.is_visible('#nav [data-mode="5"].on')
    p.click('#nav [data-mode="4"]')
    p.wait_for_selector('#loadRetry')
    p.click('#loadCancel')
    assert p.is_visible('#nav [data-mode="5"].on')
    p.click('#ctOpen')
    p.wait_for_selector('#ct[open]')
    p.click('#ctExit')
    print('offline reopen, previous features available and uncached selection recoverable',flush=True)
    ctx.set_offline(False)
    p.click('#nav [data-mode="4"]')
    loaded(p)
    p.wait_for_selector('#amount')
    p.close()
    log.clear()
    p=visit(ctx)
    assert p.evaluate('performance.getEntriesByType("navigation")[0].transferSize')==0
    assert not [k for k in log if k!='sw.js'],log
    # A damaged prepared copy is rebuilt from the cached public model,
    # even offline. Corrupt a byte without changing its length.
    prepared=manifest['files']['vault']['prepared']
    assert p.evaluate("""async path=>{
      const scope=new URL('./',location.href).href
      const cache=await caches.open('craniofacial-assets-v1:'+scope)
      const url=new URL(path,scope)
      const bytes=new Uint8Array(await (await cache.match(url)).arrayBuffer())
      bytes[0]^=255
      await cache.put(url,new Response(bytes))
      return (await cache.keys()).filter(k=>k.url.includes('/prepared/')).length===3
    }""",prepared['path'])
    p.close()
    ctx.set_offline(True)
    p=visit(ctx)
    p.wait_for_function("""async asset=>{
      const r=await caches.match(new URL(asset.path,location.href))
      if(!r)return false
      const d=await crypto.subtle.digest('SHA-256',await r.arrayBuffer())
      return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,'0')).join('')===asset.hash
    }""",arg=prepared)
    print('damaged decoded copy repaired offline from the compressed model',flush=True)
    ctx.set_offline(False)
    # Eviction and corruption must be recoverable on a subsequent navigation.
    await_fix="""async ([path,prepared])=>{
      const scope=new URL('./',location.href).href
      const cache=await caches.open('craniofacial-assets-v1:'+scope)
      const keys=await cache.keys()
      const shell=keys.find(k=>k.url.startsWith(scope+'index.html?atlas='))
      if(!shell)throw Error('missing shell')
      await cache.delete(shell)
      await cache.delete(new URL(prepared,scope))
      await cache.put(new URL(path,scope),new Response('damaged'))
      const other=await caches.open('unrelated-app')
      await other.put('./different-page',new Response('keep'))
    }"""
    p.evaluate(await_fix,[name('vault'),prepared['path']])
    p.close()
    p=visit(ctx)
    controlled(p)
    assert p.evaluate("""async()=>{const scope=new URL('./',location.href).href
      const cache=await caches.open('craniofacial-assets-v1:'+scope)
      const reqs=await cache.keys()
      return reqs.some(k=>k.url.includes('?atlas='))&&
        (await (await cache.match(reqs.find(k=>k.url.includes('vault.')))).arrayBuffer()).byteLength>1000
    }""")
    print('evicted shell and corrupt cached model recovered',flush=True)
    # A broken update must not displace the currently active installation.
    new,worker,version=changed_entry()
    files['sw.js']=worker
    p.evaluate("""async()=>{
      const reg=await navigator.serviceWorker.ready
      await reg.update()
      const w=reg.installing
      if(w)await new Promise(resolve=>w.addEventListener('statechange',()=>{
        if(w.state==='redundant'||w.state==='activated')resolve()
      }))
    }""")
    p.close()
    p=visit(ctx)
    assert p.locator('meta[name="atlas-release"]').get_attribute('content')==release
    print('partial deployment did not replace the working version',flush=True)
    log.clear()
    files['index.html']=new
    p.evaluate('async()=>(await navigator.serviceWorker.ready).update().then(()=>true)')
    p.wait_for_function("document.querySelector('#toast').textContent.includes('新版图谱')")
    assert not p.title().startswith('V2')
    b=visit(ctx)
    assert b.title().startswith('V2')
    assert b.locator('meta[name="atlas-release"]').get_attribute('content')==version
    assert not [k for k in log if k.startswith('assets/')],log
    assert b.evaluate("async()=>await (await caches.match('./different-page')).text()")== 'keep'
    assert b.evaluate("""async()=>{const k=await (await caches.open('craniofacial-assets-v1:'+new URL('./',location.href).href)).keys()
          return k.filter(x=>x.url.includes('?atlas=')).length===1}""")
    print('atomic update, no forced reload, unchanged assets reused, unrelated cache preserved',flush=True)
    ctx.close()
    files['index.html']=entry
    files['sw.js']=sw
    ctx=browser.new_context(service_workers='block')
    log.clear()
    faults[name('face')]='corrupt'
    p=visit(ctx)
    assert log.count(name('face'))==2,log
    ctx.close()
    print('HTTP corruption detected, bypassed and verified on retry',flush=True)
    ctx=browser.new_context(service_workers='block')
    log.clear()
    ctx.add_init_script("""Object.defineProperty(window,'caches',{get(){throw Error('disabled')}})
        const base=window.Worker
        window.Worker=class extends base{constructor(...args){
          if(args[0]?.startsWith('blob:'))throw Error('disabled')
          super(...args)
        }}""")
    p=visit(ctx)
    assert name('texture') in log
    p.click('#nerve')
    assert p.get_attribute('#xray','aria-pressed')=='true'
    ctx.close()
    print('Cache Storage disabled and generated texture unavailable: original texture used',flush=True)
    ctx=browser.new_context(service_workers='block')
    # Reading during a slow load must not cancel the model, hide the handout
    # when loading ends or reset the reader's current search.
    gate.clear()
    faults[name('face')]='wait'
    p=visit(ctx,'loading')
    p.click('#atlasRead')
    p.wait_for_selector('#lesson')
    p.fill('#lessonSearch','下颌')
    assert 0<p.locator('#lesson section:visible').count()<22
    gate.set()
    faults.clear()
    # The frame scheduler intentionally suspends WebGL while reading.
    p.evaluate("() => document.getElementById('atlasWeb').delivery.ready")
    assert p.is_visible('#lesson') and p.input_value('#lessonSearch')=='下颌'
    p.click('#lessonBack')
    p.wait_for_selector('#startup',state='detached')
    p.wait_for_selector('#nerve')
    p.click('#nerve')
    assert p.get_attribute('#xray','aria-pressed')=='true'
    ctx.close()
    print('slow connection: handout search retained, 3D ready on return',flush=True)
    ctx=browser.new_context(service_workers='block')
    faults[name('face')]='reject'
    p=visit(ctx,'lesson')
    assert p.locator('#lesson section:visible').count()==22
    faults.clear()
    p.click('#lessonBack')
    p.wait_for_selector('#startup',state='detached')
    p.wait_for_selector('#nerve')
    ctx.close()
    print('failed startup: handout and retry available',flush=True)
    ctx=browser.new_context()
    log.clear()
    faults[name('chin')]='removed'
    p=visit(ctx)
    controlled(p)
    p.click('#nav [data-mode="5"]')
    loaded(p)
    p.click('[data-step="4"]')
    assert manifest['files']['chin']['original']['path'] in log
    assert p.is_visible('#nav [data-mode="5"].on')
    faults.clear()
    ctx.close()
    print('retired block recovered from the exact offline payload',flush=True)
    ctx=browser.new_context(viewport={'width':320,'height':660},has_touch=True)
    log.clear()
    p=visit(ctx)
    controlled(p)
    p.tap('#help')
    p.wait_for_selector('#cacheAll')
    assert not [x for x in log if x not in head and x!='sw.js']
    assert p.evaluate("""()=>{const r=document.getElementById('cacheAll').getBoundingClientRect()
       return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&r.height>=40}""")
    gate.clear()
    for k,asset in manifest['files'].items():
        if k not in ('texture','face','base','vault'):faults[asset['path']]='wait'
    p.tap('#cacheAll')
    p.wait_for_selector('#cacheProgress')
    p.tap('#cacheAll')
    p.wait_for_function("document.getElementById('cacheState').textContent.includes('已暂停')")
    p.tap('#cacheAll')
    p.wait_for_selector('#cacheProgress')
    p.tap('#close')
    gate.set()
    faults.clear()
    faults[name('ct')]='reject'
    p.tap('#help')
    p.tap('#cacheAll')
    p.wait_for_function("document.getElementById('cacheState').textContent.includes('部分资源')")
    assert p.is_visible('#cacheAll')
    faults.clear()
    log.clear()
    p.tap('#cacheAll')
    p.wait_for_function("document.getElementById('cacheState').textContent.includes('本版已缓存')")
    assert log.count(name('ct'))==1
    assert not [x for x in log if x in head or x==name('profile')],log
    assert not p.is_visible('#cacheAll')
    p.close()
    ctx.set_offline(True)
    log.clear()
    p=visit(ctx)
    p.tap('#help')
    p.wait_for_function("document.getElementById('cacheState').textContent.includes('本版已缓存')")
    p.tap('#close')
    p.set_viewport_size({'width':1440,'height':900})
    for selector in ['[data-mode="1"]','[data-mode="3"]','[data-mode="5"]',
                     '[data-mode="2"]','[data-proc="2"]','[data-proc="3"]',
                     '[data-proc="6"]','[data-proc="7"]','[data-mode="4"]']:
        p.locator(selector).first.click()
        loaded(p)
        p.wait_for_selector(selector+'.on')
    p.click('#ctOpen')
    p.wait_for_selector('#ct[open]')
    assert not [x for x in log if x!='sw.js'],log
    ctx.close()
    print('narrow touch layout, pause, close, resume, failed file retry and complete offline tour passed',flush=True)
    assert not errors,errors

def persistent(pw,engine,site,server):
    # Shut down the serving process instead of relying on a browser's
    # "offline" switch. Some engines can reject navigation before the worker
    # gets a chance to answer. Reopen the same isolated profile twice.
    use_channel=engine in ('chrome','msedge')
    driver=pw.chromium if use_channel else getattr(pw,engine)
    options={'channel':engine} if use_channel else {}
    errors=[]
    def exercise(ctx,phase):
        log.clear()
        page=ctx.new_page()
        page.on('pageerror',lambda error:errors.append(str(error)))
        res=page.goto(site,wait_until='load')
        assert res.status==200 and page.url==site
        page.wait_for_selector('#startup',state='detached')
        assert page.get_attribute('meta[name="atlas-release"]','content')==release
        page.wait_for_function('!!navigator.serviceWorker.controller',polling=100)
        page.click('#nerve')
        assert page.get_attribute('#xray','aria-pressed')=='true'
        page.click('#help')
        if phase=='first':page.click('#cacheAll')
        page.wait_for_function("document.getElementById('cacheState')?.textContent.includes('本版已缓存')")
        page.click('#close')
        page.click('[data-mode="5"]')
        loaded(page)
        page.click('[data-step="4"]')
        page.click('#ctOpen')
        page.wait_for_selector('#ct[open]')
        if phase!='first':
            assert not [path for path in log if path.startswith('assets/')],log
        assert not errors,errors
        print(engine,phase,'passed, server requests',len(log),flush=True)
        page.close()
    with TemporaryDirectory(prefix='atlas-persistent-') as folder:
        def launch():
            return driver.launch_persistent_context(folder,viewport={'width':1280,'height':820},**options)
        ctx=launch()
        try:
            exercise(ctx,'first')
            exercise(ctx,'reopen')
        finally:ctx.close()
        ctx=launch()
        try:
            exercise(ctx,'restart')
            server.shutdown()
            server.server_close()
            exercise(ctx,'no server')
        finally:ctx.close()
        ctx=launch()
        try:
            exercise(ctx,'restart without server')
        finally:ctx.close()

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
    thread=threading.Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:
        with sync_playwright() as pw:
            site=f'http://127.0.0.1:{server.server_port}'+scope
            if args.persistent:
                persistent(pw,args.persistent,site,server)
            else:
                browser=pw.chromium.launch(channel='chrome')
                try:run(browser,site)
                finally:browser.close()
    finally:
        gate.set()
        server.shutdown()
        thread.join()
