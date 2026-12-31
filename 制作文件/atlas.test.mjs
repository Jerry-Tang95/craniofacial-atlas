import {test} from 'node:test'
import {createHash} from 'node:crypto'
import {localFiles,remoteFiles} from './ct-io.js'
import {boneLabels,gridFor,surface} from './ct-volume.js'
import {lesson} from './lesson.mjs'
import {details,procedures} from './content.js'
import assert from 'node:assert/strict'
import * as T from 'three'
import {pack} from './pack.mjs'
import {unpack} from './assets.mjs'
import {nextFrame} from './frames.js'
import {indexRigid,avoidMobileMenu} from './picking.js'
import {updateBounds,updateNormals} from './mesh-math.js'
import {addDisplacement} from './ct-morph.js'
import {chinAmounts,splitAngle} from './ct-cut.js'

test('模型浮点值、索引溢出和短数据逐字节还原',()=>{
 for(const data of [
  new Float32Array([-0,1.2,-.001,Infinity,NaN,10]),
  Uint16Array.from({length:600},(_,i)=>i%2?65535-i:i),
  new Uint8Array(12000).fill(188),new Uint8Array([0,255]),new Float32Array(0)
 ]){
  const raw=Buffer.from(data.buffer)
  const encoded=pack(raw.toString('base64'),data.constructor)
  assert.deepEqual(Buffer.from(unpack(encoded,data.constructor).buffer),raw)
 }
})

test('同一帧合并请求，切换视图可刷新或取消',()=>{
 const queue=new Map()
 let id=0,calls=0
 globalThis.requestAnimationFrame=cb=>{queue.set(++id,cb);return id}
 globalThis.cancelAnimationFrame=i=>queue.delete(i)
 try{
  const render=nextFrame(()=>calls++)
  render();render();render()
  assert.equal(queue.size,1)
  render.flush();render.flush()
  assert.equal(calls,1)
  assert.equal(queue.size,0)
  render();render.cancel()
  assert.equal(queue.size,0)
 }finally{
  delete globalThis.requestAnimationFrame
  delete globalThis.cancelAnimationFrame
 }
})

test('横屏标注依次避开右下角菜单，保留锚点、左右方向和无冲突的标注',()=>{
 const pins=[
  {x:300,y:174,len:200,left:false},
  {x:297,y:240,len:203,left:true},
  {x:430,y:228,len:70,left:false},
  {x:312,y:105,len:188,left:false}
 ]
 const original=pins.map(p=>({...p}))
 const menu={left:462,top:214}
 avoidMobileMenu(pins,menu)
 assert.deepEqual(pins.map(({rise,run,...p})=>p),original)
 assert.deepEqual(pins[1],original[1])
 assert.deepEqual(pins[3],original[3])
 assert.equal(pins[2].y-pins[2].rise,192)
 assert.equal(pins[0].y-pins[0].rise,157)
 for(const p of [pins[0],pins[2]]){
  assert.ok(p.run>0 && p.run<=p.len && p.x+p.run<menu.left)
 }
})

test('BVH 保留三角面顺序、最近命中点和旋转后的拾取结果',()=>{
 const mesh=new T.Mesh(new T.SphereGeometry(4,72,48))
 mesh.rotation.y=.48
 mesh.position.set(-1,0,-8)
 mesh.updateMatrixWorld()
 const indices=mesh.geometry.index.array.slice()
 const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,0,-1))
 const hit=ray.intersectObject(mesh)[0]
 indexRigid(mesh)
 ray.firstHitOnly=true
 const result=ray.intersectObject(mesh)
 assert.equal(result.length,1)
 assert.ok(result[0].point.distanceTo(hit.point)<1e-6)
 assert.deepEqual(mesh.geometry.index.array,indices)
})

test('CT 法线与 Three.js 的索引网格结果一致，含重算和退化三角形',()=>{
 for(const geo of [new T.SphereGeometry(4,80,80),new T.TorusKnotGeometry(),new T.BoxGeometry(4,5,6)]){
  geo.computeBoundingBox()
  geo.computeBoundingSphere()
  const bounds=geo.boundingBox.clone(),sphere=geo.boundingSphere.clone()
  geo.boundingBox=geo.boundingSphere=null
  updateBounds(geo)
  assert.deepEqual(geo.boundingBox,bounds)
  assert.deepEqual(geo.boundingSphere,sphere)
  geo.computeVertexNormals()
  const reference=geo.attributes.normal.array.slice()
  geo.deleteAttribute('normal')
  updateNormals(geo)
  assert.deepEqual(geo.attributes.normal.array,reference)
  geo.attributes.position.array.fill(0)
  updateNormals(geo)
  assert.ok(geo.attributes.normal.array.every(n=>n===0))
 }
})

