import * as T from 'three'
import {updateNormals} from './mesh-math.js'

// A display-only contour. Measure the lower profile on each side of
// the imported surface, in its original coordinates, before any edits.
export function angleProfile(vertices,frame){
 const {x:mid,z:base,angleBack,cornerHeight,width}=frame
 const scores=new Float32Array(vertices.length/3).fill(40)
 for(const side of [-1,1]){
  const samples=[]
  const anterior=[],posterior=[]
  for(let i=0;i<vertices.length;i+=3){
   const x=side*(vertices[i]-mid),y=vertices[i+1]-angleBack,z=vertices[i+2]-base
   if(x<12||x>width*.86||z<0||z>cornerHeight+40||y< -60||y>22)continue
   samples.push(i)
   if(x<Math.max(20,width*.24)||x>width*.76||z>cornerHeight+26)continue
   if(Math.abs(y+34)<3)anterior.push(z)
   if(Math.abs(y+9)<3)posterior.push(z)
  }
  if(anterior.length<8||posterior.length<8)continue
  const low=values=>values.sort((a,b)=>a-b)[Math.floor(values.length*.05)]
  const slope=Math.max(.32,Math.min(1,(low(posterior)-low(anterior))/25+.28))
  let anchor=Infinity
  for(const i of samples){
   const y=vertices[i+1]-angleBack,t=y+10
   const x=side*(vertices[i]-mid),z=vertices[i+2]-base
   const curve=slope*t+.009*Math.max(0,t)**2-.012*Math.max(0,-t-12)**2
   const score=z-curve+Math.max(0,width*.37-x)*1.6+Math.max(0,y-3)**2*.5
   scores[i/3]=score
   if(y>=-20&&y<=2)anchor=Math.min(anchor,score)
  }
  for(const i of samples)scores[i/3]-=anchor
 }
 return scores
}

// Measure the cut height from the lower edge. The slider changes the
// selected segment, independently of its translation.
export function chinProfile(vertices,frame){
 const {chin,z:base}=frame
 const scores=new Float32Array(vertices.length/3)
 const radius=Math.max(19,Math.min(28,chin.width*.5))
 for(let i=0;i<vertices.length;i+=3){
  const x=Math.abs(vertices[i]-chin.x),y=vertices[i+1]-chin.front
  const edge=Math.max(0,x-radius*.6)
  const rear=Math.max(0,y-chin.depth*.8)
  scores[i/3]=vertices[i+2]-base+edge*edge*.045+rear*rear*.04
 }
 return scores
}

export function chinAmounts(frame,settings,progress){
 const height=Math.min(settings.cut*progress,(frame.division-frame.z)*.55)
 const trim=Math.min(Math.max(0,-settings.length*progress),10,Math.max(0,height-2))
 return {height,trim}
}

