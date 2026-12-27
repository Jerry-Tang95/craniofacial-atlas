"""Run the real Pages build under a subdirectory, using a local HTTP server.

No routing, synthetic browser responses, uploads or persistent browser profile.
Exercise integrity, cross-release replacement, offline use, and recovery.
"""
import argparse
import hashlib
import json
import re
import threading
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
from sitecheck import loaded

parser=argparse.ArgumentParser()
parser.add_argument('site',type=Path,nargs='?',default=Path('site'))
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
            page.wait_for_selector('#nerve')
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
    # Eviction and corruption must be recoverable on a subsequent navigation.
    await_fix="""async path=>{
      const scope=new URL('./',location.href).href
      const cache=await caches.open('craniofacial-assets-v1:'+scope)
      const keys=await cache.keys()
      const shell=keys.find(k=>k.url.startsWith(scope+'index.html?atlas='))
      if(!shell)throw Error('missing shell')
      await cache.delete(shell)
      await cache.put(new URL(path,scope),new Response('damaged'))
      const other=await caches.open('unrelated-app')
      await other.put('./different-page',new Response('keep'))
    }"""
    p.evaluate(await_fix,name('vault'))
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
    assert not errors,errors

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
    thread=threading.Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(channel='chrome')
            run(browser,f'http://127.0.0.1:{server.server_port}'+scope)
            browser.close()
    finally:
        gate.set()
        server.shutdown()
        thread.join()
