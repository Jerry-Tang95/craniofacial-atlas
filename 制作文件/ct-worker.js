import {indexFiles,decodeSeries} from './ct-dicom.js'
import {gridFor,classify,surfaces,envelope} from './ct-volume.js'
import {faceFrame,teachingPlan} from './ct-auto.js'

let series,grid
const progress=text=>postMessage({type:'progress',text})
self.onmessage=async ({data})=>{
 const {type,id}=data
 try{
  if(type==='index'){
   const result=await indexFiles(data.files,progress)
   series=result.series
   const options=series.map(({frames,info,error},i)=>{
    const f=frames[0]
    return {index:i,number:f?.number,modality:f?.modality,info,error,kernel:f?.kernel}
   })
   postMessage({id,options,skipped:result.skipped})
  }else if(type==='decode'){
   const volume=await decodeSeries(series[data.index],progress)
   grid=null
   postMessage({id,volume},[volume.pixels.buffer])
  }else if(type==='build'){
   const {volume,threshold,quality}=data
   let regions=data.regions,offsets
   if(volume){
    progress('按患者坐标重采样')
    grid=gridFor(volume,quality)
   }
   if(data.auto){
    progress('识别颌面轮廓，估算教学演示区域')
    const frame=faceFrame(grid,threshold,data.filter)
    const plan=teachingPlan(frame,data.auto.procedure,data.auto.parts)
    regions=plan.regions
    offsets=plan.offsets
   }
   progress('分离骨段')
   const {labels,counts,overlaps}=classify(grid,threshold,regions,data.filter)
   if(overlaps)throw Error('骨段选区重叠，请缩小选区或修正边界')
   if(counts.some(n=>n<8))throw Error('选区内骨量不足，请检查位置、截骨面和阈值')
   progress('生成骨面和截骨边界')
   const meshes=surfaces(grid,labels,threshold,regions.length+1)
   if(!meshes[0].faces.length)throw Error('没有可显示的剩余骨面，请检查阈值和选区')
   const combined=data.auto&&['jaw','cheek'].includes(data.auto.procedure)?envelope(grid,labels,threshold,offsets):null
   const buffers=combined?[...meshes,combined]:meshes
   postMessage({id,meshes,combined,counts,regions,offsets,step:grid.step},buffers.flatMap(m=>[m.vertices.buffer,m.faces.buffer,m.seams.buffer]))
  }
 }catch(e){
  postMessage({id,error:e instanceof Error?e.message:'影像处理失败，请核对文件和编码'})
 }
}
