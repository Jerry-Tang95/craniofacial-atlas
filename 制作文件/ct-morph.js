const smooth=t=>{
 const s=Math.min(1,Math.max(0,t))
 return s*s*(3-2*s)
}
const bell=t=>Math.exp(-t*t)

// All coordinates are from this volume, in millimetres. These are visual
// contour controls, not osteotomies or estimates of a treatment response.
export function addDisplacement(result,vertices,frame,settings,skin,amount,mask){
 const {x:mid,z:base,width,depth,front,back,face,chin,division}=frame
 const {mode,lateral=0,arc=0,upper=0,lower=0,forward=0,length=0}=settings
 const scale=skin ? .76 : 1
 const spread=skin?1.26:1
 const height=division-base
 for(let i=0;i<vertices.length;i+=3){
  const factor=amount*(mask?1-mask[i/3]:1)
  const x=vertices[i]-mid,y=vertices[i+1],z=vertices[i+2]-base
  const lateralDistance=Math.abs(x)
  const sign=x<0?-1:1
  if(mode==='cheek'){
   const side=smooth((lateralDistance-face.width*.16)/(face.width*.28))
   const vertical=bell((z-frame.cheekHeight)/(width*.27*spread))
   const depthWeight=bell((y-frame.cheekDepth)/(depth*.67*spread))
   result[i]+=factor*sign*lateral*side*vertical*depthWeight*scale
  }else if(mode==='angle'){
   // Round the posterior corner in profile. The lower rim rises toward
   // the back while the posterior edge moves forward near the corner.
   const side=smooth((lateralDistance-width*.14)/(width*.32))
   const rear=(back-y)/depth
   const along=smooth(1-rear/(.74*spread))
   const rim=1-smooth((z-frame.cornerHeight)/(width*.48*spread))
   const below=smooth((z+width*.18)/(width*.25))
   const corner=side*along*rim*below*scale
   result[i+2]+=factor*arc*corner
   result[i+1]-=factor*arc*.72*corner*smooth(1-rear/(.58*spread))
   const vertical=bell((z-frame.cornerHeight)/(width*.29*spread))
   const depthWeight=bell((y-back+depth*.17)/(depth*.58*spread))
   result[i]+=factor*sign*lateral*side*vertical*depthWeight*below*scale
  }else if(mode==='chin'){
   const center=bell((vertices[i]-chin.x)/(width*.33*spread))
   const vertical=bell((z-width*.11)/(width*.2*spread))
   const depthWeight=bell((y-chin.front)/(depth*.39*spread))
   const strength=center*vertical*depthWeight*scale
   result[i+1]-=factor*forward*strength
   result[i+2]-=factor*length*strength
  }else if(mode==='jaw'){
   const depthWeight=1-smooth((y-front-depth*.5)/(depth*.54))
   const side=1-smooth((lateralDistance-width*.39)/(width*.34))
   // Allow the central incisor transition to follow a slanted contact.
   // Fade it out toward the sides and away from the dental region.
   const incisor=1-smooth((lateralDistance-12)/16)
   const offset=Math.max(-6,Math.min(6,y-frame.lowerEdge+1))
   const tilt=frame.inclination*incisor
   const distance=z-height-.85*tilt*offset
   // Keep ambiguous contacts neutral rather than applying the opposite jaw's
   // motion. A shared movement still carries the contact with both jaws.
   const uncertainty=tilt*(.8+smooth((lateralDistance-3)/2))
   const transition=smooth((distance+5)/10)
   const upperWeight=smooth((distance-uncertainty)/3)
   const lowerWeight=smooth((-distance-uncertainty)/3)
   const shared=upper*transition+lower*(1-transition)
   const boneMotion=upper*upperWeight+lower*lowerWeight+
    (1-upperWeight-lowerWeight)*(upper*lower>0?shared:0)
   // The outside surface spans both jaws. Use a wider continuous blend
   // across the lips instead of projecting the tooth contact onto the skin.
   const blend=smooth((z-height+13)/26)
   const movement=skin?upper*blend+lower*(1-blend):boneMotion
   const limit=1-smooth((z-height-width*.12)/(width*.33))
   const below=smooth((z+width*.22)/(width*.22))
   result[i+1]-=factor*movement*limit*depthWeight*side*below*scale
  }
 }
}
