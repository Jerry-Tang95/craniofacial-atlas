export const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0)
export function volumeSpace({size,axes,spacing}){
 const half=size.map((n,i)=>(n-1)*spacing[i]/2)
 const extent=half.map((_,i)=>axes.reduce((s,a,j)=>s+Math.abs(a[i])*half[j],0))
 const stride=[1,size[0],size[0]*size[1]]
 const toIndex=p=>axes.map((a,i)=>Math.round((dot(a,p)+half[i])/spacing[i]))
 const indexOf=p=>{
  const q=toIndex(p)
  return q.some((v,i)=>v<0||v>=size[i])?-1:dot(q,stride)
 }
 return {extent,indexOf}
}
export function gridFor(volume,quality){
 const {extent}=volumeSpace(volume)
 const {size:[nx,ny,nz],pixels,spacing,axes}=volume
 const [ax,ay,az]=axes.map((a,i)=>a.map(v=>v/spacing[i]))
 const stride=nx*ny
 const step=Math.max(quality,Math.cbrt(8*extent.reduce((a,b)=>a*b,1)/14000000))
 const size=extent.map(v=>2*Math.ceil(v/step)+3)
 const origin=size.map(n=>-(n-1)*step/2)
 const [w,h,d]=size
 const values=new Float32Array(w*h*d)
 values.fill(NaN)
 const mix=(a,b,t)=>a+(b-a)*t
 // In axis-aligned scans the same source columns repeat on every row.
 // Preserve the full coordinate transform for rotated and oblique series.
 const aligned=!ax[1]&&!ax[2]&&!ay[0]&&!az[0]
 const columns=aligned?new Int32Array(w):null
 const fractions=aligned?new Float64Array(w):null
 let first=w,last=0
 if(aligned){
  for(let i=1;i<w-1;i++){
   const u=(nx-1)/2+(origin[0]+step*i)*ax[0]
   if(u<0||u>=nx-1)continue
   columns[i]=Math.floor(u)
   fractions[i]=u-columns[i]
   first=Math.min(i,first)
   last=i
  }
 }
 for(let k=1;k<d-1;k++){
  const z=origin[2]+step*k
  for(let j=1;j<h-1;j++){
   const y=origin[1]+step*j
   const ox=(nx-1)/2+y*ax[1]+z*ax[2]
   const oy=(ny-1)/2+y*ay[1]+z*ay[2]
   const oz=(nz-1)/2+y*az[1]+z*az[2]
   if(aligned){
    if(oy<0||oz<0||oy>=ny-1||oz>=nz-1)continue
    const b=Math.floor(oy),c=Math.floor(oz)
    const row=b*nx+c*stride,out=w*(j+h*k)
    const g=oy-b,t=oz-c
    for(let i=first;i<=last;i++){
     const n=row+columns[i],f=fractions[i]
     const top=mix(mix(pixels[n],pixels[n+1],f),mix(pixels[n+nx],pixels[n+nx+1],f),g)
     const bot=mix(mix(pixels[n+stride],pixels[n+stride+1],f),mix(pixels[n+stride+nx],pixels[n+stride+nx+1],f),g)
     values[out+i]=mix(top,bot,t)
    }
    continue
   }
   for(let i=1;i<w-1;i++){
    const x=origin[0]+step*i
    const u=ox+x*ax[0],v=oy+x*ay[0],t=oz+x*az[0]
    if(u<0||v<0||t<0||u>=nx-1||v>=ny-1||t>=nz-1)continue
    const a=Math.floor(u),b=Math.floor(v),c=Math.floor(t)
    const n=a+b*nx+c*stride
    const f=u-a,g=v-b
    const top=mix(mix(pixels[n],pixels[n+1],f),mix(pixels[n+nx],pixels[n+nx+1],f),g)
    const bot=mix(mix(pixels[n+stride],pixels[n+stride+1],f),mix(pixels[n+stride+nx],pixels[n+stride+nx+1],f),g)
    values[i+w*(j+h*k)]=mix(top,bot,t-c)
   }
  }
 }
 return {values,size,origin,step}
}
// A ring buffer stores only the active frontier. A flood fill over a
// 14-million-voxel grid no longer reserves 56 MB for each traversal.
function frontier(w,h){
 return {queue:new Uint32Array(4096),offsets:Int32Array.of(-1,1,-w,w,-w*h,w*h)}
}
function component(labels,work,start,label,mark=255){
 let {queue,offsets}=work
 let end=1,mask=queue.length-1
 queue[0]=start
 labels[start]=mark
 for(let i=0;i<end;i++){
  const n=queue[i&mask]
  for(let k=0;k<6;k++){
   const neighbor=n+offsets[k]
   if(labels[neighbor]!==label)continue
   labels[neighbor]=mark
   if(end-i>queue.length){
    const larger=new Uint32Array(queue.length*2),next=larger.length-1
    for(let j=i+1;j<end;j++)larger[j&next]=queue[j&mask]
    queue=work.queue=larger
    mask=next
   }
   queue[end++&mask]=neighbor
  }
 }
 return end
}
function filterComponents(labels,work,minimum){
 let largest=0
 const sizes=[]
 for(let i=0;i<labels.length;i++){
  if(labels[i]!==1)continue
  const count=component(labels,work,i,1)
  sizes.push(i,count)
  largest=Math.max(largest,count)
 }
 for(let k=0;k<sizes.length;k+=2){
  if(sizes[k+1]<largest*minimum)component(labels,work,sizes[k],255,0)
 }
 for(let i=0;i<labels.length;i++)if(labels[i]===255)labels[i]=1
}

