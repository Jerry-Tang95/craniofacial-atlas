from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
import numpy as np, json
from anchors import mesh
import manifold3d as md
from PIL import Image
from io import BytesIO
from base64 import b64decode
from time import perf_counter
d=json.load(open('geometry.json'))
def solid(key):
 m=mesh(d,key)
 result=md.Manifold(md.Mesh(m.vertices.astype('f'),m.faces.astype('u4')))
 assert result.status()==md.Error.NoError,key
 return result
base=solid('chinbase')
teeth=[solid(str(i)) for i in [1258,1259,1260,1272,1273,1274]]
for key,y,z in [('forward',.704,3.2),('back',-.616,-2.8),('short',1.35,0),('long',-1.5,0)]:
 part=solid('chinshort' if key=='short' else 'chinsegment')
 for t in [0,.5,1]:
  pose=part.translate([0,y*t,z*t])
  assert (base^pose).volume()<.01
  assert max((tooth^pose).volume() for tooth in teeth)<.01
 print('geometry',key)
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=b.new_page(viewport={'width':1440,'height':900})
 p.set_default_timeout(6500)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:errors.append(m.text[:400]) if m.type=='error' else None)
 p.goto(Path('颌面图谱.html').resolve().as_uri())
 def click(s):p.locator(s).first.click()
 def snap(name):
  p.wait_for_timeout(950)
  p.screenshot(path='chin'+name+'.jpg',quality=93)
 def fill(s,n):p.locator(s).fill(str(n))
 def pix():
  raw=p.locator('#alteredPhoto').evaluate('e=>e.toDataURL()')
  return np.array(Image.open(BytesIO(b64decode(raw.split(',')[1]))).convert('RGB')).astype(int)
 click('[data-mode="5"]')
 snap('intro')
 click('#next')
 snap('nerve')
 click('#next')
 snap('cut')
 click('#next')
 for name in ['forward','back','short','long']:
  click('[data-chin="'+name+'"]')
  fill('#move',50)
  assert '50%' in p.inner_text('#movePct')
  fill('#move',100)
  snap(name)
  click('#chinGhost')
  if name=='forward':snap('ghost')
  click('#chinGhost')
  click('#next')
  click('#detail')
  snap(name+'plate')
  click('#hardware')
  click('#hardware')
  click('#prev')
 click('#next')
 click('#compare')
 assert '观察下巴' in p.inner_text('#info')
 click('#compare')
 assert '固定与复查' in p.inner_text('#info')
 click('#risk')
 assert '牙根损伤' in p.inner_text('#modal')
 click('#close')
 click('#chinPreview')
 assert '颏部形态' in p.inner_text('#adjust')
 for name in ['forward','back','short','long']:
  click('[data-chin-sim="'+name+'"]')
  snap(name+'skin')
  before=p.inner_text('#measure')
  fill('#amount',100)
  assert before!=p.inner_text('#measure')
  print('sim',name,before.splitlines()[-2:],p.inner_text('#measure').splitlines()[-2:])
  click('[data-display="1"]')
  snap(name+'bone')
  click('[data-display="0"]')
 click('#openPhotos')
 with p.expect_file_chooser() as fc:click('#triptych')
 fc.value.set_files(str(Path('../女性三视图.png').resolve()))
 p.wait_for_selector('#originalPhoto',state='visible')
 click('#photoAlign')
 for i in range(3):
  click('[data-photo-view="'+str(i)+'"]')
  click('#photoReset')
  base=pix()
  for j in [4,5]:
   fill('[data-level="'+str(j)+'"]',100)
   v=pix()
   assert not np.array_equal(base,v)
   assert np.max(abs(v-base)[340:520])==0
   print('photo',i,j,int((np.max(abs(v-base),axis=2)>12).sum()))
   fill('[data-level="'+str(j)+'"]',-100)
   assert not np.array_equal(v,pix())
   click('#photoReset')
   assert np.array_equal(base,pix())
  fill('[data-level="4"]',70)
  fill('[data-level="5"]',45)
  snap('photo'+str(i))
 click('#photoExit')
 click('[data-mode="1"]')
 click('[data-step="2"]')
 assert p.locator('#cutLevel').count()==1
 click('[data-mode="2"]')
 for i in [1,2,3]:
  click('[data-proc="'+str(i)+'"]')
  click('[data-step="4"]')
  assert p.locator('#hardware').is_visible()
 click('[data-mode="3"]')
 click('[data-step="4"]')
 assert p.locator('#hardware').is_visible()
 click('[data-mode="0"]')
 click('[data-pick="chin"]')
 assert '颏部' in p.inner_text('#info')
 p.set_viewport_size({'width':390,'height':844})
 click('[data-mode="5"]')
 snap('mobile')
 click('#showInfo')
 click('[data-step="3"]')
 snap('mobileinfo')
 assert p.locator('#nav').evaluate('e=>e.scrollWidth<=e.clientWidth')
 assert not errors,errors
 b.close()
 print('passed')
