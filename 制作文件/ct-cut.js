import * as T from 'three'
import {cheekProfile,longCurveProfile} from './ct-contours.js'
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

// The two cheek cuts face different directions. Project each loop onto
// the coordinate plane with the largest enclosed area before triangulating.
function capPoints(loop,positions,cheek){
 let axis=2
 if(cheek){
  const area=[0,0,0]
  for(let j=0;j<loop.length;j++){
   const a=loop[j]*3,b=loop[(j+1)%loop.length]*3
   for(let k=0;k<3;k++){
    const u=(k+1)%3,v=(k+2)%3
    area[k]+=positions[a+u]*positions[b+v]-positions[a+v]*positions[b+u]
   }
  }
  for(let i=0;i<2;i++)if(Math.abs(area[i])>Math.abs(area[axis]))axis=i
 }
 return loop.map(i=>new T.Vector2(positions[3*i+(axis+1)%3],positions[3*i+(axis+2)%3]))
}

// Ear clipping can span most of a long, curved cut with a single flat
// triangle. Flip interior diagonals only inside convex quadrilaterals,
// preserving the rim and favoring local connections across the cut.
function refineCap(triangles,points){
 const n=points.length
 function side(a,b,c){
  const p=points[a],q=points[b],r=points[c]
  return (q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x)
 }
 for(let pass=0;pass<16;pass++){
  const edges=new Map(),changed=new Set()
  for(const tri of triangles){
   for(let i=0;i<3;i++){
    const a=tri[i],b=tri[(i+1)%3],c=tri[(i+2)%3]
    const match=edges.get(b*n+a)
    if(!match){edges.set(a*n+b,[tri,c]);continue}
    const [other,d]=match
    if(changed.has(other)||side(c,d,a)*side(c,d,b)>=0)continue
    if(points[c].distanceToSquared(points[d])>=points[a].distanceToSquared(points[b]))continue
    tri.splice(0,3,c,a,d)
    other.splice(0,3,d,b,c)
    changed.add(tri)
    changed.add(other)
    break
   }
  }
  if(!changed.size)break
 }
}

// Each crossing is shared by its two adjacent triangles. The retained
// surface and the fragment use exactly the same boundary coordinates.
export function splitAngle(vertices,faces,scores,depth,mask,chin,chinHeight=0,mid=0,cheek=false,curve=false){
 const distance=new Float32Array(scores.length)
 const owners=new Uint8Array(scores.length)
 for(let i=0;i<scores.length;i++){
  const angle=cheek?scores[i]:depth?scores[i]-depth*(mask?1-mask[i]:1):40
  const center=chinHeight?chin[i]-chinHeight:40
  distance[i]=Math.min(angle,center)
  owners[i]=center<angle?2:vertices[3*i]>mid?1:0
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
  const points=capPoints(loop,positions,cheek)
  const cap=caps[crossings[first-scores.length][3]]
  const triangles=T.ShapeUtils.triangulateShape(points,[])
  if(curve&&cap!==caps[2])refineCap(triangles,points)
  for(const tri of triangles)cap.push(...tri.map(i=>loop[i]))
 }
 return {positions,crossings,kept:kept.subarray(0,used),pieces,caps,rim}
}

function interpolate(array,crossings){
 let i=array.length-crossings.length*3
 for(const [a,b,t] of crossings){
  for(let j=0;j<3;j++)array[i++]=array[3*a+j]*(1-t)+array[3*b+j]*t
 }
}

