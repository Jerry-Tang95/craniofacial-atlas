import {makeViewer} from './photo-head.js'
const $=id=>document.getElementById(id)
const views=['正面','左侧','右侧']
const regions=['颧骨','下颌角','嘴唇']
const controls=['颧骨内收','下颌角内收','上唇后移','下唇后移']
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v))

// Work in image coordinates, so a calibration is independent of the screen size.
function defaults(index,dir){
 if(!index)return [[.76,.53],[.73,.70],[.5,.64]]
 const x=dir>0?1:0
 return [[x-dir*.30,.53],[x-dir*.48,.7],[x-dir*.18,.64]]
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
 const image=await createImageBitmap(file)
 try{
  if(image.width<32||image.height<32)throw Error('照片尺寸太小')
  return makePhoto(image,0).canvas
 }finally{image.close()}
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
export function createPhotoSimulator(){
 const dialog=$('photos')
 const input=$('photoInput')
 const before=$('originalPhoto')
 const after=$('alteredPhoto')
 let photos=[null,null,null],index=0,slot=0,align=false,peek=false,viewer,request=0,modelReady=false,angle=0,plain=false,wire=false
 const levels=[0,0,0,0]
 const notify=text=>$('photoNotice').textContent=text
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
  if(modelReady&&!align)viewer.adjust(levels,peek)
 }
 function resize(){
  if(!dialog.open||!photos[index])return
  const area=$('photoPair')
  if(!align){viewer.resize();return}
  const scale=Math.min((area.clientWidth-12)/before.width,(area.clientHeight-10)/before.height)
  if(scale<=0)return
  for(const canvas of [before]){
   canvas.style.width=before.width*scale+'px'
   canvas.style.height=before.height*scale+'px'
  }
 }
 new ResizeObserver(resize).observe($('photoPair'))
 function markers(){
  const area=$('markers')
  area.replaceChildren()
  if(!align||!photos[index])return
  const item=photos[index]
  item.points.forEach(([x,y],i)=>{
   const dot=document.createElement('button')
   dot.className='photoPoint'
   dot.textContent=regions[i]
   dot.style.left=x*100+'%'
   dot.style.top=y*100+'%'
   dot.onpointerdown=e=>dot.setPointerCapture(e.pointerId)
   dot.onpointermove=e=>{
    if(!dot.hasPointerCapture(e.pointerId))return
    const rect=before.getBoundingClientRect()
    const p=item.points[i]
    p[0]=clamp((e.clientX-rect.left)/rect.width,.04,.96)
    p[1]=clamp((e.clientY-rect.top)/rect.height,.04,.96)
    dot.style.left=p[0]*100+'%'
    dot.style.top=p[1]*100+'%'
    render()
   }
   area.appendChild(dot)
  })
 }
 function display(){
  const item=photos[index]
  const complete=photos.every(Boolean)
  if(!complete)align=true
  $('calibration').hidden=!align
  $('modelPair').hidden=align
  $('photoPair').hidden=!item
  $('photoPrompt').hidden=!!item
  $('alignTools').hidden=!align||!item
  $('photoAlign').textContent=align?'完成校准':'校准位置'
  $('flipProfile').hidden=index===0
  $('photoControls').querySelectorAll('input,button').forEach(el=>el.disabled=!item)
  $('photoAlign').disabled=!complete
  $('photoControls').querySelectorAll('input,#photoReset,#photoCompare,#photoExport,#photoSurface,#photoMesh').forEach(el=>el.disabled=align||!complete)
  $('forgetPhotos').disabled=!photos.some(Boolean)
  $('photoTabs').innerHTML=views.map((name,i)=>'<button data-photo-view="'+i+'" '+(!photos[i]?'disabled':'')+' class="'+(i===index?'on':'')+'">'+name+'</button>').join('')
  if(!align)$('photoTabs').innerHTML=['正面','左侧','右侧','斜侧'].map((name,i)=>'<button data-photo-view="'+i+'" class="'+(i===angle?'on':'')+'">'+name+'</button>').join('')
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
     ;[photos[i],photos[j]]=[photos[j],photos[i]]
     for(const k of [i,j])if(photos[k]){
      photos[k].dir=k===1?-1:1
      photos[k].points=defaults(k,photos[k].dir)
     }
     align=true
     modelReady=false
     index=photos[j]?j:i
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
   if(!align&&!modelReady){
    viewer.load(photos)
    viewer.view(angle)
    viewer.plain(plain)
    viewer.wire(wire)
    modelReady=true
   }
   resize()
   render()
  }else{
   before.width=before.height=1
   viewer?.dispose()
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
   modelReady=false
   align=!photos.every(Boolean)
   if(!align){index=0;angle=0}
   display()
   notify(align?'请继续导入其他角度的照片。':'拖动旋转模型，可点击校准位置修正各角度标记。')
  }catch(e){notify('无法读取照片，请检查文件格式和排列方式。')}
  finally{input.value=''}
 }
 $('photoTabs').onclick=e=>{
  const btn=e.target.closest('button')
  if(!btn)return
  if(!align){
   angle=+btn.dataset.photoView
   viewer.view(angle)
   $('photoTabs').querySelectorAll('button').forEach(b=>b.classList.toggle('on',b===btn))
   return
  }
  index=+btn.dataset.photoView
  peek=false
  display()
  notify('')
 }
 $('photoRanges').oninput=e=>{
  levels[+e.target.dataset.level]=+e.target.value
  refreshControls()
  render()
 }
 $('photoReset').onclick=()=>{
  levels.fill(0)
  refreshControls()
  render()
 }
 $('photoAlign').onclick=()=>{
  align=!align
  modelReady=false
  if(!align)index=0
  display()
  notify('')
 }
 $('flipProfile').onclick=()=>{
  const item=photos[index]
  item.dir*=-1
  item.points.forEach(p=>p[0]=1-p[0])
  markers()
  render()
 }
 $('resetMarkers').onclick=()=>{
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
  photos.fill(null)
  modelReady=false
  viewer.dispose()
  levels.fill(0)
  index=0
  align=false
  input.value=''
  display()
  notify('已清空照片')
 }
 $('photoExport').onclick=()=>{
  const w=after.width,h=after.height
  const out=document.createElement('canvas')
  out.width=w
  out.height=h+80
  const ctx=out.getContext('2d')
  ctx.fillStyle='#142231'
  ctx.fillRect(0,0,out.width,out.height)
  ctx.drawImage(after,0,48)
  ctx.font='20px Microsoft YaHei,sans-serif'
  ctx.fillStyle='#fff'
  ctx.fillText('术前',12,31)
  ctx.fillText('术后示意',w/2+12,31)
  ctx.font='16px Microsoft YaHei,sans-serif'
  ctx.fillText('三视图拟合模型 · 不代表实际手术结果',12,h+71)
  const a=document.createElement('a')
  a.download='三维轮廓对比.png'
  a.href=out.toDataURL('image/png')
  a.click()
 }
 $('photoSurface').onclick=()=>{
  plain=!plain
  $('photoSurface').textContent=plain?'恢复照片贴图':'查看素色模型'
  $('photoSurface').classList.toggle('on',plain)
  viewer.plain(plain)
 }
 $('photoMesh').onclick=()=>{
  wire=!wire
  $('photoMesh').textContent=wire?'隐藏三维网格':'显示三维网格'
  $('photoMesh').classList.toggle('on',wire)
  viewer.wire(wire)
 }
 $('photoExit').onclick=()=>dialog.close()
 return {open(){
  if(!viewer)viewer=makeViewer(after)
  dialog.showModal()
  display()
 }}
}
