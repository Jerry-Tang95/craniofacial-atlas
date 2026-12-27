import {storageName} from './files.mjs'

// Attach after the atlas has registered its own help action. Checking storage
// and fetching optional assets are intentionally outside the startup path.
export function cacheGuide(scope,release,files,storage){
 const $=id=>document.getElementById(id)
 const sw=navigator.serviceWorker
 if(!sw)return
 const shell=new URL('index.html?atlas='+release,scope)
 const list=Object.values(files)
 document.addEventListener('click',event=>{
  if(!event.target.closest?.('#help')||!$('guideLesson'))return
  const dialog=$('reading')
  const panel=document.createElement('section')
  panel.id='cachePanel'
  panel.innerHTML='<h3>离线使用</h3><p role="status" id="cacheState">正在检查本机缓存…</p>'+
   '<progress id="cacheProgress" aria-label="缓存进度" hidden></progress>'+
   '<button type="button" id="cacheAll" hidden>缓存全部演示</button>'
  $('readingTitle').after(panel)
  const status=$('cacheState'),button=$('cacheAll'),bar=$('cacheProgress')
  let job,closed=false,version=0
  function leave(){
   closed=true
   job?.abort()
   dialog.removeEventListener('close',leave)
   sw.removeEventListener('controllerchange',changed)
   observer.disconnect()
  }
  const observer=new MutationObserver(()=>{if(!panel.isConnected)leave()})
  observer.observe($('modal'),{childList:true})
  dialog.addEventListener('close',leave)
  const changed=()=>{if(!job)inspect()}
  sw.addEventListener('controllerchange',changed)
  const sum=items=>items.reduce((n,file)=>n+file.size,0)
  async function inspect(note=''){
   const check=++version
   bar.hidden=button.hidden=true
   if(closed)return
   try{
    const store=await caches.open(storageName(scope))
    if(!sw.controller||!await store.match(shell))throw Error()
    const pending=await Promise.all(list.map(async file=>await storage.stored(file)?null:file))
    if(closed||check!==version)return
    const missing=pending.filter(Boolean)
    if(!missing.length){
     status.textContent='本版已缓存。断网可打开全部演示和 CT 导入，照片和个人影像不在缓存中。'
     return
    }
    status.textContent=note||'已用资源自动缓存。可提前下载其余演示和 CT 解码程序，不含个人照片或影像。'
    button.textContent='缓存全部演示 · '+(sum(missing)/1e6).toFixed(2)+' MB'
    button.hidden=false
    button.onclick=()=>download(missing)
   }catch{
    if(closed||check!==version)return
    status.textContent='本版离线缓存尚未就绪。请联网并允许网站存储，稍后重新打开使用说明。'
   }
  }
  async function download(items){
   let paused=false
   const controller=job=new AbortController()
   const signal=controller.signal
   let done=0,next=0
   bar.max=sum(items)
   bar.value=0
   bar.hidden=false
   button.textContent='暂停'
   button.onclick=()=>{paused=true;controller.abort()}
   status.textContent='正在缓存，关闭使用说明会暂停。'
   async function take(){
    while(!signal.aborted&&next<items.length){
     const file=items[next++]
     await storage.get(file,{signal})
     if(signal.aborted)return
     if(!await storage.stored(file))throw Error('缓存写入失败')
     done+=file.size
     bar.value=done
     status.textContent='已缓存 '+Math.round(done*100/bar.max)+'% · 关闭使用说明会暂停'
    }
   }
   let note='部分资源尚未保存，请检查网络和浏览器存储空间后继续。'
   try{
    await Promise.all([take(),take()])
   }catch{
    controller.abort()
   }
   if(paused)note='已暂停，继续时只下载剩余资源。'
   job=null
   await inspect(note)
  }
  inspect()
 })
}
