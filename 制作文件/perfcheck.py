from pathlib import Path
from playwright.sync_api import sync_playwright
import argparse
args=argparse.ArgumentParser()
args.add_argument('prefix',nargs='?',default='perf')
args.add_argument('--gpu',action='store_true',help='use the default browser graphics device')
args.add_argument('--sustained',action='store_true',help='repeat each drag on a fixed 3 s path, reporting draws and frame timing')
args.add_argument('--uncapped',action='store_true',help='request unthrottled frames in this Chrome test process only; requires --gpu --sustained')
args.add_argument('--html',type=Path,default=Path('颌面图谱.html'))
options=args.parse_args()
flags=[] if options.gpu else ['--enable-unsafe-swiftshader','--use-angle=swiftshader']
if options.uncapped:
 if not options.gpu or not options.sustained:
  args.error('--uncapped requires --gpu --sustained')
 flags.extend(['--disable-frame-rate-limit','--disable-gpu-vsync'])
 print('Uncapped throughput test, not monitor frame rate')
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',args=flags)
 p=b.new_page(viewport={'width':1440,'height':900},device_scale_factor=1,offline=True)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:errors.append(m.text[:300]) if m.type=='error' else None)
 if options.sustained:
  p.add_init_script("""let drawn=0,lastDraw
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElements
    gl.drawElements=function(...args){
      const t=document.timeline.currentTime
      if(t!==lastDraw){drawn++;lastDraw=t}
      return draw.apply(this,args)
    }
    window.drawCount=()=>drawn""")
 p.goto(options.html.resolve().as_uri())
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
  if options.sustained:
   # A real pointer capture followed by the same time-based path on each
   # rendering device. No browser protocol round trip between samples.
   p.mouse.move(664,454)
   p.evaluate("""()=>document.querySelector('#view').addEventListener('pointerdown',
     e=>window.dragId=e.pointerId,{once:true})""")
   p.mouse.down()
   # With unthrottled frames, Chrome can queue seconds of GPU work. Read
   # one pixel before and after to compare submissions with elapsed time
   # that also includes the final readback. Never do this in the app.
   draws=p.evaluate("""async readback=>{
    const canvas=document.querySelector('#view'),gl=canvas.getContext('webgl2')
    const pixel=new Uint8Array(4)
    const read=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    if(readback)read()
    const start=performance.now(), count=drawCount()
    let elapsed=0
    while(elapsed<3000){
     const now=await new Promise(requestAnimationFrame)
     elapsed=Math.max(0,now-start)
     const t=Math.min(1,elapsed/3000)*Math.PI*4
     canvas.dispatchEvent(new PointerEvent('pointermove',{
      clientX:664+170*Math.sin(t),clientY:454+26*Math.sin(t*.5),
      buttons:1,button:-1,isPrimary:true,pointerType:'mouse',pointerId:dragId,bubbles:true
     }))
    }
    const stop=performance.now(),frames=drawCount()-count
    if(readback)read()
    const finish=performance.now()
    if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('GPU readback failed')
    const rate=ms=>Math.round(frames*10000/ms)/10
    return [rate(elapsed),rate(finish-start),Math.round(finish-stop)]
   }""",options.uncapped)
   p.mouse.up()
   assert draws[0]>0
   print('drawn frames/s',draws[0])
   if options.uncapped:
    print('including final readback frames/s, readback ms',*draws[1:])
   return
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
 p.screenshot(path=options.prefix+'still.jpg',quality=96)
 test('rotate',rotate)
 if not options.sustained:test('zoom',zoom)
 p.click('#reset')
 p.wait_for_timeout(1300)
 if not options.sustained:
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
 assert not errors,errors
 b.close()
