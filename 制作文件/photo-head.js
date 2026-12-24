import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
const clamp=T.MathUtils.clamp
const smooth=T.MathUtils.smoothstep
const mix=T.MathUtils.lerp
const gaussian=(x,w)=>Math.exp(-x*x/(w*w))
function linear(keys,y){
 let i=1
 while(i<keys.length-1&&keys[i][0]<y)i++
 const [a,v]=keys[i-1],[b,w]=keys[i]
 return mix(v,w,clamp((y-a)/(b-a),0,1))
}
// Find the silhouette against a plain background. When contrast is weak
// the fitted head uses the reference proportions and manually placed marks.
function outline(photo,front){
 const {canvas:c,dir,points}=photo
 const w=c.width,h=c.height
 const pixels=c.getContext('2d').getImageData(0,0,w,h).data
 const bg=[0,1,2].map(k=>(pixels[k]+pixels[(w-1)*4+k])/2)
 const foreground=(x,y)=>{
  const i=(y*w+x)*4
  return Math.hypot(pixels[i]-bg[0],pixels[i+1]-bg[1],pixels[i+2]-bg[2])>43
 }
 const edges=[]
 for(let y=0;y<h;y++){
  let a=0,b=w-1
  while(a<w-2&&!(foreground(a,y)&&foreground(a+1,y)&&foreground(a+2,y)))a++
  while(b>2&&!(foreground(b,y)&&foreground(b-1,y)&&foreground(b-2,y)))b--
  edges.push(a<b?[a/w,b/w]:null)
 }
 const top=edges.findIndex(v=>v&&v[1]-v[0]>.11)/h
 const valid=top>=.005&&top<.24
 const lip=points[2][1]
 const height=clamp((lip-(valid?top:.06))/.59,.45,1.45)
 const start=lip-.59*height
 const row=(t,which,spread=3)=>{
  const y=Math.round((start+t*height)*h)
  const values=[]
  for(let k=-spread;k<=spread;k++){
   const v=edges[y+k]
   if(v)values.push(v[which])
  }
  return values.sort((a,b)=>a-b)[Math.floor(values.length/2)]
 }
 const faceX=front?points[2][0]:dir<0?0:1
 function sample(t,x){
  const y=clamp(Math.round((start+t*height)*h),0,h-1)
  const px=clamp(Math.round(x*w),0,w-1)
  if(!valid||foreground(px,y))return [x,1-(start+t*height)]
  for(let j=1;j<.17*h;j++){
   const up=y-j,down=y+j
   if(up>=0&&foreground(px,up))return [x,1-(up-2)/h]
   if(down<h&&foreground(px,down))return [x,1-(down+2)/h]
  }
  return [x,1-(start+t*height)]
 }
 return {w,h,dir,points,valid,height,start,faceX,row,sample}
}
function profile(info,t){
 const {dir,faceX,points,w,h,height,row,valid}=info
 const edge=dir<0?0:1
 const x=row(t,edge,2)
 const fallback=linear([[0,.04],[.1,.21],[.22,.29],[.37,.32],[.43,.31],[.49,.34],[.54,.39],[.58,.34],[.62,.36],[.65,.35],[.7,.34],[.755,.3],[.8,.16],[.88,.09]],t)
 const scale=w/(h*height)
 const depth=x===undefined?0:Math.abs(x-faceX)*scale
 const ear=clamp(Math.abs(points[1][0]-faceX)*scale,.23,.42)
 const origin=ear+.045
 const d=origin-depth
 return valid&&d>-.03&&d<.47?Math.max(.015,d):fallback
}
function headGeometry(photos){
 const [front,left,right]=photos.map((p,i)=>outline(p,i===0))
 const scale=front.w/(front.h*front.height)
 const rows=190,cols=224
 const coords=[],uvFront=[],uvSide=[],blend=[],indices=[],weights=[]
 const mouth=front.points[2][0]
 const widths=[],depths=[]
 for(let i=0;i<=rows;i++){
  const t=i/rows*.91
  const a=front.row(t,0,5),b=front.row(t,1,5)
  const fallback=linear([[0,.02],[.08,.16],[.2,.219],[.37,.235],[.5,.211],[.6,.184],[.7,.154],[.78,.11],[.9,.15]],t)
  const width=(b-a)*scale*.5
  const valid=front.valid&&width>.02&&width<.32
  let x=valid?width:fallback
  // Ears project outside the cheek contour in the frontal photograph.
  x-=.018*gaussian(t-.405,.071)
  x=mix(x,Math.min(x,.145),smooth(t,.72,.82))
  widths.push(Math.max(.01,x))
  depths.push((profile(left,t)+profile(right,t))*.5)
 }
 const smoothRow=(values,i,r)=>{
  let sum=0,count=0
  for(let j=-r;j<=r;j++){
   const w=1-Math.abs(j)/(r+1)
   sum+=values[clamp(i+j,0,rows)]*w
   count+=w
  }
  return sum/count
 }
 for(let i=0;i<=rows;i++){
  const t=i/rows*.91
  const width=smoothRow(widths,i,7)
  const peak=smoothRow(depths,i,3)
  const base=smoothRow(depths,i,13)
  const nose=gaussian(t-.47,.07)
  const lips=gaussian(t-.59,.048)
  const frontDepth=base-.054*nose-.018*lips
  const headRadius=linear([[0,.018],[.05,.135],[.1,.175],[.22,.215],[.39,.21],[.49,.205],[.62,.16],[.77,.14],[.9,.145]],t)
  for(let j=0;j<=cols;j++){
   const theta=j/cols*Math.PI*2
   const s=Math.sin(theta),c=Math.cos(theta)
   const ax=Math.abs(s)
   const face=smooth(c,0,.75)
   const cheek=gaussian(t-.49,.09)*gaussian(ax-.68,.25)*face
   const eye=gaussian(t-.38,.032)*gaussian(ax-.41,.17)*face
   const brow=gaussian(t-.337,.024)*gaussian(ax-.44,.23)*face
   const bridge=gaussian(t-.437,.085)*gaussian(ax,.14)*face
   const mouthShape=gaussian(t-.59,.043)*gaussian(ax,.28)*face
   const chin=gaussian(t-.697,.054)*gaussian(ax,.27)*face
   const ear=gaussian(t-.43,.065)*gaussian(c+.13,.16)
   const narrowing=1-.16*gaussian(t-.695,.074)*face
   let x=s*width*narrowing+s*.016*ear
   let z=c>0?frontDepth*Math.pow(c,.79):headRadius*c
   z+=.015*cheek-.014*eye+.008*brow+.014*bridge+.008*mouthShape+.008*chin
   z+=(peak-frontDepth-.014*gaussian(t-.437,.085)-.008*lips-.008*gaussian(t-.697,.054))*gaussian(ax,.135+.13*lips+.12*chin)*face
   z=mix(z,z*.68-.045,smooth(t,.72,.83))
   z=mix(z,-.025,smooth(.052-t,0,.052))
   if(i===0){x=0;z=0}
   const side=s>0?left:right
   const uvX=mouth+x/scale
   const uvY=front.start+t*front.height
   const sideScale=side.w/(side.h*side.height)
   const center=side.points[1][0]-side.dir*.045/sideScale
   const sx=center+side.dir*z/sideScale
   const a=side.row(t,0,3),b=side.row(t,1,3)
   const sideX=side.valid&&a!==undefined&&b!==undefined?clamp(sx,a+.022,b-.022):sx
   coords.push(x,.45-t,z)
   uvFront.push(...front.sample(t,uvX))
   uvSide.push(...side.sample(t,sideX))
   const frontWeight=smooth(c,.38,.95)
   const central=gaussian(ax,.34)*smooth(c,.45,.85)
   blend.push(s>0?0:1,Math.max(frontWeight,central))
   const cheekY=mix(front.points[0][1],front.start+front.height*(side.points[0][1]-side.start)/side.height,.4)
   const jawY=mix(front.points[1][1],front.start+front.height*(side.points[1][1]-side.start)/side.height,.4)
   const lower=gaussian(uvY-jawY,.112*front.height)*smooth(ax,.28,.89)*smooth(c,-.27,.55)
   const upper=gaussian(uvY-cheekY,.075*front.height)*smooth(ax,.28,.72)*smooth(c,-.16,.65)
   const lipZone=gaussian(ax,.35)*face
   const lipY=front.points[2][1]
   const topLip=gaussian(uvY-lipY+.021*front.height,.044*front.height)*lipZone
   const bottomLip=gaussian(uvY-lipY-.028*front.height,.054*front.height)*lipZone
   weights.push(s*upper,s*lower,topLip,bottomLip)
   if(i<rows&&j<cols){
    const a=i*(cols+1)+j,b=a+cols+1
    indices.push(a,b,a+1,a+1,b,b+1)
   }
  }
 }
 const g=new T.BufferGeometry()
 g.setIndex(indices)
 g.setAttribute('position',new T.Float32BufferAttribute(coords,3))
 g.setAttribute('frontUV',new T.Float32BufferAttribute(uvFront,2))
 g.setAttribute('sideUV',new T.Float32BufferAttribute(uvSide,2))
 g.setAttribute('mixInfo',new T.Float32BufferAttribute(blend,2))
 g.setAttribute('weights',new T.Float32BufferAttribute(weights,4))
 g.computeVertexNormals()
 return g
}
function photoMaterial(photos){
 const maps=photos.map(p=>{
  const tex=new T.CanvasTexture(p.canvas)
  tex.colorSpace=T.SRGBColorSpace
  tex.anisotropy=4
  return tex
 })
 const mat=new T.ShaderMaterial({
  uniforms:{front:{value:maps[0]},left:{value:maps[1]},right:{value:maps[2]},plain:{value:false},wire:{value:false}},
  vertexShader:`
   attribute vec2 frontUV,sideUV,mixInfo;
   varying vec2 fUV,sUV,blend;
   varying vec3 norm;
   void main(){
    fUV=frontUV; sUV=sideUV; blend=mixInfo;
    norm=normalize(normalMatrix*normal);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   uniform sampler2D front,left,right;
   uniform bool plain,wire;
   varying vec2 fUV,sUV,blend;
   varying vec3 norm;
   void main(){
    vec3 n=normalize(norm);
    vec3 a=texture2D(front,fUV).rgb;
    vec3 b=blend.x>.5?texture2D(right,sUV).rgb:texture2D(left,sUV).rgb;
    vec3 color=mix(b,a,blend.y);
    if(plain)color=vec3(.59,.48,.39);
    if(wire)color=vec3(.08,.68,.56);
    float light=dot(n,normalize(vec3(-.38,.62,.75)));
    float shade=plain?.45+.65*max(0.,light):.85+.19*light;
    float rim=pow(1.-max(0.,n.z),3.);
    gl_FragColor=vec4(color*shade+rim*.024,1.);
    #include <colorspace_fragment>
   }`
 })
 return {mat,maps}
}
export function makeViewer(canvas){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:true})
 renderer.setPixelRatio(Math.min(window.devicePixelRatio,2))
 const scene=new T.Scene()
 const camera=new T.OrthographicCamera(-1,1,1,-1,.01,10)
 const orbit=new OrbitControls(camera,canvas)
 orbit.enablePan=false
 orbit.minZoom=.75
 orbit.maxZoom=2.8
 camera.position.set(0,0,3)
 orbit.update()
 let heads=[],base,material,levels=[0,0,0,0],peek=false
 function draw(){
  if(!heads.length)return
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const span=Math.max(1.02,1.48*h/w)
  camera.top=span/2;camera.bottom=-span/2
  camera.right=span*w/h/2;camera.left=-camera.right
  camera.updateProjectionMatrix()
  const offset=new T.Vector3(1,0,0).applyQuaternion(camera.quaternion).multiplyScalar(camera.right*.5/camera.zoom)
  heads[0].position.copy(offset).negate()
  heads[1].position.copy(offset)
  renderer.render(scene,camera)
 }
 orbit.addEventListener('change',draw)
 function adjust(values,original=false){
  levels=values
  peek=original
  if(!heads.length)return
  const g=heads[1].geometry
  const pos=g.attributes.position
  const weights=g.attributes.weights
  const [a,b,c,d]=original?[0,0,0,0]:values.map(v=>v/100)
  for(let i=0;i<pos.count;i++){
   const x=base.getX(i)-.027*a*weights.getX(i)-.036*b*weights.getY(i)
   const z=base.getZ(i)-.021*c*weights.getZ(i)-.024*d*weights.getW(i)-.009*b*Math.abs(weights.getY(i))
   pos.setXYZ(i,x,base.getY(i),z)
  }
  pos.needsUpdate=true
  g.computeVertexNormals()
  draw()
 }
 function dispose(){
  for(const head of heads){scene.remove(head);head.geometry.dispose()}
  heads=[]
  if(material){
   material.maps.forEach(t=>t.dispose())
   material.mat.dispose()
   material=null
  }
  renderer.clear()
 }
 return {dispose,adjust,draw,
  load(photos){
   dispose()
   const g=headGeometry(photos)
   base=g.attributes.position
   material=photoMaterial(photos)
   heads=[new T.Mesh(g,material.mat),new T.Mesh(g.clone(),material.mat)]
   scene.add(...heads)
   adjust(levels,peek)
  },
  view(i){
   const angle=[0,Math.PI/2,-Math.PI/2,.65][i]
   camera.position.set(Math.sin(angle)*3,0,Math.cos(angle)*3)
   camera.zoom=1
   orbit.update()
   draw()
  },
  plain(v){if(material){material.mat.uniforms.plain.value=v;draw()}},
  wire(v){if(material){material.mat.wireframe=v;material.mat.uniforms.wire.value=v;draw()}},
  resize(){
   if(!canvas.clientWidth)return
   renderer.setSize(canvas.clientWidth,canvas.clientHeight,false)
   draw()
  }
 }
}
