from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image
from tempfile import TemporaryDirectory
import io
with TemporaryDirectory() as tmp,sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=b.new_page(viewport={'width':1440,'height':900})
 errs=[]
 p.on('pageerror',lambda e:errs.append(str(e)))
 p.on('console',lambda m:errs.append(m.text[:550]) if m.type=='error' else None)
 p.goto(Path('颌面图谱.html').resolve().as_uri())
 p.click('[data-mode="4"]')
 p.click('#openPhotos')
 p.screenshot(path='photoStart.png')
 face=Image.open('brushbefore.png').crop((724,213,1052,713))
 side=Image.open('s2.jpg').crop((685,213,1013,713))
 montage=Image.new('RGB',(984,500))
 for i,m in enumerate([face,side,side.transpose(Image.Transpose.FLIP_LEFT_RIGHT)]):
  montage.paste(m,(i*328,0))
  m.save(Path(tmp)/f'{i}.png')
 montage.save(Path(tmp)/'all.png')
 def upload(selector,name):
  with p.expect_file_chooser() as fc:p.click(selector)
  fc.value.set_files(str(Path(tmp)/name))
  p.wait_for_selector('#photoList canvas',state='visible',timeout=5000)
  p.wait_for_timeout(350)
 def pixels():
  return p.locator('#alteredPhoto').evaluate("el=>el.toDataURL()")
 upload('#triptych','all.png')
 print('first',errs)
 assert p.locator('#photoList canvas').count()==3
 p.screenshot(path='photoAlign.png')
 orig=pixels()
 p.fill('[data-level="0"]','85')
 p.fill('[data-level="1"]','90')
 assert orig!=pixels()
 p.screenshot(path='photoFront.png')
 p.click('[data-photo-view="1"]')
 sideOriginal=pixels()
 p.fill('[data-level="2"]','90')
 p.fill('[data-level="3"]','80')
 assert sideOriginal!=pixels()
 p.screenshot(path='photoSide.png')
 assert p.input_value('[data-level="0"]')=='85'
 p.click('#photoAlign')
 p.click('[data-photo-view="1"]')
 p.click('#flipProfile')
 p.click('#flipProfile')
 point=p.locator('.photoPoint').first.bounding_box()
 p.mouse.move(point['x']+10,point['y']+10)
 p.mouse.down()
 p.mouse.move(point['x']+40,point['y']+28,steps=4)
 p.mouse.up()
 p.click('#resetMarkers')
 p.click('#photoAlign')
 p.click('[data-photo-view="2"]')
 p.screenshot(path='photoRight.png')
 with p.expect_download() as d:p.click('#photoExport')
 assert Image.open(d.value.path()).width>600
 p.click('[data-photo-view="0"]')
 p.click('#photoReset')
 assert orig==pixels()
 p.click('#forgetPhotos')
 assert p.locator('#photoList canvas').count()==0
 for i in range(3):upload('[data-slot="'+str(i)+'"]',f'{i}.png')
 p.click('[data-photo-view="0"]')
 p.set_viewport_size({'width':390,'height':844})
 p.wait_for_timeout(350)
 p.screenshot(path='photoMobile.png')
 p.click('#photoExit')
 p.click('[data-mode="0"]')
 assert not errs,errs
 b.close()
 print('passed')
