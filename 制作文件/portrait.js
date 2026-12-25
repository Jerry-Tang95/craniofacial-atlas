import * as T from 'three'

// Coordinates in the two orthographic reference views. The projections stay
// attached to the undeformed vertices as the surgical controls move the face.
export function shapePortrait(geometry,id){
 if(id==='1289'||id==='1340'){
  // A continuous curved surface behind the opening of each eyelid.
  const side=id==='1289'?1:-1
  geometry.copy(new T.PlaneGeometry(36,18,32,16))
  const p=geometry.attributes.position
  for(let i=0;i<p.count;i++){
   const x=p.getX(i),y=p.getY(i)
   p.setXYZ(i,side*30+x-.65,96+y,65.8-side*x*.31-y*.18-.013*x*x-.023*y*y)
  }
 }
 const position=geometry.attributes.position
 const original=position.clone()
 const smooth=T.MathUtils.smoothstep
 for(let i=0;i<position.count;i++){
  const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
  const cheek=smooth(z,0,52)
  const jaw=cheek*(1-smooth(y,18,76))*smooth(y,-12,5)
  const nose=Math.exp(-((x+.65)**2/280+(y-68)**2/430))*smooth(z,84,102)
  const lip=Math.exp(-((x+.65)**2/510+(y-35)**2/210))*smooth(z,72,86)
  const width=1-.065*cheek-.125*jaw-.04*nose
  const neck=(1-smooth(z,12,46))*(1-smooth(y,3,48))
  position.setXYZ(i,(x+.65)*(width-.16*neck)-.65,y+1.8*nose,z-5*nose-2.3*lip-2*jaw-8*neck)
 }
 geometry.setAttribute('portraitPoint',original)
 geometry.setAttribute('rest',position.clone())
 geometry.setAttribute('part',new T.BufferAttribute(new Float32Array(position.count).fill(id==='2813'?1:id==='2814'?2:id==='2810'?0:3),1))
 if(id!=='2810')geometry.setAttribute('color',new T.BufferAttribute(new Float32Array(position.count*3).fill(1),3))
}

export function portraitMaterial(dirty){
 const texture=new T.Texture(document.getElementById('portrait'))
 texture.colorSpace=T.SRGBColorSpace
 texture.anisotropy=4
 const image=texture.image
 function refresh(){texture.needsUpdate=true;dirty()}
 if(image.complete)refresh()
 else image.addEventListener('load',refresh,{once:true})
 const material=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
 material.onBeforeCompile=shader=>{
  shader.uniforms.portrait={value:texture}
  shader.vertexShader=`attribute vec3 portraitPoint;
   attribute float part;
   varying vec3 facePoint;
   varying vec3 faceNormal;
   varying float region;
   `+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   facePoint=portraitPoint;
   faceNormal=normalMatrix*normal;
   region=part;`)
  shader.fragmentShader=`uniform sampler2D portrait;
   varying vec3 facePoint;
   varying vec3 faceNormal;
   varying float region;
   vec3 photo(vec2 point){
    return texture2D(portrait,vec2(point.x/1774.,1.-point.y/887.)).rgb;
   }
   `+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   vec3 p=facePoint;
   float x=p.x+.65,y=p.y,z=p.z;
   float ax=abs(x);
   float fy=778.-3.55*y-.95*clamp(y-35.,0.,25.)-.15*clamp(y-65.,0.,31.);
   fy+=.7*max(y-96.,0.)-1.15*max(y-118.,0.);
   float fx=449.+3.4*x;
   float rim=1.-smoothstep(0.,65.,y);
   fx=449.+(fx-449.)*(1.-.18*rim);
   float maxWidth=140.+88.*smoothstep(0.,60.,y);
   vec3 front=photo(vec2(clamp(fx,449.-maxWidth,449.+maxWidth),clamp(fy,12.,872.)));
   float sx=1455.-4.2*z;
   float sy=778.-3.9*y;
   vec3 profile=photo(vec2(clamp(sx,1170.,1560.),clamp(sy,232.,864.)));
   float side=smoothstep(40.,63.,ax)*smoothstep(5.,40.,y);
   side=max(side,1.-smoothstep(5.,42.,z));
   vec3 skin=mix(front,profile,side);
   float neck=1.-smoothstep(12.,52.,z);
   vec3 neckTint=photo(vec2(1420.+x*.78-.35*z,790.-y*1.9));
   skin=mix(skin,neckTint,max(neck*(1.-smoothstep(32.,64.,y)),1.-smoothstep(-6.,4.,y)));
   float shade=(1.-smoothstep(12.,58.,z))*smoothstep(-30.,2.,y)*(1.-smoothstep(12.,52.,y));
   skin*=1.-.38*shade;
   float underside=(1.-smoothstep(4.,25.,y))*smoothstep(35.,65.,z)*(1.-smoothstep(70.,84.,z));
   skin*=1.-.22*underside;
   float hairline=1.-smoothstep(17.,55.,z);
   float hair=smoothstep(105.,138.,y)*hairline;
   if(region>.5&&region<1.5)hair=1.;
   float h=atan(ax,z)/3.14159;
   vec3 strands=photo(vec2(1300.+330.*h,120.+(205.-y)*1.15));
   vec3 crown=photo(vec2(449.+x*2.55,112.-(y-173.)*1.35));
   strands=mix(strands,crown,smoothstep(17.,58.,z)*smoothstep(142.,182.,y));
   float lateral=smoothstep(22.,60.,ax);
   float hairX=1450.-2.2*z;
   float hairY=620.-2.55*y;
   vec3 sideHair=photo(vec2(clamp(hairX,1235.,1660.),clamp(hairY,105.,355.)));
   strands=mix(strands,sideHair,lateral*smoothstep(58.,95.,y)*(1.-smoothstep(165.,210.,y)));
   strands*=.8+.2*smoothstep(38.,154.,y);
   skin=mix(skin,strands,hair);
   vec3 n=normalize(faceNormal);
   float light=.68+.31*max(dot(n,normalize(vec3(-.32,.45,.83))),0.);
   light+=.12*max(dot(n,vec3(.65,.2,.5)),0.);
   light*=.82+.18*smoothstep(-35.,-15.,y);
   diffuseColor.rgb*=skin*light;`)
 }
 return material
}
