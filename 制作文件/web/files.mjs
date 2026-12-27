// Both scopes handle only the site's own build artifacts. No file handles,
// user input, CT messages, photos, search queries or arbitrary URLs enter here.
export function storageName(scope){
 return 'craniofacial-assets-v1:'+scope
}
export async function matches(bytes,expected){
 if(!globalThis.crypto?.subtle)return false
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
 return hash.every((v,i)=>v===parseInt(expected.slice(i*2,i*2+2),16))
}
export function publicFiles(scope){
 const cache=(async()=>{
  try{return await caches.open(storageName(scope))}catch{return null}
 })()
 async function save(asset,bytes){
  try{
   const store=await cache
   if(store)await store.put(new URL(asset.path,scope),new Response(bytes))
  }catch{
   // Storage disabled or full: a verified network response is still usable.
  }
 }
 async function stored(asset){
  try{
   const store=await cache
   if(!store)return
   const url=new URL(asset.path,scope)
   const hit=await store.match(url)
   if(!hit)return
   const bytes=new Uint8Array(await hit.arrayBuffer())
   if(bytes.length===asset.size&&await matches(bytes,asset.hash))return bytes
   await store.delete(url)
  }catch{}
 }
 async function get(asset,{signal,progress}={}){
  const hit=await stored(asset)
  if(hit){
   progress?.(asset.size)
   return hit
  }
  const url=new URL(asset.path,scope)
  for(const policy of ['default','reload']){
   const response=await fetch(url,{signal,mode:'same-origin',redirect:'error',cache:policy})
   if(!response.ok)throw Object.assign(Error('图谱资源不可用 '+response.status),{status:response.status})
   const bytes=await stream(response,asset.size,progress)
   if(bytes.length===asset.size&&(!globalThis.crypto?.subtle||await matches(bytes,asset.hash))){
    if(!signal?.aborted)await save(asset,bytes)
    return bytes
   }
   // Retry a stale HTTP cache entry once without using that cached response.
  }
  throw Error('图谱资源校验失败')
 }
 return {get,stored,save}
}

async function stream(response,size,progress){
 if(!progress||!response.body?.getReader)return new Uint8Array(await response.arrayBuffer())
 const reader=response.body.getReader(),out=new Uint8Array(size)
 let at=0
 try{
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   if(at+value.length>size){await reader.cancel();return new Uint8Array(0)}
   out.set(value,at)
   at+=value.length
   progress(at)
  }
 }finally{reader.releaseLock()}
 return out.subarray(0,at)
}
