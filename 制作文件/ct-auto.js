import {classify} from './ct-volume.js'

// Only for the teaching animation. Locate an approximate lower-face frame from
// the patient's bone occupancy. Reject volumes without enough geometric cues.
export function faceFrame(grid,threshold,filter,procedure,parts=[]){
 const {size:[w,h,d],step,origin}=grid
 const {labels}=classify(grid,threshold,[],filter)
 const occupied=new Uint32Array(d)
 for(let i=0;i<labels.length;i++)if(labels[i])occupied[Math.floor(i/(w*h))]++
 const peak=Math.max(...occupied)
 const bottom=occupied.findIndex(n=>n>peak*.015)
 const top=occupied.findLastIndex(n=>n>peak*.015)
 const height=(top-bottom)*step
 const fail=()=>{throw Error('无法可靠定位完整颌面轮廓。请检查扫描范围、头部方向和骨阈值。')}
 if(bottom<0||height<105||height>320)fail()
 function band(a,b){
  const xs=new Uint32Array(w),ys=new Uint32Array(h)
  let count=0
  for(let z=bottom+Math.round(a*height/step);z<=bottom+Math.round(b*height/step);z++){
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(!labels[x+w*(y+h*z)])continue
    xs[x]++;ys[y]++;count++
   }
  }
  if(!count)fail()
  function quantile(hist,axis,q){
   let total=0
   for(let i=0;i<hist.length;i++){
    total+=hist[i]
    if(total>=q*count)return origin[axis]+i*step
   }
  }
  const left=quantile(xs,0,.99),right=quantile(xs,0,.01)
  const front=quantile(ys,1,.01),back=quantile(ys,1,.99)
  return {x:(left+right)/2,width:left-right,front,back,depth:back-front}
 }
 const chin=band(0,.045),jaw=band(.1,.18),face=band(.29,.38)
 const width=jaw.width
 if(width<55||width>155||chin.width<12||chin.width>width*.78||
    jaw.depth<width*.45||chin.depth>jaw.depth*.7||face.width<width*1.08||
    Math.abs(chin.x-jaw.x)>width*.2||chin.front>jaw.front+jaw.depth*.3||
    jaw.back<chin.back+jaw.depth*.35)fail()
 const z=origin[2]+bottom*step
 // Find a shared dividing level in the anterior projection rather than
 // leaving an unmoved strip between independently sized jaw boxes.
 let division=z+width*.5,minimum=Infinity
 for(let k=bottom+Math.round(width*.46/step);k<=bottom+Math.round(width*.57/step);k++){
  let count=0
  for(let j=0;j<h;j++){
   const y=origin[1]+step*j
   if(y<jaw.front||y>jaw.front+jaw.depth*.6)continue
   for(let i=0;i<w;i++){
    if(Math.abs(origin[0]+step*i-jaw.x)<width*.3)count+=labels[i+w*(j+h*k)]
   }
  }
  if(count<minimum){minimum=count;division=origin[2]+k*step}
 }
 const frame={x:jaw.x,z,division,width,depth:jaw.depth,
  front:jaw.front,back:jaw.back,chin,face}
 if(procedure==='cheek'){
  frame.arches={}
  for(const name of parts){
   const side=name.startsWith('右')?-1:1
   frame.arches[side]=traceArch(grid,labels,frame,side)
  }
 }
 return frame
}

