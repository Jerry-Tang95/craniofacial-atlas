// Scope storage to this deployment path. Explicit storage failures (private
// policies, quota, insecure contexts) are handled by the network-only path.
export function storageName(scope){
 return 'craniofacial-assets-v1:'+scope
}

export async function openStorage(scope){
 const name=storageName(scope)
 const cache=await caches.open(name)
 if(!globalThis.indexedDB||(await cache.keys()).length)return cache
 // Some persistent WebKit profiles resolve put() without retaining a byte.
 // Detect that exact case instead of assuming a browser family or version.
 const probe=new URL('index.html?atlas-probe='+performance.timeOrigin,scope)
 await cache.put(probe,new Response('ok'))
 if(await cache.match(probe)){
  await cache.delete(probe)
  return cache
 }
 return databaseCache(name)
}

// Just the four operations needed for verified same-origin public responses.
// This is not a general-purpose HTTP cache. Only successful full bodies from
// the build manifest and a verified HTML entry are passed in by the caller.
async function databaseCache(name){
 const db=await new Promise((resolve,reject)=>{
  const open=indexedDB.open(name,1)
  open.onupgradeneeded=()=>open.result.createObjectStore('files')
  open.onsuccess=()=>resolve(open.result)
  open.onerror=()=>reject(open.error)
  open.onblocked=()=>reject(Error('缓存数据库不可用'))
 })
 db.onversionchange=()=>db.close()
 function run(action,mode='readonly'){
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('files',mode)
   const request=action(tx.objectStore('files'))
   tx.oncomplete=()=>resolve(request.result)
   tx.onabort=()=>reject(tx.error)
  })
 }
 const key=input=>input.url||String(input)
 return {
  async put(input,response){
   // arrayBuffer() already decodes transport compression. Restoring gzip
   // or the wire length would describe the wrong representation.
   const headers=new Headers(response.headers)
   for(const name of ['content-encoding','content-length','transfer-encoding'])headers.delete(name)
   const entry={headers:Array.from(headers),data:await response.arrayBuffer()}
   await run(store=>store.put(entry,key(input)),'readwrite')
  },
  async match(input){
   const entry=await run(store=>store.get(key(input)))
   if(entry)return new Response(entry.data,{headers:entry.headers})
  },
  async keys(){return (await run(store=>store.getAllKeys())).map(url=>({url}))},
  delete(input){return run(store=>store.delete(key(input)),'readwrite')}
 }
}