test('CT 的截骨上限、归零和局部擦除',()=>{
 const frame={division:30,z:0,x:0,width:90,depth:80,face:{width:130},front:-40,
  angleBack:30,cheekHeight:66,cheekDepth:-20,cheekSlope:.1,edgeStep:1,cornerHeight:20,
  lowerEdge:-35,inclination:0,chin:{x:0,front:-40}}
 assert.deepEqual(chinAmounts(frame,{cut:10,length:-10},2),{height:16.5,trim:10})
 assert.deepEqual(chinAmounts(frame,{cut:0,length:-10},2),{height:0,trim:0})
 const base=Float32Array.of(42,-20,66,0,-33,24,0,-35,37)
 const original=base.slice(),out=new Float32Array(base.length)
 for(const settings of [{mode:'cheek',lateral:-4},{mode:'angle',lateral:-5,arc:8},
   {mode:'jaw',upper:3,lower:-3},{mode:'chin',cut:8,forward:4}]){
  addDisplacement(out,base,frame,settings,false,0)
  addDisplacement(out,base,frame,settings,true,2,Float32Array.of(1,1,1))
 }
 assert.ok(out.every(v=>v===0))
 addDisplacement(out,base,frame,{mode:'jaw',upper:3,lower:-3},false,1)
 assert.ok(out[4]>0&&out[7]<0)
 assert.deepEqual(base,original)
})

test('切缘索引与切面缓存使用同一组交点',()=>{
 const vertices=Float32Array.of(0,0,1,-1,0,-1,1,0,-1,0,1,-1)
 const faces=Uint32Array.of(0,2,1,0,1,3,0,3,2,1,2,3)
 const result=splitAngle(vertices,faces,Float32Array.of(0,3,3,3),1,null,null)
 assert.equal(result.crossings.length,3)
 assert.equal(result.kept.length,21)
 assert.ok(result.rim.every(i=>i>=4&&i<7))
 assert.equal(result.caps.flat().length,3)
 assert.ok(result.caps.flat().every(i=>i>=4&&i<7))
})
test('256 种体素边界组合在骨面和外观层均还原修改前的顶点及面顺序',()=>{
 const h=createHash('sha256')
 for(const skin of [false,true])for(let mask=0;mask<256;mask++){
  const values=new Float32Array(64).fill(NaN),labels=new Uint8Array(64)
  for(let i=0;i<8;i++){
   const n=21+(i&1)+4*((i>>1)&1)+16*(i>>2)
   labels[n]=(mask>>i)&1
   values[n]=labels[n]?650+i:-120-i
  }
  const {vertices,faces}=surface({size:[4,4,4],step:.8,origin:[-3,4,1],values},labels,300,skin)
  h.update(vertices).update(faces)
 }
 // Computed from the unmodified e536e85 implementation (little endian).
 assert.equal(h.digest('hex'),'73d526f7be854c528364bcff2570afb533a9a36669c8bd8a5337050cc6abae3d')
})

test('CT 重采样保留坐标方向，漫填队列扩容后仍能清除游离块',()=>{
 const size=[129,129,129]
 const volume={size,spacing:[1,1,1],pixels:Float32Array.from({length:129**3},(_,i)=>i)}
 for(const [axes,dx] of [
  [[[1,0,0],[0,1,0],[0,0,1]],1],
  [[[-1,0,0],[0,-1,0],[0,0,1]],-1],
  [[[0,1,0],[0,0,1],[1,0,0]],129**2]
 ]){
  const grid=gridFor({...volume,axes},1)
  const mid=(grid.values.length-1)/2
  assert.equal(grid.values[mid],(volume.pixels.length-1)/2)
  assert.equal(grid.values[mid+1]-grid.values[mid],dx)
 }
 const values=new Float32Array(129**3)
 // A compact solid with an interior frontier larger than the initial queue.
 for(let z=1;z<=115;z++)for(let y=1;y<=115;y++){
  const row=129*(y+129*z)
  values.fill(10,row+1,row+116)
 }
 const speck=120+120*129+120*129**2
 values[speck]=10
 const mask=boneLabels({size,values},1,true)
 assert.equal(mask.reduce((total,v)=>total+v,0),115**3)
 assert.equal(mask[speck],0)
 assert.equal(mask[64+64*129+64*129**2],1)
})

test('本机影像按范围传输，支持交错响应并拒绝无效范围',async()=>{
 const files=localFiles([new Blob([Uint8Array.of(3,2,1)]),new Blob([Uint8Array.of(7,8,9,10)])])
 try{
  const [a,b]=remoteFiles(files.port,files.sizes)
  const bytes=await Promise.all([b.read(1,3),a.read(0,1),a.read(1,3)])
  assert.deepEqual(bytes.map(buf=>Array.from(new Uint8Array(buf))),[[8,9],[3],[2,1]])
  await assert.rejects(a.read(1,4),/无法读取/)
 }finally{
  files.close()
  files.port.close()
 }
})

test('离线讲义复用全部结构、手术步骤和风险提示',()=>{
 const html=lesson()
 assert.equal(html.match(/<section>/g).length,Object.keys(details).length+procedures.length)
 for(const p of procedures){
  assert.ok(html.includes(p.title)&&html.includes(p.risk))
  for(const [title] of p.steps)assert.ok(html.includes(title))
 }
})
