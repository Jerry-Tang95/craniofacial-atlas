import * as T from 'three'

export const frontTeeth=new Set(['1258','1259','1260','1272','1273','1274','1265','1266','1267','1279','1280','1281'])
export const premolars=new Set(['1255','1269','1262','1277'])
export const upperLift=new T.Vector3(0,2.4,0)
export const lowerSetback=new T.Vector3(0,2.4,-2.4)
export const frontSetback=new T.Vector3(0,0,-4.2)

// Blend the anterior edge into the stationary chin at its lower border.
// The correction fades out below the tooth sockets and the fixation points.
export function blendChin(mesh,progress){
 const pos=mesh.geometry.attributes.position
 const data=mesh.userData
 if(data.blend===progress)return
 if(!data.rest)data.rest=pos.array.slice()
 data.blend=progress
 for(let i=0;i<pos.count;i++){
  const y=data.rest[3*i+1],z=data.rest[3*i+2]
  const weight=(1-T.MathUtils.smoothstep(y,4.8,10))*T.MathUtils.smoothstep(z,59,70)
  pos.setZ(i,z-frontSetback.z*weight*progress)
 }
 pos.needsUpdate=true
 mesh.geometry.computeVertexNormals()
 mesh.geometry.computeBoundingSphere()
}

// The extra meshes belong to the new demonstrations only. Their source IDs
// carry the original anatomical layer, including the two gum meshes.
export function segmentInfo(id){
 if(id==='liftBody')return {plan:6,source:'3289',role:'final'}
 if(id==='liftLower')return {plan:6,source:'3289',role:'moving'}
 if(id==='liftMark'||id==='liftRest')return {plan:6,source:'3289',role:'mark'}
 if(id.startsWith('liftRamus_'))return {plan:6,source:'3289',role:'base'}
 const match=/^(lift|liftGap|liftCheek|frontBase|frontMove|frontGap)_(\d+)$/.exec(id)
 if(!match)return null
 const [,type,source]=match
 const role=type.endsWith('Gap')?'gap':type==='frontBase'||type==='liftCheek'?'base':'moving'
 return {plan:type.startsWith('lift')?6:7,source,role}
}

export function createProfile(scene,source){
 const geometry=source.clone()
 const rest=source.attributes.position
 const points=geometry.attributes.position
 const material=new T.MeshStandardMaterial({
  color:0xf7bc91,transparent:true,opacity:.31,depthWrite:false,roughness:.79
 })
 const mesh=new T.Mesh(geometry,material)
 mesh.renderOrder=5
 mesh.visible=false
 scene.add(mesh)
 const ramp=T.MathUtils.smoothstep
 return function profile(visible,plan,progress){
  mesh.visible=visible
  if(!visible)return
  for(let i=0;i<rest.count;i++){
   const x=rest.getX(i),y=rest.getY(i),z=rest.getZ(i)
   const lip=ramp(z,58,83)*(1-ramp(Math.abs(x),17,39))*ramp(y,9,28)*(1-ramp(y,44,59))
   const jaw=ramp(z,16,65)*(1-ramp(y,30,52))*ramp(y,-15,5)
   const dz=plan===7?-4.5*lip:-1.9*jaw
   const dy=plan===7?0:1.6*Math.max(lip,jaw)
   points.setXYZ(i,x,y+dy*progress,z+dz*progress)
  }
  points.needsUpdate=true
  geometry.computeVertexNormals()
 }
}

// Locate each bracket on its tooth's facial surface at crown height.
function bracketPosition(tooth){
 const bounds=tooth.geometry.boundingBox
 const center=bounds.getCenter(new T.Vector3())
 const upper=tooth.userData.group==='up'
 const y=upper?bounds.min.y+4:bounds.max.y-3.5
 const outside=new T.Vector3((center.x+.65)/28,0,(center.z-33)/42).normalize()
 const start=new T.Vector3(center.x,y,center.z).addScaledVector(outside,24)
 const ray=new T.Raycaster(start,outside.clone().negate())
 const hit=ray.intersectObject(new T.Mesh(tooth.geometry,tooth.material),false)[0]
 if(!hit)return null
 return {point:hit.point,normal:outside}
}

export function createBrackets(scene,parts){
 const steel=new T.MeshStandardMaterial({color:0xb8c8d3,roughness:.32,metalness:.54})
 const dark=new T.MeshStandardMaterial({color:0x536475,roughness:.36,metalness:.4})
 const pad=new T.BoxGeometry(2.9,2.35,.55)
 const wing=new T.BoxGeometry(2.45,.76,.67)
 const groups=new Map()
 function build(plan){
  const group=new T.Group()
  for(const arch of ['up','down']){
   const row=[]
   for(const tooth of parts){
    const {id,key,group:side}=tooth.userData
    if(key!=='teeth'||side!==arch||plan===7&&premolars.has(id))continue
    const site=bracketPosition(tooth)
    if(!site)continue
    const {point,normal}=site
    if(plan===6)point.add(arch==='up'?upperLift:lowerSetback)
    else if(frontTeeth.has(id))point.add(frontSetback)
    const bracket=new T.Group()
    bracket.position.copy(point)
    bracket.rotation.y=Math.atan2(normal.x,normal.z)
    const base=new T.Mesh(pad,dark)
    base.position.z=.24
    bracket.add(base)
    for(const y of [-.69,.69]){
     const clip=new T.Mesh(wing,steel)
     clip.position.set(0,y,.73)
     bracket.add(clip)
    }
    group.add(bracket)
    row.push({point:point.clone().addScaledVector(normal,.76),angle:Math.atan2(normal.x,normal.z)})
   }
   row.sort((a,b)=>a.angle-b.angle)
   const wire=new T.CatmullRomCurve3(row.map(p=>p.point),false,'centripetal')
   group.add(new T.Mesh(new T.TubeGeometry(wire,140,.17,8,false),steel))
  }
  scene.add(group)
  groups.set(plan,group)
 }
 return function brackets(plan,visible){
  if(visible&&!groups.has(plan))build(plan)
  for(const [key,group] of groups)group.visible=visible&&key===plan
 }
}
