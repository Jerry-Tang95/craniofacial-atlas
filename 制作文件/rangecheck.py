from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=b.new_page(viewport={'width':1440,'height':900})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.goto(Path('颌面图谱.html').resolve().as_uri())
 p.click('[data-mode="4"]')
 for i in [0,1,2,3,4,5,6]:
  p.click('[data-scenario="%s"]'%i)
  assert p.input_value('#amount')=='50'
  p.fill('#amount','0')
  before=p.inner_text('#measure')
  p.click('#reference')
  original=p.inner_text('#measure')
  assert original!=before
  p.fill('#amount','100')
  print(i,original.splitlines()[-1],p.inner_text('#measure').splitlines()[-1])
  assert original!=p.inner_text('#measure')
  assert p.inner_text('#amountText')=='100%'
  if i==0:
   p.wait_for_timeout(900)
   p.screenshot(path='beyond.jpg',quality=94)
   p.click('[data-display="1"]')
   assert p.input_value('#amount')=='100'
   p.click('[data-display="0"]')
 p.click('#replay')
 p.wait_for_timeout(3500)
 assert p.input_value('#amount')=='100'
 assert not errors,errors
 b.close()