export function boneLabels(grid,threshold,filter){
 const labels=new Uint8Array(grid.values.length)
 for(let i=0;i<labels.length;i++)if(grid.values[i]>=threshold)labels[i]=1
 if(filter)filterComponents(labels,frontier(grid.size[0],grid.size[1]),.025)
 return labels
}

// Keep the outside surface of the head. Air in the sinuses and the mouth
// must not produce a second, internal face or a visible copy of the skull.
export function skinLabels(grid,threshold,frame,hu){
 const {values,size:[w,h,d],origin,step}=grid
 if(!hu||!frame)return null
 const limit=-350
 let soft=0,bone=0
 const mask=new Uint8Array(values.length)
 for(let i=0;i<values.length;i++){
  const v=values[i]
  if(v>=limit){
   mask[i]=1
   if(v<threshold)soft++
   else bone++
  }
 }
 if(soft<bone*.6)return null
 const work=frontier(w,h)
 filterComponents(mask,work,1)
 const {x,z,width,front,depth}=frame
 // A truncated midface cannot provide a continuous external face surface.
 if(origin[2]+step*(d-2)<frame.division+80)return null
 const inGrid=(v,axis)=>Math.round((v-origin[axis])/step)
 const floor=Math.max(1,inGrid(z-width*.22,2))
 const top=Math.min(d-2,inGrid(z+width*1.18,2))
 const start=Math.max(1,inGrid(x-width*.33,0)),end=Math.min(w-2,inGrid(x+width*.33,0))
 const match=Math.min(h-2,inGrid(front+depth*.36,1))
 let covered=0,total=0
 for(let k=Math.max(floor,inGrid(z+width*.06,2));k<=top;k+=2){
  for(let i=start;i<=end;i+=2){
   let j=1
   while(j<match&&!mask[i+w*(j+h*k)])j++
   if(j===match)continue
   total++
   const index=i+w*(j+h*k)
   if(j<3||!Number.isFinite(values[index-w])||values[index-w]>=limit)return null
   if(values[index]<threshold)covered++
  }
 }
 if(total<((end-start)*(top-floor))*.12||covered<total*.75)return null
 component(mask,work,0,0,255)
 for(let i=0;i<mask.length;i++)mask[i]=mask[i]===255?0:1
 return mask
}


