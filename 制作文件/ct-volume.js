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
export function contains(region,p){
 const [x,y,z]=p.map((v,i)=>v-region.center[i])
 if(Math.abs(x)>region.width/2||Math.abs(y)>region.depth/2||Math.abs(z)>region.height/2)return false
 let dist=z-region.offset-x*region.slopeX-y*region.slopeY
 if(region.shape==='jaw'&&p[2]<=region.division)return false
 if(region.shape==='chin')dist+=region.height*.26*(2*x/region.width)**2
 if(region.shape==='angle')dist=Math.max(dist,z-region.offset-1.05*y-region.depth*.18)
 if(region.shape==='cheek'){
  const outward=Math.abs(x+region.center[0]-region.midline)
  const edge=region.width*.5
  if(outward<Math.abs(region.center[0]-region.midline)-edge*(.78-.38*(y/region.depth)**2))return false
  dist=Math.max(dist,z-region.offset-.18*y-.35*edge)
 }
 if(region.shape==='lower'&&y>0)dist+=Math.max(0,y-region.depth*.24)*.56
 return region.above?dist>=0:dist<=0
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
function filterComponents(labels,w,h){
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
  if(count>=largest*.025)continue
  component(labels,queue,i,w,h,255,0)
 }
 for(let i=0;i<labels.length;i++)if(labels[i]===255)labels[i]=1
}
function keepConnected(labels,grid,region,label){
 const {size:[w,h],origin,step}=grid
 const center=region.center.map((v,i)=>Math.round((v-origin[i])/step))
 const start=center[0]+w*(center[1]+h*center[2])
 if(labels[start]!==label)throw Error(region.name+'的种子点未落在选区骨面上，请重新定位或取消连通筛选')
 const queue=new Uint32Array(labels.length)
 component(labels,queue,start,w,h,label)
 for(let i=0;i<labels.length;i++){
  if(labels[i]===label)labels[i]=1
  else if(labels[i]===255)labels[i]=label
 }
}
export function classify(grid,threshold,regions,filter){
 const {values,size:[w,h],origin,step}=grid
 const labels=new Uint8Array(values.length)
 for(let i=0;i<values.length;i++)if(values[i]>=threshold)labels[i]=1
 if(filter)filterComponents(labels,w,h)
 const counts=regions.map(()=>0)
 let overlaps=0
 for(const [r,region] of regions.entries()){
  const label=r+2
  const half=[region.width/2,region.depth/2,region.height/2]
  const min=half.map((v,i)=>Math.max(1,Math.floor((region.center[i]-v-origin[i])/step)))
  const max=half.map((v,i)=>Math.min(grid.size[i]-2,Math.ceil((region.center[i]+v-origin[i])/step)))
  for(let z=min[2];z<=max[2];z++)for(let y=min[1];y<=max[1];y++)for(let x=min[0];x<=max[0];x++){
   const i=x+w*(y+h*z)
   if(!labels[i])continue
   const p=[origin[0]+x*step,origin[1]+y*step,origin[2]+z*step]
   if(!contains(region,p))continue
   let selected=true
   for(const brush of region.edits){
    if(Math.hypot(...p.map((v,j)=>v-brush.center[j]))<=brush.radius)selected=brush.add
   }
   if(!selected)continue
   if(labels[i]!==1){overlaps++;continue}
   labels[i]=label
  }
  if(region.connected)keepConnected(labels,grid,region,label)
 }
 for(const v of labels)if(v>1)counts[v-2]++
 return {labels,counts,overlaps}
}

// For the completed teaching view only, render the outer envelope of overlapping
// parts. The original labels and separate meshes remain available for comparison.
export function envelope(grid,labels,threshold,offsets){
 const {size:[w,h,d],step,values}=grid
 const merged=new Uint8Array(labels.length)
 const intensities=new Float32Array(labels.length)
 const shifts=offsets.map(offset=>offset.map(v=>Math.round(v/step)))
 let overlaps=0
 for(let i=0;i<labels.length;i++){
  const part=labels[i]
  if(!part)continue
  let target=i
  if(part>1){
   const [dx,dy,dz]=shifts[part-2]
   const x=i%w+dx,y=Math.floor(i/w)%h+dy,z=Math.floor(i/(w*h))+dz
   if(x<=0||x>=w-1||y<=0||y>=h-1||z<=0||z>=d-1)return null
   target=x+w*(y+h*z)
  }
  if(merged[target])overlaps++
  merged[target]=1
  intensities[target]=Math.max(intensities[target],values[i])
 }
 if(!overlaps)return null
 for(let i=0;i<labels.length;i++)if(!merged[i])intensities[i]=threshold-500
 return surfaces({...grid,values:intensities},merged,threshold,1)[0]
}

