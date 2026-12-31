import * as T from 'three'
import {updateBounds,updateNormals} from './mesh-math.js'
export const scenarios=[
 ['高颧骨与外扩颧弓','正面观察面中部宽度，转到斜侧面看颧骨的突出程度。',[100,0,0,0],0],
 ['宽下颌角','侧面看弧形截骨，正面看下颌角宽度。切换骨骼层可对照切除的骨块。',[0,100,0,0],0],
 ['双颌前突','上下牙列同时向前，上下唇随之突出。侧面更容易观察。',[0,0,95,90],1],
 ['地包天 · 反咬合','下前牙位于上前牙前方。下颌前突或上颌发育不足都可能出现这种关系。',[0,0,-30,100],1],
 ['上牙前突 · 覆盖增大','上前牙在水平方向上明显领先下前牙。上颌前突或下颌后缩均可影响覆盖。',[0,0,100,-38],1],
 ['深覆合','上前牙在垂直方向上过多覆盖下前牙。切换牙列视图，观察两排牙齿的重叠。',[0,0,12,0,100],0],
 ['自定义组合','混合调整颧弓、下颌角和上下颌的突出程度。',[65,60,60,45],0],
 ['颏部形态','侧面观察下巴前后位置，正面观察长度。下巴变化时，牙列保持原位。',[0,0,0,0,0,-85,0],1]
]
const $=id=>document.getElementById(id)
const reference=50
const icon=name=>'<i data-lucide="'+name+'"></i>'
const gauss=(v,w)=>Math.exp(-v*v/w/w)
const ramp=(v,a,b)=>T.MathUtils.smoothstep(v,a,b)
// All three pieces share the same reference shape. The width control only
// adjusts the preoperative flare and is independent of the amount removed.
function angleOffset(x,y,z,width){
 const region=ramp(y,5,20)*(1-ramp(y,30,60))*(1-ramp(z,18,45))*ramp(z,-12,2)
 const corner=(1-ramp(y,26,34))*(1-ramp(z,16,25))
 return Math.sign(x)*(4+3*corner)*(width-1)*ramp(Math.abs(x),20,41)*region
}

function angleSkin(x,y,z,width,progress,extra,wideAngle){
 const a=Math.abs(x)
 const cheek=ramp(a,22,48)*gauss(y-24,26)*ramp(z,-15,8)*(1-ramp(z,32,64))
 const rim=ramp(a,18,40)*ramp(z,-9,12)*(1-ramp(z,21,55))*gauss(y-16,21)
 const flare=wideAngle?3.5*rim*Math.max(0,1-2*progress):0
 const lateral=5*cheek+flare-progress*(2*cheek+3*rim)-extra*4*rim
 return [Math.sign(x)*width*lateral,width*rim*(progress+.65*extra)]
}

// Derive the polishing band from the actual cut surface. The shared boundary
// stays fixed so that the original pieces can be shown in their exact positions.
function polishBand(source,pieces){
 const pos=source.attributes.position
 const weights=new Float32Array(pos.count)
 // The profile is zero beyond 5 mm. Query just the 27 neighboring
 // cells instead of comparing every jaw vertex with every fragment.
 const cells=new Map(),cell=x=>Math.floor(x/5)
 const key=(x,y,z)=>(x*1024+y)*1024+z
 for(const {base} of pieces){
  const p=base.attributes.position
  for(let i=0;i<p.count;i++){
   const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
   const id=key(cell(x),cell(y),cell(z))
   if(!cells.has(id))cells.set(id,[])
   cells.get(id).push(x,y,z)
  }
 }
 for(let i=0;i<pos.count;i++){
  const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i)
  if(Math.abs(x)<30||y>50||z>40)continue
  const a=cell(x),b=cell(y),c=cell(z)
  let nearest=25
  for(let u=a-1;u<=a+1;u++)for(let v=b-1;v<=b+1;v++)for(let w=c-1;w<=c+1;w++){
   const bin=cells.get(key(u,v,w))
   if(!bin)continue
   for(let j=0;j<bin.length;j+=3){
    const dx=x-bin[j],dy=y-bin[j+1],dz=z-bin[j+2]
    nearest=Math.min(nearest,dx*dx+dy*dy+dz*dz)
   }
  }
  const distance=Math.sqrt(nearest)
  weights[i]=ramp(distance,0,1.5)*(1-ramp(distance,2,5))*ramp(Math.abs(x),30,43)
 }
 return weights
}