// There are only 256 possible corner masks in a binary voxel cell. Keep
// the historical axis and crossing order so vertex interpolation is identical.
const cellCases=Array.from({length:256},(_,bits)=>{
 const crossings=[]
 let indices=0
 for(let a=0;a<8;a++)for(let axis=0;axis<3;axis++){
  const flag=1<<axis,b=a|flag
  if(a&flag||(((bits>>a)^(bits>>b))&1)===0)continue
  crossings.push(a,b,axis)
  if(a===0)indices+=6
 }
 return {crossings,indices}
})
function boundaryCells(labels,w,h,d){
 const limit=1200000,layer=w*h
 let positions=new Uint32Array(Math.min(labels.length,65536))
 let masks=new Uint8Array(positions.length)
 let count=0,indices=0
 for(let z=0;z<d-1;z++)for(let y=0;y<h-1;y++){
  const start=w*y+layer*z,end=start+w-1
  for(let i=start;i<end;i++){
   const j=i+layer
   const bits=labels[i]|labels[i+1]<<1|labels[i+w]<<2|labels[i+w+1]<<3|
              labels[j]<<4|labels[j+1]<<5|labels[j+w]<<6|labels[j+w+1]<<7
   if(bits===0||bits===255)continue
   if(count===limit)throw Error('表面过于复杂，请选择快速预览后重新生成')
   if(count===positions.length){
    const more=new Uint32Array(Math.min(limit,count*2))
    more.set(positions)
    positions=more
    const next=new Uint8Array(more.length)
    next.set(masks)
    masks=next
   }
   positions[count]=i
   masks[count++]=bits
   indices+=cellCases[bits].indices
  }
 }
 return {positions,masks,count,indices}
}
export function surface(grid,labels,threshold,skin=false){
 const {size:[w,h,d],origin,step,values}=grid
 const layer=w*h,stride=[1,w,layer]
 const offsets=[0,1,w,w+1,layer,layer+1,layer+w,layer+w+1]
 // Count active cells once. Allocate transferable buffers at the exact
 // final size instead of duplicating millions of numbers in growing arrays.
 const {positions,masks,count,indices}=boundaryCells(labels,w,h,d)
 const vertices=new Float32Array(3*count),faces=new Uint32Array(indices)
 const cache=new Int32Array(layer*2)
 let out=0
 for(let vertex=0;vertex<count;vertex++){
  const i=positions[vertex],bits=masks[vertex],edges=cellCases[bits].crossings
  const z=Math.floor(i/layer),y=Math.floor((i-z*layer)/w),x=i-y*w-z*layer
  cache[i%(2*layer)]=vertex
  let sx=0,sy=0,sz=0
  for(let k=0;k<edges.length;k+=3){
   const u=edges[k],v=edges[k+1],axis=edges[k+2]
   const lo=values[i+offsets[u]],hi=values[i+offsets[v]]
   const t=!Number.isFinite(lo+hi)||hi===lo ? .5 : Math.max(.03,Math.min(.97,(threshold-lo)/(hi-lo)))
   sx+=(u&1)+(axis===0?t:0)
   sy+=((u>>1)&1)+(axis===1?t:0)
   sz+=(u>>2)+(axis===2?t:0)
   if(u!==0)continue
   const s=stride[(axis+1)%3],t2=stride[(axis+2)%3]
   const b=cache[(i-s)%(2*layer)],c=cache[(i-s-t2)%(2*layer)],e=cache[(i-t2)%(2*layer)]
   faces[out++]=vertex
   faces[out++]=bits&1?b:e
   faces[out++]=c
   faces[out++]=vertex
   faces[out++]=c
   faces[out++]=bits&1?e:b
  }
  const n=edges.length/3
  vertices[vertex*3]=origin[0]+step*(x+sx/n)
  vertices[vertex*3+1]=origin[1]+step*(y+sy/n)
  vertices[vertex*3+2]=origin[2]+step*(z+sz/n)
 }
 smooth(vertices,faces,step,skin)
 return {vertices,faces}
}

// Alternate smoothing and expansion to suppress voxel steps while keeping thin bone.
function smooth(vertices,faces,step,skin){
 const original=vertices.slice()
 const sums=new Float32Array(vertices.length)
 const weights=new Uint16Array(vertices.length/3)
 for(let i=0;i<faces.length;i++)weights[faces[i]]++
 const factors=skin?[.65,.6,.55,.5,.45,.4,.35,.3]:[.52,-.54,.48,-.5,.35]
 const tolerance=step*(skin?1.15:.55)
 for(const factor of factors){
  sums.fill(0)
  for(let i=0;i<faces.length;i+=3){
   const a=faces[i]*3,b=faces[i+1]*3,c=faces[i+2]*3
   for(let k=0;k<3;k++){
    const sum=vertices[a+k]+vertices[b+k]+vertices[c+k]
    sums[a+k]+=sum-vertices[a+k]
    sums[b+k]+=sum-vertices[b+k]
    sums[c+k]+=sum-vertices[c+k]
   }
  }
  for(let i=0;i<weights.length;i++){
   if(!weights[i])continue
   const at=3*i
   for(let k=at;k<at+3;k++){
    const delta=(sums[k]/(weights[i]*2)-vertices[k])*factor
    vertices[k]=Math.min(original[k]+tolerance,Math.max(original[k]-tolerance,vertices[k]+delta))
   }
  }
 }
}
