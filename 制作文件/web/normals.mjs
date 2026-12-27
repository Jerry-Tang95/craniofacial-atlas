// Predict angle-weighted normals from the already decoded positions. Every
// non-matching float is corrected from the stream, including on cut faces.
export function predictNormals(pos,tri){
 const n=new Float64Array(pos.length)
 function add(i,x,y,z,w){
  n[i]+=w*x
  n[i+1]+=w*y
  n[i+2]+=w*z
 }
 function angle(x){
  // Half-angle reduction keeps |t| <= tan(pi/8). Basic IEEE operations
  // avoid platform-dependent transcendentals in the predictor.
  const c=Math.min(1,Math.abs(x))
  const t=Math.sqrt((1-c)/2)/(1+Math.sqrt((1+c)/2))
  const q=t*t
  let a=0
  for(let j=39;j>=1;j-=2)a=1/j-q*a
  const result=4*t*a
  return x<0?Math.PI-result:result
 }
 for(let i=0;i<tri.length;i+=3){
  const a=3*tri[i],b=3*tri[i+1],c=3*tri[i+2]
  const u=pos[b]-pos[a],v=pos[b+1]-pos[a+1],w=pos[b+2]-pos[a+2]
  const p=pos[c]-pos[a],q=pos[c+1]-pos[a+1],r=pos[c+2]-pos[a+2]
  const x=v*r-w*q,y=w*p-u*r,z=u*q-v*p
  const len=Math.sqrt(x*x+y*y+z*z)
  if(len<1e-16)continue
  const e=u*u+v*v+w*w,f=p*p+q*q+r*r,g=u*p+v*q+w*r
  const A=angle(g/Math.sqrt(e*f))
  const B=angle((e-g)/Math.sqrt(e*(e+f-2*g)))
  const C=Math.PI-A-B
  if(!(A>=1e-8&&B>=1e-8&&C>=1e-8))continue
  add(a,x,y,z,A/len)
  add(b,x,y,z,B/len)
  add(c,x,y,z,C/len)
 }
 const normals=new Float32Array(pos.length)
 for(let i=0;i<n.length;i+=3){
  const x=n[i],y=n[i+1],z=n[i+2]
  const d=Math.sqrt(x*x+y*y+z*z)||1
  normals[i]=x/d
  normals[i+1]=y/d
  normals[i+2]=z/d
 }
 return normals
}
