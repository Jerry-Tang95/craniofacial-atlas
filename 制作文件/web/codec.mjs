import {frontier} from './frontier.mjs'
import {inflateSync} from 'fflate'
import {predictNormals} from './normals.mjs'

// Reversible position predictor. Residuals are differences of the IEEE bit
// patterns, so even a subnormal component or a signed zero is preserved.
// Source coordinates were scaled by 1000 and translated in prepare.py.
// Predict on the source's decimal grids, storing the full residual separately.
export const scales=[10000,100,1000]
export function coordinate(value,axis){
 if(axis===1)return Math.fround(Math.fround((value/100+.0012)/1000+1.5)*1000)-1500
 const m=Math.abs(value),k=scales[axis]
 const v=m<100*k?m/(k*100000):m<190*k?(m-90*k)/(k*10000):(m-180*k)/(k*1000)
 return Math.sign(value)*Math.fround(v)*1000
}

export const signed=value=>(value>>>1)^-(value&1)
function read(input){
 let at=0
 function integer(){
  let v=0
  for(let n=0;n<=28;n+=7){
   const b=input[at++]
   if(b===undefined)break
   v|=(b&127)<<n
   if(b<128)return v>>>0
  }
  throw Error('模型整数无效')
 }
 function bytes(count){
  if(at+count>input.length)throw Error('模型内容不完整')
  const result=input.slice(at,at+count)
  at+=count
  return result
 }
 function words(count){
  if(count*4>input.length-at)throw Error('模型字段不完整')
  const out=new Uint32Array(count)
  for(let shift=0;shift<=24;shift+=8){
   for(let i=0;i<count;i++)out[i]|=input[at++]<<shift
  }
  return out
 }
 function positions(count){
  const out=new Float32Array(count),bits=new Uint32Array(out.buffer)
  const delta=words(count),diff=words(count)
  let k=0
  for(let axis=0;axis<3;axis++){
   let q=0
   for(let i=axis;i<count;i+=3){
    q+=signed(delta[k])
    out[i]=coordinate(q,axis)
    bits[i]+=signed(diff[k++])
   }
  }
  return out
 }
 // A reversed boundary edge supplies two indices. If the third one closes
 // a neighbouring edge as well, use its known endpoint. Preserve winding.
 function triangles(count,vertices){
  const indices=new Uint16Array(count),edges=frontier(vertices)
  let next=0
  function vertex(b,a=-1){
   const code=integer()
   if(!code)return next++
   const index=code===1?edges.out[a]:code===2?edges.into[b]:b+signed(code-3)
   if(!(index>=0&&index<vertices))throw Error('模型顶点索引无效')
   return index
  }
  for(let i=0;i<count;i+=3){
   const cmd=integer()
   if(cmd){
    const k=(cmd-1)%3
    const edge=edges.at(Math.floor((cmd-1)/3))
    const a=edge&65535,b=edge>>>16
    indices[i+k]=a
    indices[i+(k+1)%3]=b
    indices[i+(k+2)%3]=vertex(b,a)
   }else{
    indices[i]=vertex(i?indices[i-1]:0)
    indices[i+1]=vertex(indices[i])
    indices[i+2]=vertex(indices[i+1])
   }
   edges.add(indices[i],indices[i+1],indices[i+2])
  }
  return indices
 }
 function model([id,count,faces,caps,lineCount,shade]){
  const pos=positions(count),tri=triangles(faces,count/3)
  const norm=predictNormals(pos,tri)
  const bits=new Uint32Array(norm.buffer)
  let last=0
  for(let n=integer();n>0;n--){
   last+=integer()
   if(last>=bits.length)throw Error('法线修正超出范围')
   bits[last]^=integer()
  }
  const lines=new Float32Array(bytes(lineCount*4).buffer)
  const fields=[pos,norm,tri,caps,lines]
  if(shade!=null)fields.push(shade===true?bytes(count/3):shade)
  return [id,fields]
 }
 const rows=JSON.parse(new TextDecoder().decode(bytes(integer())))
 const models=Object.fromEntries(rows.map(model))
 if(at!==input.length)throw Error('模型长度不匹配')
 return models
}
export function decodeModels(compressed){
 return read(inflateSync(compressed))
}

// Cover every decoded field, not only the visible triangles. Include vertex
// shadows, cap counts, outline coordinates and volume labels in the check.
export function modelBytes(models){
 const data=[],meta=[]
 let size=0
 for(const [id,fields] of Object.entries(models)){
  meta.push([id,fields.map(field=>{
   if(!ArrayBuffer.isView(field))return field
   const bytes=new Uint8Array(field.buffer,field.byteOffset,field.byteLength)
   data.push(bytes)
   size+=bytes.length
   return [field.constructor.name,bytes.length]
  })])
 }
 const head=new TextEncoder().encode(JSON.stringify(meta))
 const out=new Uint8Array(4+head.length+size)
 new DataView(out.buffer).setUint32(0,head.length,true)
 out.set(head,4)
 let index=4+head.length
 for(const item of data){out.set(item,index);index+=item.length}
 return out
}

// Only for the three immutable anatomy blocks. Call after checking the
// entire binary against the digest from the build. No user data is stored.
export function restoreModels(bytes){
 const size=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0,true)
 const head=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+size)))
 let at=4+size
 function field(value){
  if(!Array.isArray(value))return value
  const [type,n]=value
  const Type={Float32Array,Uint16Array,Uint8Array}[type]
  const data=bytes.slice(at,at+n)
  at+=n
  return new Type(data.buffer)
 }
 const models=Object.fromEntries(head.map(([id,row])=>[id,row.map(field)]))
 if(at!==bytes.length)throw Error('本机缓存长度异常')
 return models
}