// Each crossing is shared by its two adjacent triangles. The retained
// surface and the fragment use exactly the same boundary coordinates.
export function splitAngle(vertices,faces,scores,depth,mask,chin,chinHeight=0){
 const distance=new Float32Array(scores.length)
 const owners=new Uint8Array(scores.length)
 for(let i=0;i<scores.length;i++){
  const angle=depth?scores[i]-depth*(mask?1-mask[i]:1):40
  const center=chinHeight?chin[i]-chinHeight:40
  distance[i]=Math.min(angle,center)
  owners[i]=center<angle?2:vertices[3*i]>0?1:0
 }
 const edges=new Map(),crossings=[],pieces=[[],[],[]],links=new Map()
 // Almost all triangles survive a local cut. Avoid repeatedly growing
 // a boxed JS array that contains a copy of the entire face index.
 let kept=new Uint32Array(faces.length+3072),used=0
 function keep(a,b,c){
  if(used+3>kept.length){
   const larger=new Uint32Array(kept.length+Math.max(3072,Math.ceil(kept.length/8)))
   larger.set(kept)
   kept=larger
  }
  kept[used++]=a
  kept[used++]=b
  kept[used++]=c
 }
 function crossing(a,b){
  const key=Math.min(a,b)*scores.length+Math.max(a,b)
  let id=edges.get(key)
  if(id===undefined){
   id=scores.length+crossings.length
   const t=distance[a]/(distance[a]-distance[b])
   crossings.push([a,b,Math.max(.00001,Math.min(.99999,t)),owners[distance[a]<0?a:b]])
   edges.set(key,id)
  }
  return id
 }
 for(let i=0;i<faces.length;i+=3){
  const a=faces[i],b=faces[i+1],c=faces[i+2]
  const count=(distance[a]<0)+(distance[b]<0)+(distance[c]<0)
  if(!count){keep(a,b,c);continue}
  const piece=pieces[owners[distance[a]<0?a:distance[b]<0?b:c]]
  if(count===3){piece.push(a,b,c);continue}
  const outside=[],inside=[],border=[]
  let prev=c
  for(const v of [a,b,c]){
   if((distance[prev]<0)!==(distance[v]<0)){
    const id=crossing(prev,v)
    outside.push(id);inside.push(id)
    border[distance[v]<0?0:1]=id
   }
   if(distance[v]<0)inside.push(v)
   else outside.push(v)
   prev=v
  }
  for(let j=2;j<outside.length;j++)keep(outside[0],outside[j-1],outside[j])
  for(let j=2;j<inside.length;j++)piece.push(inside[0],inside[j-1],inside[j])
  if(!links.has(border[0]))links.set(border[0],[])
  links.get(border[0]).push(border[1])
 }
 if(!crossings.length)return null
 const positions=new Float32Array(vertices.length+crossings.length*3)
 positions.set(vertices)
 interpolate(positions,crossings)
 const caps=[[],[],[]],rim=[]
 while(links.size){
  const first=links.keys().next().value
  const loop=[]
  let id=first
  do{
   if(!links.has(id))return null
   loop.push(id)
   const exits=links.get(id)
   const next=exits.pop()
   rim.push(id,next)
   if(!exits.length)links.delete(id)
   id=next
  }while(id!==first)
  const points=loop.map(i=>new T.Vector2(positions[3*i],positions[3*i+1]))
  const cap=caps[crossings[first-scores.length][3]]
  for(const tri of T.ShapeUtils.triangulateShape(points,[]))cap.push(...tri.map(i=>loop[i]))
 }
 return {positions,crossings,kept:kept.subarray(0,used),pieces,caps,rim}
}

function interpolate(array,crossings){
 let i=array.length-crossings.length*3
 for(const [a,b,t] of crossings){
  for(let j=0;j<3;j++)array[i++]=array[3*a+j]*(1-t)+array[3*b+j]*t
 }
}

