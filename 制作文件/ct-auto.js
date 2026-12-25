
 // Measure a local coordinate system from the current scan, in LPS millimetres.
 // The resulting coordinates drive a continuous contour illustration only.
export function faceFrame(grid,labels){
 const {size:[w,h,d],step,origin}=grid
 const occupied=new Uint32Array(d)
 for(let i=0;i<labels.length;i++)if(labels[i])occupied[Math.floor(i/(w*h))]++
 const peak=Math.max(...occupied)
 const bottom=occupied.findIndex(n=>n>peak*.015)
 const top=occupied.findLastIndex(n=>n>peak*.015)
 const height=(top-bottom)*step
 if(bottom<0||height<105||height>320)return null
 function band(a,b){
  const xs=new Uint32Array(w),ys=new Uint32Array(h)
  let count=0
  for(let z=bottom+Math.round(a*height/step);z<=bottom+Math.round(b*height/step);z++){
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(!labels[x+w*(y+h*z)])continue
    xs[x]++;ys[y]++;count++
   }
  }
  if(!count)return null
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
 if(!chin||!jaw||!face)return null
 const width=jaw.width
 if(width<55||width>155||chin.width<12||chin.width>width*.83||
    jaw.depth<width*.45||chin.depth>jaw.depth*.75||face.width<width*1.05||
    Math.abs(chin.x-jaw.x)>width*.2||chin.front>jaw.front+jaw.depth*.3||
    jaw.back<chin.back+jaw.depth*.35)return null
 const z=origin[2]+bottom*step
 // Use the least dense anterior band to center the smooth jaw transition.
 let division=z+width*.5,minimum=Infinity
 for(let k=bottom+Math.round(width*.46/step);k<=bottom+Math.round(width*.57/step);k++){
  let count=0
  for(let y=0;y<h;y++){
   const position=origin[1]+step*y
   if(position<jaw.front||position>jaw.front+jaw.depth*.6)continue
   for(let x=0;x<w;x++){
    if(Math.abs(origin[0]+step*x-jaw.x)<width*.3)count+=labels[x+w*(y+h*k)]
   }
  }
  if(count<minimum){minimum=count;division=origin[2]+k*step}
 }
 return {x:jaw.x,z,division,width,depth:jaw.depth,front:jaw.front,back:jaw.back,chin,face}
}