function volume(geometry){
 const pos=geometry.attributes.position,indices=geometry.index.array
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
 let total=0
 for(let i=0;i<indices.length;i+=3){
  a.fromBufferAttribute(pos,indices[i])
  b.fromBufferAttribute(pos,indices[i+1])
  c.fromBufferAttribute(pos,indices[i+2])
  total+=a.dot(b.cross(c))
 }
 return Math.abs(total)/6000
}
// Local ear coordinates run towards the nose (u) and upwards (v).
// The outer rim, inner folds and concha share a single continuous surface.
function makeEar(side){
 const geo=new T.SphereGeometry(1,96,80)
 const position=geo.attributes.position
 const colors=new Float32Array(position.count*3)
 const curve=points=>new T.SplineCurve(points.map(([x,y])=>new T.Vector2(x,y))).getPoints(30)
 const ridge=(u,v,points,width)=>{
  let distance=Infinity
  for(let j=1;j<points.length;j++){
   const {x:a,y:b}=points[j-1],{x:c,y:d}=points[j]
   const dx=c-a,dy=d-b
   const t=T.MathUtils.clamp(((u-a)*dx+(v-b)*dy)/(dx*dx+dy*dy),0,1)
   distance=Math.min(distance,Math.hypot(u-a-t*dx,v-b-t*dy))
  }
  return gauss(distance,width)
 }
 const helix=curve([[7,5],[11,11],[10,18],[6,23],[-2,26],[-10,23],[-15,17],[-17,7],[-16,-3],[-13,-13],[-9,-18]])
 const antihelix=curve([[-9,-11],[-10,-4],[-8,3],[-7,10],[-5,15],[-2,20]])
 const crus=curve([[-7,9],[-3,11],[3,12]])
 const root=curve([[10,9],[7,6],[4,5],[-1,4]])
 for(let i=0;i<position.count;i++){
  const a=position.getZ(i),b=position.getY(i),out=position.getX(i)
  const v=30*b
  const u=a*(16.6+2.9*b)-3.8*b-1.5
  const x=68.4+.13*v-.18*u
  const front=ramp(out,.04,.48)
  const rim=ridge(u,v,helix,3.15)
  const fold=Math.max(ridge(u,v,antihelix,3.5),ridge(u,v,crus,2.6))
  const bridge=ridge(u,v,root,2.7)
  const tragus=gauss(u-8.6,3.6)*gauss(v+5.2,4.6)
  const antiTragus=gauss(u+1.7,3.7)*gauss(v+12,3.2)
  const bowl=gauss(u-1,8.5)*gauss(v+2.3,10.5)
  const canal=gauss(u-5.4,3.2)*gauss(v+3.9,3.1)
  const groove=gauss(u+13,3)*gauss(v-5,14)
  const hollow=gauss(u-2.7,6.6)*gauss(v+3,7.5)
  const fossa=gauss(u+.3,4.4)*gauss(v-16,3.7)
  const lobe=gauss(v+22,6.8)
  const relief=4.2*rim+3.4*fold+2.6*bridge+4.2*tragus+2.8*antiTragus
               -3.2*bowl-1.6*canal-2.6*groove+1.6*lobe
  // Taper the lateral projection where the lower helix meets the lobule.
  // Keep the side profile (u, v) and the inner folds in place.
  const lowerRim=ramp(v,-27,-18)*(1-ramp(v,-18,5))*(1-ramp(u,-8,0))
  const depth=out*6.4+front*(relief*(1-.48*ramp(u,1,10))-3.6*hollow-2.8*canal-1.65*fossa-3.5*lowerRim)
  position.setXYZ(i,side*(x+depth)-.65,82+v,-10+u)
  const light=1-front*(.22*bowl+.32*hollow+.36*canal+.32*groove+.26*fossa)
  colors.set([light,light*(.95-.12*bowl),light*(.93-.13*bowl)],i*3)
 }
 if(side<0){
  const index=geo.index
  for(let i=0;i<index.count;i+=3){
   const a=index.getX(i)
   index.setX(i,index.getX(i+1))
   index.setX(i+1,a)
  }
 }
 geo.setAttribute('color',new T.BufferAttribute(colors,3))
 geo.computeVertexNormals()
 return geo
}
export function createSimulator({scene,renderer,camera,orbit,byId,skinIds,materials,icons,orient,dirty,closePanels,mobile}){
 const root=new T.Group()
 root.visible=false
 scene.add(root)
 const heads=[new T.Group(),new T.Group()]
 heads.forEach(m=>root.add(m))
 const skinMat=new T.MeshStandardMaterial({color:0xf0b89a,roughness:.79,side:T.DoubleSide,vertexColors:true})
 skinMat.onBeforeCompile=shader=>{
  shader.vertexShader='attribute vec3 restPoint; varying vec3 skinPos;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n skinPos=restPoint;')
  shader.fragmentShader='varying vec3 skinPos;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   float grain=fract(sin(dot(floor(skinPos*2.6),vec3(12.9898,78.233,34.975)))*43758.5453);
   diffuseColor.rgb*=.97+.05*grain;
   // Anchor both contours to the original facial surface throughout deformation.
   float x=abs(skinPos.x+.65), y=skinPos.y;
   float t=clamp((x-14.)/42.,0.,1.);
   float arch=118.25+2.8*sin(t*3.65)-2.2*t*t;
   float width=3.65*(1.-smoothstep(.48,1.,t))+.32;
   float strands=sin(x*2.25-y*1.4+sin(y*.65+x*.35));
   float browEdge=abs(y-arch)-width-.07*strands;
   float brow=(1.-smoothstep(-.95,.95,browEdge))*smoothstep(13.,19.,x)
             *(1.-smoothstep(52.,56.,x))*smoothstep(48.,64.,skinPos.z);
   vec3 brown=vec3(.045,.025,.017)*(.98+.18*strands);
   diffuseColor.rgb=mix(diffuseColor.rgb,brown,brow*.93);
   float u=clamp(x/25.4,0.,1.);
   float line=35.4+.65*sin(u*6.28)-.75*u;
   float upper=42.8-1.85*exp(-x*x/13.)-8.*pow(u,1.85);
   float lower=27.1+7.55*pow(u,2.1);
   float edgeDistance=max(max(y-upper,lower-y),x-25.4);
   float lip=(1.-smoothstep(-.7,.85,edgeDistance))*smoothstep(68.,75.,skinPos.z);
   float crease=1.-smoothstep(.1,.68,abs(y-line));
   vec3 red=mix(vec3(.49,.145,.13),vec3(.39,.105,.09),smoothstep(-.3,.3,y-line));
   red*=1.-.62*crease;
   red+=.027*exp(-(y-31.)*(y-31.)/2.56)*(1.-u);
   diffuseColor.rgb=mix(diffuseColor.rgb,red*diffuseColor.rgb/vec3(.87,.48,.34),lip);
   float edge=smoothstep(-34.,-15.,skinPos.y);
   diffuseColor.rgb*=.38+edge*.62;`)
 }
 const colors={2813:0x302925,1289:0xf6eee7,1297:0x4c3020,1340:0xf6eee7,1348:0x4c3020,1317:0xf9f5ee,1368:0xf9f5ee}
 const nodes=[]
 const earMaterial=new T.MeshStandardMaterial({color:0xf0b89a,roughness:.79,vertexColors:true})
 const ears=[-1,1].map(side=>{
  const geo=makeEar(side)
  return heads.map(head=>{
   const ear=new T.Mesh(geo,earMaterial)
   head.add(ear)
   return ear
  })
 })
 const parameters=['颧骨外扩','下颌角外扩','上颌前后','下颌前后','前牙垂直重叠','下巴前后','下巴长度']
 for(const id of Object.keys(byId)){
  if(!/^\d+$/.test(id)||id==='2812'||id==='2814')continue
  const ref=byId[id],skin=skinIds.includes(id)
  const mat=skin?(id==='2810'?skinMat:new T.MeshStandardMaterial({color:colors[id],roughness:+id<1500?.3:.7,side:T.DoubleSide})):materials[ref.userData.key].clone()
  if(!skin){mat.onBeforeCompile=materials[ref.userData.key].onBeforeCompile;mat.opacity=1;mat.vertexColors=!!ref.geometry.attributes.color;mat.transparent=false;mat.depthWrite=true;mat.side=T.DoubleSide}
  if(id==='2813'){
   mat.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 scalp;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n scalp=position;')
    shader.fragmentShader='varying vec3 scalp;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
     // Follow the upper ear contour and leave the sideburn in front of it.
     float h=(scalp.y-82.)/30.;
     float width=17.5+3.*h;
     float u=(scalp.z+11.5+3.8*h)/width;
     float border=length(vec2(u,h));
     float earGap=1.12+.12*smoothstep(-.1,1.,h);
     earGap+=.018*sin(scalp.z*1.9+scalp.y*1.2);
     if(abs(scalp.x+.65)>55.&&border<earGap)discard;
     float fade=smoothstep(earGap,earGap+.18,border);
     diffuseColor.rgb=mix(vec3(.22,.12,.085),diffuseColor.rgb,fade);`)
   }
  }
  if(id==='1289'||id==='1340'){
   mat.roughness=.22
   mat.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 eyePos;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n eyePos=position;')
    shader.fragmentShader='varying vec3 eyePos;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    vec2 p=vec2(eyePos.x-(eyePos.x>0.?29.8:-31.1),eyePos.y-95.8);
    float r=length(p);
    float fiber=.5+.5*sin(atan(p.x,p.y)*45.+r*1.7);
    vec3 iris=mix(vec3(.035,.015,.008),vec3(.145,.063,.025),fiber*.65+.25);
    iris=mix(iris,vec3(.012,.008,.006),smoothstep(4.65,5.6,r));
    iris=mix(vec3(.004,.003,.002),iris,smoothstep(2.2,2.8,r));
    diffuseColor.rgb=mix(iris,diffuseColor.rgb,smoothstep(5.5,5.9,r));
    diffuseColor.rgb+=vec3(.75)*(1.-smoothstep(.5,.95,length(p-vec2(-1.65,1.8))));`)
   }
  }
  const items=heads.map(head=>{
   const geo=ref.geometry.clone()
   if(id==='2810')geo.setAttribute('restPoint',ref.geometry.attributes.position)
   const mesh=new T.Mesh(geo,mat)
   head.add(mesh)
   return mesh
  })
  const point=ref.geometry.attributes.position
  const weights=skin?new Float32Array(point.count*4):null
  const tint=id==='2810'?new Float32Array(point.count*3):null
  if(skin)for(let i=0;i<point.count;i++){
   const x=Math.abs(point.getX(i)),y=point.getY(i),z=point.getZ(i)
   weights.set([ramp(x,27,68)*gauss(y-78,29)*ramp(z,-15,30),gauss(y-43,17)*ramp(z,39,79)*gauss(x,39),ramp(48-y,0,27)*ramp(z,15,69)*gauss(x,56),gauss(y-36,18)*ramp(z,52,80)],i*4)
   if(id==='2810'){
    // Leave room behind the concha so the base head cannot fill the recess.
    const recess=gauss(z+7.3,6.8)*gauss(y-79,8)*ramp(x,55,65)
    if(recess>.001){
     for(const item of items){
      const pos=item.geometry.attributes.position
      pos.setX(i,point.getX(i)-Math.sign(point.getX(i))*recess*5.8)
     }
    }
    const blush=gauss(x-43,18)*gauss(y-73,14)*ramp(z,30,57)
    const shadow=gauss(y-98,11)*gauss(x-31,18)*ramp(z,31,57)
    const nostril=gauss(x-11,4)*gauss(y-56,3)*ramp(z,84,92)
    const beard=gauss(y-8,31)*ramp(z,24,55)
    const temple=gauss(x-62,15)*gauss(y-96,34)
    const v=1-shadow*.39-nostril*.72-beard*.16-temple*.10
    tint.set([v,v-blush*.21,v-blush*.17],i*3)
   }
  }
  if(id==='2810')items.forEach(m=>{
   m.geometry.setAttribute('color',new T.BufferAttribute(tint.slice(),3))
   m.geometry.setAttribute('basePosition',m.geometry.attributes.position.clone())
  })
  nodes.push({id,items,ref,weights,skin})
 }
 let preset=0,values=[...scenarios[0][2],0,0,0],amount=reference,display=0,brush=false,history=[]
 let showGum=false,showCut=false
 const jaw=nodes.find(n=>n.id==='3289')
 const intact=jaw.items.map(item=>item.geometry)
 const wide=byId.simangle_0.geometry
 const wideItems=jaw.items.map(()=>wide.clone())
 const intactMaterial=jaw.items[1].material
 const cutMaterial=intactMaterial.clone()
 cutMaterial.onBeforeCompile=intactMaterial.onBeforeCompile
 cutMaterial.vertexColors=false
 const cuts=new Map()
 const maxAngleLevel=Object.keys(byId).filter(id=>/^simangle_[1-9]\d*$/.test(id)).length
 const removed=new T.MeshStandardMaterial({color:0xff9854,roughness:.75})
 // Keep the retained and removed meshes from the same Boolean partition.
 function angleCut(level){
  if(!level)return null
  if(!cuts.has(level)){
   const key='simangle_'+level
   const source=byId[key].geometry
   const pieces=[-1,1].map(side=>{
    const base=byId[key+'_'+side].geometry
    const mesh=new T.Mesh(base.clone(),removed)
    heads[1].add(mesh)
    return {mesh,base}
   })
   const polish=polishBand(source,pieces)
   const removedVolume=pieces.reduce((sum,piece)=>sum+volume(piece.base),0)
   cuts.set(level,{source,geometry:source.clone(),polish,pieces,removedVolume})
  }
  return cuts.get(level)
 }
 function angleExtra(progress){
  return preset===1?Math.max(0,2*progress-1):0
 }
 function updateAngle(width,progress){
  // Keep the reference cut at level six and use the remaining levels above 50%.
  const extra=angleExtra(progress)
  const steps=extra?6+(maxAngleLevel-6)*extra:8*progress*(2-progress)
  const level=Math.round(width*steps)
  const cut=display===1?angleCut(level):null
  for(let side=0;side<2;side++){
   const item=jaw.items[side]
   item.geometry=side&&cut?cut.geometry:width?wideItems[side]:intact[side]
   item.material=width?cutMaterial:intactMaterial
  }
  for(const entry of cuts.values()){
   for(const {mesh,base} of entry.pieces){
    mesh.visible=entry===cut&&display===1&&showCut
    if(!mesh.visible||mesh.userData.width===width)continue
    mesh.userData.width=width
    const p=base.attributes.position,out=mesh.geometry.attributes.position
    for(let i=0;i<p.count;i++){
     const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
     out.setXYZ(i,x+angleOffset(x,y,z,width),y,z)
    }
    out.needsUpdate=true
    updateNormals(mesh.geometry)
    updateBounds(mesh.geometry)
   }
  }
  if($('showCut')){
   $('cutRange').textContent=level?level+' / '+maxAngleLevel+' 档':'未切除'
   $('showCut').disabled=!cut
   $('showCut').classList.toggle('on',showCut&&!!cut)
   $('showCut').textContent=showCut&&cut?'隐藏切除骨块':'显示切除骨块'
   $('showCut').setAttribute('aria-pressed',String(showCut&&!!cut))
  }
  return cut
 }
 const skin=nodes.find(n=>n.id==='2810')
 const originalTint=skin.items[0].geometry.attributes.color.array
 const mask=new Float32Array(skin.ref.geometry.attributes.position.count)
 const lipVertices=[]
 const rest=skin.ref.geometry.attributes.position
 for(let i=0;i<rest.count;i++){
  if(Math.abs(rest.getX(i)+.65)<15&&rest.getY(i)>=28&&rest.getY(i)<=42&&rest.getZ(i)>78)lipVertices.push(i)
 }
 const maxDepth=12
 let radius=32,intensity=5
 const ray=new T.Raycaster()
 const cursor=document.createElement('div')
 cursor.id='brushCursor'
 $('stage').appendChild(cursor)
 const canvas=$('view')
 function updateBrush(){
  const tint=skin.items[1].geometry.attributes.color
  for(let i=0;i<mask.length;i++){
   const a=brush?Math.min(.46,mask[i]*.075):0
   const j=i*3
   tint.setXYZ(i,originalTint[j]*(1-a),originalTint[j+1]*(1-a)+a*1.1,originalTint[j+2]*(1-a)+a*1.4)
  }
  tint.needsUpdate=true
  let depth=0
  for(const value of mask)depth=Math.max(depth,value)
  if($('brushDepth'))$('brushDepth').textContent=depth.toFixed(1)+' mm'
  if($('undo'))$('undo').disabled=!history.length
  $('quickUndo').disabled=!history.length
  if($('clearBrush'))$('clearBrush').disabled=!depth
  dirty()
 }
 function measure(cut){
  const output=$('measure')
  if(!output)return
  if(preset===1&&display===1){
   const before=volume(jaw.items[0].geometry),after=volume(jaw.items[1].geometry)
   const removed=cut?cut.removedVolume:0
   const finish=Math.max(0,before-after-removed)
   const line=(label,value)=>'<div>'+label+'<b>'+value.toFixed(2)+' cm³</b></div>'
   output.innerHTML='<span>参考模型 · 下颌骨体积</span>'+line('术前',before)+line('术后保留',after)+line('双侧切除骨块',removed)+line('局部修边',finish)
   return
  }
  const row=(name,vals)=>'<div>'+name+'<b>'+vals[0].toFixed(1)+' → '+vals[1].toFixed(1)+' mm</b></div>'
  const widths=(y0,y1)=>skin.items.map(mesh=>{
   const p=mesh.geometry.attributes.position
   let min=Infinity,max=-Infinity
   for(let i=0;i<p.count;i++){
    if(p.getY(i)<y0||p.getY(i)>y1||p.getZ(i)<0)continue
    min=Math.min(min,p.getX(i))
    max=Math.max(max,p.getX(i))
   }
   return max-min
  })
  const lips=skin.items.map(mesh=>Math.max(...lipVertices.map(i=>mesh.geometry.attributes.position.getZ(i))))
  if(preset===7){
   const positions=skin.items.map(mesh=>{
    const p=mesh.geometry.attributes.position
    let tip=-Infinity,height=Infinity
    for(let i=0;i<p.count;i++){
     if(Math.abs(p.getX(i))>12||p.getY(i)>17||p.getZ(i)<54)continue
     tip=Math.max(tip,p.getZ(i))
     height=Math.min(height,p.getY(i))
    }
    return [tip,height]
   })
   const delta=positions[1][0]-positions[0][0],vertical=positions[0][1]-positions[1][1]
   output.innerHTML='<span>参考模型 · 术前 → 术后示意</span><div>下巴'+(delta>=0?'前移':'后移')+'<b>'+Math.abs(delta).toFixed(1)+' mm</b></div><div>下巴'+(vertical>=0?'延长':'缩短')+'<b>'+Math.abs(vertical).toFixed(1)+' mm</b></div>'
   return
  }
  if(preset===2){
   output.innerHTML='<span>参考模型 · 术前 → 术后示意</span><div>唇部前缘后移<b>'+Math.max(0,lips[0]-lips[1]).toFixed(1)+' mm</b></div>'
   return
  }
  if(preset===3||preset===4){
   const gap=heads.map((h,i)=>nodes.find(n=>n.id==='1265').items[i].geometry.boundingBox.max.z-nodes.find(n=>n.id==='1258').items[i].geometry.boundingBox.max.z)
   output.innerHTML='<span>参考模型 · 术前 → 术后示意</span>'+row('前牙水平覆盖',gap)
   return
  }
  output.innerHTML='<span>参考模型 · 术前 → 术后示意</span>'+(preset===0?row('面中部宽度',widths(66,82)):preset===1?row('下脸宽度',widths(17,28)):preset===6?row('面中部宽度',widths(66,82))+row('下脸宽度',widths(17,28))+'<div>唇部前缘变化<b>'+Math.abs(lips[0]-lips[1]).toFixed(1)+' mm</b></div>':row('前牙重叠',heads.map((h,i)=>nodes.find(n=>n.id==='1258').items[i].geometry.boundingBox.max.y-nodes.find(n=>n.id==='1265').items[i].geometry.boundingBox.min.y)))
 }
 function update(){
  for(const pair of ears)for(const ear of pair)ear.visible=display===0
  const shape=preset+':'+values.join(',')
  // In the combined scene the jaw flare is a starting shape, like the
  // other six sliders. Only the dedicated cut uses the widened mesh.
  const combined=preset===6
  const width=values[1]/100
  const cutWidth=combined?0:width
  const cut=updateAngle(cutWidth,amount/100)
  for(const {id,items,ref,skin,weights} of nodes){
   for(let side=0;side<2;side++){
    const mesh=items[side]
    const key=ref.userData.key
    const isDental=key==='teeth'||key==='gum'
    mesh.visible=display===0?skin:display===1?!skin:isDental
    if(preset===7&&display===1)mesh.visible=key==='lower'||isDental
    if(key==='gum'&&!showGum)mesh.visible=false
    if(!mesh.visible&&!['2810','1258','1265'].includes(id))continue
    if(!side&&mesh.userData.shape===shape)continue
    mesh.userData.shape=shape
    const g=mesh.geometry,buf=g.attributes.position
    const cutJaw=id==='3289'&&side&&cut
    const base=cutJaw?cut.source.attributes.position:id==='3289'&&cutWidth?wide.attributes.position:g.attributes.basePosition||ref.geometry.attributes.position
    const ratio=side?1-amount/reference:1
    const flare=combined?width*ratio:width
    const cheekScale=preset===0 && ratio>0 ? 0.85 : 1
    const a=values[0]*.13*cheekScale,c=values[2]*.13,d=values[3]*.15,e=values[4]*.06
    const progress=side?amount/100:0
    const extra=angleExtra(progress)
    const contactRelief=Math.max(0,Math.min(1,(d-c)*ratio/2.4))*1.15
    const chinForward=(values[5]||0)*.085*ratio
    const chinLength=(values[6]||0)*.065*ratio
    for(let i=0;i<buf.count;i++){
     const x=base.getX(i),y=base.getY(i),z=base.getZ(i)
     let dx=0,dy=0,dz=0
     if(skin){
      const w=i*4
      const r=ratio
      dx=Math.sign(x)*a*weights[w]*r
      dz=(a*.48*weights[w]+c*weights[w+1]+d*weights[w+2])*r
      dy=-e*weights[w+3]*r
      if(id==='2810'&&flare){
       const [lateral,rim]=angleSkin(x,y,z,flare,combined?0:progress,extra,preset===1)
       dx+=lateral
       dy+=rim*4
       dz+=rim*1.5
      }
      if(id==='1289'||id==='1340')dz+=.65
      if(id==='2810'&&z>72&&y>25&&y<45){
       dz+=1.6*gauss(x+.65,15)*(gauss(y-31,3.4)+.65*gauss(y-39,3.2))
      }
      if(side&&id==='2810'){
       const depth=mask[i]
       if(depth){
        const lateral=ramp(Math.abs(x),14,56)
        const forward=1-lateral
        const norm=Math.hypot(lateral,forward)
        dx-=Math.sign(x)*depth*lateral/norm
        dz-=depth*forward/norm
       }
      }
     }else{
      const up=ref.userData.group==='up'
      if(key==='lower'||!up&&isDental){
       if(id==='3289'&&flare)dx=angleOffset(x,y,z,combined?1+flare:flare)
       dz=d*ramp(z,-8,36)*ratio
       dy=(!up&&isDental?e*.32:0)*ratio-contactRelief*(isDental?1:ramp(z,8,45))
      }
      if(key==='upper'||up&&isDental){
       dz=c*(isDental?1:ramp(87-y,0,29))*ratio
       dy=-e*(isDental?1:ramp(87-y,0,29))*ratio
      }
      if(['3287','3392','3281','3386'].includes(id)){
       dx=Math.sign(x)*a*ramp(Math.abs(x),34,60)*gauss(y-79,24)*ramp(z,-15,23)*ratio
       dz=a*.3*ramp(Math.abs(x),30,57)*gauss(y-78,24)*ramp(z,14,38)*ratio
      }
     }
     if((chinForward||chinLength)&&(id==='2810'||id==='3289')){
      const factor=id==='2810'?ramp(z,42,76)*ramp(25-y,0,20)*gauss(x,34):ramp(z,45,67)*ramp(8-y,0,6)*gauss(x,23)
      dz+=chinForward*factor
      dy-=chinLength*factor
     }
     if(cutJaw)dx-=Math.sign(x)*.25*progress*cut.polish[i]
     buf.setXYZ(i,x+dx,y+dy,z+dz)
    }
    buf.needsUpdate=true
    // Preserve angle-weighted normals at the thin triangles bordering the cut.
    if(id!=='3289'||cutWidth!==1)updateNormals(g)
    updateBounds(g)
   }
  }
  measure(cut)
  dirty()
 }
 let activePointer=null,stroke=null
 $('quickUndo').onclick=()=>$('undo')?.click()
 $('endBrush').onclick=()=>{if(brush)paint(false)}
 function paint(on){
  brush=on
  if(!on){
   if(activePointer!==null&&canvas.hasPointerCapture(activePointer))canvas.releasePointerCapture(activePointer)
   activePointer=stroke=null
  }
  $('tools').classList.toggle('brushing',on)
  $('brush')?.setAttribute('aria-pressed',on)
  orbit.enabled=!brush
  canvas.classList.toggle('painting',brush)
  cursor.style.display='none'
  $('brush')?.classList.toggle('on',brush)
  if($('brush'))$('brush').innerHTML=icon('focus')+(brush?'结束擦除':'局部擦除')
  if($('brushOptions'))$('brushOptions').hidden=!brush
  if($('brushTip'))$('brushTip').textContent=brush?'在术后脸上按住拖动。青色显示已涂区域，结束擦除后查看实际轮廓。':'在术后脸上涂抹可局部内收，和调整进度独立。'
  if($('brush'))icons()
  updateBrush()
 }
 function panel(){
  $('scenes').innerHTML='<div class="heading">'+icon('layers')+'模拟场景</div>'+scenarios.map(([title],i)=>'<button class="scenario '+(i===preset?'on':'')+'" data-scenario="'+i+'">'+title+icon('chevron-right')+'</button>').join('')+'<div class="settings"><div class="heading">观察层</div><div class="tabs">'+['外观','骨骼','牙列'].map((n,i)=>'<button class="'+(i===display?'on':'')+'" data-display="'+i+'">'+n+'</button>').join('')+'</div></div>'
  $('adjust').innerHTML='<div class="tag">外观模拟</div><h1>'+scenarios[preset][0]+'</h1><p>'+scenarios[preset][1]+'</p><div class="movement"><div>调整进度<span id="amountText">'+amount+'%</span></div><input type="range" id="amount" min="0" max="100" value="'+amount+'" style="--p:'+amount+'%"><div class="ends"><span>术前</span><span>完全调整</span></div></div><div class="row"><button id="brush" '+(display?'disabled':'')+'>'+icon('focus')+'局部擦除</button><button id="undo">'+icon('refresh-ccw')+'撤销擦除</button></div><div class="simnote">在右侧脸部涂抹，局部减弱突出。百分比表示模型形变进度。</div><details '+(preset===6?'open':'')+'><summary>自定义术前形态</summary>'+parameters.map((t,i)=>'<div class="movement"><div>'+t+'<span id="value'+i+'">'+values[i]+'</span></div><input type="range" data-param="'+i+'" min="'+(i===2||i===3?-100:0)+'" max="100" value="'+values[i]+'"></div>').join('')+'</details><button class="footbtn" id="replay">'+icon('play')+'播放术前术后变化</button><button class="footbtn" id="clearSim">'+icon('refresh-ccw')+'恢复当前场景</button>'
  if(display!==0){
   $('scenes').querySelector('.settings').insertAdjacentHTML('beforeend','<button id="simGum" aria-pressed="'+showGum+'" class="'+(showGum?'on':'')+'">'+icon('layers')+'牙龈<em></em></button>')
  }
  $('scenes').insertAdjacentHTML('afterbegin','<button id="openPhotos">'+icon('scan-face')+'导入三视图'+icon('chevron-right')+'</button>')
  const slider=$('amount')
  slider.setAttribute('aria-label','调整进度')
  for(const field of $('adjust').querySelectorAll('[data-param]')){
   field.setAttribute('aria-label',parameters[+field.dataset.param])
   field.style.setProperty('--p',(field.value-field.min)*100/(field.max-field.min)+'%')
  }
  if(preset===7){
   $('adjust').querySelector('details').hidden=true
   const choices=[['forward','前移'],['back','后移'],['short','缩短'],['long','延长']]
   const buttons=choices.map(([key,name])=>'<button data-chin-sim="'+key+'" class="'+(key===chinDirection?'on':'')+'">'+name+'</button>').join('')
   $('adjust').querySelector('.movement').insertAdjacentHTML('beforebegin','<div class="tabs" id="chinOptions">'+buttons+'</div>')
  }
  slider.nextElementSibling.innerHTML='<span>术前</span><button id="reference" title="回到参考轮廓">50% 参考</button><span>进一步调整</span>'
  $('amountText').classList.toggle('extra',amount>reference)
  $('adjust').querySelector('.simnote').outerHTML='<div id="brushTip" class="simnote"></div><div id="brushOptions" hidden><div class="movement"><div>笔刷大小<span id="radiusText">'+radius+'</span></div><input id="radius" type="range" min="16" max="48" value="'+radius+'"></div><div class="movement"><div>擦除力度<span id="strengthText">'+intensity+'</span></div><input id="strength" type="range" min="1" max="9" value="'+intensity+'"></div></div><div id="brushResult"><span>局部最大内收 <b id="brushDepth">0.0 mm</b></span><button id="clearBrush">清除</button></div>'
  $('radius').setAttribute('aria-label','笔刷大小')
  $('strength').setAttribute('aria-label','擦除力度')
  paint(brush)
  $('undo').disabled=!history.length
  $('adjust').querySelector('.movement').insertAdjacentHTML('afterend','<div id="measure"></div>')
  if(display===1&&preset===1){
   $('brush').parentElement.hidden=true
   $('brushTip').hidden=true
   $('brushResult').hidden=true
   $('measure').insertAdjacentHTML('afterend','<div class="row"><button id="showCut" aria-pressed="false">显示切除骨块</button></div><div class="simnote">截骨范围 <b id="cutRange"></b> · 橙色为切除骨块。磨削仅示意切缘修整。</div>')
  }
  measure()
  if(preset!==6){
   const mode=preset===7?5:preset===0?3:preset===1?1:2
   $('adjust').insertAdjacentHTML('beforeend','<button data-mode="'+mode+'" class="footbtn">查看相关手术演示 →</button>')
  }
 }
 let playing=0,playEnd=reference
 function change(v){
  amount=v
  $('amount').value=v
  $('amount').style.setProperty('--p',v+'%')
  $('amountText').classList.toggle('extra',v>reference)
  $('amountText').textContent=v+'%'
  update()
 }
 let chinDirection='forward'
 function select(i){
  preset=i
  showCut=false
  values=[...scenarios[i][2]]
  while(values.length<7)values.push(0)
  if(i===7){
   values[5]=chinDirection==='forward'?-85:chinDirection==='back'?85:0
   values[6]=chinDirection==='long'?-85:chinDirection==='short'?85:0
  }
  amount=reference
  mask.fill(0)
  history=[]
  playing=0
  paint(false)
  display=i===5?2:0
  panel()
  update()
  orient(i===7&&['short','long'].includes(chinDirection)?0:scenarios[i][3])
  if(mobile())closePanels()
 }
 $('scenes').onclick=e=>{
  const button=e.target.closest('button')
  const d=button?.dataset
  if(!d)return
  if(button.id==='simGum'){
   showGum=!showGum
   button.classList.toggle('on',showGum)
   button.setAttribute('aria-pressed',String(showGum))
   update()
   return
  }
  if(d.scenario!==undefined)select(+d.scenario)
  if(d.display!==undefined){
   paint(false)
   display=+d.display
   panel()
   update()
   orient(display===2?0:preset===7?(['short','long'].includes(chinDirection)?0:1):-1)
   if(mobile())closePanels()
  }
 }
 $('adjust').oninput=e=>{
  playing=0
  if(e.target.id==='amount')change(+e.target.value)
  else if(e.target.id==='radius'){
   radius=+e.target.value
   $('radiusText').textContent=radius
  }else if(e.target.id==='strength'){
   intensity=+e.target.value
   $('strengthText').textContent=intensity
  }
  else if(e.target.dataset.param!==undefined){
   const i=+e.target.dataset.param
   values[i]=+e.target.value
   $('value'+i).textContent=values[i]
   e.target.style.setProperty('--p',(e.target.value-e.target.min)*100/(e.target.max-e.target.min)+'%')
   update()
  }
 }
 $('adjust').onclick=e=>{
  const id=e.target.closest('button')?.id
  const direction=e.target.closest('button')?.dataset.chinSim
  if(direction){chinDirection=direction;select(7)}
  if(id==='reference'){
   playing=0
   change(reference)
  }
  if(id==='showCut'){
   showCut=!showCut
   updateAngle(values[1]/100,amount/100)
   dirty()
  }
  if(id==='brush'){
   playing=0
   paint(!brush)
   if(brush&&mobile())closePanels()
  }
  if(id==='undo'&&history.length){
   const old=history.pop()
   mask.set(old)
   updateBrush()
   update()
  }
  if(id==='clearBrush'){
   saveStroke()
   mask.fill(0)
   updateBrush()
   update()
  }
  if(id==='clearSim')select(preset)
  if(id==='replay'){
   paint(false)
   playEnd=amount||reference
   playing=performance.now()
   if(mobile())closePanels()
   dirty()
  }
 }
 function saveStroke(){
  history.push(mask.slice())
  if(history.length>30)history.shift()
  return history[history.length-1]
 }
 function stamp(e){
  const rect=canvas.getBoundingClientRect()
  cursor.style.left=canvas.offsetLeft+e.clientX-rect.left+'px'
  cursor.style.top=canvas.offsetTop+e.clientY-rect.top+'px'
  const r=radius
  cursor.style.width=cursor.style.height=2*r*rect.height/(camera.top-camera.bottom)*camera.zoom*heads[1].scale.x+'px'
  const point=new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height)
  if(mobile()&&($('compareLabels').classList.contains('vertical')?point.y>0:point.x<0)){
   cursor.style.display='none'
   return
  }
  ray.setFromCamera(point,camera)
  const mesh=skin.items[1]
  const hit=ray.intersectObject(mesh)[0]
  const local=hit&&mesh.worldToLocal(hit.point)
  const valid=local&&local.y>=-5&&local.y<100&&local.z>0
  cursor.style.display=valid?'block':'none'
  if(!valid||activePointer!==e.pointerId)return
  if(!stroke)stroke=saveStroke()
  const v=mesh.geometry.attributes.position
  for(let i=0;i<v.count;i++){
   const y=v.getY(i)
   const dist=Math.hypot(v.getX(i)-local.x,y-local.y,v.getZ(i)-local.z)
   if(dist>=r)continue
   const weight=(1-ramp(dist,0,r))*ramp(y,-12,8)*(1-ramp(y,84,102))
   mask[i]=Math.max(mask[i],Math.min(maxDepth,stroke[i]+intensity*weight))
  }
  updateBrush()
  update()
 }
 canvas.addEventListener('pointerdown',e=>{
  if(!brush||!root.visible||!e.isPrimary||e.button!==0||activePointer!==null)return
  activePointer=e.pointerId
  stroke=null
  canvas.setPointerCapture(e.pointerId)
  stamp(e)
 })
 canvas.addEventListener('pointermove',e=>{if(brush&&root.visible&&e.isPrimary)stamp(e)})
 canvas.addEventListener('pointerleave',()=>cursor.style.display='none')
 for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>{
  if(activePointer===e.pointerId){
   activePointer=stroke=null
   if(e.pointerType==='touch')cursor.style.display='none'
  }
 })
 function render(){
  if(playing){
   const t=Math.min(1,(performance.now()-playing)/3000)
   const value=Math.round(t*playEnd)
   if(amount!==value)change(value)
   if(t>=1)playing=0
   else dirty()
  }
  const w=canvas.clientWidth,h=canvas.clientHeight
  const split=mobile(),vert=split&&w/h<.85
  const span=vert?camera.top-camera.bottom:camera.right-camera.left
  const scale=display===2?2.45:vert?1.04:1
  const offset=new T.Vector3(vert?0:1,vert?-1:0,0).applyQuaternion(camera.quaternion).multiplyScalar(span*(split?.25:.245)/camera.zoom)
  const focusChin=preset===7&&display===1
  const center=new T.Vector3(0,display===2?33:focusChin?24:100,display===2?48:focusChin?40:0)
  heads.forEach((head,i)=>{
   const zoom=focusChin?1.58:scale
   head.scale.setScalar(zoom)
   head.position.copy(center).multiplyScalar(1-zoom).addScaledVector(offset,i?1:-1)
   if(focusChin)head.position.add(new T.Vector3(0,76,-40))
  })
  if(display===2)heads.forEach(h=>h.position.add(new T.Vector3(0,67,-48)))
  if(vert)heads.forEach(h=>h.position.y+=4)
  const label=$('compareLabels')
  label.classList.toggle('vertical',vert)
  label.style.left=canvas.parentElement.offsetLeft+canvas.offsetLeft+'px'
  label.style.width=w+'px'
  label.style.height=h+'px'
  label.style.top=canvas.parentElement.offsetTop+'px'
  if(!split){
   renderer.render(scene,camera)
   return
  }
  // Keep one shared camera and the full-resolution drawing buffer. Clip each
  // head to its own half, even if a pinch or pan takes it across the divider.
  const ratio=renderer.getPixelRatio()
  const edge=Math.round((vert?h:w)*ratio/2)/ratio
  renderer.setScissorTest(true)
  try{
   for(let i=0;i<2;i++){
    heads[0].visible=i===0
    heads[1].visible=i===1
    if(vert)renderer.setScissor(0,i?0:edge,w,i?edge:h-edge)
    else renderer.setScissor(i?edge:0,0,i?w-edge:edge,h)
    renderer.render(scene,camera)
   }
  }finally{
   heads[0].visible=heads[1].visible=true
   renderer.setScissorTest(false)
  }
 }
 function capture(){
  return {preset,values:[...values],amount,display,showGum,showCut,chinDirection,mask:mask.slice()}
 }
 function restore(saved){
  playing=0
  history=[]
  ;({preset,amount,display,showGum,showCut,chinDirection}=saved)
  values=[...saved.values]
  mask.set(saved.mask)
  panel()
  update()
 }
 function title(){return scenarios[preset][0]+' · '+['外观','骨骼','牙列'][display]+' '+amount+'%'}
 return {root,capture,restore,title,select,resume(elapsed,pausedAt){if(playing&&playing<=pausedAt)playing+=elapsed},show(){paint(false);panel();update()},render,stop(){paint(false);playing=0},chin(direction){chinDirection=direction;select(7)}}
}