// Surface nets. Each boundary cube contributes a vertex for each adjacent bone label.
// The two sides of a cut share the same edge intersections.
export function surfaces(grid,labels,threshold,parts){
 const {size:[w,h,d],origin,step,values}=grid
 const stride=[1,w,w*h]
 const offsets=Array.from({length:8},(_,i)=>(i&1)+((i>>1)&1)*w+(i>>2)*w*h)
 const edges=[]
 for(let a=0;a<8;a++)for(let axis=0;axis<3;axis++){
  if(!(a&(1<<axis)))edges.push([a,a|(1<<axis),axis])
 }
 const meshes=Array.from({length:parts},()=>({vertices:[],faces:[],seams:[],cache:new Int32Array(w*h*2)}))
 const ids=new Uint8Array(8)
 const layer=w*h
 let total=0
 for(let z=0;z<d-1;z++)for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){
  const i=x+w*(y+h*z),base=labels[i]
  let uniform=true
  for(let a=1;a<8;a++)if(labels[i+offsets[a]]!==base){uniform=false;break}
  if(uniform)continue
  for(let a=0;a<8;a++)ids[a]=labels[i+offsets[a]]
  for(let a=0;a<8;a++){
   const label=ids[a]
   if(!label||ids.indexOf(label)!==a)continue
   const mesh=meshes[label-1]
   const vertex=mesh.vertices.length/3
   if(++total>1200000)throw Error('表面过于复杂，请提高骨阈值或选择快速预览')
   mesh.cache[i%(2*layer)]=vertex
   let sx=0,sy=0,sz=0,n=0,seam=false
   for(const [u,v,axis] of edges){
    if((ids[u]===label)===(ids[v]===label))continue
    if(ids[u]&&ids[v])seam=true
    const lo=values[i+offsets[u]],hi=values[i+offsets[v]]
    const t=ids[u]&&ids[v]||!Number.isFinite(lo+hi) ? .5 : Math.max(.03,Math.min(.97,(threshold-lo)/(hi-lo)))
    sx+=(u&1)+(axis===0?t:0)
    sy+=((u>>1)&1)+(axis===1?t:0)
    sz+=(u>>2)+(axis===2?t:0)
    n++
    if(u!==0)continue
    const s=stride[(axis+1)%3],t2=stride[(axis+2)%3]
    const b=mesh.cache[(i-s)%(2*layer)],c=mesh.cache[(i-s-t2)%(2*layer)],e=mesh.cache[(i-t2)%(2*layer)]
    if(ids[0]===label)mesh.faces.push(vertex,b,c,vertex,c,e)
    else mesh.faces.push(vertex,e,c,vertex,c,b)
   }
   mesh.vertices.push(origin[0]+step*(x+sx/n),origin[1]+step*(y+sy/n),origin[2]+step*(z+sz/n))
   mesh.seams.push(seam?1:0)
  }
 }
 return meshes.map(m=>{
  const vertices=new Float32Array(m.vertices),faces=new Uint32Array(m.faces),seams=new Uint8Array(m.seams)
  smooth(vertices,faces,seams,step)
  return {vertices,faces,seams}
 })
}

// Alternate smoothing and expansion to suppress voxel steps while keeping thin
// bone and the two sides of a cut in registration. Bound the display correction.
function smooth(vertices,faces,seams,step){
 const original=vertices.slice()
 const sums=new Float32Array(vertices.length)
 const weights=new Uint16Array(seams.length)
 for(let i=0;i<faces.length;i++)weights[faces[i]]++
 for(const factor of [.52,-.54,.48,-.5,.35]){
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
   if(!weights[i]||seams[i])continue
   const at=3*i
   for(let k=at;k<at+3;k++){
    const delta=(sums[k]/(weights[i]*2)-vertices[k])*factor
    vertices[k]=Math.min(original[k]+step*.55,Math.max(original[k]-step*.55,vertices[k]+delta))
   }
  }
 }
}
