import {renderCanvas,present} from './surface.js'

import {nextFrame} from './frames.js'
import {updateBounds,updateNormals} from './mesh-math.js'
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {addDisplacement} from './ct-morph.js'
import {cutDisplay} from './ct-cut.js'

function geometry(data){
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.BufferAttribute(data.vertices,3))
 geo.setIndex(new T.BufferAttribute(data.faces,1))
 updateNormals(geo)
 updateBounds(geo)
 return geo
}
function layer(data,material,cutFrame){
 const original=geometry(data)
 // The index buffer never changes. Draw ranges belong to the geometry,
 // so the two sides can share indices while keeping positions independent.
 const adjusted=new T.BufferGeometry()
 adjusted.setIndex(original.index)
 for(const name of ['position','normal'])adjusted.setAttribute(name,original.attributes[name].clone())
 adjusted.boundingBox=original.boundingBox.clone()
 adjusted.boundingSphere=original.boundingSphere.clone()
 const before=new T.Mesh(original,material)
 const after=new T.Mesh(adjusted,material)
 const cut=cutFrame?cutDisplay(after,cutFrame,material,original.attributes.position.array):null
 let plans,chinProgress=0
 const base=original.attributes.position.array
 const position=adjusted.attributes.position
 const edits=new Map()
 const field=new Float32Array(base.length)
 const fixed=new Float32Array(base.length)
 let active=null,stroke=null,needsBlend=true
 function blend(amount,mask,fixedScale){
  const dest=position.array
  for(let i=0;i<position.count;i++){
   const t=mask?amount*(1-mask[i]):amount
   const j=i*3
   dest[j]=base[j]+fixed[j]*fixedScale+field[j]*t
   dest[j+1]=base[j+1]+fixed[j+1]*fixedScale+field[j+1]*t
   dest[j+2]=base[j+2]+fixed[j+2]*fixedScale+field[j+2]*t
  }
  position.needsUpdate=true
  updateNormals(adjusted)
  updateBounds(adjusted)
 }
 return {before,after,available:cut?.available,
  prepare(frame,currentPlans,skin,mode){
   plans=currentPlans
   active=mode
   stroke=null
   needsBlend=true
   fixed.fill(0)
   // Keep all other edits fixed while the current slider, brush or playback runs.
   for(const plan of Object.values(plans)){
    const key=plan.settings.mode
    if(key===mode||!plan.included||!plan.progress)continue
    addDisplacement(fixed,base,frame,plan.settings,skin,plan.progress/100,edits.get(key)?.mask)
   }
   field.fill(0)
   if(mode)addDisplacement(field,base,frame,plans[mode].settings,skin,1)
  },
  refresh(frame,settings,skin){
   field.fill(0)
   addDisplacement(field,base,frame,settings,skin,1)
  },
  update(amount,stage){
   const fixedScale=active?1:amount
   // Rigid chin movement changes the cut object, not the base surface.
   if(needsBlend||active!=='chin'||!cut)blend(amount,edits.get(active)?.mask,fixedScale)
   needsBlend=false
   if(!cut)return
   const scale=key=>active===key?amount:plans[key].included?plans[key].progress/100*fixedScale:0
   const {angle,cheek,chin}=plans
   chinProgress=scale('chin')
   const shift=cheek.settings.method==='malar'?-cheek.settings.inset*scale('cheek'):0
   cut.update(angle.settings.arc*scale('angle'),edits.get('angle')?.mask,stage,active,
    chin.settings,chinProgress,edits.get('chin')?.mask,angle.settings.method==='curve',shift,edits.get('cheek')?.mask)
  },
  animate(stage){
   const chin=plans.chin.settings
   cut?.animate(stage,active,chin.forward*chinProgress,chin.length*chinProgress)
  },
  begin(){stroke=null},
  paint(point,radius){
   if(!active)return false
   if(active==='chin'&&cut&&!cut.touchesChin(point,radius,position.array))return null
   if(!edits.has(active))edits.set(active,{mask:new Float32Array(position.count),history:[]})
   const {mask,history}=edits.get(active)
   let changed=false
   const pos=position.array
   const malar=cut&&active==='cheek'&&plans.cheek.settings.method==='malar'
   for(let i=0;i<mask.length;i++){
    const j=i*3
    const b=pos[j+1]-point.y,c=pos[j+2]-point.z
    if(b*b+c*c>=radius*radius)continue
    const a=pos[j]-point.x+(malar?cut.brushOffset(i):0)
    const dist=a*a+b*b+c*c
    if(dist>=radius*radius)continue
    const f=1-Math.sqrt(dist)/radius
    const value=f*f*(3-2*f)
    if(value<=mask[i])continue
    if(!stroke){
     // A brush covers a small part of a large scan. Store only the
     // original weight of touched vertices, once per stroke.
     stroke=new Map()
     history.push(stroke)
     if(history.length>12)history.shift()
    }
    if(stroke instanceof Map){
     if(!stroke.has(i))stroke.set(i,mask[i])
     // Very long strokes are cheaper as one dense copy than a large Map.
     if(stroke.size>mask.length/16){
      const prior=mask.slice()
      for(const [index,weight] of stroke)prior[index]=weight
      stroke=history[history.length-1]=prior
     }
    }
    mask[i]=value
    changed=true
   }
   if(changed)cut?.invalidate(active)
   return changed
  },
  history(){return edits.get(active)?.history.length||0},
  edited(){return edits.has(active)},
  undo(){
   const edit=edits.get(active)
   if(edit?.history.length){
    const prior=edit.history.pop()
    if(prior instanceof Map){
     for(const [index,value] of prior)edit.mask[index]=value
    }else edit.mask.set(prior)
    // The undo queue is bounded, the actual mask is not. Release a fully
    // cleared mask and keep Clear available for strokes past the undo limit.
    if(!edit.history.length&&!edit.mask.some(Boolean))edits.delete(active)
    stroke=null
   }
   cut?.invalidate(active)
  },
  clearBrush(key){stroke=null;edits.delete(key);cut?.invalidate(key)},
  dispose(){
   cut?.dispose()
   original.dispose()
   adjusted.dispose()
   material.dispose()
  }
 }
}
export function createScene({boneMaterial},onEdit,onContext){
 const canvas=document.getElementById('ctCanvas')
 const cursor=document.getElementById('ctCursor')
 const hint=document.getElementById('ctHint')
 const buffer=renderCanvas(canvas)
 const renderer=new T.WebGLRenderer({canvas:buffer,alpha:true,antialias:true,preserveDrawingBuffer:true})
 renderer.setPixelRatio(Math.min(1.6,devicePixelRatio))
 renderer.autoClear=false
 renderer.setClearColor(0,0)
 const scene=new T.Scene()
 const root=new T.Group()
 root.rotation.x=-Math.PI/2
 root.updateMatrixWorld(true)
 scene.add(root,new T.HemisphereLight(0xfff9ee,0xb9c6db,.94))
 for(const [color,power,x,y,z] of [[0xfff0df,2.4,-75,130,105],[0xfff9ee,1.1,110,65,50],[0xc4e4ff,2.6,-100,55,-100]]){
  const light=new T.DirectionalLight(color,power)
  light.position.set(x,y,z)
  scene.add(light)
 }
 const camera=new T.OrthographicCamera(-1,1,1,-1,.1,4000)
 const orbit=new OrbitControls(camera,canvas)
 orbit.minZoom=.55
 orbit.maxZoom=6
 orbit.zoomSpeed=.8
 const ray=new T.Raycaster()
 const layers={}
 let skinData,current,frame,amount=0,brush=false,radius=18,down=false,vertical=false
 let width=0,height=0,top=0,bottom=0,span=1,center=new T.Vector3(),disposed=false
 // Keep the original viewport intact during edits. A resize, camera change,
 // layer change or context restore always redraws both sides.
 let both=true,pending=null,refreshSettings=null
 const schedule=nextFrame(()=>{
  if(!current||disposed||!width||height<=0)return
  if(refreshSettings){
   current.refresh(frame,refreshSettings,current===layers.skin)
   refreshSettings=null
  }
  if(pending){
   current.update(amount,pending.stage)
   pending=null
  }
  const w=vertical?width:width/2,h=vertical?height/2:height
  if(both){
   renderer.setScissorTest(false)
   renderer.clear()
  }
  renderer.setScissorTest(true)
  for(let i=both?0:1;i<2;i++){
   const x=vertical?0:i*w,y=bottom+(vertical?(1-i)*h:0)
   renderer.setViewport(x,y,w,h)
   renderer.setScissor(x,y,w,h)
   if(!both)renderer.clear()
   current.before.visible=!i
   current.after.visible=!!i
   renderer.render(scene,camera)
  }
  present(canvas,buffer)
  both=false
 })
 function draw(){both=true;schedule()}
 orbit.addEventListener('change',draw)
 function lost(e){
  e.preventDefault()
  down=false
  cursor.hidden=true
  onContext(false)
 }
 function restored(){
  // Reestablish the transparent clear color before the first scissor pass.
  renderer.setClearColor(0,0)
  draw()
  onContext(true)
 }
 buffer.addEventListener('webglcontextlost',lost)
 buffer.addEventListener('webglcontextrestored',restored)
 function resize(){
  width=canvas.clientWidth
  // The same rectangle drives the two viewports and brush raycasting.
  const layout=getComputedStyle(document.getElementById('ctCompare'))
  vertical=layout.flexDirection==='column'
  top=parseFloat(layout.getPropertyValue('--view-top'))||0
  bottom=parseFloat(layout.bottom)||0
  height=canvas.clientHeight-top-bottom
  cursor.hidden=true
  if(!width||height<=0)return
  const w=vertical?width:width/2,h=vertical?height/2:height
  const scale=span*.61/Math.min(w,h)
  camera.left=-scale*w;camera.right=scale*w
  camera.top=scale*h;camera.bottom=-scale*h
  camera.updateProjectionMatrix()
  renderer.setSize(width,canvas.clientHeight,false)
  draw()
 }
 const observer=new ResizeObserver(resize)
 observer.observe(canvas)
 function view(name,focus=false){
  const dir={front:[0,.01,1],left:[1,.01,0],right:[-1,.01,0],oblique:[.58,.02,1]}[name]
  orbit.target.copy(center)
  if(focus==='cheek'){
   orbit.target.set(frame.x,frame.z+frame.cheekHeight,-frame.cheekDepth)
   if(name==='oblique')dir.splice(0,3,1,.02,.7)
  }else if(focus){
   const chin=name==='oblique'
   orbit.target.set(frame.x,frame.z+frame.width*(chin?.16:.29),-(frame.front+frame.depth*(chin?.22:.54)))
  }
  camera.position.copy(orbit.target).addScaledVector(new T.Vector3(...dir).normalize(),800)
  camera.zoom=focus==='cheek'?span/Math.max(110,frame.face.width):focus?span/(frame.width*1.25):1
  camera.updateProjectionMatrix()
  orbit.update()
  draw()
 }
 function zoom(factor){
  camera.zoom=T.MathUtils.clamp(camera.zoom*factor,orbit.minZoom,orbit.maxZoom)
  camera.updateProjectionMatrix()
  orbit.update()
  cursor.hidden=true
  draw()
 }
 function rotate(key){
  const angle=Math.PI/12
  if(key==='ArrowLeft'||key==='ArrowRight')orbit.rotateLeft(key==='ArrowLeft'?angle:-angle)
  else orbit.rotateUp(key==='ArrowUp'?angle:-angle)
  cursor.hidden=true
  draw()
 }
 function clear(){
  for(const [key,item] of Object.entries(layers)){
   root.remove(item.before,item.after)
   item.dispose()
   delete layers[key]
  }
  skinData=current=pending=refreshSettings=null
  schedule.cancel()
 }
 function load(data){
  clear()
  frame=data.frame
  layers.bone=layer(data.bone,boneMaterial(0xe3cfb6),frame)
  skinData=data.skin
  const bounds=layers.bone.before.geometry.boundingBox.clone()
  if(skinData)bounds.union(new T.Box3().setFromArray(skinData.vertices))
  bounds.applyMatrix4(root.matrixWorld)
  center=bounds.getCenter(new T.Vector3())
  span=Math.max(...bounds.getSize(new T.Vector3()).toArray())
  if(frame){
   const size=bounds.getSize(new T.Vector3())
   const focusY=frame.z+frame.width*.73
   center.x=frame.x
   center.y=focusY
   span=Math.max(frame.width*1.98,size.x,size.z,2*(bounds.max.y-focusY))
  }
  resize()
  view('oblique')
  return layers.bone.available
 }
 function select(key){
  // Only prepare the optional external surface when explicitly requested.
  if(key==='skin'&&skinData){
   layers.skin=layer(skinData,new T.MeshStandardMaterial({color:0xefb79a,roughness:.75,side:T.DoubleSide}))
   skinData=null
  }
  if(!layers[key])return
  if(current)root.remove(current.before,current.after)
  pending=refreshSettings=null
  current=layers[key]
  root.add(current.before,current.after)
  draw()
 }
 function prepare(plans,mode){
  refreshSettings=null
  current.prepare(frame,plans,current===layers.skin,mode)
 }
 function refresh(settings){
  refreshSettings=settings
 }
 function update(progress,stage=-1){
  amount=progress/100
  pending={stage}
  schedule()
 }
 function animate(stage){
  if(pending)schedule.flush()
  current.animate(stage)
  schedule()
  schedule.flush()
 }
 function paint(event){
  if(!brush||!current||!event.isPrimary)return
  const rect=canvas.getBoundingClientRect()
  const x=(event.clientX-rect.left)/width,y=(event.clientY-rect.top-top)/height
  cursor.hidden=x<0||x>1||y<0||y>1||(!vertical&&x<.5)||(vertical&&y<.5)
  if(cursor.hidden)return
  cursor.style.left=event.clientX-rect.left+'px'
  cursor.style.top=event.clientY-rect.top+'px'
  cursor.style.width=cursor.style.height=radius*2*(vertical?width:width/2)*camera.zoom/(camera.right-camera.left)+'px'
  if(!down||!amount)return
  schedule.flush()
  const point=new T.Vector2(vertical?x*2-1:x*4-3,vertical?3-y*4:1-y*2)
  ray.setFromCamera(point,camera)
  const targets=[]
  current.after.traverseVisible(item=>{
   if(item.isMesh&&item.geometry.drawRange.count)targets.push(item)
  })
  const hit=ray.intersectObjects(targets,false)[0]
  if(!hit)return
  // Translate a hit on a moved fragment back to the same coordinate
  // system as its source vertices before applying the brush weights.
  const changed=current.paint(hit.object.worldToLocal(hit.point),radius)
  if(changed===null)hint.textContent='此处未覆盖颏部骨段。请在术后下巴的青线下方涂抹。'
  if(changed){
   hint.textContent='已局部减弱当前场景的变化，可撤销本次擦除。'
   update(amount*100)
   onEdit()
  }
 }
 canvas.onpointerdown=e=>{
  if(!brush||!current||!e.isPrimary||e.button!==0)return
  down=true
  current.begin()
  canvas.setPointerCapture(e.pointerId)
  paint(e)
 }
 canvas.onpointermove=paint
 canvas.onpointerleave=()=>{cursor.hidden=true}
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{down=false}
 return {load,select,prepare,refresh,update,animate,view,zoom,rotate,
  setBrush(on,size){brush=on;radius=size;down=false;cursor.hidden=true;orbit.enabled=!on;canvas.classList.toggle('painting',on)},
  undo(){current.undo();update(amount*100)},
  history(){return current?.history()||0},
  edited(){return !!current?.edited()},
  clearBrush(key,all=false){
   for(const item of all?Object.values(layers):[current])item.clearBrush(key)
   update(amount*100)
  },
  dispose(){
   disposed=true
   buffer.removeEventListener('webglcontextlost',lost)
   buffer.removeEventListener('webglcontextrestored',restored)
   observer.disconnect()
   orbit.dispose()
   clear()
   renderer.setScissorTest(false)
   renderer.clear()
   renderer.dispose()
   canvas.classList.remove('painting')
   canvas.width=canvas.height=1
   if(buffer!==canvas)buffer.width=buffer.height=1
   cursor.hidden=true
   canvas.onpointerleave=canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=null
  }
 }
}
