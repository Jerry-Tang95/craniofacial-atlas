import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {MeshBVH} from 'three-mesh-bvh'

const vector=p=>new T.Vector3(...p)
const colors=[0xffb35b,0xff8a70]
const dispose=obj=>obj.traverse(o=>{
 o.geometry?.dispose()
 o.material?.dispose()
})
function bone(data,index){
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.BufferAttribute(data.vertices,3))
 geometry.setIndex(new T.BufferAttribute(data.faces,1))
 geometry.computeVertexNormals()
 geometry.computeBoundingBox()
 const material=new T.MeshStandardMaterial({color:index?colors[index-1]:0xf2dfbf,roughness:.78,side:T.DoubleSide})
 return new T.Mesh(geometry,material)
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
export function createScene(extent,locate){
 const canvas=document.getElementById('ctCanvas')
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
 renderer.setPixelRatio(Math.min(1.6,devicePixelRatio))
 const scene=new T.Scene()
 const root=new T.Group()
 root.rotation.x=-Math.PI/2
 scene.add(root,new T.HemisphereLight(0xffffff,0x9eabbf,1.8))
 const light=new T.DirectionalLight(0xfff6e9,2.2)
 light.position.set(3,5,4)
 scene.add(light)
 const fill=new T.DirectionalLight(0xe1f5ff,1.3)
 fill.position.set(-4,1,-3)
 scene.add(fill)
 const camera=new T.OrthographicCamera(-1,1,1,-1,.1,4000)
 const orbit=new OrbitControls(camera,canvas)
 orbit.minZoom=.35
 orbit.maxZoom=12
 orbit.enableDamping=false
 const ray=new T.Raycaster()
 const marker=new T.Mesh(new T.SphereGeometry(1.6,12,8),new T.MeshBasicMaterial({color:0x47ffea,depthTest:false}))
 marker.renderOrder=10
 root.add(marker)
 let meshes=[],ghosts=[],plates=[],bounds,box,original,span=2*Math.max(...extent),start,disposed=false
 const draw=()=>{if(!disposed)renderer.render(scene,camera)}
 orbit.addEventListener('change',draw)
 function resize(){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const scale=span*.65/Math.min(w,h)
  camera.left=-scale*w;camera.right=scale*w
  camera.top=scale*h;camera.bottom=-scale*h
  camera.updateProjectionMatrix()
  renderer.setSize(w,h,false)
  draw()
 }
 const observer=new ResizeObserver(resize)
 observer.observe(canvas)
 function view(name){
  const dir={front:[0,0,1],left:[1,0,0],right:[-1,0,0],bottom:[0,-1,.001]}[name]
  orbit.target.copy(bounds?.getCenter(new T.Vector3())||new T.Vector3())
  camera.position.copy(orbit.target).addScaledVector(vector(dir),800)
  camera.zoom=1
  camera.updateProjectionMatrix()
  orbit.update()
  draw()
 }
 view('front')
 function clear(){
  for(const item of [...meshes,...ghosts,...plates,box]){
   if(!item||item===original)continue
   root.remove(item)
   dispose(item)
  }
  meshes=[];ghosts=[];plates=[];box=null
 }
 function load(data){
  clear()
  if(data.length===1&&original){
   root.remove(original)
   dispose(original)
   original=null
  }
  bounds=new T.Box3()
  meshes=data.map((m,i)=>{
   const mesh=bone(m,i)
   root.add(mesh)
   bounds.union(mesh.geometry.boundingBox)
   if(i){
    const ghost=new T.Mesh(mesh.geometry,new T.MeshBasicMaterial({color:0x78f3f6,wireframe:true,transparent:true,opacity:.24,depthWrite:false}))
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
 function display(step,offsets,ghost,anchors,removal){
  for(const item of plates){root.remove(item);dispose(item)}
  plates=[]
  marker.visible=step<2
  original.visible=step<2
  if(box)box.visible=step===1
  for(const [i,mesh] of meshes.entries()){
   mesh.visible=mesh===original?step<2:step>=2&&(!i||!removal||step!==4)
   mesh.position.set(0,0,0)
   if(i){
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
  const hit=ray.intersectObjects(original?.visible?[original]:meshes.filter(o=>o.visible),false)[0]
  if(hit)locate(root.worldToLocal(hit.point).toArray(),Math.max(0,meshes.indexOf(hit.object)))
  else locate(null)
 }
 return {view,load,cursor,display,collision,dispose(){
  disposed=true
  observer.disconnect()
  canvas.onpointerdown=canvas.onpointerup=null
  orbit.dispose()
  clear()
  if(original)dispose(original)
  dispose(marker)
  renderer.dispose()
 }}
}
