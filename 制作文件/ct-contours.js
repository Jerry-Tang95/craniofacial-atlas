// Work in the imported surface's physical coordinates (x lateral, y posterior,
// z superior). Re-measure each side after every reconstruction.
const clamp=(x,low,high)=>Math.max(low,Math.min(high,x))
function quantile(values,fraction){
 values.sort((a,b)=>a-b)
 return values[Math.floor(values.length*fraction)]
}

export function longCurveProfile(vertices,frame){
 const {x:mid,z:base,front,angleBack,width,division}=frame
 const scores=new Float32Array(vertices.length/3).fill(40)
 const length=angleBack-front
 const bins=24
 for(const side of [-1,1]){
  const rows=Array.from({length:bins},()=>[])
  const samples=[]
  for(let i=0;i<vertices.length;i+=3){
   const x=side*(vertices[i]-mid),t=(vertices[i+1]-front)/length,z=vertices[i+2]-base
   if(t<.16||t>1.06||x<width*(.11+.23*t)||x>width*.79||z< -1||z>division-base+17)continue
   samples.push(i)
   if(t<1)rows[Math.floor(t*bins)].push(z)
  }
  // Fit the inferior border to robust low points. Exclude the rising
  // posterior edge from smoothing and turn up into the ramus separately.
  const floor=rows.map(row=>row.length>6?quantile(row,.055):NaN)
  const anchors=[]
  for(let j=5;j<=21;j++){
   const band=floor.slice(j-1,j+2).filter(Number.isFinite)
   if(band.length>=2)anchors.push([j+.5,band.reduce((a,b)=>a+b)/band.length])
  }
  if(anchors.length<13||anchors[0][0]>8||anchors.at(-1)[0]<19)return null
  let index=1
  const heights=Array.from({length:bins+3},(_,j)=>{
   while(index<anchors.length-1&&anchors[index][0]<j)index++
   const [a,za]=anchors[index-1],[b,zb]=anchors[index]
   return za+(zb-za)*(j-a)/(b-a)
  })
  for(const i of samples){
   const t=(vertices[i+1]-front)/length,bin=t*bins,j=Math.floor(bin)
   const local=heights[j]+(heights[j+1]-heights[j])*(bin-j)
   const trend=heights[7]+(heights[20]-heights[7])*(bin-7)/13
   const bottom=local+.52*clamp(trend-local,-3,3)
   const x=side*(vertices[i]-mid)
   const taper=clamp((t-.22)/.62,0,1)
   const turn=Math.max(0,(t-.78)/.22)
   const weight=taper*(.69+.52*turn*turn)
   if(!weight)continue
   const z=vertices[i+2]-base
   const medial=Math.max(0,width*(.18+.18*t)-x)
   const height=z-bottom+medial*1.7+Math.max(0,.36-t)*10
   // Bound the anterior cut below the estimated dental contact.
   if(z>division-base-6&&t<.68)continue
   scores[i/3]=Math.max(.04,height)/weight
  }
 }
 return scores
}

// Locate the anterior prominence and the lateral bridge independently on
// each side. A missing bridge must never borrow the opposite cheek.
function measureCheek(v,frame,side){
 const {x,z,cheekDepth,cheekHeight,front,depth,face}=frame
 const band=[],points=[]
 for(let i=0;i<v.length;i+=3){
  const lateral=side*(v[i]-x),y=v[i+1],height=v[i+2]-z
  if(lateral<face.width*.22||y<front||y>front+depth*1.1||Math.abs(height-cheekHeight)>30)continue
  points.push(i)
  if(Math.abs(y-cheekDepth)<12&&Math.abs(height-cheekHeight)<10)band.push(lateral)
 }
 if(band.length<30)return null
 const width=quantile(band,.985)
 const anterior=[],arch=[]
 for(const i of points){
  const lateral=side*(v[i]-x),y=v[i+1],height=v[i+2]-z
  if(lateral>width*.62&&y<cheekDepth&&Math.abs(height-cheekHeight)<15)anterior.push(y)
  if(lateral>width*.86&&y>cheekDepth+5&&Math.abs(height-cheekHeight)<10)arch.push(y)
 }
 if(anterior.length<30||arch.length<25)return null
 const start=quantile(anterior,.025)
 const end=Math.min(front+depth*.92,quantile(arch,.88))
 if(end-start<25)return null
 const bridge=[],body=[]
 for(const i of points){
  const lateral=side*(v[i]-x),y=v[i+1],height=v[i+2]-z
  if(Math.abs(height-cheekHeight)>13)continue
  if(y<start+12&&lateral>width*.62)body.push(height)
  if(Math.abs(y-end)<4&&lateral>width*.88)bridge.push(height)
 }
 if(bridge.length<15||body.length<15)return null
 const rear=quantile(bridge,.5),corner=quantile(body,.36)
 return {points,width,start,end,rear,corner}
}

export function cheekProfile(vertices,faces,frame){
 const scores=new Float32Array(vertices.length/3).fill(40)
 const margin=new Float32Array(scores.length)
 const horizontal=new Float32Array(scores.length).fill(-40)
 for(const side of [-1,1]){
  const measured=measureCheek(vertices,frame,side)
  if(!measured)return null
  const {points,width,start,end,rear,corner}=measured
  for(const i of points){
   const x=side*(vertices[i]-frame.x),y=vertices[i+1],z=vertices[i+2]-frame.z
   const t=clamp((y-start)/(end-start),0,1)
   const height=z-corner-(rear-corner)*t
   // Two sloping limbs intersect on the body. Follow the bridge back to
   // the separate posterior cut, keeping the deep temporal surface out.
   const limb=width*.63+Math.max(.54*height,-.87*height)-x
   const arch=clamp((t-.12)/.52,0,1)
   const inner=width*(.56+.29*arch)-x
   const limit=Math.max(height-22+11*arch,-height-16+7*arch)
   horizontal[i/3]=Math.max(limb,inner)
   scores[i/3]=Math.max(horizontal[i/3],limit,y-end,start-6-y)
   margin[i/3]=1-arch
  }
 }
 // Discard disconnected islands in the sinus, orbit or temporal fossa.
 const parent=new Int32Array(scores.length).fill(-1)
 function root(i){
  while(parent[i]>=0)i=parent[i]
  return i
 }
 function join(a,b){
  if(scores[a]>=0||scores[b]>=0)return
  a=root(a);b=root(b)
  if(a===b)return
  if(parent[a]>parent[b])[a,b]=[b,a]
  parent[a]+=parent[b]
  parent[b]=a
 }
 for(let i=0;i<faces.length;i+=3){
  const a=faces[i],b=faces[i+1],c=faces[i+2]
  if(scores[a]>=0&&scores[b]>=0&&scores[c]>=0)continue
  join(a,b);join(b,c);join(c,a)
 }
 const largest=[-1,-1]
 for(let i=0;i<scores.length;i++){
  if(scores[i]>=0||parent[i]>=0)continue
  const side=Number(vertices[3*i]>frame.x)
  if(largest[side]<0||parent[i]<parent[largest[side]])largest[side]=i
 }
 if(largest.some(i=>i<0||parent[i]>-100))return null
 const ends=[[0,0],[0,0]]
 for(let i=0;i<scores.length;i++){
  if(scores[i]>=0)continue
  const side=Number(vertices[3*i]>frame.x)
  if(root(i)!==largest[side])scores[i]=40
  else if(margin[i]>.75)ends[side][0]++
  else if(margin[i]===0)ends[side][1]++
 }
 if(ends.some(pair=>pair.some(n=>n<12)))return null
 return {scores,margin,horizontal}
}
