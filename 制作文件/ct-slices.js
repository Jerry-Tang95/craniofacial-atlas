import {volumeSpace,contains} from './ct-volume.js'

const planes=[
 ['横断面',0,1,2,1,'右','左'],
 ['冠状面',0,2,1,-1,'右','左'],
 ['矢状面',1,2,0,-1,'前','后']
]
export function createSlices(volume,locate){
 const {extent,indexOf}=volumeSpace(volume)
 const holder=document.getElementById('ctPlanes')
 const panels=planes.map(([name,x,y,z,sign,left,right])=>{
  const panel=document.createElement('div')
  panel.className='ctPlane'
  panel.innerHTML='<canvas aria-label="'+name+'"></canvas><span>'+name+'</span>'
  holder.append(panel)
  const canvas=panel.firstChild
  const context=canvas.getContext('2d')
  let point,scale
  const pixel=event=>{
   const rect=canvas.getBoundingClientRect()
   const p=point.slice()
   p[x]=(event.clientX-rect.left-rect.width/2)/scale
   p[y]=sign*(event.clientY-rect.top-rect.height/2)/scale
   return p
  }
  canvas.onclick=e=>{
   const p=pixel(e)
   if(indexOf(p)>=0)locate(p,true)
  }
  canvas.onwheel=e=>{
   e.preventDefault()
   const p=point.slice()
   p[z]=Math.min(extent[z],Math.max(-extent[z],p[z]-Math.sign(e.deltaY)*Math.min(...volume.spacing)))
   locate(p,false)
  }
  return (cursor,threshold,regions,active)=>{
   point=cursor
   const w=canvas.width=canvas.clientWidth,h=canvas.height=canvas.clientHeight
   if(!w||!h)return
   scale=Math.min((w-10)/(2*extent[x]),(h-10)/(2*extent[y]))
   const image=context.createImageData(w,h)
   const p=point.slice()
   const selected=regions[active]
   const window=volume.hu?1800:volume.high-volume.low
   const level=volume.hu?400:(volume.high+volume.low)/2
   for(let j=0;j<h;j++){
    p[y]=sign*(j-h/2)/scale
    for(let i=0;i<w;i++){
     p[x]=(i-w/2)/scale
     const index=indexOf(p)
     if(index<0)continue
     const intensity=volume.pixels[index]
     if(!Number.isFinite(intensity))continue
     const v=255*Math.min(1,Math.max(0,(intensity-level)/window+.5))
     const gray=volume.inverse?255-v:v
     const at=4*(i+w*j)
     const bone=intensity>=threshold
     let moving=bone&&selected&&contains(selected,p)
     if(moving)for(const edit of selected.edits){
      if(Math.hypot(...p.map((n,k)=>n-edit.center[k]))<=edit.radius)moving=edit.add
     }
     image.data[at]=moving?255:bone?gray*.65:gray
     image.data[at+1]=moving?155:bone?gray*.65+85:gray
     image.data[at+2]=moving?64:bone?gray*.65+75:gray
     image.data[at+3]=255
    }
   }
   context.putImageData(image,0,0)
   const px=w/2+point[x]*scale,py=h/2+sign*point[y]*scale
   context.strokeStyle='#80f8efb0'
   context.beginPath()
   context.moveTo(0,py);context.lineTo(w,py)
   context.moveTo(px,0);context.lineTo(px,h)
   context.stroke()
   if(selected){
    const size=[selected.width,selected.depth,selected.height]
    const center=selected.center
    const ox=w/2+center[x]*scale,oy=h/2+sign*center[y]*scale
    const width=size[x]*scale,height=size[y]*scale
    context.strokeStyle='#ffbf7d'
    context.setLineDash([4,3])
    context.strokeRect(ox-width/2,oy-height/2,width,height)
    context.setLineDash([])
    if(z!==2){
     const tilt=x===0?selected.slopeX:selected.slopeY
     const cross=x===0?selected.slopeY:selected.slopeX
     const line=oy-scale*(selected.offset+(point[z]-center[z])*cross)
     context.beginPath()
     context.moveTo(ox-width/2,line+tilt*width/2)
     context.lineTo(ox+width/2,line-tilt*width/2)
     context.stroke()
    }
   }
   context.font='bold 12px sans-serif'
   context.fillStyle='#eaf7ff'
   context.shadowColor='black';context.shadowBlur=4
   context.fillText(left,6,h/2-6);context.fillText(right,w-18,h/2-6)
   context.fillText(z===2?'前':'上',w/2+5,w<155?27:14)
   panel.lastChild.textContent=name+'  '+point[z].toFixed(1)+' mm'
  }
 })
 return (cursor,threshold,regions,active)=>{
  panels.forEach(draw=>draw(cursor,threshold,regions,active))
  const value=volume.pixels[indexOf(cursor)]
  document.getElementById('ctPosition').textContent=cursor.map(v=>v.toFixed(1)).join(' / ')+' mm · '+(Number.isFinite(value)?Math.round(value)+(volume.hu?' HU':' 灰度'):'视野外')
 }
}
