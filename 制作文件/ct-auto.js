// The anterior profile avoids using the cervical spine as the base of the jaw.
export function faceFrame(grid,labels){
 const {size:[w,h,d],step,origin}=grid
 const plane=w*h
 const anterior=Math.floor(h*.68)
 const occupied=new Uint32Array(d)
 for(let z=0;z<d;z++){
  const offset=z*plane
  for(let i=0;i<anterior*w;i++)occupied[z]+=labels[offset+i]
 }
 const peak=Math.max(...occupied)
 const bottom=occupied.findIndex(n=>n>peak*.015)
 const top=occupied.findLastIndex(n=>n>peak*.015)
 const height=(top-bottom)*step
 if(bottom<0||height<105||height>320)return null
 function quantile(hist,axis,q){
  const total=hist.reduce((a,b)=>a+b,0)
  let count=0
  for(let i=0;i<hist.length;i++){
   count+=hist[i]
   if(count>=q*total)return origin[axis]+i*step
  }
 }
 function band(a,b){
  const xs=new Uint32Array(w),ys=new Uint32Array(h)
  for(let z=bottom+Math.round(a*height/step);z<=bottom+Math.round(b*height/step);z++){
   for(let y=0;y<anterior;y++)for(let x=0;x<w;x++){
    if(!labels[x+w*(y+h*z)])continue
    xs[x]++;ys[y]++
   }
  }
  if(!xs.some(Boolean))return null
  const left=quantile(xs,0,.99),right=quantile(xs,0,.01)
  const front=quantile(ys,1,.01),back=quantile(ys,1,.99)
  return {x:(left+right)/2,width:left-right,front,back,depth:back-front}
 }
 const chin=band(0,.045),jaw=band(.1,.18),face=band(.44,.58)
 if(!chin||!jaw||!face)return null
 const width=jaw.width
 if(width<55||width>155||chin.width<12||chin.width>width*.83||
    jaw.depth<width*.45||chin.depth>jaw.depth*.75||face.width<width*1.05||
    Math.abs(chin.x-jaw.x)>width*.2||chin.front>jaw.front+jaw.depth*.3||
    jaw.back<chin.back+jaw.depth*.35)return null
 const z=origin[2]+bottom*step
 // Locate a trough in the anterior dental profile independently of jaw width.
 const front=Math.min(chin.front,jaw.front)
 const counts=new Uint32Array(d)
 const start=bottom+Math.round(20/step),end=Math.min(top,bottom+Math.round(55/step))
 for(let k=start;k<=end;k++){
  for(let y=0;y<anterior;y++){
   if(origin[1]+step*y>front+20)continue
   for(let x=0;x<w;x++){
    if(Math.abs(origin[0]+step*x-chin.x)<10)counts[k]+=labels[x+w*(y+h*k)]
   }
  }
 }
 const radius=Math.max(1,Math.round(1.2/step))
 const profile=Array.from(counts,(_,k)=>counts.slice(Math.max(0,k-radius),k+radius+1).reduce((a,b)=>a+b,0))
 let level=0,best=0
 for(let k=start+2*radius;k<end-2*radius;k++){
  const center=profile[k]
  const before=Math.max(...profile.slice(Math.max(start,k-radius*4),k))
  const after=Math.max(...profile.slice(k+1,Math.min(end+1,k+radius*4)))
  const score=(Math.min(before,after)-center)/Math.max(1,before,after)
  if(center>0&&score>best){level=k;best=score}
 }

 if(!level)return null
 // A forward step in the incisor profile can hide the contact in the
 // projected density trough. Use the leading edge on either side of it.
 function incisorFront(k){
  const ys=new Uint32Array(h)
  for(let y=0;y<anterior;y++)for(let x=0;x<w;x++){
   if(Math.abs(origin[0]+step*x-chin.x)<10&&labels[x+w*(y+h*k)])ys[y]++
  }
  return quantile(ys,1,.02)
 }
 const lowerEdge=incisorFront(level-Math.round(5/step))
 const upperEdge=incisorFront(level+Math.round(2/step))
 const edgeStep=lowerEdge-upperEdge
 const inclination=Math.min(1,Math.max(0,edgeStep/1.8))
 const division=origin[2]+level*step-2.5*inclination
 // Measure the lateral posterior extent below the dental plane. Midline
 // vertebrae are excluded here, but remain visible in the original view.
 const posterior=new Uint32Array(h)
 for(let k=bottom+Math.round(20/step);k<=level;k++){
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   if(Math.abs(origin[0]+step*x-jaw.x)<width*.35)continue
   if(labels[x+w*(y+h*k)])posterior[y]++
  }
 }
 const back=quantile(posterior,1,.98)
 if(back-front<width*.45||back-front>width*1.5)return null
 const depth=back-front
 const angleHeights=new Uint32Array(d)
 const cheekHeights=new Uint32Array(d)
 const cheekDepths=new Uint32Array(h)
 const cheekWidths=new Uint32Array(w)
 const cheekSamples=[]
 for(let k=bottom;k<Math.min(top,bottom+Math.round(width*1.55/step));k++){
  const height=step*(k-bottom)
  for(let y=0;y<h;y++){
   const distance=origin[1]+step*y-front
   if(distance<depth*.12||distance>depth*1.2)continue
   for(let x=0;x<w;x++){
    if(!labels[x+w*(y+h*k)])continue
    const side=Math.abs(origin[0]+step*x-jaw.x)
    if(side>width*.35&&side<width*.71&&height<width*.83&&distance>depth*.85)angleHeights[k]++
    if(side>width*.45&&height>division-z+22&&distance<depth*.8){
     const bin=Math.round(side/step)
     cheekWidths[bin]++
     cheekSamples.push([bin,y,k])
    }
   }
  }
 }
 if(!angleHeights.some(Boolean)||!cheekSamples.length)return null
 const lateral=quantile(cheekWidths,0,.7)-origin[0]
 for(const [bin,y,k] of cheekSamples){
  if(bin*step<lateral)continue
  cheekHeights[k]++
  cheekDepths[y]++
 }
 const cornerHeight=quantile(angleHeights,2,.05)-z
 const cheekHeight=quantile(cheekHeights,2,.5)-z
 const cheekDepth=quantile(cheekDepths,1,.5)
 return {x:jaw.x,z,division,width,depth,front,back,chin,face,cornerHeight,cheekHeight,cheekDepth,inclination,lowerEdge}
}
