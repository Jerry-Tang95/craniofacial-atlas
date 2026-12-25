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
 for(let k=1;k<d-1;k++){
  const z=origin[2]+step*k
  for(let j=1;j<h-1;j++){
   const y=origin[1]+step*j
   const ox=(nx-1)/2+y*ax[1]+z*ax[2]
   const oy=(ny-1)/2+y*ay[1]+z*ay[2]
   const oz=(nz-1)/2+y*az[1]+z*az[2]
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
function component(labels,queue,start,w,h,label,mark=255){
 let end=1
 queue[0]=start
 labels[start]=mark
 const neighbors=[-1,1,-w,w,-w*h,w*h]
 for(let i=0;i<end;i++){
  const n=queue[i]
  for(const delta of neighbors){
   const neighbor=n+delta
   if(labels[neighbor]===label){
    labels[neighbor]=mark
    queue[end++]=neighbor
   }
  }
 }
 return end
}
function filterComponents(labels,w,h,minimum){
 const queue=new Uint32Array(labels.length)
 let largest=0
 const sizes=[]
 for(let i=0;i<labels.length;i++){
  if(labels[i]!==1)continue
  const count=component(labels,queue,i,w,h,1)
  sizes.push([i,count])
  largest=Math.max(largest,count)
 }
 for(const [i,count] of sizes){
  if(count>=largest*minimum)continue
  component(labels,queue,i,w,h,255,0)
 }
 for(let i=0;i<labels.length;i++)if(labels[i]===255)labels[i]=1
}

export function boneLabels(grid,threshold,filter){
 const labels=new Uint8Array(grid.values.length)
 for(let i=0;i<labels.length;i++)if(grid.values[i]>=threshold)labels[i]=1
 if(filter)filterComponents(labels,grid.size[0],grid.size[1],.025)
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
 filterComponents(mask,w,h,1)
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
 const queue=new Uint32Array(mask.length)
 component(mask,queue,0,w,h,0,255)
 for(let i=0;i<mask.length;i++)mask[i]=mask[i]===255?0:1
 return mask
}


export function surface(grid,labels,threshold,skin=false){
 const {size:[w,h,d],origin,step,values}=grid
 const stride=[1,w,w*h]
 const offsets=Array.from({length:8},(_,i)=>(i&1)+((i>>1)&1)*w+(i>>2)*w*h)
 const edges=[]
 for(let a=0;a<8;a++)for(let axis=0;axis<3;axis++){
  if(!(a&(1<<axis)))edges.push([a,a|(1<<axis),axis])
 }
 const vertices=[],faces=[]
 const layer=w*h,cache=new Int32Array(layer*2)
 for(let z=0;z<d-1;z++)for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){
  const i=x+w*(y+h*z),base=labels[i]
  let uniform=true
  for(let a=1;a<8;a++)if(labels[i+offsets[a]]!==base){uniform=false;break}
  if(uniform)continue
  const vertex=vertices.length/3
  if(vertex>=1200000)throw Error('表面过于复杂，请选择快速预览后重新生成')
  cache[i%(2*layer)]=vertex
  let sx=0,sy=0,sz=0,n=0
  for(const [u,v,axis] of edges){
   if(labels[i+offsets[u]]===labels[i+offsets[v]])continue
   const lo=values[i+offsets[u]],hi=values[i+offsets[v]]
   const t=!Number.isFinite(lo+hi)||hi===lo ? .5 : Math.max(.03,Math.min(.97,(threshold-lo)/(hi-lo)))
   sx+=(u&1)+(axis===0?t:0)
   sy+=((u>>1)&1)+(axis===1?t:0)
   sz+=(u>>2)+(axis===2?t:0)
   n++
   if(u!==0)continue
   const s=stride[(axis+1)%3],t2=stride[(axis+2)%3]
   const b=cache[(i-s)%(2*layer)],c=cache[(i-s-t2)%(2*layer)],e=cache[(i-t2)%(2*layer)]
   if(base)faces.push(vertex,b,c,vertex,c,e)
   else faces.push(vertex,e,c,vertex,c,b)
  }
  vertices.push(origin[0]+step*(x+sx/n),origin[1]+step*(y+sy/n),origin[2]+step*(z+sz/n))
 }
 const mesh={vertices:new Float32Array(vertices),faces:new Uint32Array(faces)}
 smooth(mesh.vertices,mesh.faces,step,skin)
 return mesh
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