// Trace the lateral ridge independently on each side. The broad facial frame
// only limits the search; neither the opposite side nor the reference skull
// supplies the boundary. Require a visible gap to the medial bone.
function traceArch(grid,labels,frame,side){
 const {size:[w,h,d],origin,step}=grid
 const {width,depth,front,z,face}=frame
 const fail=()=>{throw Error((side>0?'左':'右')+'侧颧弓轮廓或与邻近骨骼的间隙不清，已停止自动演示。请检查原始切片。')}
 const start=Math.max(1,Math.floor((front+depth*.22-origin[1])/step))
 const end=Math.min(h-2,Math.ceil((front+depth*1.08-origin[1])/step))
 const low=Math.max(1,Math.floor((z+width*.76-origin[2])/step))
 const high=Math.min(d-2,Math.ceil((z+width*1.15-origin[2])/step))
 const ridge=[]
 for(let j=start;j<=end;j++){
  let outer=0,level=0
  for(let k=low;k<=high;k++){
   for(let i=side>0?w-2:1;i>0&&i<w-1;i-=side){
    const lateral=side*(origin[0]+step*i-face.x)
    if(lateral<width*.35)break
    if(!labels[i+w*(j+h*k)])continue
    if(lateral>outer){outer=lateral;level=k}
    break
   }
  }
  ridge.push({outer,level,y:origin[1]+j*step,j})
 }
 const peak=Math.max(...ridge.map(r=>r.outer))
 if(peak<width*.57||peak>width*1.1)fail()
 const center=ridge.findIndex(r=>r.outer>=peak*.97)
 const frontIndex=ridge.findIndex(r=>r.outer>=peak*.84)
 const rearIndex=ridge.findLastIndex(r=>r.outer>=peak*.96)
 if(frontIndex<0||center-frontIndex<4||rearIndex-center<4)fail()
 const samples=ridge.slice(frontIndex,rearIndex+1)
 const strip=[]
 let gaps=0
 for(const [i,r] of samples.entries()){
  if(r.outer<peak*.76||Math.abs(r.outer-samples[Math.max(0,i-1)].outer)>step*4)fail()
  const middle=i/(samples.length-1)
  const outer=r.outer
  const upper=origin[2]+step*r.level
  let separated=false
  const maxDepth=Math.round(width*.23/step)
  const first=Math.round((face.x+side*outer-origin[0])/step)
  let gap=0,seen=false
  for(let t=0;t<maxDepth;t++){
   const x=first-side*t
   if(x<0||x>=w)break
   if(labels[x+w*(r.j+h*r.level)]){
    if(gap>=2){separated=true;break}
    seen=true
   }else if(seen)gap++
  }
  if(middle>.35&&middle<.8&&(separated||gap>=3))gaps++
  const inset=width*(.085+.015*Math.max(0,1-2*middle))
  strip.push([outer-inset,upper])
 }
 if(gaps<samples.length*.22)fail()
 const base=origin[2]+step*low
 const ceiling=origin[2]+step*high
 const y0=samples[0].y,y1=samples.at(-1).y
 return {center:[face.x+side*peak*.91,(y0+y1)/2,(base+ceiling)/2],
  span:[peak*.4,y1-y0+step,ceiling-base+step],profile:{y0,step,strip,side,base,ceiling}}
}
export function teachingPlan(frame,procedure,parts){
 const {x,z,width,depth,front,back,chin,face}=frame
 const regions=[],offsets=[]
 for(const name of parts){
  const side=name.startsWith('右')?-1:1
  let center,span,move,slopeY=0,slopeX=0,shape=procedure,profile
  if(procedure==='chin'){
   center=[chin.x,chin.front+chin.depth*.14,z+width*.145]
   span=[width*.7,depth*.73,width*.4]
   slopeY=-.22
   move=[0,-4,-2]
  }else if(procedure==='angle'){
   center=[x+side*width*.41,back-depth*.26,z+width*.29]
   span=[width*.48,depth*.73,width*.67]
   slopeY=.54
   move=[side*10,6,-9]
  }else if(procedure==='cheek'){
   const arch=frame.arches[side]
   if(!arch)throw Error('当前影像缺少颧弓轮廓，请重新识别')
   center=arch.center
   span=arch.span
   profile=arch.profile
   move=[-side*3,0,0]
  }else if(name==='上颌'){
   center=[x,front+depth*.31,z+width*.735]
   span=[width*.95,depth*.87,width*.62]
   move=[0,-4,0]
  }else{
   shape='lower'
   center=[x,front+depth*.39,frame.division]
   span=[width*1.2,depth*1.05,width*1.1]
   move=[0,3,0]
  }
  const [w,d,h]=span.map(Math.round)
  regions.push({name,shape,profile,division:frame.division,midline:face.x,center,width:w,depth:d,height:h,offset:0,slopeX,slopeY,
   above:false,connected:false,edits:[],placed:true})
  offsets.push(move)
 }
 return {regions,offsets}
}
