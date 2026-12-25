import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {MeshBVH} from 'three-mesh-bvh'
import {teachingPlates} from './ct-fixation.js'

const vector=p=>new T.Vector3(...p)
const colors=[0xe48a52,0xe68667]
const dispose=obj=>obj.traverse(o=>{
 o.geometry?.dispose()
 o.material?.dispose()
})
function bone(data,index,boneMaterial){
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.BufferAttribute(data.vertices,3))
 geometry.setIndex(new T.BufferAttribute(data.faces,1))
 geometry.computeVertexNormals()
 geometry.computeBoundingBox()
 const material=boneMaterial(index?colors[index-1]:0xe3cfb6)
 const mesh=new T.Mesh(geometry,material)
 if(index){
  const lines=[]
  const {faces,seams,vertices}=data
  for(let i=0;i<faces.length;i+=3){
   const a=faces[i],b=faces[i+1],c=faces[i+2]
   if(seams[a]+seams[b]+seams[c]!==2)continue
   for(const v of [a,b,c])if(seams[v])lines.push(vertices[v*3],vertices[v*3+1],vertices[v*3+2])
  }
  const boundary=new T.BufferGeometry()
  boundary.setAttribute('position',new T.Float32BufferAttribute(lines,3))
  mesh.add(new T.LineSegments(boundary,new T.LineBasicMaterial({color:0xffc085,transparent:true,opacity:.9,depthWrite:false})))
 }
 return mesh
}
function hardware(a,b){
 const group=new T.Group()
 const length=a.distanceTo(b)
 const bar=new T.Mesh(new T.BoxGeometry(2.4,length,.7),new T.MeshStandardMaterial({color:0x94b7d3,metalness:.55}))
 bar.position.copy(a).lerp(b,.5)
 bar.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.clone().sub(a).normalize())
 group.add(bar)
 for(const end of [a,b]){
  const head=new T.Mesh(new T.SphereGeometry(1.45,12,8),bar.material.clone())
  head.position.copy(end)
  group.add(head)
 }
 return group
}
export function createScene(extent,locate,{boneLighting,boneMaterial}){
 const canvas=document.getElementById('ctCanvas')
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
 renderer.setPixelRatio(Math.min(1.6,devicePixelRatio))
 const scene=new T.Scene()
 const root=new T.Group()
 root.rotation.x=-Math.PI/2
 scene.add(root)
 const camera=new T.OrthographicCamera(-1,1,1,-1,.1,4000)
 const composer=boneLighting(renderer,scene,camera)
 const orbit=new OrbitControls(camera,canvas)
 orbit.minZoom=.35
 orbit.maxZoom=12
 orbit.enableDamping=false
 const ray=new T.Raycaster()
 const marker=new T.Mesh(new T.SphereGeometry(1.6,12,8),new T.MeshBasicMaterial({color:0x47ffea,depthTest:false}))
 marker.renderOrder=10
 root.add(marker)
 let meshes=[],ghosts=[],plates=[],bounds,box,original,span=2*Math.max(...extent),start,disposed=false
 let focus=null,automaticPlates=null,combined=null,flight,settle
 function draw(){
  if(disposed)return
  clearTimeout(settle)
  renderer.render(scene,camera)
  settle=setTimeout(()=>{if(!disposed)composer.render()},100)
 }
 orbit.addEventListener('change',draw)
 function resize(){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const scale=span*.65/Math.min(w,h)
  camera.left=-scale*w;camera.right=scale*w
  camera.top=scale*h;camera.bottom=-scale*h
  camera.updateProjectionMatrix()
  renderer.setSize(w,h,false)
  composer.setSize(w,h)
  draw()
 }
 const observer=new ResizeObserver(resize)
 observer.observe(canvas)
 function view(name){
  cancelAnimationFrame(flight)
  const dir={front:[0,0,1],left:[1,0,0],right:[-1,0,0],bottom:[0,-1,.001]}[name]
  orbit.target.copy(focus?.point||bounds?.getCenter(new T.Vector3())||new T.Vector3())
  camera.position.copy(orbit.target).addScaledVector(vector(dir).normalize(),800)
  camera.zoom=focus?.zoom||1
  camera.updateProjectionMatrix()
  orbit.update()
  draw()
 }
 function frame(procedure,step,animate){
  cancelAnimationFrame(flight)
  const stage=step>0
  const dir=procedure==='chin'?(step===3?[1,.05,.32]:[.42,.025,1]):
   procedure==='angle'?[.95,.08,.5]:procedure==='jaw'?[.79,.02,1]:[.5,.05,1]
  let target=bounds.getCenter(new T.Vector3()),zoom=1
  if(stage){
   const box=new T.Box3()
   for(const mesh of meshes.slice(1))box.union(mesh.geometry.boundingBox)
   const center=box.getCenter(new T.Vector3())
   const size=box.getSize(new T.Vector3())
   const width=Math.max(size.x,size.y)
   const distance=procedure==='chin'?Math.max(88,width*1.8):Math.max(131,width*1.36)
   center.z+=procedure==='chin'?14:procedure==='angle'?10:4
   target=root.localToWorld(center)
   zoom=Math.min(3.5,span*1.3/distance)
   if(step===1)zoom*=.86
   if(procedure==='chin'&&step===4)zoom*=1.12
  }
  focus=stage?{point:target,zoom}:null
  const initial=orbit.target.clone(),oldZoom=camera.zoom
  const from=camera.position.clone().sub(initial).normalize()
  const to=vector(dir).normalize()
  const startTime=performance.now()
  function tick(now){
   const t=animate?Math.min(1,Math.max(0,(now-startTime)/650)):1
   const q=t*t*(3-2*t)
   orbit.target.lerpVectors(initial,target,q)
   camera.position.copy(orbit.target).addScaledVector(from.clone().lerp(to,q).normalize(),800)
   camera.zoom=oldZoom+(zoom-oldZoom)*q
   camera.updateProjectionMatrix()
   orbit.update()
   if(t<1)flight=requestAnimationFrame(tick)
   else draw()
  }
  tick(startTime)
 }
 orbit.addEventListener('start',()=>cancelAnimationFrame(flight))
 view('front')
 function clear(){
  cancelAnimationFrame(flight)
  focus=null
  for(const item of [...meshes,...ghosts,...plates,box,automaticPlates,combined]){
   if(!item||item===original)continue
   root.remove(item)
   dispose(item)
  }
  meshes=[];ghosts=[];plates=[];box=null
  automaticPlates=null
  combined=null
 }
 function load(data,envelope){
  clear()
  if(data.length===1&&original){
   root.remove(original)
   dispose(original)
   original=null
  }
  bounds=new T.Box3()
  if(envelope){
   combined=bone(envelope,0,boneMaterial)
   combined.visible=false
   root.add(combined)
  }
  meshes=data.map((m,i)=>{
   const mesh=bone(m,i,boneMaterial)
   root.add(mesh)
   bounds.union(mesh.geometry.boundingBox)
   if(i){
    const ghost=new T.Mesh(mesh.geometry,new T.MeshBasicMaterial({color:0x64e8d4,transparent:true,opacity:.21,depthWrite:false,side:T.FrontSide}))
    ghost.renderOrder=8
    ghost.visible=false
    ghosts.push(ghost)
    root.add(ghost)
   }
   return mesh
  })
  bounds.applyMatrix4(root.matrixWorld)
  if(data.length===1)original=meshes[0]
  else original.visible=false
  span=Math.max(...bounds.getSize(new T.Vector3()).toArray())
  resize()
  view('front')
 }
 function cursor(point,region){
  marker.position.copy(vector(point))
  if(box){root.remove(box);dispose(box);box=null}
  if(region){
   const geometry=new T.BoxGeometry(region.width,region.depth,region.height)
   box=new T.LineSegments(new T.EdgesGeometry(geometry),new T.LineBasicMaterial({color:0xffba74,transparent:true,opacity:.85,depthTest:false}))
   geometry.dispose()
   box.position.copy(vector(region.center))
   root.add(box)
  }
  draw()
 }
 function display(step,offsets,ghost,anchors,removal,merge=false){
  for(const item of plates){root.remove(item);dispose(item)}
  plates=[]
  marker.visible=step<2
  original.visible=step<2
  if(box)box.visible=step===1
  if(automaticPlates)automaticPlates.visible=step===4&&!removal
  if(combined)combined.visible=merge
  for(const [i,mesh] of meshes.entries()){
   mesh.visible=!merge&&(mesh===original?step<2:step>=2&&(!i||!removal||step!==4))
   mesh.position.set(0,0,0)
   if(i){
    mesh.material.color.set(step===4?0xe8cfb5:colors[i-1])
    mesh.children[0].visible=step<4
    if(step>=3)mesh.position.copy(vector(offsets[i-1]))
    ghosts[i-1].visible=ghost&&step>=3
    if(step===4&&!removal&&anchors[i-1]?.length===2){
     const [a,b]=anchors[i-1]
     const plate=hardware(vector(a),vector(b).add(mesh.position))
     plates.push(plate)
     root.add(plate)
    }
   }
  }
  draw()
 }
 function collision(){
  for(let i=1;i<meshes.length;i++){
   const a=meshes[i]
   for(let j=0;j<i;j++){
    const b=meshes[j]
    const delta=a.position.clone().sub(b.position)
    if(delta.lengthSq()<.01)continue
    b.geometry.boundsTree??=new MeshBVH(b.geometry)
    const mat=new T.Matrix4().makeTranslation(...delta.toArray())
    if(b.geometry.boundsTree.intersectsGeometry(a.geometry,mat))return true
   }
  }
  return false
 }
 canvas.onpointerdown=e=>{start=[e.clientX,e.clientY]}
 canvas.onpointerup=e=>{
  if(!start||Math.hypot(start[0]-e.clientX,start[1]-e.clientY)>4)return
  const rect=canvas.getBoundingClientRect()
  ray.setFromCamera({x:(e.clientX-rect.left)*2/rect.width-1,y:1-(e.clientY-rect.top)*2/rect.height},camera)
  const hit=ray.intersectObjects(original?.visible?[original]:combined?.visible?[combined]:meshes.filter(o=>o.visible),false)[0]
  if(hit)locate(root.worldToLocal(hit.point).toArray(),Math.max(0,meshes.indexOf(hit.object)))
  else locate(null)
 }
 function fix(regions,offsets){
  if(automaticPlates){root.remove(automaticPlates);dispose(automaticPlates)}
  automaticPlates=teachingPlates(meshes,regions,offsets)
  automaticPlates.visible=false
  root.add(automaticPlates)
  return automaticPlates.children.length
 }
 return {view,load,cursor,display,collision,fix,frame,dispose(){
  disposed=true
  clearTimeout(settle)
  observer.disconnect()
  canvas.onpointerdown=canvas.onpointerup=null
  orbit.dispose()
  clear()
  if(original)dispose(original)
  dispose(marker)
  composer.dispose()
  renderer.dispose()
 }}
}
