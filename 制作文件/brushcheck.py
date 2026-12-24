from playwright.sync_api import sync_playwright
from pathlib import Path
from PIL import Image
import numpy as np
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=b.new_page(viewport={'width':1440,'height':900})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.goto(Path('颌面图谱.html').resolve().as_uri())
 p.click('[data-mode="4"]')
 p.click('[data-scenario="0"]')
 p.wait_for_timeout(1000)
 def shot(name):
  p.wait_for_timeout(350)
  p.screenshot(path=name+'.png')
  return np.asarray(Image.open(name+'.png').convert('RGB')).astype(float)
 def stroke(x,y):
  p.mouse.move(x,y)
  p.mouse.down()
  p.mouse.move(x-2,y+30,steps=9)
  p.mouse.up()
 def depth():
  return float(p.inner_text('#brushDepth').split()[0])
 a=shot("brushbefore")
 p.click('#brush')
 stroke(986,500)
 assert depth()>3
 active=shot('brushactive')
 p.click('#brush')
 after=shot('brushafter')
 diff=np.max(np.abs(a-after),2)>18
 print('depth',depth(),'pixel change',diff[300:680,770:1070].sum())
 assert diff[300:680,770:1070].sum()>200
 assert diff[300:680,305:660].sum()<100
 p.click('#undo')
 assert depth()==0
 undone=shot('brushundo')
 assert np.max(np.abs(a-undone)[300:680,770:1070])<5
 p.click('#brush')
 p.fill('#strength','8')
 p.fill('#radius','40')
 stroke(986,500)
 assert depth()>6
 p.click('#clearBrush')
 assert depth()==0
 p.click('#undo')
 assert depth()>6
 p.click('#brush')
 p.fill('#amount','100')
 p.click('#brush')
 stroke(968,527)
 assert depth()>6
 p.click('#brush')
 p.click('[data-display="1"]')
 p.click('[data-display="0"]')
 assert depth()>6
 p.click('[data-scenario="1"]')
 assert depth()==0
 p.wait_for_timeout(800)
 p.click('#brush')
 stroke(961,573)
 shot('brushjaw')
 print('jaw',depth())
 assert depth()>0
 p.click('#brush')
 p.click('[data-scenario="2"]')
 p.wait_for_timeout(800)
 p.click('#brush')
 stroke(795,565)
 shot('brushmouth')
 print('mouth',depth())
 assert depth()>0
 assert not errors,errors
 b.close()
