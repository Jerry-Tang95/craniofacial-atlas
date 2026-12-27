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
 let top=occupied.length-1
 while(top>=0&&occupied[top]<=peak*.015)top--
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
 // A recessed upper edge can place the trough inside the lower crown.
 // Refine it at the steepest posterior step in the central profile.
 let contact=level
 if(!inclination){
  const sample=Math.max(1,Math.round(1/step))
  let jump=0
  for(let k=level-sample*3;k<=level+sample*4;k++){
   const delta=incisorFront(k+sample)-incisorFront(k-sample)
   if(delta>jump){jump=delta;contact=k}
  }
 }
 const division=origin[2]+contact*step-2.5*inclination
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
 // In a tilted scan the rear edge of the ramus can sit above the
 // anterior contact. Measure it separately from the dental depth.
 const rear=new Uint32Array(h)
 for(let k=level+1;k<=Math.min(top,level+Math.round(12/step));k++){
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const side=Math.abs(origin[0]+step*x-jaw.x)
   if(side>width*.35&&side<width*.71&&labels[x+w*(y+h*k)])rear[y]++
  }
 }
 const angleBack=rear.some(Boolean)?Math.max(back,Math.min(back+12,quantile(rear,1,.98))):back
 const angleHeights=new Uint32Array(d)
 const cheekHeights=new Uint32Array(d)
 const cheekDepths=new Uint32Array(h)
 // Restrict the search to the midface before measuring lateral prominence.
 // The wider vault above the temporal region would otherwise dominate.
 const cheekWidths=new Uint32Array(w)
 const upper=Math.min(top,bottom+Math.round((division-z+75)/step))
 for(let k=bottom;k<upper;k++){
  const height=step*(k-bottom)
  for(let y=0;y<h;y++){
   const distance=origin[1]+step*y-front
   if(distance<depth*.12||distance>depth*1.2)continue
   for(let x=0;x<w;x++){
    if(!labels[x+w*(y+h*k)])continue
    const side=Math.abs(origin[0]+step*x-jaw.x)
    if(side>width*.35&&side<width*.71&&height<width*.83&&distance>(angleBack-front)*.85)angleHeights[k]++
    if(side>width*.35&&height>division-z+22&&distance<depth*.8)cheekWidths[Math.round(side/step)]++
   }
  }
 }
 if(!angleHeights.some(Boolean)||!cheekWidths.some(Boolean))return null
 const lateral=quantile(cheekWidths,0,.985)-origin[0]-4
 for(let k=level+Math.ceil(22/step);k<upper;k++){
  for(let y=0;y<h;y++){
   const distance=origin[1]+step*y-front
   if(distance<depth*.12||distance>depth*.8)continue
   for(let x=0;x<w;x++){
    if(Math.abs(origin[0]+step*x-jaw.x)<lateral||!labels[x+w*(y+h*k)])continue
    cheekHeights[k]++
    cheekDepths[y]++
   }
  }
 }
 if(!cheekHeights.some(Boolean))return null
 const cornerHeight=quantile(angleHeights,2,.05)-z
 const cheekHeight=quantile(cheekHeights,2,.5)-z
 const cheekDepth=quantile(cheekDepths,1,.5)
 // Use the anterior cheek profile to follow the sloping arch in a
 // tilted scan. Use the median of the anterior band to ignore outliers.
 const forwardHeights=new Uint32Array(d)
 const forwardDepths=new Uint32Array(h)
 for(let k=level+Math.ceil(22/step);k<upper;k++){
  if(Math.abs(origin[2]+step*k-z-cheekHeight)>18)continue
  for(let y=0;y<h;y++){
   const offset=cheekDepth-origin[1]-step*y
   if(offset<8||offset>35)continue
   for(let x=0;x<w;x++){
    if(Math.abs(origin[0]+step*x-jaw.x)<face.width*.42||!labels[x+w*(y+h*k)])continue
    forwardHeights[k]++
    forwardDepths[y]++
   }
  }
 }
 let cheekSlope=0
 if(forwardHeights.some(Boolean)){
  const rise=cheekHeight+z-quantile(forwardHeights,2,.5)
  const run=cheekDepth-quantile(forwardDepths,1,.5)
  cheekSlope=Math.min(.4,Math.max(0,rise/run))
 }
 return {x:jaw.x,z,division,width,depth,front,back,angleBack,chin,face,cornerHeight,cheekHeight,cheekDepth,cheekSlope,inclination,lowerEdge,edgeStep}
}
