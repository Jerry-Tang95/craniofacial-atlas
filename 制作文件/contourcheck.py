from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image
import numpy as np,base64,io,sys
from tempfile import TemporaryDirectory
with sync_playwright() as pw, TemporaryDirectory() as tmp:
 b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=b.new_page(viewport={'width':1440,'height':900})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:errors.append(m.text[:300]) if m.type=='error' else None)
 p.goto(Path('颌面图谱.html').resolve().as_uri())
 p.click('[data-mode="4"]')
 p.click('#openPhotos')
 sample=Path('../女性三视图.png').resolve()
 def upload(target,file):
  with p.expect_file_chooser() as fc:p.click(target)
  fc.value.set_files(str(file))
  p.wait_for_timeout(250)
 upload('#triptych',sample)
 p.wait_for_selector('#originalPhoto',state='visible')
 assert p.locator('#photoList canvas').count()==3
 p.click('#photoAlign')
 def grab():
  raw=p.locator('#alteredPhoto').evaluate('e=>e.toDataURL()')
  return np.array(Image.open(io.BytesIO(base64.b64decode(raw.split(',')[1]))).convert('RGB')).astype(int)
 def setval(index,v):p.fill('[data-level="'+str(index)+'"]',str(v))
 def view(i):p.click('[data-photo-view="'+str(i)+'"]')
 def reset():p.click('#photoReset')
 def edge(im,y):
  mask=np.linalg.norm(im[y]-im[:20,:20].mean((0,1)),axis=1)>45
  x=np.where(mask)[0]
  return x[0],x[-1]
 def difference(a,b):
  return np.max(np.abs(a-b),axis=2)
 for i in range(3) if '--uploads' not in sys.argv else []:
  view(i)
  reset()
  base=grab()
  images=[base]
  for j in range(6):
   reset()
   setval(j,100)
   post=grab()
   images.append(post)
   diff=difference(base,post)
   mouth=[slice(230,372),slice(45,130),slice(460,550)][i]
   print(i,j,'changed',int((diff>12).sum()),'eyes',int((diff[342:410]>12).sum()),'mouth',int((diff[535:603,mouth]>12).sum()))
   if j==1:
    print('jaw',[(y,edge(base,y),edge(post,y)) for y in [500,550,575,600,625,650,675,700]])
    assert (diff>12).sum()>100
   setval(j,-100)
   assert not np.array_equal(grab(),post)
   reset()
   assert np.array_equal(grab(),base)
  out=Image.new('RGB',(7*base.shape[1],base.shape[0]))
  for j,a in enumerate(images):out.paste(Image.fromarray(a.astype('uint8')),(j*base.shape[1],0))
  out.save(sys.argv[1]+str(i)+'.png')
  setval(1,70)
  active=grab()
  btn=p.locator('#photoCompare').bounding_box()
  p.mouse.move(btn['x']+10,btn['y']+10)
  p.mouse.down()
  assert np.array_equal(grab(),base)
  p.mouse.up()
  assert np.array_equal(grab(),active)
  with p.expect_download() as dl:p.click('#photoExport')
  assert Image.open(dl.value.path()).size==(base.shape[1]*2,base.shape[0]+80)
 if '--uploads' not in sys.argv:
  view(0)
  active=grab()
  p.click('#photoAlign')
  pos=p.locator('.photoPoint').nth(1).bounding_box()
  p.mouse.move(pos['x']+12,pos['y']+12)
  p.mouse.down()
  p.mouse.move(pos['x']+38,pos['y']-12,steps=4)
  p.mouse.up()
  assert not np.array_equal(grab(),active)
  p.click('#resetMarkers')
  p.click('#photoAlign')
  assert np.array_equal(grab(),active)
 p.click('#forgetPhotos')
 assert p.locator('#photoList canvas').count()==0
 photo=Image.open(sample)
 for i in range(3):
  file=Path(tmp)/f'{i}.png'
  photo.crop((round(i*photo.width/3),0,round((i+1)*photo.width/3),photo.height)).save(file)
  upload('[data-slot="'+str(i)+'"]',file)
  p.wait_for_function('n=>document.querySelectorAll("#photoList canvas").length===n',arg=i+1,timeout=5000)
 assert p.locator('#photoList canvas').count()==3
 view(1)
 if not p.locator('#alignTools').is_visible():p.click('#photoAlign')
 p.click('#flipProfile')
 p.click('#flipProfile')
 p.locator('#photoList select').nth(1).select_option('2')
 p.locator('#photoList select').nth(1).select_option('2')
 view(0)
 p.click('#photoAlign')
 setval(1,100)
 p.screenshot(path='jaw-verified.png')
 p.set_viewport_size({'width':390,'height':844})
 p.wait_for_timeout(300)
 p.screenshot(path=sys.argv[1]+'mobile.png')
 assert not errors,errors
 b.close()
 print('pass')
