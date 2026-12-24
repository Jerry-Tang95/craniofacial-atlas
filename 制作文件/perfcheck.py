from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,json
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=b.new_page(viewport={'width':1440,'height':900},device_scale_factor=1)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:errors.append(m.text[:300]) if m.type=='error' else None)
 p.goto(Path('颌面图谱.html').resolve().as_uri())
 p.wait_for_selector('#view')
 p.wait_for_timeout(1800)
 print('GPU',p.evaluate("""()=>{const gl=document.querySelector('canvas').getContext('webgl2');return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}"""))
 p.evaluate("""() => {
  const raf=window.requestAnimationFrame
  let last=0
  window.metrics=[]
  const sample=t=>{if(last)metrics.push(t-last);last=t;raf(sample)}
  raf(sample)
  window.startSample=()=>{metrics=[];last=0}
  window.endSample=()=>{const frames=metrics.slice(1).sort((a,b)=>a-b);const total=frames.reduce((a,b)=>a+b,0);return [frames.length,Math.round(1000*frames.length/total*10)/10,Math.round(frames[Math.floor(frames.length*.95)]),Math.round(total)]}
 }""")
 def test(name,action):
  p.evaluate('startSample()')
  action()
  result=p.evaluate('endSample()')
  print(name,result)
  p.wait_for_timeout(950)
 def rotate():
  p.mouse.move(664,454)
  p.mouse.down()
  p.mouse.move(865,460,steps=26)
  p.mouse.move(615,448,steps=26)
  p.mouse.up()
 def zoom():
  for i in range(12):p.mouse.wheel(0,-60 if i<6 else 60)
 def expand():
  p.evaluate("""async()=>{const el=document.getElementById('spread');for(let i=1;i<=50;i++){el.value=i<=25?i*4:200-i*4;el.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(requestAnimationFrame)}}""")
 def spin():
  p.click('#rotate')
  p.wait_for_timeout(2400)
  p.click('#rotate')
 p.screenshot(path=sys.argv[1]+'still.jpg',quality=96)
 test('rotate',rotate)
 test('zoom',zoom)
 p.click('#reset')
 p.wait_for_timeout(1300)
 test('spin',spin)
 test('spread',expand)
 p.click('#reset')
 p.wait_for_timeout(1000)
 p.click('#nerve')
 p.wait_for_timeout(700)
 test('xray',rotate)
 p.click('[data-mode="1"]')
 p.click('[data-step="3"]')
 p.wait_for_timeout(1100)
 test('surgery',rotate)
 p.click('[data-mode="0"]')
 p.wait_for_timeout(1200)
 print('errors',errors)
 b.close()
