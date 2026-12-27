import {frontier} from './frontier.mjs'
import {deflateRawSync} from 'node:zlib'
import {decodeModels,coordinate,scales,modelBytes} from './codec.mjs'
import {predictNormals} from './normals.mjs'

const zig=x=>((x<<1)^(x>>31))>>>0
export function encodeModels(models){
 const parts=[]
 function integer(n){
  while(n>=128){parts.push((n&127)|128);n>>>=7}
  parts.push(n)
 }
 function words(lanes){
  for(let shift=0;shift<=24;shift+=8){
   for(const value of lanes)parts.push(value>>>shift&255)
  }
 }
 function raw(values){
  for(const v of new Uint8Array(values.buffer,values.byteOffset,values.byteLength))parts.push(v)
 }
 function positions(pos){
  const bits=new Uint32Array(pos.buffer)
  const predicted=new Float32Array(1),word=new Uint32Array(predicted.buffer)
  const delta=[],diff=[]
  for(let axis=0;axis<3;axis++){
   let prev=0
   for(let i=axis;i<pos.length;i+=3){
    const v=pos[i],u=Math.abs(v)
    const scaled=axis===1?u*100:u<1?u*100*scales[axis]:u<10?(90+u*10)*scales[axis]:(180+u)*scales[axis]
    // The integer stream has no -0. Predict from +0 and preserve its sign in diff.
    const q=Math.sign(v)*Math.round(scaled)||0
    delta.push(zig(q-prev))
    predicted[0]=coordinate(q,axis)
    diff.push(zig(bits[i]-word[0]))
    prev=q
   }
  }
  words(delta)
  words(diff)
 }
 function triangles(indices,vertices){
  const edges=frontier(vertices)
  let next=0
  function vertex(index,b,a=-1){
   if(index===next){integer(0);next++}
   else if(a>=0&&edges.out[a]===index)integer(1)
   else if(a>=0&&edges.into[b]===index)integer(2)
   else integer(3+zig(index-b))
  }
  for(let i=0;i<indices.length;i+=3){
   // Encode the most recent reversed edge and its rotation within the
   // current triangle. Keep the input order even on non-manifold faces.
   let best=Infinity,k=0
   for(let j=0;j<3;j++){
    const rank=edges.rank(indices[i+(j+1)%3],indices[i+j])
    if(rank<best){best=rank;k=j}
   }
   if(best===Infinity){
    integer(0)
    for(let j=0;j<3;j++)vertex(indices[i+j],indices[i+j-1]||0)
   }else{
    integer(1+best*3+k)
    vertex(indices[i+(k+2)%3],indices[i+(k+1)%3],indices[i+k])
   }
   edges.add(indices[i],indices[i+1],indices[i+2])
  }
 }
 const head=Object.entries(models).map(([id,[pos,,tri,caps,lines,shade]])=>
  [id,pos.length,tri.length,caps,lines.length,typeof shade==='number'?shade:shade?true:null])
 const metadata=Buffer.from(JSON.stringify(head))
 integer(metadata.length)
 raw(metadata)
 for(const [pos,norm,tri,,lines,shade] of Object.values(models)){
  positions(pos)
  triangles(tri,pos.length/3)
  const expected=new Uint32Array(norm.buffer)
  const prediction=new Uint32Array(predictNormals(pos,tri).buffer)
  const edits=[]
  let last=0
  for(let i=0;i<expected.length;i++){
   if(prediction[i]!==expected[i]){
    edits.push(i-last,(prediction[i]^expected[i])>>>0)
    last=i
   }
  }
  integer(edits.length/2)
  for(const n of edits)integer(n)
  raw(lines)
  if(shade instanceof Uint8Array)raw(shade)
 }
 const compressed=deflateRawSync(Buffer.from(parts),{level:9})
 if(!Buffer.from(modelBytes(decodeModels(compressed))).equals(modelBytes(models))){
  throw Error('在线模型无损校验失败 '+Object.keys(models)[0])
 }
 return compressed
}
