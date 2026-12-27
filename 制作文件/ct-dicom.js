import dicom from 'dicom-parser'
import {Decoder} from 'jpeg-lossless-decoder-js'
import openJPEG from '@cornerstonejs/codec-openjpeg/decodewasmjs'
import charLS from '@cornerstonejs/codec-charls/decodewasmjs'
import jpegWasm from '@cornerstonejs/codec-openjpeg/decodewasm'
import lsWasm from '@cornerstonejs/codec-charls/decodewasm'
import jpeg12 from '@cornerstonejs/codec-libjpeg-turbo-12bit/wasmjs'
import jpeg12Wasm from './node_modules/@cornerstonejs/codec-libjpeg-turbo-12bit/dist/libjpegturbo12wasm.wasm'

const prefix='1.2.840.10008.1.2'
const codecs=new Map([
 ['', '原始'],['.1','原始'],['.2','大端'],['.5','RLE'],
 ['.4.51','JPEG 12 位'],['.4.57','JPEG 无损'],['.4.70','JPEG 无损'],['.4.80','JPEG-LS'],
 ['.4.81','JPEG-LS'],['.4.90','JPEG 2000'],['.4.91','JPEG 2000']
])
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
const near=(a,b,t)=>a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<t)
function check(ok,reason){if(!ok)throw Error(reason)}
function values(ds,tag,count){
 const v=ds.string(tag)?.split('\\').map(Number)
 check(v?.length===count&&v.every(Number.isFinite),'切片空间信息缺失或不完整')
 return v
}
function readHeader(ds,file){
 const uid=ds.string('x0020000e')
 const syntax=ds.string('x00020010')
 const type=ds.string('x00080008')||''
 const modality=ds.string('x00080060')
 if(!uid||!ds.elements.x7fe00010||!['CT','XC','DX','OT'].includes(modality)||
    /LOCALIZER|SCOUT|PROJECTION|MIP|REFORMATTED|SECONDARY/i.test(type))return
 const format=syntax?.startsWith(prefix)?syntax.slice(prefix.length):null
 const count=Number(ds.string('x00280008')||1)
 const width=ds.uint16('x00280011'),height=ds.uint16('x00280010')
 const shared=ds.elements.x52009229?.items?.[0]?.dataSet
 const frames=ds.elements.x52009230?.items
 const bits=ds.uint16('x00280100'),stored=ds.uint16('x00280101')
 const signed=ds.uint16('x00280103')
 const photo=ds.string('x00280004')
 const common={uid,file,format,width,height,modality,bits,stored,signed,photo,
  study:ds.string('x0020000d'),reference:ds.string('x00200052'),
  number:ds.string('x00200011'),kernel:ds.string('x00181210'),
  loss:ds.string('x00282110')==='01'||['.4.51','.4.81','.4.91'].includes(format),
  count,instance:ds.string('x00080018')}
 check(codecs.has(format),'暂不支持此压缩编码，请导出未压缩或无损 DICOM')
 check(format!=='.4.51'||stored===12,'此 JPEG 扩展序列需要 12 位灰度')
 check(width>0&&height>0&&width<=4096&&height<=4096&&Number.isInteger(count)&&count>0&&count<=8192,'影像尺寸异常')
 check(ds.uint16('x00280002')===1&&/^MONOCHROME[12]$/.test(photo)&&bits===16&&stored>0&&stored<=16&&
  ds.uint16('x00280102')===stored-1&&[0,1].includes(signed),'需要 16 位单通道灰度 CT 影像')
 check(!frames||frames.length===count,'多帧信息不完整')
 const result=[]
 for(let frame=0;frame<count;frame++){
  const group=frames?.[frame]?.dataSet
  const seq=tag=>group?.elements[tag]?.items?.[0]?.dataSet||shared?.elements[tag]?.items?.[0]?.dataSet||ds
  const orientation=values(seq('x00209116'),'x00200037',6)
  const pos=values(seq('x00209113'),'x00200032',3)
  const spacing=values(seq('x00289110'),'x00280030',2).reverse()
  const scale=seq('x00289145')
  const slope=Number(scale.string('x00281053')??1),intercept=Number(scale.string('x00281052')??0)
  const hu=modality==='CT'&&scale.string('x00281054')==='HU'
  check(spacing.every(x=>x>0&&x<20)&&Number.isFinite(slope)&&slope>0&&Number.isFinite(intercept),'像素间距或灰度转换参数异常')
  result.push({...common,frame,pos,orientation,spacing,slope,intercept,hu,
   padding:ds[signed?'int16':'uint16']('x00280120')})
 }
 return result
}
function validate(frames){
 const first=frames[0],{width,height,orientation,spacing}=first
 const x=orientation.slice(0,3),y=orientation.slice(3),z=cross(x,y)
 check(Math.abs(dot(x,y))<.001&&[x,y,z].every(a=>Math.abs(dot(a,a)-1)<.002),'切片方向异常')
 check(frames.length>=3,'切片数不足，无法重建')
 check(frames.length*width*height<=2000000000,'序列超过 20 亿体素，请选择较小的重建序列')
 for(const f of frames){
  check(['width','height','modality','study','reference','photo','hu'].every(k=>f[k]===first[k])&&
   near(f.spacing,spacing,.0001)&&near(f.orientation,orientation,.0001),'序列内尺寸、方向或坐标系不一致')
  f.depth=dot(f.pos,z)
 }
 frames.sort((a,b)=>a.depth-b.depth)
 const gaps=frames.slice(1).map((f,i)=>f.depth-frames[i].depth)
 const dz=[...gaps].sort((a,b)=>a-b)[Math.floor(gaps.length/2)]
 check(dz>.001&&dz<20,'存在重复位置或切片间距异常')
 for(const [i,gap] of gaps.entries()){
  check(gap>.001,'存在重复切片，请检查是否混入其他重建')
  check(Math.abs(gap-dz)<Math.max(.01,dz*.04),'第 '+(i+1)+' 与 '+(i+2)+' 层之间间距异常，可能缺片')
  const delta=frames[i+1].pos.map((v,j)=>v-frames[i].pos[j])
  check(Math.hypot(dot(delta,x),dot(delta,y))<.05,'切片间存在横向偏移，需先校正扫描倾斜')
 }
 return {size:[width,height,frames.length],spacing:[...spacing,dz],axes:[x,y,z],
  hu:first.hu,loss:frames.some(f=>f.loss),inverse:first.photo==='MONOCHROME1'}
}

