import {deflateRawSync} from 'node:zlib'
import {unpack} from './assets.mjs'

// Separate the byte lanes of each float and delta-code triangle indices.
// No lossy mesh simplification, quantization or change to triangle order.
export function pack(base64,Type=Uint8Array){
 const original=Buffer.from(base64,'base64')
 const raw=Uint8Array.from(original)
 const stride=Type.BYTES_PER_ELEMENT
 if(Type===Uint16Array){
  const indices=new Uint16Array(raw.buffer)
  for(let i=indices.length-1;i>0;i--)indices[i]-=indices[i-1]
 }
 const lanes=Buffer.alloc(raw.length)
 for(let lane=0,k=0;lane<stride;lane++){
  for(let i=lane;i<raw.length;i+=stride)lanes[k++]=raw[i]
 }
 const compressed=deflateRawSync(lanes,{level:9})
 const prefix=Type===Uint16Array?'d':stride>1?'s':'z'
 const encoded=compressed.length<raw.length?prefix+compressed.toString('base64'):'r'+base64
 if(!original.equals(Buffer.from(unpack(encoded,Type).buffer)))throw Error('模型数据无损校验失败')
 return encoded
}

export function packModels(data){
 const types=[Float32Array,Float32Array,Uint16Array,null,Float32Array,Uint8Array]
 for(const [id,fields] of Object.entries(data)){
  data[id]=fields.map((value,i)=>typeof value==='string'?pack(value,types[i]):value)
 }
}
