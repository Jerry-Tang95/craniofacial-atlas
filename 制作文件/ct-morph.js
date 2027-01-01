const smooth=t=>{
 const s=Math.min(1,Math.max(0,t))
 return s*s*(3-2*s)
}
const bell=t=>Math.exp(-t*t)

// All coordinates are from this volume, in millimetres. These are visual
// contour controls, not osteotomies or estimates of a treatment response.
export function addDisplacement(result,vertices,frame,settings,skin,amount,mask){
 // On the bone layer chin movement is driven entirely by cutDisplay.
 if(!amount||(!skin&&(settings.mode==='chin'||settings.method==='malar')))return
 const {x:mid,z:base,width,depth,front,angleBack,face,chin,division}=frame
 const {mode,arc=0,upper=0,lower=0,forward=0,length=0}=settings
 const malar=settings.method==='malar'
 const lateral=malar?-settings.inset:settings.lateral||0
 const scale=skin ? .76 : 1
 const spread=skin?1.26:1
 const height=division-base
 const overlap=smooth((frame.edgeStep-3)/2)
 const shared=upper*lower>0?Math.sign(upper)*Math.min(Math.abs(upper),Math.abs(lower)):0
 // Leave enough transition width for the full 200% slider range.
 const cheekWidth=Math.max(face.width*.28,Math.abs(lateral)*4.1)
 const angleWidth=Math.max(width*.32,Math.abs(lateral)*5.6)
 const rimWidth=Math.max(width*.48,arc*7)
 const chinHeight=Math.max(width*.2,Math.abs(length)*3.4)
 const chinDepth=Math.max(depth*.39,Math.abs(forward)*3.6)
 const closing=Math.max(0,lower-upper)
 const strength=Math.max(Math.abs(upper),Math.abs(lower))
 const control=1/(1+Math.max(0,strength-(closing?3:4))*(closing>0 ? .65 : .15))
 for(let i=0;i<vertices.length;i+=3){
  const factor=amount*(mask?1-mask[i/3]:1)
  const x=vertices[i]-mid,y=vertices[i+1],z=vertices[i+2]-base
  const lateralDistance=Math.abs(x)
  const sign=x<0?-1:1
  if(mode==='cheek'){
   const side=smooth((lateralDistance-face.width*.16)/cheekWidth)
   const delta=y-frame.cheekDepth
   const profile=frame.cheekHeight+Math.min(0,delta)*frame.cheekSlope
   const vertical=bell((z-profile)/(face.width*(malar?.14:.215)*spread))
   const depthWeight=bell(delta/(face.width*(malar?.39:.57)*spread))
   result[i]+=factor*sign*lateral*side*vertical*depthWeight*scale
  }else if(mode==='angle'){
   // Round the posterior corner in profile. The lower rim rises toward
   // the back while the posterior edge moves forward near the corner.
   const side=smooth((lateralDistance-width*.14)/angleWidth)
   const angleDepth=angleBack-front
   const rear=(angleBack-y)/angleDepth
   const along=settings.method==='curve'?smooth(1-rear/(.98*spread)):smooth(1-rear/(.74*spread))
   const rim=1-smooth((z-frame.cornerHeight)/(rimWidth*spread))
   const below=smooth((z+width*.18)/(width*.25))
   const corner=skin?side*along*rim*below*scale:0
   result[i+2]+=factor*arc*corner
   result[i+1]-=factor*arc*.72*corner*smooth(1-rear/(.58*spread))
   const vertical=bell((z-frame.cornerHeight)/(width*.29*spread))
   const depthWeight=bell((y-angleBack+angleDepth*.17)/(angleDepth*.58*spread))
   result[i]+=factor*sign*lateral*side*vertical*depthWeight*below*scale
  }else if(mode==='chin'&&skin){
   const center=bell((vertices[i]-chin.x)/(width*.33*spread))
   const vertical=bell((z-width*.11)/(chinHeight*spread))
   const depthWeight=bell((y-chin.front)/(chinDepth*spread))
   const strength=center*vertical*depthWeight*scale
   result[i+1]-=factor*forward*strength
   result[i+2]-=factor*length*strength
  }else if(mode==='jaw'){
   const depthWeight=1-smooth((y-front-depth*.5)/(depth*.54))
   const side=1-smooth((lateralDistance-width*.39)/(width*.34))
   // Allow the central incisor transition to follow a slanted contact.
   // Fade it out toward the sides and away from the dental region.
   const incisor=1-smooth((lateralDistance-12)/16)
   const offset=Math.max(-6,Math.min(6,y-frame.lowerEdge+1+overlap*.3))
   const tilt=frame.inclination*incisor
   const arch=smooth((lateralDistance-3-overlap)/(4-overlap))
   const distance=z-height+tilt*((1.6-overlap)*arch-.9*offset)
   // Keep ambiguous contacts neutral rather than applying the opposite jaw's
   // motion. A shared movement still carries the contact with both jaws.
   const uncertainty=tilt*(.45+.11*overlap)*(1+.5*arch)
   const posterior=smooth((y-front-depth*.18)/(depth*.59))
   const contactWidth=2.5-1.75*tilt-.9*incisor*(1-frame.inclination)
   const falloff=contactWidth+posterior*5+Math.max(0,strength-4)*.35+Math.max(0,closing-8)*.2
   const lateralGuard=smooth((lateralDistance-width*.18)/(width*.21))
   const gate=(1-posterior*(1-control))*(1-lateralGuard*(1-control))
   const upperWeight=smooth((distance-uncertainty)/falloff)
   const lowerWeight=smooth((-distance-uncertainty)/falloff)
   // When both surfaces approach the contact, a sharp translation can
   // invert the local geometry. Limit only the closing component, using
   // the available distance along the sloping anterior profile.
   const gap=Math.max(0,Math.abs(distance)-uncertainty)
   const allowance=tilt>0?gap*.19/tilt:Infinity
   const upperMotion=upper<0?Math.max(upper,-allowance):upper
   const lowerMotion=lower>0?Math.min(lower,allowance):lower
   const boneMotion=upperMotion*upperWeight+lowerMotion*lowerWeight+
    (1-upperWeight-lowerWeight)*shared
   // The outside surface spans both jaws. Use a wider continuous blend
   // across the lips instead of projecting the tooth contact onto the skin.
   const blend=smooth((z-height+13)/26)
   const movement=skin?upper*blend+lower*(1-blend):boneMotion*gate
   const limit=1-smooth((z-height-width*.12)/(width*.33))
   const below=smooth((z+width*.22)/(width*.22))
   result[i+1]-=factor*movement*limit*depthWeight*side*below*scale
  }
 }
}
