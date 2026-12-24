from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=b.new_page(viewport={'width':1440,'height':900})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:errors.append(m.text[:600]) if m.type=='error' else None)
 p.goto(Path('颌面图谱.html').resolve().as_uri())
 p.click('[data-mode="4"]')
 p.click('#openPhotos')
 with p.expect_file_chooser() as fc:p.click('#triptych')
 fc.value.set_files(str(Path('../女性三视图.png').resolve()))
 p.wait_for_timeout(1350)
 print('initial',errors)
 def shot(name):
  p.wait_for_timeout(350)
  p.screenshot(path=name+'.jpg',quality=94)
 def pixels():
  return p.locator('#alteredPhoto').evaluate('e=>e.toDataURL()')
 shot('model0')
 start=pixels()
 for i in range(4):p.fill('[data-level="'+str(i)+'"]','80')
 assert pixels()!=start
 for i in [0,1,2,3]:
  p.click('[data-photo-view="'+str(i)+'"]')
  shot('model'+str(i+1))
 p.click('#photoSurface')
 shot('modelplain')
 p.click('#photoMesh')
 shot('modelwire')
 p.click('#photoMesh')
 p.click('#photoSurface')
 p.click('[data-photo-view="0"]')
 p.click('#photoReset')
 assert pixels()==start
 p.mouse.move(510,420)
 p.mouse.down()
 p.mouse.move(615,439,steps=7)
 p.mouse.up()
 assert pixels()!=start
 shot('modeldrag')
 p.click('#photoAlign')
 p.click('[data-photo-view="1"]')
 shot('modelalign')
 p.click('#photoAlign')
 p.click('[data-photo-view="0"]')
 with p.expect_download() as d:p.click('#photoExport')
 assert d.value.path().stat().st_size>5000
 p.set_viewport_size({'width':390,'height':844})
 shot('modelmobile')
 p.click('#forgetPhotos')
 assert p.locator('#photoList canvas').count()==0
 assert not errors,errors
 b.close()
 print('passed')
