import * as T from 'three'
export function buildPlates(scene,anchors){
 const result=[]
 const steel=new T.MeshStandardMaterial({color:0xb1c2cd,roughness:.31,metalness:.55})
 const dark=new T.MeshStandardMaterial({color:0x35424f,roughness:.47})
 const shaft=new T.MeshStandardMaterial({color:0x758a94,roughness:.38,metalness:.42})
 for(const [name,{hits,course}] of Object.entries(anchors)){
  const group=new T.Group()
  const chin=name.startsWith('chin_')
  group.userData={up:name.startsWith('upper'),cheek:name.startsWith('cheek'),direction:name.startsWith('lower')?Number(name.split('_')[1]):0}
  if(name.startsWith('lift')||name.startsWith('front')){
   group.userData.plan=name.startsWith('lift')?6:7
   group.userData.up=name.includes('Upper')
  }
  if(group.userData.cheek&&name.endsWith('_body'))group.userData.plan=name.startsWith('cheekL')?9:4
  if(chin)group.userData.chin=name.split('_')[1]
  group.userData.buttress=group.userData.up&&name.endsWith('_30')
  const normal=hits.map(([p,n])=>new T.Vector3(...n).normalize())
  const points=hits.map(([p],i)=>new T.Vector3(...p).addScaledVector(normal[i],.39))
  const small=chin||name.endsWith('_arch')||group.userData.plan===7
  const up=new T.Vector3(0,1,0)
  function cylinder(position,dir,r1,r2,height,material){
   const mesh=new T.Mesh(new T.CylinderGeometry(r1,r2,height,32),material)
   mesh.quaternion.setFromUnitVectors(up,dir)
   mesh.position.copy(position)
   group.add(mesh)
   return mesh
  }
  for(let i=0;i<points.length;i++){
   const p=points[i],n=normal[i]
   cylinder(p,n,small?1.55:1.72,small?1.58:1.77,.72,steel)
   const length=group.userData.up||chin?1.65:2.35
   cylinder(p.clone().addScaledVector(n,.32-length/2),n,.68,.60,length,shaft)
   const head=cylinder(p.clone().addScaledVector(n,.58),n,small?1:1.14,small?1.1:1.22,.55,steel)
   for(let j=0;j<2;j++){
    const slot=new T.Mesh(new T.BoxGeometry(1.55,.08,.32),dark)
    slot.position.y=.275
    slot.rotation.y=j*Math.PI/2
    head.add(slot)
   }
   if(i===0)continue
   const g=new T.BufferGeometry()
   const v=[],f=[]
   for(let j=0;j<=10;j++){
    const t=j/10
    const dir=normal[i-1].clone().lerp(n,t).normalize()
    const index=(i-1)*10+j
    const center=new T.Vector3(...course[index]).addScaledVector(dir,chin?.67:.48)
    if(chin)center.z+=.18*Math.sin(t*Math.PI)
    const axis=new T.Vector3(...course[Math.min(course.length-1,index+1)]).sub(new T.Vector3(...course[Math.max(0,index-1)])).normalize()
    const across=axis.clone().cross(dir).normalize()
    const w=(small?1:1.14)+.34*Math.cos(2*Math.PI*t)
    for(const [x,y] of [[-w,-.34],[w,-.34],[w,.34],[-w,.34]]){
     v.push(...center.clone().addScaledVector(across,x).addScaledVector(dir,y).toArray())
    }
    if(j>0)for(let k=0;k<4;k++){
     const a=(j-1)*4+k,b=(j-1)*4+(k+1)%4
     f.push(a,b,a+4,b,b+4,a+4)
    }
   }
   g.setAttribute('position',new T.Float32BufferAttribute(v,3))
   g.setIndex(f)
   g.computeVertexNormals()
   group.add(new T.Mesh(g,steel))
  }
  group.visible=false
  scene.add(group)
  result.push(group)
 }
 return result
}
