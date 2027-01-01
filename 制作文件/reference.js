import * as T from 'three'
import {readAtlas,unpack} from './assets.mjs'
import {indexRigid} from './picking.js'
import {details} from './content.js'
import {segmentInfo} from './orthognathic.js'

const vec=(...p)=>new T.Vector3(...p)
export const upperIds=['3269','3375','3273','3379','3395']
export const cheekIds=['3287','3392','3281','3386']
export const skinIds=['2810','2812','2813','2814','1289','1297','1340','1348','1317','1368']
export const groups={3200:'额骨',3274:'左顶骨',3380:'右顶骨',3309:'枕骨',3281:'左颞骨',3386:'右颞骨',3394:'蝶骨',3199:'筛骨',3265:'左泪骨',3371:'右泪骨',3287:'左颧骨',3392:'右颧骨',3272:'左鼻骨',3378:'右鼻骨',3269:'左上颌骨',3375:'右上颌骨',3273:'左腭骨',3379:'右腭骨',3395:'犁骨',3289:'下颌骨',1252:'上牙龈',1253:'下牙龈'}

// Surface landmarks on the reference mandible (3289) and maxillae (3269/3375).
export const mentalExit={1:[21.62,14.28,57.12],'-1':[-22.95,14.28,57.1]}
export const infraExit={1:[26.8,71.3,58.79],'-1':[-28.2,71.3,58.67]}
export const mandibularEntry={1:[36.82,44.6,11.7],'-1':[-38.17,44.6,11.7]}

export function material(color,roughness=.59){
 return new T.MeshStandardMaterial({color,roughness,side:T.DoubleSide})
}

// Reference data never flows into a scan. CT uses only the generic
// bone shader, with its own geometry and its own coordinate system.
export function createReference(scene,assets=readAtlas()){
 const {models,anchors,texture}=assets
 const boneMap=new T.Data3DTexture(texture,96,96,96)
 boneMap.format=T.RedFormat
 boneMap.wrapS=boneMap.wrapT=boneMap.wrapR=T.RepeatWrapping
 boneMap.minFilter=T.LinearMipmapLinearFilter
 boneMap.magFilter=T.LinearFilter
 boneMap.generateMipmaps=true
 boneMap.needsUpdate=true
 const parts=[], byId={}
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
 const volumes={}
 function loadMesh(id){
  const [positions,normals,indices,caps,lines,shade]=models[id]
  if(typeof shade==='number')volumes[id]=shade
  delete models[id]
  const base=id.replace(/^(fixed|L)/,'').replace(/[abcdg]$/,'')
  const segment=segmentInfo(id)
  const num=Number(base)
  const key=skinIds.includes(id)?'skin':num<1254?'gum':num<1300?'teeth':upperIds.includes(base)?'upper':id==='3289'||!num?'lower':['3287','3392','3272','3378','3265','3371'].includes(base)?'face':'skull'
  const group=key==='teeth'||key==='gum'?([1252,1261,1262,1263,1264,1265,1266,1267,1275,1276,1277,1278,1279,1280,1281].includes(num)?'up':'down'):key==='upper'?'up':key==='lower'?'down':'base'
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(unpack(positions,Float32Array),3))
  g.setAttribute('normal',new T.BufferAttribute(unpack(normals,Float32Array),3))
  g.setIndex(new T.BufferAttribute(unpack(indices,Uint16Array),1))
  if(typeof shade==='string'||shade instanceof Uint8Array){
   const ao=unpack(shade,Uint8Array)
   const colors=new Float32Array(ao.length*3)
   for(let i=0;i<ao.length;i++){
    const value=.17+.83*ao[i]/255
    colors[i*3]=value
    colors[i*3+1]=value*.94+.06
    colors[i*3+2]=value*.96+.04
   }
   g.setAttribute('color',new T.BufferAttribute(colors,3))
  }
  g.computeBoundingBox()
  if(id.startsWith('simangle_')){
   byId[id]=new T.Mesh(g,mat.lower)
   return
  }
  const layer=segment?byId[segment.source].userData:{key,group}
  const m=add(new T.Mesh(g,mat[layer.key]||mat.gum),layer.key,id,layer.group)
  if(!segment&&/^\d+$/.test(id)&&key!=='skin')indexRigid(m)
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
 // Decode secondary assets only on first use, then release the packed strings.
 function loadGroup(matches){
  for(const id of Object.keys(models))if(matches(id))loadMesh(id)
 }
 const isSkin=id=>skinIds.includes(id)
 loadGroup(id=>/^\d+$/.test(id)&&!isSkin(id))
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
 function groupsOrTooth(id){
  return !!groups[id]||byId[id]?.userData.key==='teeth'
 }
 function partTitle(key,id){
  if(key!=='teeth'||!id)return groups[id]||details[key][0]
  const i=+id
  const names=['第一磨牙','第一前磨牙','第二磨牙','第二前磨牙','中切牙','侧切牙','尖牙']
  return (i<1268?'左':'右')+(byId[id].userData.group==='up'?'上':'下')+names[i===1275?2:i===1276?0:i===1277?1:(i-1254)%7]
 }

 return {
  parts,byId,anchors,volumes,mat,highlight,cap,graftMaterial,boneMaterial,
  groupsOrTooth,partTitle,
  loadSimulation(){loadGroup(id=>isSkin(id)||id.startsWith('simangle_'))},
  loadProcedure(){loadGroup(id=>!isSkin(id)&&!id.startsWith('simangle_'))},
  loadProfile(){
   loadGroup(id=>id==='2810')
   return byId['2810'].geometry
  }
 }
}
