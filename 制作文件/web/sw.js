import {matches,publicFiles,storageName} from './files.mjs'

// Only serve the two public entry URLs. Hashed data blocks are loaded by
// the page itself, including on the first visit before there is a controller.
const {release,shell,core,paths}=ATLAS_MANIFEST
const scope=self.registration.scope
const index=new URL('index.html',scope).href
const key=new URL('index.html?atlas='+release,scope).href
const cacheName=storageName(scope)
const validURL=url=>url===scope||url===index

async function install(){
 const cache=await caches.open(cacheName)
 // Usually the first navigation is still in the browser's HTTP cache.
 // A new deployment can reach the CDN before the old entry has expired.
 let response=await fetch(scope,{cache:'force-cache',redirect:'error'})
 const correct=async()=>response.ok&&await matches(await response.clone().arrayBuffer(),shell)
 if(!await correct()){
  response=await fetch(key,{cache:'no-store',redirect:'error'})
  if(!await correct())throw Error('网页版本尚未同步')
 }
 const files=publicFiles(scope)
 await Promise.all(core.map(asset=>files.get(asset)))
 // Commit the new entry last. A failed or interrupted install must leave
 // the previous, working version available to the next navigation.
 await cache.put(key,response)
 await self.skipWaiting()
}
self.addEventListener('install',event=>event.waitUntil(install()))

async function activate(){
 const cache=await caches.open(cacheName)
 const keep=new Set(paths.map(path=>new URL(path,scope).href))
 keep.add(key)
 for(const request of await cache.keys()){
  if(!keep.has(request.url))await cache.delete(request)
 }
 await self.clients.claim()
 const clients=await self.clients.matchAll({type:'window'})
 for(const client of clients){
  if(validURL(client.url))client.postMessage({type:'atlas-update',release})
 }
}
self.addEventListener('activate',event=>event.waitUntil(activate()))

async function navigate(request){
 try{
  const cache=await caches.open(cacheName)
  const response=await cache.match(key)
  if(response&&await matches(await response.clone().arrayBuffer(),shell))return response
 }catch{}
 // Browsers can evict individual entries under storage pressure.
 const fresh=await fetch(request)
 try{
  if(fresh.ok&&await matches(await fresh.clone().arrayBuffer(),shell)){
   await (await caches.open(cacheName)).put(key,fresh.clone())
  }
 }catch{}
 return fresh
}
self.addEventListener('fetch',event=>{
 const {request}=event
 if(request.mode==='navigate'&&request.method==='GET'&&validURL(request.url)){
  event.respondWith(navigate(request))
 }
})