// Keep only the triangles touched by either cheek in a small local buffer.
// The remaining global indices are shared with the lower-jaw cut pass.
function cheekDisplay(after,frame,base,material,capMaterial,traceMaterial){
 const faces=after.geometry.index.array
 const profile=cheekProfile(base,faces,frame)
 if(!profile)return null
 const ids=[],local=[],lookup=new Map(),rest=new Uint32Array(faces.length)
 let count=0
 for(let i=0;i<faces.length;i+=3){
  const a=faces[i],b=faces[i+1],c=faces[i+2]
  if(profile.scores[a]>=0&&profile.scores[b]>=0&&profile.scores[c]>=0){
   rest[count++]=a;rest[count++]=b;rest[count++]=c
   continue
  }
  for(const id of [a,b,c]){
   if(!lookup.has(id)){
    lookup.set(id,ids.length)
    ids.push(id)
   }
   local.push(lookup.get(id))
  }
 }
 const vertices=new Float32Array(ids.length*3)
 const scores=new Float32Array(ids.length)
 const margin=new Float32Array(ids.length)
 const horizontal=new Float32Array(ids.length)
 for(let j=0;j<ids.length;j++){
  const i=ids[j]
  vertices.set(base.subarray(3*i,3*i+3),3*j)
  scores[j]=profile.scores[i]
  margin[j]=profile.margin[i]
  horizontal[j]=profile.horizontal[i]
 }
 const split=field=>splitAngle(vertices,local,field,1,null,null,0,frame.x,true)
 const fixed=split(scores)
 if(!fixed)return null
 const group=new T.Group()
 after.add(group)
 const highlight=new T.MeshStandardMaterial({color:0xf29954,roughness:.8,side:T.DoubleSide})
 function surface(shape,moving){
  const part=new T.Group()
  const position=new T.BufferAttribute(shape.positions,3)
  function add(indices,mat){
   const geometry=new T.BufferGeometry()
   geometry.setAttribute('position',position)
   geometry.setIndex(ArrayBuffer.isView(indices)?new T.BufferAttribute(indices,1):indices)
   const object=mat===traceMaterial?new T.LineSegments(geometry,mat):new T.Mesh(geometry,mat)
   object.frustumCulled=false
   part.add(object)
   return object
  }
  const main=add(moving?shape.pieces[0].concat(shape.pieces[1]):shape.kept,material)
  const caps=add(shape.caps[0].concat(shape.caps[1]),capMaterial)
  add(shape.rim,traceMaterial).renderOrder=1
  group.add(part)
  return {
   update(shift,mask,preview){
    const src=after.geometry.attributes.position.array
    for(let i=0;i<ids.length;i++){
     const j=ids[i],sign=vertices[3*i]>frame.x?1:-1
     position.array[3*i]=src[3*j]+sign*shift*(mask?1-mask[j]:1)
     position.array[3*i+1]=src[3*j+1]
     position.array[3*i+2]=src[3*j+2]
    }
    interpolate(position.array,shape.crossings)
    position.needsUpdate=true
    main.material=preview?highlight:material
    for(const obj of [main,caps]){
     obj.geometry.boundingSphere=null
     updateNormals(obj.geometry)
    }
   },
   dispose(){
    group.remove(part)
    for(const item of part.children)item.geometry.dispose()
   }
  }
 }
 const stationary=surface(fixed,false)
 let mobile,lastGap,lastMask,offset=0,paint
 group.visible=false
 return {
  rest:rest.subarray(0,count),
  brushOffset(i){
   const k=lookup.get(i)
   if(k===undefined||scores[k]>=0)return 0
   return (vertices[3*k]>frame.x?1:-1)*offset*(paint?1-paint[i]:1)
  },
  update(shift,mask){
   group.visible=!!shift
   offset=shift
   paint=mask
   if(!shift)return
   // A second L-shaped edge leaves clearance for medial travel. The
   // posterior arch cut stays in the same plane on both sides of the gap.
   const gap=Math.max(0,-shift)
   if(lastGap!==gap||lastMask!==mask){
    const field=scores.map((s,i)=>Math.max(s,horizontal[i]+gap*margin[i]*(mask?1-mask[ids[i]]:1)))
    const moving=split(field)
    mobile?.dispose()
    const complete=moving&&moving.pieces[0].length&&moving.pieces[1].length
    mobile=surface(complete?moving:fixed,true)
    lastGap=gap
    lastMask=mask
   }
   stationary.update(0)
  },
  animate(stage){
   if(!offset)return
   const preview=stage>=0&&stage<.96
   const t=preview?Math.min(1,stage/.96):1
   const lift=Math.sin(t*Math.PI)*9
   mobile?.update(offset*t+lift,paint,preview)
  },
  invalidate(){lastGap=null},
  dispose(){
   stationary.dispose()
   mobile?.dispose()
   highlight.dispose()
   after.remove(group)
  }
 }
}

export function cutDisplay(after,frame,material,base){
 const original=after.geometry
 const profile=angleProfile(base,frame)
 const chin=chinProfile(base,frame)
 const curve=longCurveProfile(base,frame)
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
 const cheek=cheekDisplay(after,frame,base,material,capMaterial,traceMaterial)
 let useCurve=false,useCheek=false
 let shape,depth=0,mask,mesh,blocks,trace,chinMask,chinHeight=0,shorten,lower
 const caps=[]
 function clear(){
  // A cheek-only cut borrows both attributes from the uncut surface.
  // Disposing their GL buffers would leave its cached vertex bindings
  // pointing at old positions when a user switches back to width edits.
  if(mesh&&!shape){
   mesh.geometry.deleteAttribute('position')
   mesh.geometry.deleteAttribute('normal')
  }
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
  const faces=useCheek?cheek.rest:original.index.array
  if(amount||height){
   // Keep a band of intact bone between simultaneous chin and body cuts.
   const border=useCurve&&height?curve.map((score,i)=>chin[i]<height+3?40:score):useCurve?curve:profile
   shape=splitAngle(base,faces,border,depth,mask,chin,height,frame.x,false,useCurve)
   if(trim)lower=splitAngle(base,faces,border,0,null,chin,height-trim,frame.x)
  }
  if(!shape){
   if(useCheek){
    const geometry=new T.BufferGeometry()
    geometry.setIndex(new T.BufferAttribute(faces,1))
    for(const key of ['position','normal'])geometry.setAttribute(key,original.attributes[key])
    mesh=new T.Mesh(geometry,material)
    mesh.frustumCulled=false
    group.add(mesh)
    original.setDrawRange(0,0)
   }
   return
  }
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
  available:{curve:!!curve,malar:!!cheek},
  brushOffset:i=>useCheek?cheek.brushOffset(i):0,
  update(amount,paint,stage,active,settings,progress,centerMask,longCurve,shift,cheekMask){
   const {height,trim}=chinAmounts(frame,settings,progress)
   const forward=settings.forward*progress,length=settings.length*progress
   const separate=!!(cheek&&shift)
   if(depth!==amount||mask!==paint||height!==chinHeight||centerMask!==chinMask||trim!==shorten||useCurve!==longCurve||useCheek!==separate){
    useCurve=longCurve
    useCheek=separate
    build(amount,paint,height,centerMask,trim)
   }
   cheek?.update(shift,cheekMask)
   if(!shape){
    if(mesh)mesh.geometry.boundingSphere=null
    cheek?.animate(active==='cheek'?stage:-1)
    return
   }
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
   cheek?.animate(active==='cheek'?stage:-1)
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
  invalidate(key){
   if(key==='angle')depth=-1
   if(key==='cheek')cheek?.invalidate()
  },
  dispose(){clear();cheek?.dispose();capMaterial.dispose();traceMaterial.dispose()}
 }
}
