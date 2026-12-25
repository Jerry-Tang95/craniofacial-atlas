import * as T from 'three'
import {buildPlates} from './fixation.js'

// Illustrative plates for the animation. Sample the visible patient mesh on
// both sides of a cut. Skip pairs without two usable surface intersections.
export function teachingPlates(meshes,regions,offsets){
 const anchors={}
 const ray=new T.Raycaster()
 const forward=new T.Vector3(0,1,0)
 const lateral=new T.Vector3(1,0,0)
 const hits=(mesh,x,z,dir,offset)=>{
  const point=new T.Vector3(x,0,z).addScaledVector(dir,-400).sub(offset)
  ray.set(point,dir)
  const hit=ray.intersectObject(mesh,false)[0]
  if(!hit)return null
  const normal=hit.face.normal.clone().normalize()
  if(normal.dot(dir)>0)normal.negate()
  if(normal.dot(dir)>-.35)return null
  return [hit.point.clone().add(offset),normal]
 }
 // Sample in the original LPS frame, independently of the scene's rotation
 // and of the displacement currently displayed by the playback controls.
 const surfaces=meshes.map(mesh=>new T.Mesh(mesh.geometry,mesh.material))
 const stationary=surfaces[0]
 const zero=new T.Vector3()
 for(const [i,region] of regions.entries()){
  if(region.shape!=='chin'&&region.shape!=='jaw')continue
  const piece=surfaces[i+1]
  const offset=new T.Vector3(...offsets[i])
  const [x,y,z]=region.center
  const width=region.width
  const spacing=region.shape==='chin'?width*.13:width*.28
  for(const sign of [-1,1]){
   const column=x+sign*spacing
   const line=z+region.offset+sign*spacing*region.slopeX-region.height*.26*(2*spacing/width)**2*(region.shape==='chin'?1:0)
   const direction=forward.clone().addScaledVector(lateral,-sign*.035).normalize()
   const a=hits(stationary,column,line+5,direction,zero)
   const b=hits(piece,column+offset.x,line-5+offset.z,direction,offset)
   if(!a||!b||a[0].distanceTo(b[0])>22||Math.abs(a[0].y-y)>region.depth*.6||Math.abs(b[0].y-y)>region.depth*.6)continue
   const course=[]
   for(let j=0;j<=10;j++){
    const t=j/10
    const point=a[0].clone().lerp(b[0],t)
    point.addScaledVector(forward,-Math.sin(Math.PI*t)*1.25)
    course.push(point.toArray())
   }
   anchors['chin_ct_'+sign]={hits:[a,b].map(pair=>pair.map(v=>v.toArray())),course}
  }
 }
 const group=new T.Group()
 for(const plate of buildPlates(group,anchors))plate.visible=true
 return group
}
