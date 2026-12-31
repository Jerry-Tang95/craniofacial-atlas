import {renderCanvas,present} from './surface.js'
import {savePNG} from './capture.js'
import * as T from 'three'
const $=id=>document.getElementById(id)
const views=['正面','左侧','右侧']
const regions=['颧骨','下颌角','嘴唇','下巴']
const controls=['颧骨内收','下颌角内收','上唇后移','下唇后移','下巴前移','下巴延长']
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v))

// Work in image coordinates, so a calibration is independent of the screen size.
function defaults(index,dir){
 if(!index)return [[.79,.51],[.78,.645],[.51,.65],[.51,.765]]
 const x=dir>0?1:0
 return [[x-dir*.36,.50],[x-dir*.56,.675],[x-dir*.15,.645],[x-dir*.18,.745]]
}
function makePhoto(image,index){
 const dir=index===1?-1:1
 const canvas=document.createElement('canvas')
 const scale=Math.min(1,1800/Math.max(image.width,image.height))
 canvas.width=Math.max(1,Math.round(image.width*scale))
 canvas.height=Math.max(1,Math.round(image.height*scale))
 canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height)
 return {canvas,dir,points:defaults(index,dir)}
}
async function decode(file){
 if(file.type&&!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('不支持此图片格式')
 let image,url
 try{
  if(window.createImageBitmap)image=await createImageBitmap(file)
  else{
   image=new Image()
   url=URL.createObjectURL(file)
   image.src=url
   await image.decode()
  }
  if(image.width<32||image.height<32)throw Error('照片尺寸太小')
  return makePhoto(image,0).canvas
 }finally{
  image?.close?.()
  if(url)URL.revokeObjectURL(url)
 }
}
function split(canvas){
 if(canvas.width<canvas.height*1.15)throw Error('请使用横向排列的三视图')
 return views.map((_,i)=>{
  const source=document.createElement('canvas')
  const start=Math.round(i*canvas.width/3),end=Math.round((i+1)*canvas.width/3)
  source.width=end-start
  source.height=canvas.height
  source.getContext('2d').drawImage(canvas,start,0,source.width,source.height,0,0,source.width,source.height)
  return makePhoto(source,i)
 })
}
function createWarp(){
 const canvas=$('alteredPhoto'),buffer=renderCanvas(canvas)
 const renderer=new T.WebGLRenderer({canvas:buffer,alpha:true,preserveDrawingBuffer:true})
 const scene=new T.Scene()
 const camera=new T.OrthographicCamera(-1,1,1,-1,0,2)
 camera.position.z=1
 const uniforms={
  photo:{value:null},direction:{value:0},power:{value:new T.Vector4()},
  points:{value:regions.map(()=>new T.Vector2())},chinPower:{value:new T.Vector2()}
 }
 const material=new T.ShaderMaterial({uniforms,vertexShader:`
 varying vec2 coord;
 void main(){coord=vec2(uv.x,1.-uv.y);gl_Position=vec4(position.xy,0.,1.);}
 `,fragmentShader:`
 varying vec2 coord;
 uniform sampler2D photo;
 uniform float direction;
 uniform vec4 power;
 uniform vec2 points[4];
 uniform vec2 chinPower;
 float influence(vec2 p,vec2 center,vec2 radius){
  vec2 delta=(p-center)/radius;
  return exp(-dot(delta,delta)*1.65);
 }
 void main(){
  vec2 p=coord;
  vec2 src=p;
  bool front=direction==0.;
  vec2 cheek=points[0];
  vec2 jaw=points[1];
  vec2 lip=points[2];
  if(front){
   float side=sign(p.x-lip.x);
   float lateral=abs(p.x-lip.x);
   float cheekWidth=abs(cheek.x-lip.x);
   float jawWidth=abs(jaw.x-lip.x);
   float cheekMask=influence(vec2(lateral,p.y),vec2(cheekWidth,cheek.y),vec2(.14,.068));
   cheekMask*=smoothstep(cheek.y-.09,cheek.y-.04,p.y);
   float jawMask=influence(vec2(lateral,p.y),vec2(jawWidth,jaw.y),vec2(.15,.093));
   jawMask*=smoothstep(.11,.21,lateral);
   jawMask*=smoothstep(jaw.y-.11,jaw.y-.052,p.y);
   jawMask*=1.-smoothstep(jaw.y+.06,jaw.y+.13,p.y);
   src.x+=side*(.033*cheekMask*power.x+.046*jawMask*power.y);
   src.y+=.009*jawMask*power.y;
  }else{
   float cheekMask=influence(p,cheek,vec2(.16,.075))*smoothstep(cheek.y-.058,cheek.y-.018,p.y);
   float jawMask=influence(p,jaw,vec2(.175,.105));
   jawMask*=smoothstep(jaw.y-.12,jaw.y-.065,p.y);
   jawMask*=1.-smoothstep(jaw.y+.045,jaw.y+.135,p.y);
   src.x-=direction*(.016*cheekMask*power.x+.036*jawMask*power.y);
   src.y+=.03*jawMask*power.y;
  }
  float upper=influence(p,lip-vec2(0.,.018),vec2(.095,.046));
  float lower=influence(p,lip+vec2(0.,.022),vec2(.1,.055));
  if(front){
   src.y+=.009*(lower*power.w-upper*power.z);
   src.x+=(p.x-lip.x)*.18*(upper*power.z+lower*power.w);
  }else{
   src.x+=direction*.024*(upper*power.z+lower*power.w);
   src.x+=direction*.010*influence(p,lip+vec2(0.,.11),vec2(.13,.085))*power.w;
  }
  vec2 chin=points[3];
  float chinMask=influence(p,chin,vec2(.15,.085));
  chinMask*=smoothstep(chin.y-.09,chin.y-.047,p.y);
  chinMask*=1.-smoothstep(chin.y+.047,chin.y+.13,p.y);
  if(front){
   src.x-=(p.x-chin.x)*.07*chinMask*chinPower.x;
   src.y-=chinMask*(.031*chinPower.y+.007*chinPower.x);
  }else{
   src.x-=direction*.038*chinMask*chinPower.x;
   src.y-=.031*chinMask*chinPower.y;
  }
  vec2 edge=min(p,1.-p);
  src=mix(p,src,smoothstep(0.,.025,min(edge.x,edge.y)));
  src=clamp(src,0.,1.);
  gl_FragColor=texture2D(photo,vec2(src.x,1.-src.y));
 }`})
 scene.add(new T.Mesh(new T.PlaneGeometry(2,2),material))
 let active=null
 function clear(){
  uniforms.photo.value?.dispose()
  uniforms.photo.value=null
  active=null
  renderer.clear()
  if(buffer!==canvas)canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height)
 }
 return {clear,draw(item,index,levels){
  if(active!==item){
   clear()
   active=item
   const source=item.canvas
   renderer.setSize(source.width,source.height,false)
   const texture=new T.CanvasTexture(source)
   texture.generateMipmaps=false
   texture.minFilter=T.LinearFilter
   uniforms.photo.value=texture
  }
  uniforms.direction.value=index?item.dir:0
  uniforms.power.value.fromArray(levels.map(v=>v/100))
  uniforms.chinPower.value.set(levels[4]/100,levels[5]/100)
  item.points.forEach((pt,i)=>uniforms.points.value[i].fromArray(pt))
  renderer.render(scene,camera)
  present(canvas,buffer)
 }}
}
export function createPhotoSimulator(){
 const dialog=$('photos')
 const input=$('photoInput')
 const before=$('originalPhoto')
 const after=$('alteredPhoto')
 const targets=$('photoTargets'),area=$('markers')
 let photos=[null,null,null],index=0,slot=0,align=false,peek=false,warp,request=0
 let activePoint=0
 function showFiles(on){
  dialog.classList.toggle('showFiles',on)
  $('photoSwitch').textContent=on?'轮廓调整':'导入照片'
 }
 $('photoSwitch').onclick=()=>showFiles(!dialog.classList.contains('showFiles'))
 function selectPoint(i){
  activePoint=i
  Array.from(targets.children).forEach((button,j)=>button.setAttribute('aria-pressed',j===i))
  Array.from(area.children).forEach((dot,j)=>dot.classList.toggle('selected',j===i))
 }
 regions.forEach((name,i)=>{
  const button=document.createElement('button')
  button.textContent=name
  button.onclick=()=>selectPoint(i)
  targets.append(button)
 })
 const levels=controls.map(()=>0)
 const notify=text=>$('photoNotice').textContent=text
 const past=[],future=[]
 let sliding=null
 // Share the original canvases. Only numeric settings, order and points
 // are copied, and both stacks are discarded whenever images change.
 function snapshot(){
  return {levels:[...levels],index,photos:photos.map(item=>item&&{
   ...item,points:item.points.map(point=>[...point])
  })}
 }
 function buttons(){
  $('photoUndo').disabled=!past.length
  $('photoRedo').disabled=!future.length
  $('photoAll').disabled=!photos.every(Boolean)
 }
 function resetHistory(){
  past.length=future.length=0
  sliding=null
 }
 function record(){
  past.push(snapshot())
  if(past.length>40)past.shift()
  future.length=0
  buttons()
 }
 function restore(from,to){
  if(!from.length)return
  sliding=null
  to.push(snapshot())
  const saved=from.pop()
  photos=saved.photos
  index=saved.index
  levels.splice(0,levels.length,...saved.levels)
  peek=false
  display()
  notify(from===past?'已撤销':'已重做')
 }
 $('photoUndo').onclick=()=>restore(past,future)
 $('photoRedo').onclick=()=>restore(future,past)
 // The last Undo or Redo click disables that button and can move focus
 // to the document body. Keep shortcuts scoped to the open photo dialog.
 document.addEventListener('keydown',e=>{
  if(!dialog.open||e.defaultPrevented||e.isComposing||!(e.ctrlKey||e.metaKey)||e.altKey)return
  const key=e.key.toLowerCase()
  if(key!=='z'&&key!=='y')return
  e.preventDefault()
  if(key==='y'||e.shiftKey)restore(future,past)
  else restore(past,future)
 })
 $('photoRanges').innerHTML=controls.map((name,i)=>'<label><span>'+name+'</span><output>0</output><input type="range" aria-label="'+name+'" data-level="'+i+'" min="-100" max="100" value="0"></label>').join('')
 function refreshControls(){
  $('photoRanges').querySelectorAll('input').forEach((el,i)=>{
   el.value=levels[i]
   el.previousElementSibling.textContent=levels[i]>0?'+'+levels[i]:levels[i]
   el.style.setProperty('--p',(levels[i]+100)/2+'%')
  })
 }
 function render(){
  const item=photos[index]
  if(!item)return
  warp.draw(item,index,peek?controls.map(()=>0):levels)
 }
 function resize(){
  if(!dialog.open||!photos[index])return
  const pair=$('photoPair'),card=pair.firstElementChild
  const title=card.firstElementChild.offsetHeight+parseFloat(getComputedStyle(card).rowGap)
  const scale=Math.min((pair.clientWidth-12)/2/before.width,(pair.clientHeight-title)/before.height)
  if(scale<=0)return
  for(const canvas of [before,after]){
   canvas.style.width=before.width*scale+'px'
   canvas.style.height=before.height*scale+'px'
  }
 }
 new ResizeObserver(resize).observe($('photoPair'))
 renderCanvas(after).addEventListener('webglcontextlost',e=>{
  e.preventDefault()
  notify('图形显示中断，正在等待浏览器恢复。')
 })
 renderCanvas(after).addEventListener('webglcontextrestored',()=>{
  // Three.js reinitializes the context in its own event handler.
  requestAnimationFrame(()=>{if(dialog.open)render();notify('图形显示已恢复。')})
 })
 function markers(){
  area.replaceChildren()
  area.onpointerdown=null
  area.onpointermove=null
  targets.hidden=!align||!photos[index]
  if(!align||!photos[index])return
  const item=photos[index]
  function place(i,x,y){
   const p=item.points[i],dot=area.children[i]
   p[0]=clamp(x,.04,.96)
   p[1]=clamp(y,.04,.96)
   dot.style.left=p[0]*100+'%'
   dot.style.top=p[1]*100+'%'
   render()
  }
  item.points.forEach(([x,y],i)=>{
   const dot=document.createElement('button')
   dot.className='photoPoint'
   dot.textContent=regions[i]
   dot.style.left=x*100+'%'
   dot.style.top=y*100+'%'
   dot.onkeydown=e=>{
    const offset={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
    if(!offset)return
    e.preventDefault()
    if(!e.repeat)record()
    const p=item.points[i],step=e.shiftKey?.02:.005
    place(i,p[0]+offset[0]*step,p[1]+offset[1]*step)
   }
   area.appendChild(dot)
  })
  selectPoint(activePoint)
  // On a small preview the whole image is a target for the selected point.
  // Larger previews keep all four markers individually draggable.
  let dragging,moved
  function move(e){
   if(!moved){record();moved=true}
   const rect=before.getBoundingClientRect()
   place(dragging,(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height)
  }
  area.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0)return
   const compact=targets.offsetWidth>0
   dragging=compact?activePoint:Array.from(area.children).indexOf(e.target)
   if(dragging<0)return
   moved=false
   area.setPointerCapture(e.pointerId)
   if(compact)move(e)
  }
  area.onpointermove=e=>{
   if(e.isPrimary&&dragging>=0&&area.hasPointerCapture(e.pointerId))move(e)
  }
 }
 function display(){
  const item=photos[index]
  $('photoSwitch').hidden=!item
  showFiles(!item)
  $('photoPair').hidden=!item
  $('photoPrompt').hidden=!!item
  $('alignTools').hidden=!align||!item
  $('photoAlign').textContent=align?'完成校准':'校准位置'
  $('flipProfile').hidden=index===0
  $('photoControls').querySelectorAll('input,button').forEach(el=>el.disabled=!item)
  $('forgetPhotos').disabled=!photos.some(Boolean)
  buttons()
  $('photoTabs').innerHTML=views.map((name,i)=>'<button data-photo-view="'+i+'" '+(!photos[i]?'disabled':'')+' class="'+(i===index?'on':'')+'">'+name+'</button>').join('')
  $('photoList').replaceChildren()
  photos.forEach((photo,i)=>{
   const row=document.createElement('div')
   const btn=document.createElement('button')
   btn.dataset.slot=i
   btn.textContent=views[i]+(photo?' · 替换':' · 上传')
   if(photo){
    const thumb=document.createElement('canvas')
    thumb.width=72
    thumb.height=82
    thumb.getContext('2d').drawImage(photo.canvas,0,0,72,82)
    btn.prepend(thumb)
    const swap=document.createElement('select')
    swap.setAttribute('aria-label',views[i]+'照片归属')
    swap.innerHTML=views.map((name,j)=>'<option value="'+j+'" '+(i===j?'selected':'')+'>'+name+'</option>').join('')
    swap.onchange=()=>{
     const j=+swap.value
     record()
     ;[photos[i],photos[j]]=[photos[j],photos[i]]
     for(const k of [i,j])if(photos[k]){
      photos[k].dir=k===1?-1:1
      photos[k].points=defaults(k,photos[k].dir)
     }
     index=j
     display()
    }
    row.append(btn,swap)
   }else row.append(btn)
   $('photoList').append(row)
  })
  refreshControls()
  if(item){
   before.width=item.canvas.width
   before.height=item.canvas.height
   before.getContext('2d').drawImage(item.canvas,0,0)
   resize()
   render()
  }else{
   before.width=before.height=1
   warp?.clear()
  }
  markers()
 }
 function choose(i){
  slot=i
  input.value=''
  input.click()
 }
 $('photoList').onclick=e=>{
  const btn=e.target.closest('button')
  if(btn)choose(+btn.dataset.slot)
 }
 $('triptych').onclick=()=>choose(-1)
 input.onchange=async()=>{
  const file=input.files[0]
  if(!file)return
  const current=++request
  const dest=slot
  notify('正在读取照片…')
  try{
   const source=await decode(file)
   if(current!==request)return
   if(dest===-1){
    photos=split(source)
    index=0
    levels.fill(0)
   }else{
    photos[dest]=makePhoto(source,dest)
    index=dest
   }
   resetHistory()
   activePoint=0
   align=true
   display()
   $('photoControls').scrollTop=0
   notify(targets.offsetWidth?'选择部位后，点按术前照片或拖动标记。':'请将标记拖到对应位置。侧面朝向相反时，可切换朝向。')
  }catch(e){if(current===request)notify('无法读取照片，请检查文件格式和排列方式。')}
  finally{if(current===request)input.value=''}
 }
 $('photoTabs').onclick=e=>{
  const btn=e.target.closest('button')
  if(!btn)return
  index=+btn.dataset.photoView
  peek=false
  display()
  notify('')
 }
 $('photoRanges').onchange=()=>sliding=null
 $('photoRanges').oninput=e=>{
  if(sliding!==e.target){record();sliding=e.target}
  levels[+e.target.dataset.level]=+e.target.value
  refreshControls()
  render()
 }
 $('photoReset').onclick=()=>{
  if(levels.some(Boolean))record()
  levels.fill(0)
  refreshControls()
  render()
 }
 $('photoAlign').onclick=()=>{
  align=!align
  display()
  notify('')
 }
 $('flipProfile').onclick=()=>{
  record()
  const item=photos[index]
  item.dir*=-1
  item.points.forEach(p=>p[0]=1-p[0])
  markers()
  render()
 }
 $('resetMarkers').onclick=()=>{
  record()
  const item=photos[index]
  item.points=defaults(index,item.dir)
  markers()
  render()
 }
 const compare=$('photoCompare')
 compare.onpointerdown=e=>{
  compare.setPointerCapture(e.pointerId)
  peek=true
  render()
 }
 compare.onlostpointercapture=()=>{peek=false;render()}
 compare.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){peek=true;render()}}
 compare.onkeyup=compare.onblur=()=>{peek=false;render()}
 $('forgetPhotos').onclick=()=>{
  request++
  resetHistory()
  photos.fill(null)
  levels.fill(0)
  index=0
  align=false
  input.value=''
  display()
  notify('已清空照片')
 }
 $('photoExport').onclick=()=>{
  const w=before.width,h=before.height
  const out=document.createElement('canvas')
  out.width=w*2
  out.height=h+80
  const ctx=out.getContext('2d')
  ctx.fillStyle='#142231'
  ctx.fillRect(0,0,out.width,out.height)
  ctx.drawImage(before,0,48)
  ctx.drawImage(after,w,48)
  ctx.font='20px Microsoft YaHei,sans-serif'
  ctx.fillStyle='#fff'
  ctx.fillText(views[index]+' · 术前',12,31)
  ctx.fillText('术后示意',w+12,31)
  ctx.font='16px Microsoft YaHei,sans-serif'
  ctx.fillText('照片轮廓形变示意 · 不代表实际手术结果',12,h+71)
  savePNG(out,'轮廓对比-'+views[index],notify)
 }
 $('photoAll').onclick=()=>{
  if(!photos.every(Boolean))return
  const out=document.createElement('canvas')
  const w=Math.max(400,Math.min(1280,Math.max(...photos.map(p=>p.canvas.width))))
  const h=Math.min(1280,Math.max(...photos.map(p=>p.canvas.height)))
  out.width=w*2+48
  out.height=3*(h+46)+54
  const ctx=out.getContext('2d')
  ctx.fillStyle='#142231'
  ctx.fillRect(0,0,out.width,out.height)
  ctx.font='bold 20px "Microsoft YaHei",sans-serif'
  try{
   photos.forEach((item,i)=>{
    const y=i*(h+46)
    const scale=Math.min(w/item.canvas.width,h/item.canvas.height)
    const width=item.canvas.width*scale,height=item.canvas.height*scale
    warp.draw(item,i,levels)
    for(const [side,source] of [item.canvas,after].entries()){
     const x=16+side*(w+16)
     ctx.fillStyle=side?'#62e6ce':'#eff5f9'
     ctx.fillText(views[i]+(side?' · 术后示意':' · 术前'),x,y+31)
     ctx.drawImage(source,x+(w-width)/2,y+46+(h-height)/2,width,height)
    }
   })
   ctx.font='16px "Microsoft YaHei",sans-serif'
   ctx.fillText('颌面图谱 · 照片轮廓形变示意 · 不代表实际手术结果',16,out.height-19)
   savePNG(out,'轮廓对比-三视图',notify)
  }finally{render()}
 }
 dialog.onclose=()=>{peek=false;sliding=null}
 $('photoExit').onclick=()=>dialog.close()
 return {open(){
  if(!warp)warp=createWarp()
  dialog.showModal()
  display()
 }}
}