const headerBytes=64*1024
function readRange(file,start=0,end=file.size){
 return file.read?file.read(start,end):file.slice(start,end).arrayBuffer()
}
async function header(file,first){
 const limit=32*1024*1024
 let size=Math.min(file.size,headerBytes)
 while(true){
  const bytes=new Uint8Array(first||await readRange(file,0,size))
  first=null
  try{
   const ds=dicom.parseDicom(bytes,{untilTag:'x7fe00010'})
   if(ds.elements.x7fe00010||size===file.size)return ds
  }catch(error){
   if(size===file.size||size>=limit)throw error
  }
  check(size<limit,'DICOM 文件头过大')
  size=Math.min(file.size,limit,size*4)
 }
}
export async function indexFiles(files,progress){
 const groups=new Map()
 let skipped=0
 // Prefetch small headers in order. Larger headers still grow one at a
 // time, so a folder of enhanced multi-frame files cannot exhaust memory.
 const pending=new Map()
 function prefetch(i){
  const file=files[i]
  if(file)pending.set(i,readRange(file,0,Math.min(file.size,headerBytes)).catch(()=>null))
 }
 const ahead=6
 for(let i=0;i<ahead;i++)prefetch(i)
 for(const [i,file] of files.entries()){
  if(i%12===0)progress('识别影像 '+(i+1)+' / '+files.length)
  let uid
  try{
   const first=await pending.get(i)
   pending.delete(i)
   prefetch(i+ahead)
   if(!first){skipped++;continue}
   const ds=await header(file,first)
   uid=ds.string('x0020000e')
   const frames=readHeader(ds,file)
   if(!frames){skipped++;continue}
   if(!groups.has(uid))groups.set(uid,{frames:[]})
   groups.get(uid).frames.push(...frames)
  }catch(e){
   if(!uid){skipped++;continue}
   if(!groups.has(uid))groups.set(uid,{frames:[]})
   groups.get(uid).error=e instanceof Error?e.message:'文件损坏，无法读取'
  }
 }
 const series=[...groups.values()]
 for(const g of series){
  if(g.error)continue
  try{g.info=validate(g.frames)}catch(e){g.error=e.message}
 }
 return {series,skipped}
}

