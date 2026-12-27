import {cacheGuide} from './offline.js'
import {inflateSync} from 'fflate'
import {anatomy,modeAssets} from './groups.mjs'
import {matches,publicFiles} from './files.mjs'
import {decodeModels,modelBytes,restoreModels} from './codec.mjs'

const $=id=>document.getElementById(id)
function readData(id){
 const node=$(id)
 const data=JSON.parse(node.textContent)
 node.remove()
 return data
}
const {release,files}=readData('atlasManifest')
const scope=new URL('./',location.href).href
const storage=publicFiles(scope)
const assets={models:{},texture:null}
const loaded=new Set()

// Only the public 96³ bone texture is generated. If the browser cannot run
// this Worker or produces even one different byte, fetch the original tile.
function generateTexture(){
 return new Promise((resolve,reject)=>{
  const url=URL.createObjectURL(new Blob([TEXTURE_SOURCE],{type:'text/javascript'}))
  let worker
  function finish(tile){
   clearTimeout(timer)
   worker?.terminate()
   URL.revokeObjectURL(url)
   if(tile instanceof Uint8Array)resolve(tile)
   else reject(Error('纹理计算不可用'))
  }
  const timer=setTimeout(finish,8000)
  try{
   worker=new Worker(url)
   worker.onmessage=event=>finish(event.data)
   worker.onerror=event=>{event.preventDefault();finish()}
  }catch{finish()}
 })
}
async function texture(){
 const asset=files.texture
 const saved=await storage.stored(asset)
 if(saved)return saved
 if(globalThis.crypto?.subtle&&asset.procedural){
  const tile=await generateTexture().catch(()=>null)
  if(tile&&await matches(tile,asset.hash)){
   await storage.save(asset,tile)
   return tile
  }
 }
 return storage.get(asset)
}
async function model(asset,options){
 if(globalThis.crypto?.subtle){
  if(asset.prepared){
   const saved=await storage.stored(asset.prepared)
   if(saved){
    try{
     const result=restoreModels(saved)
     options.progress(asset.size)
     return result
    }catch{}
   }
  }
  // A tab may outlive a deploy that changes only the compression format.
  // When the old block has gone, try its independently named original.
  const bytes=await storage.get(asset,options).catch(error=>{
   if(error.status!==404&&error.status!==410)throw error
  })
  if(bytes){
   try{
    const result=decodeModels(bytes),plain=modelBytes(result)
    if(await matches(plain,asset.decoded)){
     if(asset.prepared)void storage.save(asset.prepared,plain)
     return result
    }
   }catch{}
  }
 }
 // Original lossless blocks, decoded by the same path as the offline file.
 const raw=await storage.get(asset.original,{signal:options.signal})
 return JSON.parse(new TextDecoder().decode(inflateSync(raw)))
}

function meter(keys,barId,statusId){
 const sizes=new Map()
 const total=keys.reduce((sum,key)=>sum+files[key].size,0)
 const mb=n=>(n/1e6).toFixed(2)
 let last=-1
 function update(){
  // A cache hit can arrive before the parser reaches the progress bar.
  const bar=$(barId),status=$(statusId)
  if(!bar||!status)return
  let done=0
  for(const v of sizes.values())done+=v
  const pct=Math.floor(done*100/total)
  if(pct===last)return
  last=pct
  bar.max=total
  bar.value=done
  status.textContent=pct<100?'载入中 · '+mb(done)+' / '+mb(total)+' MB':'正在核对数据并准备画面…'
 }
 update()
 return key=>bytes=>{sizes.set(key,bytes);update()}
}
async function load(keys,signal,progress){
 const pieces=await Promise.all(keys.map(async key=>{
  const options={signal,progress:progress(key)}
  const asset=files[key]
  if(key==='ct')return new TextDecoder().decode(inflateSync(await storage.get(asset,options)))
  return model(asset,options)
 }))
 if(signal.aborted)return
 // Commit the entire request at once. A cancelled selection cannot inject
 // previously requested pieces into a different scene.
 keys.forEach((key,i)=>{
  if(key==='ct')$('ctWorker').textContent=pieces[i]
  else Object.assign(assets.models,pieces[i])
  loaded.add(key)
 })
}

let selection
function cancel(){
 selection?.abort()
 selection=null
 $('atlasLoad').removeAttribute('aria-busy')
 $('atlasLoad').close()
}
function choose(groups,title,enter){
 const todo=groups.filter(key=>!loaded.has(key))
 if(selection)cancel()
 if(!todo.length){enter();return}
 const dialog=$('atlasLoad'),status=$('loadInfo'),bar=$('loadProgress'),retry=$('loadRetry')
 const controller=selection=new AbortController()
 const signal=controller.signal
 dialog.setAttribute('aria-busy','true')
 dialog.oncancel=event=>{event.preventDefault();cancel()}
 $('loadCancel').onclick=cancel
 $('loadTitle').textContent='正在打开'+title
 status.textContent='正在读取本地缓存…'
 bar.hidden=false
 retry.hidden=true
 const show=()=>{if(!signal.aborted&&!dialog.open)dialog.showModal()}
 const timer=setTimeout(show,140)
 load(todo,signal,meter(todo,bar.id,status.id)).then(()=>{
  clearTimeout(timer)
  if(signal.aborted)return
  selection=null
  dialog.removeAttribute('aria-busy')
  dialog.close()
  enter()
 },()=>{
  clearTimeout(timer)
  if(signal.aborted)return
  show()
  controller.abort()
  dialog.removeAttribute('aria-busy')
  bar.hidden=true
  $('loadTitle').textContent=title+'暂时无法打开'
  status.textContent='所需资源尚未完整缓存。请检查网络后重试，当前视图已保留。'
  retry.hidden=false
  retry.onclick=()=>choose(groups,title,enter)
 })
}
function keepAvailable(){
 if(!isSecureContext)return
 let sw
 try{
  sw=navigator.serviceWorker
  if(!sw)return
  cacheGuide(scope,release,files,storage)
 }catch{return} // Browser policy can block access to the service worker getter.
 if(!navigator.onLine)return
 sw.addEventListener('message',event=>{
  if(event.data?.type==='atlas-update'&&event.data.release!==release){
   const toast=$('toast')
   const text='新版图谱已就绪，下次打开时使用'
   toast.textContent=text
   setTimeout(()=>{if(toast.textContent===text)toast.textContent=''},5000)
  }
 })
 sw.register(new URL('sw.js',scope),{scope,updateViaCache:'none'}).catch(()=>{})
}

async function prepare(){
 if(!globalThis.HTMLDialogElement||!globalThis.ResizeObserver||!globalThis.WebGL2RenderingContext)return
 const startup=new AbortController()
 const progress=meter(anatomy,'atlasProgress','atlasStatus')
 try{
  const [tile]=await Promise.all([texture(),load(anatomy,startup.signal,progress)])
  assets.texture=tile
 }finally{startup.abort()}
}
// Start during HTML parsing, while the rest of the application is arriving.
const ready=prepare()
ready.catch(()=>{}) // entry.js handles failures after the static handout has parsed.
document.currentScript.delivery={
 ready,keepAvailable,
 get assets(){
  if(!assets.anchors)assets.anchors=readData('atlasAnchors')
  return assets
 },
 mode(n,procedure,enter){choose(modeAssets(n,procedure),n===4?'外观模拟':'手术演示',enter)},
 ct(enter){choose(['ct'],'CT 解码程序',enter)}
}
