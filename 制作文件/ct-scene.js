
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {addDisplacement} from './ct-morph.js'
import {cutDisplay} from './ct-cut.js'

function geometry(data){
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.BufferAttribute(data.vertices,3))
 geo.setIndex(new T.BufferAttribute(data.faces,1))
 geo.computeVertexNormals()
 geo.computeBoundingBox()
 geo.computeBoundingSphere()
 return geo
}
function layer(data,material,cutFrame){
 const original=geometry(data)
 const adjusted=original.clone()
 const before=new T.Mesh(original,material)
 const after=new T.Mesh(adjusted,material)
 const cut=cutFrame?cutDisplay(after,cutFrame,material):null
 let chin,chinScale=0
 let arc=0,fixedArc=0
 const base=original.attributes.position.array
 const position=adjusted.attributes.position
 const edits=new Map()
 const field=new Float32Array(base.length)
 const fixed=new Float32Array(base.length)
 let active=null,stroke=null
 return {before,after,
  prepare(frame,plans,skin,mode){
   active=mode
   chin=plans.chin.settings
   chinScale=mode!=='chin'&&plans.chin.included?plans.chin.progress/100:0
   const angle=plans.angle
   arc=mode==='angle'?angle.settings.arc:0
   fixedArc=mode!=='angle'&&angle.included?angle.settings.arc*angle.progress/100:0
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
   if(settings.mode==='angle')arc=settings.arc
   field.fill(0)
   addDisplacement(field,base,frame,settings,skin,1)
  },
  update(amount,stage){
   const mask=edits.get(active)?.mask
   const dest=position.array
   // In the overview the playback fraction scales the entire accumulated result.
   const fixedScale=active?1:amount
   for(let i=0;i<position.count;i++){
    const t=mask?amount*(1-mask[i]):amount
    const j=i*3
    dest[j]=base[j]+fixed[j]*fixedScale+field[j]*t
    dest[j+1]=base[j+1]+fixed[j+1]*fixedScale+field[j+1]*t
    dest[j+2]=base[j+2]+fixed[j+2]*fixedScale+field[j+2]*t
   }
   position.needsUpdate=true
   adjusted.computeVertexNormals()
   adjusted.computeBoundingBox()
   adjusted.computeBoundingSphere()
   const movement=active==='chin'?amount:chinScale*fixedScale
   cut?.update(arc*amount+fixedArc*fixedScale,edits.get('angle')?.mask,stage,active,chin.forward*movement,chin.length*movement,edits.get('chin')?.mask)
  },
  animate(amount,stage){
   cut?.animate(stage,active,chin.forward*amount,chin.length*amount)
  },
  begin(){stroke=null},
  paint(point,radius){
   if(!active)return false
   if(!edits.has(active))edits.set(active,{mask:new Float32Array(position.count),history:[]})
   const {mask,history}=edits.get(active)
   let changed=false
   const pos=position.array
   for(let i=0;i<mask.length;i++){
    const j=i*3
    const a=pos[j]-point.x,b=pos[j+1]-point.y,c=pos[j+2]-point.z
    const dist=a*a+b*b+c*c
    if(dist>=radius*radius)continue
    const f=1-Math.sqrt(dist)/radius
    const value=f*f*(3-2*f)
    if(value<=mask[i])continue
    if(!stroke){
     stroke=mask.slice()
     history.push(stroke)
     if(history.length>12)history.shift()
    }
    mask[i]=value
    if(active==='angle'||active==='chin')cut?.invalidate()
    changed=true
   }
   return changed
  },
  history(){return edits.get(active)?.history.length||0},
  undo(){
   const edit=edits.get(active)
   if(edit?.history.length)edit.mask.set(edit.history.pop())
   if(active==='angle'||active==='chin')cut?.invalidate()
  },
  clearBrush(key){edits.delete(key);cut?.invalidate()},
  dispose(){
   cut?.dispose()
   original.dispose()
   adjusted.dispose()
   material.dispose()
  }
 }
}
export function createScene({boneMaterial},onEdit){
 const canvas=document.getElementById('ctCanvas')
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
 renderer.setPixelRatio(Math.min(1.6,devicePixelRatio))
 renderer.autoClear=false
 const scene=new T.Scene()
 const root=new T.Group()
 root.rotation.x=-Math.PI/2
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
 let current,frame,amount=0,brush=false,radius=18,down=false,vertical=false
 let width=0,height=0,span=1,center=new T.Vector3(),disposed=false
 function draw(){
  if(!current||disposed||!width||!height)return
  const w=vertical?width:width/2,h=vertical?height/2:height
  renderer.setScissorTest(false)
  renderer.clear()
  renderer.setScissorTest(true)
  for(let i=0;i<2;i++){
   const x=vertical?0:i*w,y=vertical?(1-i)*h:0
   renderer.setViewport(x,y,w,h)
   renderer.setScissor(x,y,w,h)
   current.before.visible=!i
   current.after.visible=!!i
   renderer.render(scene,camera)
  }
 }
 orbit.addEventListener('change',draw)
 function resize(){
  width=canvas.clientWidth
  vertical=innerWidth<=620
  height=canvas.clientHeight-(vertical?48:0)
  if(!width||height<=0)return
  const w=vertical?width:width/2,h=vertical?height/2:height
  const scale=span*(vertical?.73:.61)/Math.min(w,h)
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
  if(focus){
   const chin=name==='oblique'
   orbit.target.set(frame.x,frame.z+frame.width*(chin?.16:.29),-(frame.front+frame.depth*(chin?.22:.54)))
  }
  camera.position.copy(orbit.target).addScaledVector(new T.Vector3(...dir).normalize(),800)
  camera.zoom=focus?span/(frame.width*1.25):1
  camera.updateProjectionMatrix()
  orbit.update()
  draw()
 }
 function clear(){
  for(const [key,item] of Object.entries(layers)){
   root.remove(item.before,item.after)
   item.dispose()
   delete layers[key]
  }
  current=null
 }
 function load(data){
  clear()
  frame=data.frame
  layers.bone=layer(data.bone,boneMaterial(0xe3cfb6),frame)
  if(data.skin)layers.skin=layer(data.skin,new T.MeshStandardMaterial({color:0xefb79a,roughness:.75,side:T.DoubleSide}))
  const bounds=layers.bone.before.geometry.boundingBox.clone()
  if(layers.skin)bounds.union(layers.skin.before.geometry.boundingBox)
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
 }
 function select(key){
  if(current)root.remove(current.before,current.after)
  current=layers[key]
  root.add(current.before,current.after)
  draw()
 }
 function prepare(plans,mode){
  current.prepare(frame,plans,current===layers.skin,mode)
 }
 function refresh(settings){
  current.refresh(frame,settings,current===layers.skin)
 }
 function update(progress,stage=-1){
  amount=progress/100
  current.update(amount,stage)
  draw()
 }
 function animate(stage){
  current.animate(amount,stage)
  draw()
 }
 function paint(event){
  if(!brush||!down||!current||amount===0)return
  const rect=canvas.getBoundingClientRect()
  const x=(event.clientX-rect.left)/width,y=(event.clientY-rect.top)/height
  if(x<0||x>1||y<0||y>1||(!vertical&&x<.5)||(vertical&&y<.5))return
  const point=new T.Vector2(vertical?x*2-1:x*4-3,vertical?3-y*4:1-y*2)
  ray.setFromCamera(point,camera)
  const hit=ray.intersectObject(current.after,true).find(item=>item.object.isMesh&&item.object.visible&&item.object.parent.visible)
  if(!hit)return
  if(current.paint(root.worldToLocal(hit.point),radius)){
   update(amount*100)
   onEdit()
  }
 }
 canvas.onpointerdown=e=>{
  if(!brush||!current)return
  down=true
  current.begin()
  canvas.setPointerCapture(e.pointerId)
  paint(e)
 }
 canvas.onpointermove=paint
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{down=false}
 return {load,select,prepare,refresh,update,animate,view,
  setBrush(on,size){brush=on;radius=size;down=false;orbit.enabled=!on;canvas.classList.toggle('painting',on)},
  undo(){current.undo();update(amount*100)},
  history(){return current?.history()||0},
  clearBrush(key,all=false){
   for(const item of all?Object.values(layers):[current])item.clearBrush(key)
   update(amount*100)
  },
  dispose(){
   disposed=true
   observer.disconnect()
   orbit.dispose()
   clear()
   renderer.dispose()
   canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=null
  }
 }
}