function rle(bytes,count){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
 check(view.getUint32(0,true)===2,'RLE 分段错误')
 const output=new Uint8Array(count*2)
 for(let part=0;part<2;part++){
  let i=view.getUint32(4+4*part,true),n=0
  const end=part===0?view.getUint32(8,true):bytes.length
  while(i<end&&n<count){
   const code=view.getInt8(i++)
   if(code===-128)continue
   const length=code<0?1-code:code+1
   check(n+length<=count&&i+(code<0?1:length)<=end,'RLE 数据损坏')
   for(let j=0;j<length;j++){
    output[2*n+1-part]=bytes[code<0?i:i++]
    n++
   }
   if(code<0)i++
  }
  check(n===count,'RLE 数据不完整')
 }
 return output
}
const modules={}
async function compressed(ds,pixel,f){
 let bytes
 if(f.count===1)bytes=dicom.readEncapsulatedPixelDataFromFragments(ds,pixel,0,pixel.fragments.length)
 else if(pixel.basicOffsetTable?.length===f.count)bytes=dicom.readEncapsulatedImageFrame(ds,pixel,f.frame)
 else if(pixel.fragments.length===f.count)bytes=dicom.readEncapsulatedPixelDataFromFragments(ds,pixel,f.frame,1)
 else throw Error('多帧压缩数据缺少帧索引')
 if(f.format==='.5')return rle(bytes,f.width*f.height)
 if(['.4.57','.4.70'].includes(f.format))return new Uint8Array(new Decoder().decompress(bytes.buffer,bytes.byteOffset,bytes.length))
 if(f.format==='.4.51'){
  modules.jpeg12??=jpeg12({wasmBinary:jpeg12Wasm})
  const lib=await modules.jpeg12
  const decoder=new lib.JPEGDecoder()
  try{
   decoder.getEncodedBuffer(bytes.length).set(bytes)
   decoder.decode()
   const info=decoder.getFrameInfo()
   check(info.width===f.width&&info.height===f.height&&info.componentCount===1&&info.bitsPerSample===12,'JPEG 图像尺寸或位深不符')
   const result=decoder.getDecodedBuffer()
   return new Uint8Array(result.buffer,result.byteOffset,result.byteLength).slice()
  }finally{decoder.delete()}
 }
 const ls=f.format.startsWith('.4.8')
 modules[ls]??=ls?charLS({wasmBinary:lsWasm}):openJPEG({wasmBinary:jpegWasm})
 const lib=await modules[ls]
 const decoder=ls?new lib.JpegLSDecoder():new lib.J2KDecoder()
 try{
  decoder.getEncodedBuffer(bytes.length).set(bytes)
  decoder.decode()
  const info=decoder.getFrameInfo()
  check(info.width===f.width&&info.height===f.height&&info.componentCount===1,'压缩图像尺寸不符')
  return decoder.getDecodedBuffer().slice()
 }finally{decoder.delete()}
}
export async function decodeSeries(group,progress){
 const {frames,info}=group
 const [width,height,depth]=info.size
 const count=width*height
 // Average complete source blocks, keeping only the reduced volume and one slice.
 let factor=1
 while(Math.ceil(width/factor)*Math.ceil(height/factor)*Math.ceil(depth/factor)>100000000)factor++
 const size=info.size.map(n=>Math.ceil(n/factor))
 const spacing=info.spacing.map(n=>n*factor)
 const plane=size[0]*size[1]
 const pixels=new Float32Array(plane*size[2])
 const sums=factor>1?new Float64Array(plane):null
 const weights=factor>1?new Uint32Array(plane):null
 // Map one source slice once instead of dividing every voxel in a large
 // sequence. Keep the same row-major accumulation order and edge weights.
 const cells=factor>1?new Uint32Array(count):null
 if(cells){
  for(let y=0;y<height;y++){
   const row=Math.floor(y/factor)*size[0]
   for(let x=0;x<width;x++)cells[y*width+x]=row+Math.floor(x/factor)
  }
 }
 let current,ds,low=Infinity,high=-Infinity
 for(const [i,f] of frames.entries()){
  if(i%8===0)progress('解码切片 '+(i+1)+' / '+frames.length+(factor>1?' · 分块降采样 ×'+factor:''))
  if(current!==f.file){
   current=f.file
   const large=current.size>256*1024*1024
   check(!large||['','.1','.2'].includes(f.format),'单个压缩文件超过 256 MB，请导出为分片序列')
   ds=large?await header(current):dicom.parseDicom(new Uint8Array(await readRange(current)))
  }
  const pixel=ds.elements.x7fe00010
  const offset=pixel.dataOffset+f.frame*count*2
  const raw=pixel.encapsulatedPixelData?await compressed(ds,pixel,f):current.size>256*1024*1024?
   new Uint8Array(await readRange(current,offset,Math.min(current.size,offset+count*2))):ds.byteArray.subarray(offset,offset+count*2)
  check(raw.length===count*2,'第 '+(i+1)+' 层像素数据长度错误')
  const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength)
  const mask=2**f.stored-1,sign=2**(f.stored-1)
  for(let j=0;j<count;j++){
   let value=view.getUint16(j*2,f.format!=='.2')&mask
   if(f.signed&&value>=sign)value-=mask+1
   if(value===f.padding){
    if(!sums)pixels[i*count+j]=NaN
    continue
   }
   value=value*f.slope+f.intercept
   if(sums){
    const cell=cells[j]
    sums[cell]+=value
    weights[cell]++
   }else pixels[i*count+j]=value
   low=Math.min(low,value)
   high=Math.max(high,value)
  }
  if(sums&&((i+1)%factor===0||i+1===depth)){
   const offset=Math.floor(i/factor)*plane
   for(let j=0;j<plane;j++)pixels[offset+j]=weights[j]?sums[j]/weights[j]:NaN
   sums.fill(0)
   weights.fill(0)
  }
 }
 check(Number.isFinite(low)&&high>low,'灰度范围异常，无法重建')
 return {...info,sourceSize:info.size,size,spacing,factor,pixels,low,high}
}
