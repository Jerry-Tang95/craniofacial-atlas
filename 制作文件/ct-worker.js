
import {remoteFiles} from './ct-io.js'
import {indexFiles,decodeSeries} from './ct-dicom.js'
import {gridFor,boneLabels,skinLabels,surface} from './ct-volume.js'
import {faceFrame} from './ct-auto.js'

let series,grid,volume,source
const progress=text=>postMessage({type:'progress',text})
self.onmessage=async ({data})=>{
 const {type,id}=data
 try{
  if(type==='index'){
   source=data.port
   const result=await indexFiles(remoteFiles(source,data.sizes),progress)
   series=result.series
   const options=series.map(({frames,info,error},i)=>{
    const f=frames[0]
    return {index:i,number:f?.number,modality:f?.modality,info,error,kernel:f?.kernel}
   })
   postMessage({id,options,skipped:result.skipped})
  }else if(type==='decode'){
   volume=await decodeSeries(series[data.index],progress)
   source.close()
   series=source=null // Release per-frame metadata and stop reading after decoding.
   grid=null
   const {size,sourceSize,spacing,factor,hu,low,high,loss}=volume
   postMessage({id,volume:{size,sourceSize,spacing,factor,hu,low,high,loss}})
  }else if(type==='build'){
   const {threshold,quality}=data
   if(data.refresh||!grid){
    progress('按患者坐标重采样')
    grid=gridFor(volume,quality)
   }
   progress('重建骨骼与颌面轮廓')
   const labels=boneLabels(grid,threshold,data.filter)
   const frame=faceFrame(grid,labels)
   const bone=surface(grid,labels,threshold)
   if(!bone.faces.length)throw Error('没有可显示的骨面，请检查阈值')
   let skin=null
   if(frame&&volume.hu){
    progress('检查面部软组织覆盖范围')
    const outside=skinLabels(grid,threshold,frame,volume.hu)
    if(outside)skin=surface(grid,outside,-350,true)
   }
   const buffers=[bone,skin].filter(Boolean).flatMap(m=>[m.vertices.buffer,m.faces.buffer])
   postMessage({id,bone,skin,frame,step:grid.step},buffers)
  }
 }catch(e){
  postMessage({id,error:e instanceof Error?e.message:'影像处理失败，请核对文件和编码'})
 }
}
