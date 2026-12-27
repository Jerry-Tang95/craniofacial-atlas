// The owning window reads only requested byte ranges. In some file://
// WebViews a cloned File cannot be opened in a Blob Worker. Transfer buffer
// ownership instead and keep all DICOM parsing and geometry in the Worker.
export function localFiles(files){
 const {port1,port2}=new MessageChannel()
 port1.onmessage=async({data:{id,index,start,end}})=>{
  if(!files)return
  try{
   const file=files[index]
   if(!file||start<0||end<start||end>file.size)throw Error('Invalid file range')
   const bytes=await file.slice(start,end).arrayBuffer()
   if(files)port1.postMessage({id,bytes},[bytes])
  }catch{
   if(files)port1.postMessage({id,error:true})
  }
 }
 return {
  sizes:files.map(file=>file.size),port:port2,
  close(){files=null;port1.onmessage=null;port1.close()}
 }
}

export function remoteFiles(port,sizes){
 const pending=new Map()
 let next=0
 port.onmessage=({data:{id,error,bytes}})=>{
  const job=pending.get(id)
  if(!job)return
  pending.delete(id)
  if(error)job.reject(Error('无法读取本地影像，请检查文件是否仍可访问。'))
  else job.resolve(bytes)
 }
 return sizes.map((size,index)=>({
  size,read(start,end){
   return new Promise((resolve,reject)=>{
    const id=++next
    pending.set(id,{resolve,reject})
    port.postMessage({id,index,start,end})
   })
  }
 }))
}
