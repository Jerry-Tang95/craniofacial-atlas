from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image
from io import BytesIO
import numpy as np

with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=b.new_page(viewport={'width':1440,'height':900})
 p.set_default_timeout(6500)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:errors.append(m.text[:250]) if m.type=='error' else None)
 # SwiftShader can still be animating a close-up after a fixed timeout.
 p.add_init_script('''{
  const request=window.requestAnimationFrame.bind(window)
  let frames=0
  window.requestAnimationFrame=callback=>request(time=>{frames++;callback(time)})
  window.frameCount=()=>frames
 }''')
 p.goto(Path('颌面图谱.html').resolve().as_uri())
 def click(selector):
  p.locator(selector).first.click()
 def snap(name=None):
  p.wait_for_timeout(260)
  raw=p.screenshot()
  img=Image.open(BytesIO(raw)).convert('RGB')
  if name:img.save(name+'.jpg',quality=94)
  return np.asarray(img).astype(int)[100:750,280:1090]
 def verify(name):
  for _ in range(30):
   count=p.evaluate('frameCount()')
   p.wait_for_timeout(350)
   if p.evaluate('frameCount()')==count:break
  else:raise AssertionError('animation did not settle: '+name)
  before=snap()
  click('#chinGhost')
  assert p.get_attribute('#chinGhost','aria-pressed')=='true'
  after=snap(name)
  diff=np.max(np.abs(after-before),axis=2)
  print(name,int((diff>12).sum()))
  assert (diff>12).sum()>80
  click('#chinGhost')
  assert p.get_attribute('#chinGhost','aria-pressed')=='false'
  restored=snap()
  residual=np.max(np.abs(restored-before),axis=2)
  assert (restored[:,:,1]-restored[:,:,0]>50).sum()<(after[:,:,1]-after[:,:,0]>50).sum()
  assert np.mean(residual)<5
 for n,sub,title in [(1,None,'angle'),(3,None,'cheek'),(2,1,'upper'),(2,2,'lower'),(2,3,'both'),(5,None,'chin')]:
  click('[data-mode="%s"]'%n)
  if sub:click('[data-proc="%s"]'%sub)
  click('[data-step="2"]')
  assert p.locator('#chinGhost').count()==0
  click('#next')
  verify('outline'+title)
  click('#chinGhost')
  p.locator('#move').fill('45')
  if n==1:p.locator('#cutLevel').fill('2')
  if sub==2:click('[data-back="1"]')
  if n==5:click('[data-chin="long"]')
  click('#next')
  assert p.get_attribute('#chinGhost','aria-pressed')=='true'
  click('#chinGhost')
  verify('finaloutline'+title)
  click('#chinGhost')
  if n==5:
   click('[data-graft="1"]')
   assert p.get_attribute('#chinGhost','aria-pressed')=='true'
  if n==1:
   click('[data-eye="lower"]')
   hidden=snap()
   click('#chinGhost')
   assert np.abs(hidden-snap()).mean()<1.5
   click('[data-eye="lower"]')
  click('#compare')
  assert not p.locator('#chinGhost').count()
 click('[data-mode="0"]')
 assert not p.locator('#chinGhost').count()
 p.set_viewport_size({'width':390,'height':844})
 click('[data-mode="1"]')
 click('#showInfo')
 click('[data-step="3"]')
 click('#chinGhost')
 assert '隐藏术前骨段轮廓' in p.inner_text('#info')
 assert not errors,errors
 b.close()
 print('passed')
