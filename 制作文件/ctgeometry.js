// Test-only instrumentation for ctcheck.py --geometry. The page under test
// receives the same messages. Keep only aggregate results from fixture data.
import {addDisplacement} from './ct-morph.js'
import {chinProfile,chinAmounts} from './ct-cut.js'

const controls=[
 {mode:'cheek',lateral:-4},{mode:'angle',arc:8,lateral:-5},
 {mode:'jaw',upper:3,lower:-3},{mode:'chin',cut:8,forward:4,length:0}
]
function deformed(base,frame,skin){
 const delta=new Float32Array(base.length)
 for(const setting of controls)addDisplacement(delta,base,frame,setting,skin,2)
 for(let i=0;i<base.length;i++)delta[i]+=base[i]
 return delta
}

// Count large changes in triangle orientation. This is not equivalent to
// self-intersection. Also sample determinant signs in the continuous field.
function normal(p,a,b,c,out){
 const u=p[b]-p[a],v=p[b+1]-p[a+1],w=p[b+2]-p[a+2]
 const x=p[c]-p[a],y=p[c+1]-p[a+1],z=p[c+2]-p[a+2]
 out[0]=v*z-w*y
 out[1]=w*x-u*z
 out[2]=u*y-v*x
}
function checkMesh({vertices:base,faces},frame,skin){
 const result=deformed(base,frame,skin)
 if(!result.every(Number.isFinite))throw Error('Non-finite position')
 const before=[],after=[]
 let turned=0,degenerate=0
 for(let i=0;i<faces.length;i+=3){
  const a=faces[i]*3,b=faces[i+1]*3,c=faces[i+2]*3
  normal(base,a,b,c,before)
  normal(result,a,b,c,after)
  if(before[0]**2+before[1]**2+before[2]**2<1e-12){degenerate++;continue}
  const dot=before[0]*after[0]+before[1]*after[1]+before[2]*after[2]
  if(dot<=0)turned++
 }
 // Every 13th vertex, four points forming a small right tetrahedron.
 const eps=.025,samples=Math.ceil(base.length/39)
 const points=new Float32Array(samples*12)
 for(let i=0,k=0;i<base.length;i+=39,k+=12){
  for(let v=0;v<4;v++)for(let j=0;j<3;j++)points[k+3*v+j]=base[i+j]+(v===j+1?eps:0)
 }
 const p=deformed(points,frame,skin)
 let min=Infinity,folds=0
 for(let i=0;i<p.length;i+=12){
  normal(p,i,i+3,i+6,after)
  const det=(after[0]*(p[i+9]-p[i])+after[1]*(p[i+10]-p[i+1])+after[2]*(p[i+11]-p[i+2]))/eps**3
  if(det<=0)folds++
  min=Math.min(min,det)
 }
 return {triangles:faces.length/3,turned,degenerate,samples,folds,min:Number(min.toFixed(3))}
}

// Central anterior surface strips relative to the estimated contact.
// These are geometry proxies, not segmented teeth or anatomical labels.
function anterior({vertices:v},frame){
 const values=new Float32Array(v.length)
 addDisplacement(values,v,frame,controls[2],false,1)
 const edge=new Map(),strips=[[],[],[]]
 const chin=chinProfile(v,frame)
 const {height}=chinAmounts(frame,{cut:10,length:0},2)
 let overlap=0
 for(let i=0;i<v.length;i+=3){
  const band=Math.round(v[i+2]-frame.division)
  if(Math.abs(v[i]-frame.chin.x)>10||Math.abs(band)>8||v[i+1]>frame.front+20)continue
  edge.set(band,Math.min(edge.get(band)??Infinity,v[i+1]))
 }
 for(let i=0;i<v.length;i+=3){
  const band=Math.round(v[i+2]-frame.division)
  if(!edge.has(band)||Math.abs(v[i]-frame.chin.x)>10||v[i+1]>edge.get(band)+2.5)continue
  if(chin[i/3]<height)overlap++
  if(Math.abs(band)===2)continue
  strips[band>2?0:band< -2?1:2].push(-values[i+1])
 }
 const [upper,lower,contact]=strips.map((s,i)=>{
  s.sort((a,b)=>a-b)
  return {n:s.length,median:s.length?Number(s[s.length>>1].toFixed(2)):null,
   weak:s.filter(v=>Math.abs(v)<1.5).length,still:s.filter(v=>Math.abs(v)<.1).length,
   reversed:i===2?null:s.filter(v=>i===0?v<-.1:v>.1).length}
 })
 return {upper,lower,contact,overlap}
}
window.Worker=class extends Worker {
 constructor(...args){
  super(...args)
  this.addEventListener('message',({data:{bone,skin,frame}})=>{
   if(!bone)return
   const result=window.ctMetrics={}
   if(!frame)return
   result.bone=checkMesh(bone,frame,false)
   if(skin)result.skin=checkMesh(skin,frame,true)
   result.anterior=anterior(bone,frame)
  })
 }
}