export function cutDisplay(after,frame,material,base){
 const original=after.geometry
 const profile=angleProfile(base,frame)
 const chin=chinProfile(base,frame)
 const capMaterial=new T.MeshStandardMaterial({color:0xc78358,side:T.DoubleSide,roughness:.85})
 const traceMaterial=new T.LineBasicMaterial({color:0x52ffdf,depthTest:true})
 material.polygonOffset=true
 material.polygonOffsetFactor=1
 material.polygonOffsetUnits=2
 capMaterial.polygonOffset=true
 capMaterial.polygonOffsetFactor=1
 capMaterial.polygonOffsetUnits=2
 const group=new T.Group()
 after.add(group)
 let shape,depth=0,mask,mesh,blocks,trace,chinMask,chinHeight=0,shorten,lower
 const caps=[]
 function clear(){
  group.traverse(object=>object.geometry?.dispose())
  group.clear()
  caps.length=0
  blocks=trace=mesh=null
  original.setDrawRange(0,Infinity)
  shape=null
  lower=null
 }
 function build(amount,paint,height,centerMask,trim){
  clear()
  depth=amount
  mask=paint
  chinHeight=height
  chinMask=centerMask
  shorten=trim
  if(!amount&&!height)return
  shape=splitAngle(base,original.index.array,profile,depth,mask,chin,height)
  if(!shape)return
  lower=trim?splitAngle(base,original.index.array,profile,0,null,chin,height-trim):null
  const pos=new T.BufferAttribute(shape.positions,3)
  const normal=new T.BufferAttribute(new Float32Array(shape.positions.length),3)
  function add(indices,mat,lines=false,source=pos){
   const geometry=new T.BufferGeometry()
   if(mat===capMaterial||lines){
    // Caps and the rim only reference edge crossings appended after all
    // original vertices. Share that suffix without allocating full-size
    // normals and GPU buffers for each small lid.
    const offset=base.length/3
    geometry.setAttribute('position',new T.BufferAttribute(source.array.subarray(base.length),3))
    geometry.setIndex(indices.map(i=>i-offset))
    caps.push(geometry)
   }else{
    geometry.setAttribute('position',source)
    if(source===pos)geometry.setAttribute('normal',normal)
    geometry.setIndex(ArrayBuffer.isView(indices)?new T.BufferAttribute(indices,1):indices)
   }
   const object=lines?new T.LineSegments(geometry,mat):new T.Mesh(geometry,mat)
   object.frustumCulled=false
   group.add(object)
   return object
  }
  original.setDrawRange(0,0)
  mesh=add(shape.kept,material)
  blocks=shape.pieces.slice(0,2).map((indices,i)=>{
   const block=add(indices,material)
   const lid=add(shape.caps[i],capMaterial)
   group.remove(lid)
   block.add(lid)
   return block
  })
  if(height){
   const moving=lower||shape
   const source=lower||chinMask?new T.BufferAttribute(moving.positions.slice(),3):pos
   const block=add(moving.pieces[2],material,false,source)
   const lid=add(moving.caps[2],capMaterial,false,source)
   blocks.push(block,lid)
  }
  trace=add(shape.rim,traceMaterial,true)
  trace.renderOrder=1
  for(const indices of shape.caps)add(indices,capMaterial)
 }
 return {
  update(amount,paint,stage,active,settings,progress,centerMask){
   const {height,trim}=chinAmounts(frame,settings,progress)
   const forward=settings.forward*progress,length=settings.length*progress
   if(depth!==amount||mask!==paint||height!==chinHeight||centerMask!==chinMask||trim!==shorten)build(amount,paint,height,centerMask,trim)
   if(!shape)return
   const {position,normal}=mesh.geometry.attributes
   position.array.set(original.attributes.position.array)
   normal.array.set(original.attributes.normal.array)
   interpolate(position.array,shape.crossings)
   interpolate(normal.array,shape.crossings)
   position.needsUpdate=normal.needsUpdate=true
   // The renderer skips frustum culling for these pieces, but raycasting
   // still uses bounding spheres. Drop stale bounds when the base moves.
   mesh.geometry.boundingSphere=null
   for(const block of blocks)block.geometry.boundingSphere=null
   if(chinHeight&&(lower||chinMask)){
    const moving=lower||shape
    const attr=blocks[2].geometry.attributes.position
    const points=attr.array
    points.set(original.attributes.position.array)
    interpolate(points,moving.crossings)
    if(chinMask){
     for(let i=0;i<chinMask.length;i++){
      points[3*i+1]+=chinMask[i]*forward
      points[3*i+2]+=chinMask[i]*(Math.max(0,length)-shorten)
     }
     interpolate(points,moving.crossings)
    }
    attr.needsUpdate=true
    updateNormals(blocks[2].geometry)
   }
   for(const geometry of caps){
    geometry.attributes.position.needsUpdate=true
    geometry.boundingSphere=null
    if(geometry!==trace.geometry)updateNormals(geometry)
   }
   this.animate(stage,active,forward,length)
  },
  animate(stage,active,forward,length){
   if(!shape)return
   const separation=Math.max(0,Math.min(1,(stage-.22)/.45))
   for(const [i,block] of blocks.entries()){
    if(i<2){
     block.visible=active==='angle'&&stage>=0&&stage<.86
     block.position.set((i?1:-1)*separation*7,separation*7,-separation*15)
    }else{
     const progress=active==='chin'&&stage>=0?separation:1
     block.position.set(0,-forward*progress,shorten-Math.max(0,length)*progress)
    }
   }
   trace.visible=true
  },
  touchesChin(point,radius,positions){
   if(!shape||!chinHeight)return false
   for(let i=0;i<chin.length;i++){
    if(chin[i]>chinHeight)continue
    const j=i*3
    const x=positions[j]-point.x,y=positions[j+1]-point.y,z=positions[j+2]-point.z
    if(x*x+y*y+z*z<radius*radius)return true
   }
   return false
  },
  invalidate(){depth=-1},
  dispose(){clear();capMaterial.dispose();traceMaterial.dispose()}
 }
}
