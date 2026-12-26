import * as T from 'three'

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

// Each crossing is shared by its two adjacent triangles. The retained
// surface and the fragment use exactly the same boundary coordinates.
export function splitAngle(vertices,faces,scores,depth,mask){
 const distance=new Float32Array(scores.length)
 for(let i=0;i<scores.length;i++)distance[i]=scores[i]-depth*(mask?1-mask[i]:1)
 const edges=new Map(),crossings=[],kept=[],pieces=[[],[]],links=new Map()
 function crossing(a,b){
  const key=Math.min(a,b)*scores.length+Math.max(a,b)
  let id=edges.get(key)
  if(id===undefined){
   id=scores.length+crossings.length
   const t=distance[a]/(distance[a]-distance[b])
   crossings.push([a,b,Math.max(.00001,Math.min(.99999,t))])
   edges.set(key,id)
  }
  return id
 }
 for(let i=0;i<faces.length;i+=3){
  const a=faces[i],b=faces[i+1],c=faces[i+2]
  const count=(distance[a]<0)+(distance[b]<0)+(distance[c]<0)
  if(!count){kept.push(a,b,c);continue}
  const piece=pieces[vertices[3*(distance[a]<0?a:distance[b]<0?b:c)]>0?1:0]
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
  for(let j=2;j<outside.length;j++)kept.push(outside[0],outside[j-1],outside[j])
  for(let j=2;j<inside.length;j++)piece.push(inside[0],inside[j-1],inside[j])
  if(!links.has(border[0]))links.set(border[0],[])
  links.get(border[0]).push(border[1])
 }
 if(!crossings.length)return null
 const positions=new Float32Array(vertices.length+crossings.length*3)
 positions.set(vertices)
 interpolate(positions,crossings)
 const caps=[[],[]],rim=[]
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
  const cap=caps[positions[3*first]>0?1:0]
  for(const tri of T.ShapeUtils.triangulateShape(points,[]))cap.push(...tri.map(i=>loop[i]))
 }
 return {positions,crossings,kept,pieces,caps,rim}
}

function interpolate(array,crossings){
 let i=array.length-crossings.length*3
 for(const [a,b,t] of crossings){
  for(let j=0;j<3;j++)array[i++]=array[3*a+j]*(1-t)+array[3*b+j]*t
 }
}

export function angleDisplay(after,frame,material){
 const original=after.geometry
 const base=original.attributes.position.array.slice()
 const profile=angleProfile(base,frame)
 const capMaterial=new T.MeshStandardMaterial({color:0xc78358,side:T.DoubleSide,roughness:.85})
 const traceMaterial=new T.LineBasicMaterial({color:0x52ffdf,depthTest:true})
 const group=new T.Group()
 after.add(group)
 let shape,depth=0,mask,mesh,blocks,trace
 function clear(){
  for(const object of group.children)object.geometry.dispose()
  group.clear()
  original.setDrawRange(0,Infinity)
  shape=null
 }
 function build(amount,paint){
  clear()
  depth=amount
  mask=paint
  if(!amount)return
  shape=splitAngle(base,original.index.array,profile,depth,mask)
  if(!shape)return
  const pos=new T.BufferAttribute(shape.positions,3)
  const normal=new T.BufferAttribute(new Float32Array(shape.positions.length),3)
  function add(indices,mat,lines=false){
   const geometry=new T.BufferGeometry()
   geometry.setAttribute('position',pos)
   if(mat===material)geometry.setAttribute('normal',normal)
   geometry.setIndex(indices)
   const object=lines?new T.LineSegments(geometry,mat):new T.Mesh(geometry,mat)
   object.frustumCulled=false
   group.add(object)
   return object
  }
  original.setDrawRange(0,0)
  mesh=add(shape.kept,material)
  blocks=shape.pieces.map((indices,i)=>add(indices,material))
  trace=add(shape.rim,traceMaterial,true)
  trace.renderOrder=1
  for(const indices of shape.caps)add(indices,capMaterial)
 }
 return {
  update(amount,paint,stage){
   if(depth!==amount||mask!==paint)build(amount,paint)
   if(!shape)return
   const {position,normal}=mesh.geometry.attributes
   position.array.set(original.attributes.position.array)
   normal.array.set(original.attributes.normal.array)
   interpolate(position.array,shape.crossings)
   interpolate(normal.array,shape.crossings)
   position.needsUpdate=normal.needsUpdate=true
   for(const item of group.children)if(item.material===capMaterial)item.geometry.computeVertexNormals()
   const separation=Math.max(0,Math.min(1,(stage-.22)/.45))
   for(const [i,block] of blocks.entries()){
    block.visible=stage>=0&&stage<.86
    block.position.set((i?1:-1)*separation*7,separation*7,-separation*15)
   }
   trace.visible=true
  },
  invalidate(){depth=-1},
  dispose(){clear();capMaterial.dispose();traceMaterial.dispose()}
 }
}
