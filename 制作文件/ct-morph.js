const smooth=t=>{
 const s=Math.min(1,Math.max(0,t))
 return s*s*(3-2*s)
}
const bell=t=>Math.exp(-t*t)

// All coordinates are from this volume, in millimetres. These are visual
// contour controls, not osteotomies or estimates of a treatment response.
export function displacement(vertices,frame,settings,skin){
 const {x:mid,z:base,width,depth,front,back,face,chin,division}=frame
 const {mode,lateral=0,upper=0,lower=0,forward=0,length=0}=settings
 const result=new Float32Array(vertices.length)
 const scale=skin ? .76 : 1
 const spread=skin?1.26:1
 const height=division-base
 for(let i=0;i<vertices.length;i+=3){
  const x=vertices[i]-mid,y=vertices[i+1],z=vertices[i+2]-base
  const lateralDistance=Math.abs(x)
  const sign=x<0?-1:1
  if(mode==='cheek'){
   const side=smooth((lateralDistance-face.width*.16)/(face.width*.28))
   const vertical=bell((z-width*.96)/(width*.27*spread))
   const depthWeight=bell((y-front-depth*.56)/(depth*.67*spread))
   result[i]=sign*lateral*side*vertical*depthWeight*scale
  }else if(mode==='angle'){
   const side=smooth((lateralDistance-width*.21)/(width*.25))
   const vertical=bell((z-width*.28)/(width*.29*spread))
   const depthWeight=bell((y-back+depth*.17)/(depth*.58*spread))
   result[i]=sign*lateral*side*vertical*depthWeight*scale
  }else if(mode==='chin'){
   const center=bell((vertices[i]-chin.x)/(width*.33*spread))
   const vertical=bell((z-width*.11)/(width*.2*spread))
   const depthWeight=bell((y-chin.front)/(depth*.39*spread))
   const strength=center*vertical*depthWeight*scale
   result[i+1]=-forward*strength
   result[i+2]=-length*strength
  }else if(mode==='jaw'){
   const depthWeight=1-smooth((y-front-depth*.5)/(depth*.54))
   const side=1-smooth((lateralDistance-width*.39)/(width*.34))
   const transition=smooth((z-height+width*.07)/(width*.14))
   const limit=1-smooth((z-height-width*.12)/(width*.33))
   result[i+1]=-(upper*transition*limit+lower*(1-transition))*depthWeight*side*scale
  }
 }
 return result
}
