import {inflateSync} from 'fflate'

// Each attribute is an independent, lossless block. Keep the fallback for
// browsers without typed-array Base64 methods, including offline WebViews.
function bytes(text){
 if(Uint8Array.fromBase64)return Uint8Array.fromBase64(text)
 const raw=atob(text),out=new Uint8Array(raw.length)
 for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i)
 return out
}
export function unpack(encoded,Type=Uint8Array){
 const packed=bytes(encoded.slice(1))
 if(encoded[0]==='r')return new Type(packed.buffer)
 const data=inflateSync(packed)
 if(encoded[0]==='z')return data
 // Restore the original byte order without rounding Float32 coordinates.
 const stride=Type.BYTES_PER_ELEMENT
 const raw=new Uint8Array(data.length)
 for(let lane=0,k=0;lane<stride;lane++){
  for(let i=lane;i<raw.length;i+=stride)raw[i]=data[k++]
 }
 const values=new Type(raw.buffer)
 if(encoded[0]==='d'){
  for(let i=1;i<values.length;i++)values[i]+=values[i-1]
 }
 return values
}

export function readAtlas(){
 const node=document.getElementById('data')
 const {data,anchors,texture}=JSON.parse(node.textContent)
 node.remove()
 return {models:data,anchors,texture:unpack(texture)}
}
