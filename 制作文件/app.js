import {buildPlates} from './fixation.js'
import {frontTeeth,premolars,upperLift,lowerSetback,frontSetback,segmentInfo,createProfile,createBrackets,blendChin} from './orthognathic.js'
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js'
import {N8AOPass} from 'n8ao'
import {createIcons,Layers,ScanLine,Tags,Box,ScanFace,ArrowLeft,ArrowRight,ArrowDown,Rotate3d,RefreshCcw,BookOpen,Info,ArrowUpRight,X,MousePointer2,Maximize,CircleHelp,Eye,EyeOff,Focus,ChevronRight,Lightbulb,Play,Pause,Move3d,Activity,ChevronsUpDown,TriangleAlert,Minimize,ChevronLeft} from 'lucide'
import {layers,details,procedures} from './content.js'
import {createSimulator} from './simulator.js'
import {createPhotoSimulator} from './photos.js'
import {createCT} from './ct.js'
const $=id=>document.getElementById(id), all=s=>document.querySelectorAll(s)
const icon=name=>'<i data-lucide="'+name+'"></i>'
const icons=()=>createIcons({icons:{Layers,ScanLine,Tags,Box,ScanFace,ArrowLeft,ArrowRight,ArrowDown,Rotate3d,RefreshCcw,BookOpen,Info,ArrowUpRight,X,MousePointer2,Maximize,CircleHelp,Eye,EyeOff,Focus,ChevronRight,Lightbulb,Play,Pause,Move3d,Activity,ChevronsUpDown,TriangleAlert,Minimize,ChevronLeft}})
const vec=(...p)=>new T.Vector3(...p)
const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,1,1800)
const canvas=$('view')
let renderer
try{renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,preserveDrawingBuffer:true})}
catch(e){$('hint').textContent='浏览器无法启动 WebGL 2，请在支持硬件加速的浏览器中打开。';throw e}
renderer.setPixelRatio(Math.min(devicePixelRatio,1.65))
renderer.setClearColor(0,0)
function boneLighting(renderer,scene,camera){
 const composer=new EffectComposer(renderer)
 const ao=new N8AOPass(scene,camera,1,1)
 Object.assign(ao.configuration,{aoRadius:15,intensity:4.1,distanceFalloff:1.8,halfRes:true,aoSamples:20,denoiseSamples:8,denoiseIterations:2,transparencyAware:false})
 composer.addPass(ao)
 scene.add(new T.HemisphereLight(0xfff9ee,0xb9c6db,.74))
 for(const [color,power,x,y,z] of [[0xfff0df,2.45,-75,130,105],[0xfff9ee,1.15,110,65,50],[0xc4e4ff,2.85,-100,55,-100],[0xffe8d5,.37,20,-80,50]]){
  const light=new T.DirectionalLight(color,power)
  light.position.set(x,y,z)
  scene.add(light)
 }
 return composer
}
const composer=boneLighting(renderer,scene,camera)
const orbit=new OrbitControls(camera,canvas)
orbit.enableDamping=true
orbit.dampingFactor=.14
orbit.autoRotateSpeed=1.35
orbit.minZoom=.45
orbit.maxZoom=4.5
orbit.zoomSpeed=.8
orbit.panSpeed=.65
orbit.target.set(0,105,0)
camera.position.set(490,150,635)
const {data:models,anchors,texture}=JSON.parse($('data').textContent)
$('data').remove()
function unpack(b64,Type){
 const raw=atob(b64),bytes=new Uint8Array(raw.length)
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
 return new Type(bytes.buffer)
}
const boneMap=new T.Data3DTexture(unpack(texture,Uint8Array),96,96,96)
boneMap.format=T.RedFormat
boneMap.wrapS=boneMap.wrapT=boneMap.wrapR=T.RepeatWrapping
boneMap.minFilter=T.LinearMipmapLinearFilter
boneMap.magFilter=T.LinearFilter
boneMap.generateMipmaps=true
boneMap.needsUpdate=true
const parts=[], byId={}
function material(color,roughness=.59){
 return new T.MeshStandardMaterial({color,roughness,side:T.DoubleSide})
}
function boneMaterial(color){
 const mat=material(color,.68)
 mat.onBeforeCompile=shader=>{
 shader.vertexShader='varying vec3 localPos;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n localPos = position;')
  shader.uniforms.boneMap={value:boneMap}
  shader.fragmentShader='uniform highp sampler3D boneMap; varying vec3 localPos;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
 float stria=texture(boneMap,localPos*vec3(.022,.015,.023)).r;
 float pores=texture(boneMap,localPos*.043).r;
 float fleck=texture(boneMap,localPos*.009).r;
 float tone=(stria-.48)*.26+(pores-.48)*.31+(fleck-.48)*.22;
 diffuseColor.rgb*=vec3(1.+tone,1.+tone*1.1,1.+tone*1.25);`).replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
 vec3 dpdx=dFdx(-vViewPosition),dpdy=dFdy(-vViewPosition);
 vec3 rx=cross(dpdy,normal),ry=cross(normal,dpdx);
 float det=dot(dpdx,rx);
 vec3 grad=sign(det)*(dFdx(pores)*rx+dFdy(pores)*ry);
 normal=normalize(max(abs(det),.00001)*normal-.24*grad);`)
 }
 return mat
}
const mat={skull:boneMaterial(0xe3cfb6),upper:boneMaterial(0xe4cbae),lower:boneMaterial(0xe8cfb5),face:boneMaterial(0xe8d2b8),teeth:material(0xfff4e2,.27),gum:material(0xc2736d,.44),nerve:material(0xffbc30,.48)}
mat.nerve.emissive.set(0xc87505)
mat.nerve.emissiveIntensity=.52
const highlight=boneMaterial(0xe48a52), cap=boneMaterial(0xc99971)
const graftMaterial=boneMaterial(0xe5b478)
const edgeMat=new T.LineBasicMaterial({color:0xffb56a,depthTest:true,depthWrite:false,transparent:true,opacity:.95})
function add(mesh,key,id,group){
 mesh.userData={key,id,group,end:vec()}
 parts.push(mesh)
 scene.add(mesh)
 byId[id]=mesh
 return mesh
}
const upperIds=['3269','3375','3273','3379','3395']
const cheekIds=['3287','3392','3281','3386']
const skinIds=['2810','2812','2813','2814','1289','1297','1340','1348','1317','1368']
const groups={3200:'额骨',3274:'左顶骨',3380:'右顶骨',3309:'枕骨',3281:'左颞骨',3386:'右颞骨',3394:'蝶骨',3199:'筛骨',3265:'左泪骨',3371:'右泪骨',3287:'左颧骨',3392:'右颧骨',3272:'左鼻骨',3378:'右鼻骨',3269:'左上颌骨',3375:'右上颌骨',3273:'左腭骨',3379:'右腭骨',3395:'犁骨',3289:'下颌骨',1252:'上牙龈',1253:'下牙龈'}
for(const [id,[positions,normals,indices,caps,lines,shade]] of Object.entries(models)){
 const base=id.replace(/^fixed/,'').replace(/[abcd]$/,'')
 const segment=segmentInfo(id)
 const num=Number(base)
 const key=skinIds.includes(id)?'skin':num<1254?'gum':num<1300?'teeth':upperIds.includes(base)?'upper':id==='3289'||!num?'lower':['3287','3392','3272','3378','3265','3371'].includes(base)?'face':'skull'
 const group=key==='teeth'||key==='gum'?([1252,1261,1262,1263,1264,1265,1266,1267,1275,1276,1277,1278,1279,1280,1281].includes(num)?'up':'down'):key==='upper'?'up':key==='lower'?'down':'base'
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.BufferAttribute(unpack(positions,Float32Array),3))
 g.setAttribute('normal',new T.BufferAttribute(unpack(normals,Float32Array),3))
 g.setIndex(new T.BufferAttribute(unpack(indices,Uint16Array),1))
 if(typeof shade==='string'){
  const ao=unpack(shade,Uint8Array)
  const colors=new Float32Array(ao.length*3)
  for(let i=0;i<ao.length;i++){
   const value=.17+.83*ao[i]/255
   colors.set([value,value*.94+.06,value*.96+.04],i*3)
  }
  g.setAttribute('color',new T.BufferAttribute(colors,3))
 }
 g.computeBoundingBox()
 if(id.startsWith('simangle_')){
  byId[id]=new T.Mesh(g,mat.lower)
  continue
 }
 const layer=segment?byId[segment.source].userData:{key,group}
 const m=add(new T.Mesh(g,mat[layer.key]||mat.gum),layer.key,id,layer.group)
 if(segment)m.userData.segment=segment
 if(caps){
  g.addGroup(0,g.index.count-caps,0)
  g.addGroup(g.index.count-caps,caps,1)
  const outline=new T.BufferGeometry()
  outline.setAttribute('position',new T.BufferAttribute(unpack(lines,Float32Array),3))
  m.add(new T.LineSegments(outline,edgeMat))
  m.children[0].renderOrder=6
 }
 const center=g.boundingBox.getCenter(vec())
 const side=Math.sign(center.x)||1
 m.userData.separate=key==='skull'?vec(center.x*.65,Math.max(12,(center.y-98)*.8),center.z*.55):key==='face'?vec(side*35,3,36):key==='upper'?vec(side*18,-16,26):key==='lower'?vec(0,-56,6):vec(center.x*.75,group==='up'?-28:-44,group==='up'?54:42)
 if(id==='3395')m.userData.separate.x=0
}
// Surface landmarks on the reference mandible (3289) and maxillae (3269/3375).
const mentalExit={1:[21.62,14.28,57.12],'-1':[-22.95,14.28,57.1]}
const infraExit={1:[26.8,71.3,58.79],'-1':[-28.2,71.3,58.67]}
const mandibularEntry={1:[36.82,44.6,11.7],'-1':[-38.17,44.6,11.7]}
for(const s of [-1,1]){
 function branch(kind,r,points){
  const curve=new T.CatmullRomCurve3(points.map(([x,y,z])=>vec(x*s,y,z)))
  const g=new T.TubeGeometry(curve,Math.max(18,points.length*7),r,10,false)
  const m=add(new T.Mesh(g,mat.nerve),'nerve',kind+s+'_'+parts.length,kind==='infra'?'up':'down')
  m.userData.kind=kind
  m.userData.rest=g.attributes.position.array.slice()
  m.userData.separate=vec(s*24,kind==='infra'?-12:-49,18)
  m.renderOrder=4
 }
 const entry=s*mandibularEntry[s][0]
 const [exitX,exitY,exitZ]=mentalExit[s]
 const x=s*exitX
 const split=[x-1.7,8.5,54]
 branch('nerve',1.05,[[22,105,1],[24,88,3],[31,69,10],[33,52,11],[entry,44.6,11.7],[entry+1,41,13],[37,35,17],[35,30,22],[32,23,28],[30,19,31],[28,15,35],[26,12,39],[24,10,43],[22,8.5,47],[20,7.5,51],split])
 const outlet=[x+2,15.2,59.2],lip=[x+4,17.4,62.5]
 branch('mental',.97,[split,[x-1.2,12.4,55.6],[x,exitY,exitZ],outlet,lip,[x+1,24,69]])
 branch('mental',.56,[outlet,[x+3,10,62],[24,6,67],[20,4,72]])
 branch('mental',.48,[lip,[28,20,63],[28,26,65]])
 branch('mental',.53,[lip,[22,22,69],[15,25,76],[8,26,80]])
 const canine=[14,6,61.6],lateral=[10,6,63.2],central=[5,6.3,64.6]
 branch('nerve',.6,[split,[16,6.1,58.5],canine,lateral,central,[2,6.5,65.6]])
 branch('lingual',.95,[[24,88,3],[26,69,12],[26,47,16],[25,37,20],[22,32,27],[19,27,34],[15,24,42],[11,22,50],[8,22,55]])
 branch('lingual',.47,[[15,24,42],[12,24,41],[7,26,45]])
 const ix=s*infraExit[s][0],io=[ix,71.3,infraExit[s][2]],fan=[ix,71,64]
 branch('infra',1.05,[[20,100,0],[23,94,18],[ix,83,31],[ix,80,42],[ix,78,50],[ix,76,53],[ix,73,56.5],io,fan])
 branch('infra',.62,[fan,[23,65,71],[19,59,77],[12,56,82]])
 branch('infra',.56,[fan,[32,72,66],[36,74,68]])
 branch('infra',.5,[fan,[24,79,69],[20,87,74]])
 branch('infra',.56,[fan,[21,73,70],[15,72,74]])
 const offset=s===1?0:1.35
 for(const [start,root] of [
  [[30,19,31],[28.5,22.6,31.9]],[[26,12,39],[23.7,17.2,44.1]],
  [[22,8.5,47],[20.9,10.6,48.8]],[split,[17.2,10.2,54.2]],
  [canine,[11.1,5.3,58.8]],[lateral,[4.4,6.5,61.2]],[central,[1.3,6.2,60.6]]
 ]){
  branch('nerve',.38,[start,[root[0]+offset,root[1],root[2]]])
 }
}
const plates=buildPlates(scene,anchors)
const profile=createProfile(scene,byId['2810'].geometry)
const brackets=createBrackets(scene,parts)
const dentalHighlight=material(0xe24b3c,.48)
const spaceHighlight=material(0xf06f3b,.65)
const liftIds=[...upperIds,...cheekIds.slice(0,2)]
const frontIds=['3269','3375','3289','1252','1253']
let showProfile=true,showBrackets=true,locatePremolars=false
const referenceMaterial=new T.MeshBasicMaterial({
 color:0x64e8d4,wireframe:true,transparent:true,opacity:.28,depthTest:true,depthWrite:false
})
const references=new T.Group()
scene.add(references)
const referenceEdges=new Map()
const contourMaterial=new T.LineBasicMaterial({
 color:0x64e8d4,transparent:true,opacity:.52,depthTest:false,depthWrite:false
})
let showReference=false
let mode=0,proc=0,step=0,selected='lower',individual='',isolated='',xray=false,labels=true,spread=0,back=false,playing=false,playTime=0
const anatomyLayers=()=>new Set(['skull','face','upper','lower','teeth'])
let visible=anatomyLayers()
const shown=key=>visible.has(key)&&(!isolated||key===isolated||key==='nerve')
const mobile=()=>innerWidth<=960
const closePanels=()=>all('.panel').forEach(p=>p.classList.remove('open'))
const activeUpper=()=>proc===1||proc===3
const activeLower=()=>proc===2||proc===3
const newPlan=()=>proc===6||proc===7
let movement=1,cutLevel=6
const chinMoves={
 forward:['前移',.704,3.2,'骨段沿截骨面滑动，接触区仍有重叠。前缘出现台阶，牙列保持原位。'],
 back:['后移',-.616,-2.8,'骨段向后滑动，部分截骨面仍相接。可从下方观察骨段边缘。'],
 short:['缩短',1.35,0,'浅色薄片示意去除的骨段。随后颏部上移，截骨面重新接触。'],
 long:['延长',-1.5,0,'颏部向下移动，截骨面之间出现间隙。是否植骨取决于术式、骨接触和稳定性。']
}
let chinMove='forward'
let graft=false
function chinOffset(){
 const [,y,z]=chinMoves[chinMove]
 return vec(0,y,z).multiplyScalar(movement)
}
let showHardware=true
let tween=null,dirty=true,animating=false,previous=0
function dimensions(){
 const w=$('stage').clientWidth,h=$('stage').clientHeight
 const left=mobile()?0:(mode===4?$('scenes'):$('left')).offsetWidth+(innerWidth>1250?24:16)
 const right=mobile()?0:(mode===4?$('adjust'):$('right')).offsetWidth+(innerWidth>1250?24:16)
 const width=w-left-right
 canvas.style.left=left+'px'
 renderer.setSize(width,h)
 composer.setSize(width,h)
 const aspect=width/h
 const height=mode===4?Math.max(mobile()?390:305,490/aspect):Math.max((mobile()?330:285), (mobile()?250:256)/aspect)
 camera.top=height/2;camera.bottom=-height/2;camera.left=-height*aspect/2;camera.right=height*aspect/2
 camera.updateProjectionMatrix()
 dirty=true
}
function orient(view=-1,focus=selected){
 const directions=[[0,.01,1],[1,.01,0],[-1,.01,0],[0,-1,.001],[.68,.05,1]]
 const dir=vec(...directions[view<0?4:view]).normalize()
 let target=vec(0,112,-13),zoom=.96
 const jaw=['lower','angle','joint','mental','nerve','lingual'].includes(focus)
 if(mode===4){
  target=vec(0,100,0)
  zoom=mobile()?.94:1
  if(view===-1)dir.set(.55,.02,1).normalize()
 }else if(mode){
  target=proc===0?vec(0,43,25):vec(0,62,31)
  zoom=proc===0?1.67:1.43
  if(view===-1)dir.set(.95,.09,.48).normalize()
  if(newPlan()){
   target=vec(0,47,34)
   zoom=mobile()?1.52:1.58
   if(view<0)dir.set(-1,.025,step<2?.05:.67).normalize()
  }
  if(proc===4){
   target=vec(0,105,0);zoom=1.03
   if(view<0)dir.set(.6,.04,1).normalize()
  }
  if(proc===5){
   target=vec(0,18,55)
   zoom=2.25
   if(view<0)dir.set(step===1?.25:.63,.03,1).normalize()
   if(view===1||view===2)target.z=40
  }
 }else if(isolated){
  target=jaw?vec(0,40,30):focus==='upper'?vec(0,76,42):['teeth','gum'].includes(focus)?vec(0,34,50):target
  zoom=jaw?1.85:['teeth','gum','upper'].includes(focus)?2:1.1
 }else if(focus==='chin'){
  target=vec(0,12,65)
  zoom=2.7
 }else if(focus==='angle'||focus==='joint'||focus==='mental'){
  target=focus==='angle'?vec(36,26,15):focus==='joint'?vec(45,77,2):vec(...mentalExit[1])
  zoom=2.5
  if(view<0)dir.set(1,.1,.38).normalize()
 }
 if(spread){
  target=vec(0,105+spread*4,-9)
  zoom=1/(1+spread*.63)
 }
 if(mobile()&&mode!==4)zoom*=.9
 const old= camera.position.clone().sub(orbit.target).normalize()
 const a=new T.Quaternion().setFromUnitVectors(vec(0,0,1),old)
 const b=new T.Quaternion().setFromUnitVectors(vec(0,0,1),dir)
 tween={start:performance.now(),a,b,from:orbit.target.clone(),target,zoom,oldZoom:camera.zoom}
 orbit.autoRotate=false
 $('rotate').classList.remove('on')
 all('[data-view]').forEach(el=>el.classList.toggle('on',Number(el.dataset.view)===view))
 dirty=true
}
function updateReference(){
 references.clear()
 if(!showReference||!mode||mode===4||step<3)return
 const ids=[]
 referenceMaterial.depthTest=proc===0||proc===4
 referenceMaterial.opacity=proc===0||proc===4?.28:proc===5?.22:.035
 if(proc===0)ids.push('angle_'+cutLevel+'_-1','angle_'+cutLevel+'_1')
 if(activeUpper())ids.push(...[...upperIds,'3287','3392'].map(id=>id+'b'))
 if(activeLower())ids.push('body')
 if(proc===4)ids.push(...cheekIds.map(id=>id+'d'))
 if(proc===5)ids.push('chinsegment')
 if(proc===6)ids.push(...upperIds.map(id=>'lift_'+id),'liftLower')
 if(proc===7)ids.push(...frontIds.slice(0,3).map(id=>'frontMove_'+id))
 for(const id of ids){
  const source=byId[id]
  if(!shown(source.userData.key))continue
  const original=new T.Mesh(source.userData.referenceGeometry||source.geometry,referenceMaterial)
  original.renderOrder=8
  references.add(original)
  if(activeUpper()||activeLower()||newPlan()){
   if(!referenceEdges.has(id))referenceEdges.set(id,new T.EdgesGeometry(original.geometry,36))
   const lines=new T.LineSegments(referenceEdges.get(id),contourMaterial)
   lines.renderOrder=9
   references.add(lines)
  }
 }
}
function setTransparency(material,key,ghost){
 if(material.transparent===ghost)return
 material.transparent=ghost
 material.opacity=ghost?key==='teeth'?.32:key==='gum'?.1:.16:1
 material.depthWrite=!ghost
 material.side=ghost?T.FrontSide:T.DoubleSide
 material.needsUpdate=true
}
function followJawNerve(p,shift){
 const {rest}=p.userData
 const position=p.geometry.attributes.position
 if(p.userData.shift===shift)return
 p.userData.shift=shift
 for(let i=0;i<position.count;i++){
  const y=rest[3*i+1],z=rest[3*i+2]
  position.setY(i,y-shift*T.MathUtils.clamp((z+2.4-8)/37,0,1))
 }
 position.needsUpdate=true
 p.geometry.computeBoundingSphere()
 p.geometry.computeBoundingBox()
}
function model(){
 updateReference()
 const demo=mode===2&&newPlan()
 profile(demo&&showProfile&&step!==4&&!xray&&!spread,proc,step>=3?movement:0)
 brackets(proc,demo&&step===4&&showBrackets&&shown('teeth')&&!spread)
 if(mode===4)return
 const cut=mode&&step>=2
 for(const p of parts){
  const {id,key,group,kind,separate,segment}=p.userData
  let show=shown(key)
  const upperCut=!!(cut&&activeUpper()),lowerCut=!!(cut&&activeLower()),angleCut=!!(cut&&proc===0)
  const chinCut=!!(cut&&proc===5)
  if(id==='3289')show&&=!(lowerCut||angleCut||chinCut)
  if(id.startsWith('chin')){
   const short=chinMove==='short'
   show&&=chinCut&&(id==='chinbase'||(short?id==='chinshort'||id==='chinstrip'&&step<4:id==='chinsegment'))
   if(id==='chingraft')show=!!(chinCut&&step===4&&chinMove==='long'&&graft&&shown('lower'))
  }
  if(id.startsWith('post'))show&&=lowerCut&&step===4&&id==='post'+(back?-1:1)
  if(id.startsWith('fixed'))show&&=step===4&&proc===4
  if(id.startsWith('angle'))show&&=angleCut&&+id.split('_')[1]===cutLevel&&(id.split('_').length===2||step<4)
  if(id.startsWith('ramus')||id==='body')show&&=lowerCut&&(id!=='body'||step!==4)
  if(upperIds.includes(id))show&&=!upperCut
  if(/[ab]$/.test(id))show&&=upperCut
  if(cheekIds.includes(id))show&&=!(cut&&proc===4)&&!(upperCut&&key==='face')
  if(/[cd]$/.test(id)&&id!=='body')show&&=!!(cut&&proc===4&&(id.endsWith('c')||step!==4))
  if(key==='nerve'&&mode&&step===1&&!newPlan())show&&=proc===3||([1,4].includes(proc)?kind==='infra':kind!=='infra')
  if(key==='nerve'&&mode&&proc===5)show&&=kind==='mental'||kind==='nerve'
  if(segment){
   show&&=demo&&proc===segment.plan&&step>=1
   if(segment.role==='gap'||segment.role==='mark')show&&=step===1
   if(segment.role==='final')show&&=step===4
   if(id==='liftLower')show&&=step===2||step===3
  }
  if(demo&&step>=1){
   if(proc===6){
    if(liftIds.includes(id)||id.endsWith('b'))show=false
    if(id.endsWith('a'))show=key==='upper'&&shown(key)
    if(id==='3289')show=false
   }else{
    const locating=step===1&&locatePremolars
    if(locating&&segment)show=false
    if(!locating&&(frontIds.includes(id)||premolars.has(id)))show=false
   }
  }
  p.visible=show
  const cutPiece= id.startsWith('angle')&&id.split('_').length===3||id.startsWith('ramus')||id.endsWith('b')||id.endsWith('d')
  const isSelected=individual===id
  let surface=isSelected||step===2&&(cutPiece||id==='chinsegment'||id==='chinshort')?highlight:mat[key]
  if(demo&&step===1&&(segment?.role==='gap'||id==='liftMark'))surface=spaceHighlight
  if(demo&&proc===7&&step===1&&locatePremolars&&premolars.has(id))surface=dentalHighlight
  if(demo&&step===2&&segment?.role==='moving'&&key!=='gum')surface=highlight
  if(!surface){p.userData.end=vec();continue}
  if(p.geometry.attributes.color&&surface===mat[key]){
   if(!p.userData.shaded){
    p.userData.shaded=surface.clone()
    p.userData.shaded.onBeforeCompile=surface.onBeforeCompile
    p.userData.shaded.vertexColors=true
   }
   const shaded=p.userData.shaded
   setTransparency(shaded,key,xray)
   p.material=shaded
  }else p.material=p.children.length?[surface,cap]:surface
  if(id==='chinstrip')p.material=[cap,cap]
  if(id==='chingraft')p.material=[graftMaterial,graftMaterial]
  if(demo&&step===1&&segment?.role==='gap')p.material=[surface,spaceHighlight]
  if(p.children.length)p.children[0].visible=step===2||demo&&step===1&&segment?.role==='gap'
  const pos=separate.clone().multiplyScalar(spread)
  if(key==='nerve'&&kind!=='infra')followJawNerve(p,mode&&step===4&&activeLower()&&!back?1.15:0)
  if(id==='frontMove_3289'){
   if(!p.userData.referenceGeometry)p.userData.referenceGeometry=p.geometry.clone()
   blendChin(p,demo&&proc===7&&step>=3?movement:0)
  }
  if(mode&&step>=3){
   if(id.startsWith('angle')&&id.split('_').length===3)pos.add(vec(id.endsWith('-1')?-19:19,-15,-4).multiplyScalar(movement))
   if(activeUpper()&&group==='up'&&key!=='nerve'&&(key!=='upper'||id.endsWith('b')))pos.z+=2.4*movement
   if(activeUpper()&&key==='face'&&id.endsWith('b'))pos.z+=2.4*movement
   if(activeLower()&&group==='down'&&!id.startsWith('ramus')&&!id.startsWith('post')){
    pos.z+=(back?-2.4:2.4)*movement
    if(!back&&proc===2&&key!=='lower'&&key!=='nerve')pos.y-=movement*1.15
   }
   if(proc===4&&id.endsWith('d'))pos.x-=Math.sign(p.geometry.boundingBox.min.x)*3*movement
   if(proc===5&&(id==='chinsegment'||id==='chinshort'))pos.add(chinOffset())
   if(proc===5&&id==='chinstrip')pos.add(vec(0,-13,9).multiplyScalar(movement))
   if(demo&&proc===6){
    if(group==='up'&&(segment?.role==='moving'||key==='teeth'||key==='gum'))pos.addScaledVector(upperLift,movement)
    if(id==='liftLower'||group==='down'&&(key==='teeth'||key==='gum'))pos.addScaledVector(lowerSetback,movement)
   }
   if(demo&&proc===7&&(segment?.role==='moving'||frontTeeth.has(id)))pos.addScaledVector(frontSetback,movement)
  }
  p.userData.end=pos
 }
 for(const [key,material] of Object.entries(mat)){
  setTransparency(material,key,xray&&key!=='nerve')
 }
 setTransparency(cap,'lower',xray)
 setTransparency(highlight,'lower',xray)
 setTransparency(graftMaterial,'lower',xray)
 for(const p of plates){
  const {up,cheek,chin,direction,plan}=p.userData
  const active=plan?proc===plan:chin?proc===5&&chin===chinMove:cheek?proc===4:up?activeUpper():activeLower()&&direction===(back?-1:1)
  p.visible=!!(mode&&step===4&&showHardware&&active&&shown(cheek?'face':up?'upper':'lower')&&(!p.userData.buttress||shown('face')))
 }
 animating=true
 dirty=true
}
function sync(){
 all('[data-mode]').forEach(el=>el.classList.toggle('on',+el.dataset.mode===mode))
 if(mode===4)return
 $('layers').innerHTML=layers.map(([title,sub,key,color])=>'<div class="layer '+(details[selected]&&layerOf(selected)===key?'active ':'')+(shown(key)?'':'hidden')+'"><button class="pick" data-pick="'+key+'"><span class="dot" style="background:'+color+'"></span>'+title+'</button><button data-eye="'+key+'" class="eye" title="'+(shown(key)?'隐藏':'显示')+title+'">'+icon(shown(key)?'eye':'eye-off')+'</button></div>').join('')
 $('xray').classList.toggle('on',xray)
 $('labels').classList.toggle('on',labels)
 $('spread').value=spread*100
 $('spread').style.setProperty('--p',spread*100+'%')
 $('pct').textContent=Math.round(spread*100)+'%'
 $('showAll').textContent=isolated?'退出单独查看':'全部显示'
 info()
 model()
}
function layerOf(k){
 if(k==='arch')return 'face'
 return ['joint','angle','chin'].includes(k)?'lower':['mental','infra','lingual'].includes(k)?'nerve':k
}
function procedureTabs(){
 if(mode!==2)return ''
 const tabs=[[1,'上颌'],[2,'下颌'],[3,'双颌'],[7,'根尖下截骨']]
 const options=[[3,'双颌前移'],[6,'上颌上移＋下颌后移']]
 const buttons=(items,active)=>items.map(([id,name])=>'<button data-proc="'+id+'" class="'+(id===active?'on':'')+'">'+name+'</button>').join('')
 const main='<div class="tabs">'+buttons(tabs,proc===6?3:proc)+'</div>'
 return proc===3||proc===6?main+'<div class="tabs jawOptions">'+buttons(options,proc)+'</div>':main
}
function info(){
 if(!mode){
  const [title,en,text,note]=details[selected]
  let name=groups[individual]||title
  if(individual&&selected==='teeth'){
   const i=+individual
   name=(i<1268?'左':'右')+(byId[individual].userData.group==='up'?'上':'下')+['第一磨牙','第一前磨牙','第二磨牙','第二前磨牙','中切牙','侧切牙','尖牙'][i===1275?2:i===1276?0:i===1277?1:(i-1254)%7]
  }
  const related=layerOf(selected)==='nerve'?[['mental','颏神经'],['infra','眶下神经'],['lingual','舌神经'],['nerve','下牙槽神经']]:[['angle','下颌角'],['joint','髁突'],['nerve','下牙槽神经']]
  if(selected==='lower')related.splice(1,0,['chin','颏部（下巴）'])
  if(selected==='chin')related.unshift(['mental','颏神经'])
  $('info').innerHTML='<div class="tag">结构讲解</div><h1>'+name+'</h1><div class="en">'+en+'</div><p>'+text+'</p><div class="note"><strong>'+icon('lightbulb')+'观察提示</strong><p>'+note+'</p></div><div class="row"><button id="isolate">'+icon('focus')+(isolated?'退出单独查看':'单独查看')+'</button><button id="nerve" class="'+(xray?'on':'')+'">'+icon('activity')+'神经透视</button></div><div class="related"><span>相关结构</span>'+related.filter(([k])=>k!==selected).map(([k,t])=>'<button data-pick="'+k+'">'+icon(['angle','joint','chin'].includes(k)?'box':'activity')+t+icon('chevron-right')+'</button>').join('')+'</div>'
  if(selected==='chin')$('info').insertAdjacentHTML('beforeend','<button class="footbtn" data-mode="5">查看颏成形术 →</button>')
 }else{
  const p=procedures[proc]
  $('info').innerHTML=procedureTabs()+'<div class="tag">手术演示</div><h1>'+p.title+'</h1><div class="en">'+p.en+'</div><p>'+p.intro+'</p><div class="steps">'+p.steps.map(([title],i)=>'<button data-step="'+i+'" title="'+title+'" class="'+(i<=step?'on':'')+'"></button>').join('')+'</div><div class="stepTitle"><span>0'+(step+1)+' / 05</span><h2>'+p.steps[step][0]+'</h2></div><p>'+p.steps[step][1]+'</p>'+(proc===2&&step>=3?'<div class="row" style="margin-bottom:12px"><button data-back="0" class="'+(!back?'on':'')+'">前移</button><button data-back="1" class="'+(back?'on':'')+'">后移</button></div>':'')+'<div class="row"><button id="prev" '+(step===0?'disabled':'')+'>'+icon('chevron-left')+'上一步</button><button class="primary" id="next">'+(step===4?'重新演示':'下一步')+icon(step===4?'refresh-ccw':'chevron-right')+'</button></div><div class="row" style="margin-top:9px"><button id="play">'+icon(playing?'pause':'play')+(playing?'暂停播放':'自动播放')+'</button><button id="risk">'+icon('triangle-alert')+'风险与恢复</button></div><button class="footbtn" id="compare">'+icon('move-3d')+'查看术前与术后示意</button>'
 }
 if(mode&&newPlan()){
  const options=step===4?'<button id="brackets" class="'+(showBrackets?'on':'')+'">正畸托槽</button>':'<button id="profileButton" class="'+(showProfile&&!xray?'on':'')+'">面部轮廓</button>'
  const controls='<div class="row demoControls">'+options+'<button id="demoNerve" class="'+(xray?'on':'')+'">神经透视</button></div>'
  $('info').querySelector('.stepTitle+p').insertAdjacentHTML('afterend',controls)
  if(proc===7&&step===1){
   const description=$('info').querySelector('.stepTitle+p')
   if(locatePremolars){
    $('info').querySelector('.stepTitle h2').textContent='定位第一前磨牙'
    description.textContent='红色标出本例的上下颌第一前磨牙。是否需要拔牙、选择哪些牙齿需结合具体方案。'
   }
   const stages='<div class="row demoControls"><button data-premolar="1" class="'+(locatePremolars?'on':'')+'">定位前磨牙</button><button data-premolar="0" class="'+(!locatePremolars?'on':'')+'">截骨范围</button></div>'
   description.insertAdjacentHTML('afterend',stages)
  }
 }
 if(mode&&proc===5&&step>=2){
  const choices=Object.entries(chinMoves).map(([key,[name]])=>'<button data-chin="'+key+'" class="'+(key===chinMove?'on':'')+'">'+name+'</button>').join('')
  $('info').querySelector('.stepTitle+p').insertAdjacentHTML('afterend','<div class="tabs" id="chinOptions">'+choices+'</div><div class="simnote">'+chinMoves[chinMove][3]+'</div>')
  if(step===4){
   $('info').insertAdjacentHTML('beforeend','<button class="footbtn" id="chinPreview">查看下巴外观模拟 →</button>')
   if(chinMove==='long'){
    const options='<div class="row" id="graftOptions"><button data-graft="0" class="'+(!graft?'on':'')+'">仅固定</button><button data-graft="1" class="'+(graft?'on':'')+'">植骨示意</button></div>'
    const note=graft?'浅金色为示意骨块，展示一种间置植骨方式。':'此处展示固定后的骨间隙。钛板维持位置，骨组织仍需愈合。'
    $('info').querySelector('#chinOptions').insertAdjacentHTML('afterend',options+'<div class="simnote">'+note+'</div>')
   }
   $('info').insertAdjacentHTML('beforeend','<button class="footbtn" id="gapInfo">为什么有间隙？</button>')
  }
 }
 if(mode&&step>=3){
  const anchor=$('info').querySelector('#chinOptions')||$('info').querySelector('.stepTitle+p')
  anchor.insertAdjacentHTML('afterend','<button class="footbtn '+(showReference?'on':'')+'" id="chinGhost" aria-pressed="'+showReference+'">'+(showReference?'隐藏':'显示')+'术前骨段轮廓</button>')
 }
 if(mode&&proc!==0&&step===4){
  $('info').querySelector('.stepTitle+p').insertAdjacentHTML('afterend','<div class="row" style="margin-bottom:12px"><button id="hardware" class="'+(showHardware?'on':'')+'">'+icon('box')+'固定件</button><button id="detail">'+icon('focus')+'局部放大</button></div>')
 }
 if(mode&&proc===0&&step>=2){
  const volume=()=>models['angle_'+cutLevel][5].toFixed(2)+' cm³'
  const slider='<div class="movement"><div>双侧切除范围 <span id="volume">'+volume()+'</span></div><input id="cutLevel" type="range" min="1" max="8" value="'+cutLevel+'" style="--p:'+(cutLevel-1)*100/7+'%"><div class="ends"><span>较小</span><span>较大</span></div><p style="font-size:12px;margin-top:6px;color:#95a9bb">示意模型骨块体积，仅用于比较</p></div>'
  $('info').querySelector('.stepTitle+p').insertAdjacentHTML('afterend',slider)
  $('cutLevel').oninput=e=>{
   cutLevel=+e.target.value
   $('volume').textContent=volume()
   e.target.style.setProperty('--p',(cutLevel-1)*100/7+'%')
   playing=false
   model()
  }
 }
 if(mode&&step===3){
  const slider='<div class="movement"><div>骨段移动进度<span id="movePct">'+Math.round(movement*100)+'%</span></div><input id="move" type="range" min="0" max="100" value="'+movement*100+'" style="--p:'+movement*100+'%"></div>'
  $('info').querySelector('.stepTitle+p').insertAdjacentHTML('afterend',slider)
  $('move').oninput=e=>{
   movement=+e.target.value/100
   $('movePct').textContent=e.target.value+'%'
   e.target.style.setProperty('--p',e.target.value+'%')
   playing=false
   model()
  }
 }
 icons()
}
function pick(key,id=''){
 if(mode){setMode(0)}
 selected=key
 individual=id
 const layer=layerOf(key)
 visible.add(layer)
 if(isolated)isolated=layer
 if(layer==='nerve'){xray=true;isolated=''}
 if(['angle','joint','chin','mental','infra','lingual','nerve'].includes(key)){
  spread=0
  if(['infra','lingual','nerve'].includes(key)){
   orient(-1,'lower')
   if(key==='nerve'||key==='lingual'){
    tween.target.set(0,54,25)
    tween.zoom=1.65
    if(key==='lingual')tween.b.setFromUnitVectors(vec(0,0,1),vec(.35,-.83,.45).normalize())
   }else{tween.target.set(0,79,55);tween.zoom=2.15}
  }else orient()
 }else if(isolated)orient()
 sync()
}
function goStep(index,compare=false){
 step=index
 locatePremolars=playing&&proc===7&&index===1
 movement=1
 if(newPlan()){
  showProfile=!compare&&(index<2||index===3)
  if(playing&&index===3)movement=0
  if(index===4)showBrackets=!playing
 }
 spread=0
 isolated=''
 visible=new Set(['face','upper','lower','teeth'])
 if(proc===0||proc===5)visible.delete('face')
 if(proc===4)visible.add('skull')
 if(newPlan()&&!compare&&(index<2||index===3))visible.add('skull')
 if(step===1&&!newPlan())visible.add('nerve')
 xray=step===1&&!newPlan()
 selected=proc===5?'chin':proc===4?'face':proc===1?'upper':'lower'
 playTime=performance.now()
 sync()
 if(!compare&&(index===0||index===1||index===2||newPlan()&&index===4))orient()
 if(newPlan()&&index===3)orient(2)
 if(proc===5&&index===3)orient(['short','long'].includes(chinMove)?0:1)
}
function setMode(n,procedure=n===5?5:n===3?4:n===2?1:0){
 simulator.stop()
 showReference=false
 graft=false
 references.clear()
 document.body.classList.toggle('chinMode',n===5)
 if(n===5)chinMove='forward'
 showHardware=true
 showProfile=true
 showBrackets=true
 document.body.classList.toggle('jawDemo',n===2&&(procedure===6||procedure===7))
 $('showLayers').lastChild.textContent=n===4?'场景':'分层'
 $('showInfo').lastChild.textContent=n===4?'调整':'讲解'
 $('hint').lastChild.textContent=n===4?'同步旋转 · 滚轮缩放 · 教学形变示意':'拖动旋转 · 滚轮缩放 · 点击查看结构'
 mode=n;proc=procedure;step=0;selected='lower';individual='';isolated='';playing=false;spread=0;back=false;xray=false;cutLevel=6
 document.body.classList.toggle('sim',mode===4)
 $('compareLabels').hidden=mode!==4
 simulator.root.visible=mode===4
 if(mode===4){
  profile(false)
  brackets(0,false)
  parts.forEach(p=>p.visible=false)
  plates.forEach(p=>p.visible=false)
  simulator.show()
  closePanels()
  dimensions()
  orient()
  sync()
  return
 }
 dimensions()
 visible=anatomyLayers()
 if(mode)goStep(0)
 else{sync();orient()}
 closePanels()
}
function modal(html){
 $('modal').innerHTML=html
 document.querySelector('dialog').showModal()
}
const sources='<h2>模型与医学资料</h2><p>本图谱采用成年男性参考模型，包含独立颅面骨、28 颗恒牙和牙龈。神经、切面、固定件和骨段移动为教学示意。真实方案需结合个体影像、咬合与临床检查。</p><h3>解剖数据</h3><p>BodyParts3D, © The Database Center for Life Science, licensed under Creative Commons Attribution 4.0 International. 采用 OMF Atlas 整理的 BodyParts3D 4.0 高分辨率网格，重新分层、着色并生成模拟截骨面。</p><a href="https://github.com/zuxine/OMFAtlas" target="_blank">OMF Atlas ↗</a><a href="https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html" target="_blank">BodyParts3D ↗</a><a href="https://creativecommons.org/licenses/by/4.0/" target="_blank">CC BY 4.0 ↗</a><h3>医学阅读</h3><a href="https://www.baoms.org.uk/patients/procedures/26/maxillary_upper_jaw_osteotomy" target="_blank">英国口腔颌面外科医师协会 · 上颌截骨 ↗</a><a href="https://www.baoms.org.uk/patients/procedures/24/orthognathic_surgery" target="_blank">英国口腔颌面外科医师协会 · 下颌截骨 ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/29481477/" target="_blank">下颌角截骨并发症回顾 ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/11482616/" target="_blank">下颌角外板去除 ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/20737177/" target="_blank">下牙槽神经骨内走行 ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/18083422/" target="_blank">上下颌前牙区截骨与软组织变化 ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/23147305/" target="_blank">根尖下截骨与咬合评估 ↗</a>'
const guide='<h2>使用说明</h2><h3>旋转、放大与平移</h3><p>拖动模型旋转，滚轮或双指捏合缩放。鼠标右键拖动或双指滑动可平移。底部按钮可以切换观察方向、自动旋转或重置视图。</p><h3>分层与拆解</h3><p>点击骨骼、牙齿或标注查看结构说明。点击眼睛图标隐藏或显示对应层。拖动拆解滑块，观察各块骨骼与牙列的相对位置。</p><h3>神经与手术</h3><p>神经透视会同时打开神经层和骨骼透视。黄色线条表示部分感觉神经的示意走行。手术页面可逐步播放，点击进度条跳至对应步骤。橙色表示即将分离的骨段。</p><button class="footbtn" id="sources">模型与医学资料 ↗</button>'
$('spread').oninput=e=>{
 const before=spread
 spread=+e.target.value/100
 const rebuild=mode||isolated
 isolated=''
 if(mode){mode=0;proc=0;step=0;playing=false;visible=anatomyLayers();xray=false;document.body.classList.remove('chinMode','jawDemo')}
 if(before===0||spread===0||Math.abs(spread-before)>.1)orient(-1,'lower')
 else if(tween)tween.zoom=1/(1+spread*.63)
 else{camera.zoom=1/(1+spread*.63);camera.updateProjectionMatrix()}
 if(rebuild)sync()
 else{
  $('pct').textContent=e.target.value+'%'
  e.target.style.setProperty('--p',e.target.value+'%')
  model()
 }
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('button')
 if(!btn)return
 const d=btn.dataset,id=btn.id
 if(d.mode!==undefined)setMode(+d.mode)
 else if(d.proc!==undefined){
  setMode(2,+d.proc)
  if(mobile())$('right').classList.add('open')
 }
 else if(d.chin){
  playing=false
  graft=false
  chinMove=d.chin
  movement=1
  sync()
  if(step===3)orient(['short','long'].includes(chinMove)?0:1)
 }
 else if(id==='chinPreview'){
  setMode(4)
  simulator.chin(chinMove)
 }
 else if(id==='chinGhost'){
  showReference=!showReference
  btn.classList.toggle('on',showReference)
  btn.setAttribute('aria-pressed',String(showReference))
  btn.textContent=(showReference?'隐藏':'显示')+'术前骨段轮廓'
  updateReference()
  dirty=true
 }
 else if(d.graft!==undefined){
  graft=d.graft==='1'
  sync()
  if(camera.zoom<3.1)$('detail').click()
 }
 else if(id==='gapInfo')modal('<h2>颏成形术的骨间隙</h2><p>目前看到的是骨段刚固定时的示意。钛板和螺钉用于稳定骨段。之后骨组织会逐渐愈合、改建，愈合程度因人而异。</p><h3>前移、后移和缩短</h3><p>这个模型中，截骨面仍有部分接触。边缘出现的台阶可以从侧面或下方看到。接触充分、固定稳定时，医生可能选择让骨组织自行愈合。</p><h3>延长与植骨</h3><p>下巴向下移时，两段骨头之间可能形成间隙。医生会结合间隙大小、骨接触、固定稳定性和术式，判断是否需要植骨。有些术式会使用自体骨块，也有无需植骨的做法。</p><p>在「延长」的固定步骤中，可切换「仅固定」与「植骨示意」。图中的骨块只表示一种处理方式。</p><a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC13607103/" target="_blank">颏成形术与自体组织移植综述 ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/31568891/" target="_blank">无需间置植骨的延长术式 ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/23296759/" target="_blank">间置骨移植病例研究 ↗</a>')
 else if(d.view!==undefined)orient(+d.view,mode||isolated?selected:'lower')
 else if(d.pick)pick(d.pick)
 else if(d.eye){
  if(isolated)isolated=''
  if(visible.has(d.eye))visible.delete(d.eye)
  else visible.add(d.eye)
  sync()
 }else if(d.step!==undefined){playing=false;goStep(+d.step)}
 else if(d.premolar!==undefined){
  playing=false
  locatePremolars=d.premolar==='1'
  sync()
 }
 else if(d.back!==undefined){back=!!+d.back;sync()}
 else if(id==='showAll'){isolated='';visible=new Set(layers.map(l=>l[2]));sync();orient(-1,'lower')}
 else if(id==='profileButton'){
  showProfile=xray||!showProfile
  xray=false
  visible.delete('nerve')
  sync()
 }
 else if(id==='brackets'){
  showBrackets=!showBrackets
  sync()
 }
 else if(id==='xray'||id==='nerve'||id==='demoNerve'){
  xray=!xray
  if(xray)visible.add('nerve')
  else if(id==='nerve'||id==='demoNerve')visible.delete('nerve')
  sync()
 }else if(id==='labels'){
  labels=!labels
  btn.classList.toggle('on',labels)
  dirty=true
 }
 else if(id==='isolate'){isolated=isolated?'':layerOf(selected);spread=0;orient();sync()}
 else if(id==='hardware'){showHardware=!showHardware;sync()}
 else if(id==='detail'){
  const s=camera.position.x>=orbit.target.x?1:-1
  orient(-1)
  if(newPlan()){
   tween.target.set(s*17,40,59)
   tween.b.setFromUnitVectors(vec(0,0,1),vec(s*.75,.02,1).normalize())
   tween.zoom=mobile()?2.4:2.65
   return
  }
  tween.target.set(...(proc===5?[0,7,70]:proc===4?[s*44,75,53]:proc===1?[s*15,72,73]:[s*40,31,30]))
  tween.b.setFromUnitVectors(vec(0,0,1),vec(s*(proc===2||proc===3?1:.55),.05,proc===2||proc===3?.18:1).normalize())
  tween.zoom=proc===5?4.4:proc===1?3.05:3.7
 }
 else if(id==='reset'){spread=0;isolated='';simulator.stop();orient(-1,'lower');sync()}
 else if(id==='rotate'){orbit.autoRotate=!orbit.autoRotate;btn.classList.toggle('on',orbit.autoRotate);dirty=true}
 else if(id==='prev'||id==='next'||id==='compare'){
  playing=false
  const compare=id==='compare'&&newPlan()
  const prior=id==='compare'&&proc===5?tween:null
  goStep(id==='prev'?step-1:id==='compare'?(step===4?0:4):(step+1)%5,compare)
  if(id==='compare'&&proc===5)tween=prior
 }
 else if(id==='play'){
  playing=!playing
  if(playing&&step===4)goStep(0)
  playTime=performance.now()-(newPlan()&&step===3?movement*2200:0)
  info()
 }
 else if(id==='risk')modal('<h2>风险与恢复</h2><p>'+procedures[proc].risk+'</p><h3>术前评估</h3><p>医生会了解病史、用药、口腔健康和手术目标，结合影像评估骨骼与神经关系。正颌治疗通常还需正畸团队共同规划。</p><h3>术后恢复</h3><p>早期可能有肿胀、疼痛和张口受限。口腔清洁、饮食、用药及复诊安排以手术团队指导为准。出现呼吸困难或大量出血时应立即寻求急救。</p><h3>复诊时可询问</h3><p>我的骨骼与神经位置有什么特点？手术会改变哪些功能和外观？有哪些替代方案？感觉恢复和复诊如何安排？</p>')
 else if(id==='help')modal(guide)
 else if(id==='sources')modal(sources+'<a href="https://pubmed.ncbi.nlm.nih.gov/20927516/" target="_blank">颧骨颧弓 L 形截骨 ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/27801697/" target="_blank">颧骨手术并发症分析 ↗</a><a href="https://www.baoms.org.uk/patients/procedures/25/genioplasty_chin_surgery" target="_blank">英国口腔颌面外科医师协会 · 颏成形术 ↗</a><a href="https://my.clevelandclinic.org/health/treatments/24041-sliding-genioplasty" target="_blank">克利夫兰诊所 · 滑动式颏成形术 ↗</a>')
 else if(id==='close')document.querySelector('dialog').close()
 else if(id==='openPhotos'){photoSimulator.open()}
 else if(id==='full'){if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen()}
 else if(id==='showLayers'||id==='showInfo'){
  const target=$(mode===4?(id==='showLayers'?'scenes':'adjust'):(id==='showLayers'?'left':'right'))
  const opened=target.classList.contains('open')
  closePanels()
  target.classList.toggle('open',!opened)
  if((proc===5||newPlan())&&!opened&&target.id==='right')target.scrollTop=0
 }
 if(mobile()&&d.pick){closePanels();$('right').classList.add('open')}
})
document.addEventListener('fullscreenchange',()=>{$('full').innerHTML=icon(document.fullscreenElement?'minimize':'maximize');icons()})
window.addEventListener('resize',dimensions)
orbit.addEventListener('start',()=>{tween=null;orbit.autoRotate=false;$('rotate').classList.remove('on');all('[data-view]').forEach(el=>el.classList.remove('on'))})
orbit.addEventListener('change',()=>dirty=true)
const ray=new T.Raycaster()
let start
canvas.onpointerdown=e=>{start=[e.clientX,e.clientY];if(mobile())closePanels()}
canvas.onpointerup=e=>{
 if(mode===4)return
 if(!start||Math.hypot(start[0]-e.clientX,start[1]-e.clientY)>5)return
 const rect=canvas.getBoundingClientRect()
 ray.setFromCamera(new T.Vector2((e.clientX-rect.x)/rect.width*2-1,1-(e.clientY-rect.y)/rect.height*2),camera)
 const hits=ray.intersectObjects(parts.filter(p=>p.visible),false)
 const hit=xray?hits.find(h=>h.object.userData.key==='nerve')||hits[0]:hits[0]
 if(hit){
  const {key,id,kind}=hit.object.userData
  if(!mode)pick(kind||key,id)
  if(mobile())$('right').classList.add('open')
 }
}
function pins(){
 const box=$('pins')
 if(!labels||mode===4||camera.zoom>3.1){box.innerHTML='';return}
 const side=camera.position.x>=orbit.target.x?1:-1
 const w=canvas.clientWidth,h=canvas.clientHeight
 const origin=canvas.offsetLeft
 const items=mode?proc===0?[['angle','下颌角',[side*40,24,14],-1]]:proc===1?[['upper','上颌骨',[side*24,72,66],1]]:proc===2?[['joint','髁突',[side*49,80,0],-1],['lower','下颌体',[side*22,14,57],1]]:[['upper','上颌骨',[side*24,72,66],1],['lower','下颌体',[side*22,14,57],1]]:[
 ['skull','额骨',[side*28,163,69],-1,'3200'],['face','颧骨',[side*51,94,47],1,side>0?'3287':'3392'],['upper','上颌骨',[side*23,72,66],-1,side>0?'3269':'3375'],['lower','下颌骨',[side*19,13,62],-1,'3289'],['angle','下颌角',[side*40,24,14],1,'3289']]
 if(mode&&newPlan()){
  const front=proc===7
  items.splice(0,items.length,
   ['upper',front?'上前牙骨段':'上颌骨段',front?[side*13,53,75]:[side*25,57,65],1],
   ['lower',front?'下前牙骨段':'下颌体',front?[side*10,15,72]:[side*26,15,47],-1])
  if(front&&step===1&&locatePremolars)items.push(['teeth','第一前磨牙',[side*23,36,65],1])
 }
 if(mode&&proc===4)items.splice(0,items.length,['face','颧骨体',[side*51,76,43],-1],['arch','颧弓',[side*61,81,16],1])
 if(mode&&proc===5){
  items.splice(0,items.length,['chin','颏部',[0,3,70],-1],['teeth','下前牙',[side*6,26,76],1])
  if(shown('nerve'))items.push(['mental','颏神经',mentalExit[side],1])
 }else if(!mode&&shown('nerve')&&['mental','infra','lingual','nerve'].includes(selected)){
  const landmarks={mental:mentalExit[side],infra:infraExit[side],lingual:[side*19,27,34],nerve:mandibularEntry[side]}
  items.splice(0,items.length,[selected,details[selected][0],landmarks[selected],1])
 }else if(shown('nerve')){
  if(!mode||proc!==1&&proc!==4)items.push(['nerve','下牙槽神经',mandibularEntry[side],1])
  if(!mode||proc===1||proc===3||proc===4||newPlan())items.push(['infra','眶下神经',infraExit[side],-1])
 }
 const placed=[]
 box.innerHTML=''
 for(const [key,title,position,dir,id] of items){
  if(!shown(layerOf(key))||mobile()&&items.length>3&&!['angle','upper','nerve','infra'].includes(key))continue
  if(mode&&key==='angle'&&step===4)continue
  const world=vec(...position)
  if(id)world.add(byId[id].position)
  if(mode&&step>=3&&newPlan()&&(key==='upper'||key==='lower')){
   world.addScaledVector(proc===7?frontSetback:key==='upper'?upperLift:lowerSetback,movement)
  }else{
   if(mode&&step>=3&&key==='upper')world.z+=2.4*movement
   if(mode&&step>=3&&key==='lower')world.z+=(back?-2.4:2.4)*movement
  }
  if(mode&&step>=3&&activeLower()&&key==='nerve')world.z+=(back?-2.4:2.4)*movement
  if(mode&&step===4&&activeLower()&&!back&&key==='nerve')world.y-=1.15*(world.z-8)/37
  if(!mode&&layerOf(key)==='nerve')world.add(vec(side*24,key==='infra'?-12:-49,18).multiplyScalar(spread))
  if(mode&&proc===4&&step>=3&&key!=='infra')world.x-=3*side*movement
  if(mode&&proc===5&&step>=3&&key==='chin')world.add(chinOffset())
  if(mode&&key==='angle'&&step===3)world.add(vec(19*side,-15,-4).multiplyScalar(movement))
  const p=world.clone().project(camera)
  if(Math.abs(p.x)>.95||Math.abs(p.y)>.92)continue
  const x=(p.x+1)*w/2,y=(1-p.y)*h/2
  const left=dir*side<0
  const available=left?x:w-x
  const len=Math.min(mobile()?42:mode?136:Math.max(85,available-w*.13),available-95)
  if(len<16||y<40||y>h-(mobile()?126:84)||placed.some(p=>Math.abs(p.y-y)<35&&p.left===left))continue
  if(!xray&&!mode){
   ray.setFromCamera(p,camera)
   const hit=ray.intersectObjects(parts.filter(p=>p.visible),false)[0]
   if(hit&&hit.point.distanceTo(world)>22)continue
  }
  placed.push({y,left})
  const el=document.createElement('div')
  el.className='pin '+(left?'flip ':'')+(selected===key?'active ':'')+(layerOf(key)==='nerve'?'gold':'')
  el.style.left=origin+x+'px';el.style.top=y+'px'
  el.innerHTML='<span style="width:'+len+'px"></span><button '+(mode?'':'data-pick="'+key+'"')+'>'+title+'</button>'
  box.appendChild(el)
 }
}
function render(now){
 requestAnimationFrame(render)
 if($('ct').open)return
 const dt=Math.min(100,now-previous);previous=now
 if(playing&&newPlan()&&step===3){
  const percent=Math.min(100,Math.round((now-playTime)/22))
  if(percent!==Math.round(movement*100)){
   movement=percent/100
   $('move').value=percent
   $('move').style.setProperty('--p',percent+'%')
   $('movePct').textContent=percent+'%'
   model()
  }
 }
 if(playing&&proc===7&&step===1&&locatePremolars&&now-playTime>1100){
  locatePremolars=false
  sync()
 }
 if(playing&&newPlan()&&step===4&&now-playTime>1200&&!showBrackets){
  showBrackets=true
  $('brackets').classList.add('on')
  model()
 }
 if(playing&&now-playTime>(newPlan()?3200:7400)){
  if(step===4){playing=false;info()}else goStep(step+1)
 }
 if(tween){
  const t=Math.min(1,(now-tween.start)/550),smooth=t*t*(3-2*t)
  orbit.target.lerpVectors(tween.from,tween.target,smooth)
  const q=tween.a.clone().slerp(tween.b,smooth)
  camera.position.copy(vec(0,0,800).applyQuaternion(q)).add(orbit.target)
  camera.zoom=T.MathUtils.lerp(tween.oldZoom,tween.zoom,smooth)
  camera.updateProjectionMatrix()
  if(t>=1)tween=null
  dirty=true
 }
 orbit.update(dt/1000)
 if(animating){
  animating=false
  for(const p of parts){
   const end=p.userData.end
   p.position.lerp(end,1-Math.exp(-dt/110))
   if(p.position.distanceTo(end)>.05)animating=true
   else p.position.copy(end)
  }
  dirty=true
 }
 if(!dirty)return
 if(mode===4)simulator.render()
 else if(xray||tween||animating||orbit.autoRotate)renderer.render(scene,camera)
 else composer.render()
 pins()
 dirty=false
}
const simulator=createSimulator({scene,renderer,camera,orbit,byId,skinIds,icons,orient,dirty:()=>dirty=true,closePanels,mobile})
const photoSimulator=createPhotoSimulator()
createCT({boneMaterial,boneLighting})
sync()
dimensions()
orient()
requestAnimationFrame(render)
