import {Box3,BufferAttribute,Sphere} from 'three'

// Same area-weighted normal calculation as BufferGeometry.computeVertexNormals,
// specialized for indexed, tightly packed Float32 XYZ buffers.
export function updateNormals(geometry){
 const p=geometry.attributes.position.array,indices=geometry.index.array
 if(!geometry.attributes.normal){
  geometry.setAttribute('normal',new BufferAttribute(new Float32Array(p.length),3))
 }
 const n=geometry.attributes.normal.array
 n.fill(0)
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3
  const x=p[c]-p[b],y=p[c+1]-p[b+1],z=p[c+2]-p[b+2]
  const u=p[a]-p[b],v=p[a+1]-p[b+1],w=p[a+2]-p[b+2]
  const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u
  n[a]+=nx;n[a+1]+=ny;n[a+2]+=nz
  n[b]+=nx;n[b+1]+=ny;n[b+2]+=nz
  n[c]+=nx;n[c+1]+=ny;n[c+2]+=nz
 }
 for(let i=0;i<n.length;i+=3){
  const x=n[i],y=n[i+1],z=n[i+2]
  const inv=1/(Math.sqrt(x*x+y*y+z*z)||1)
  n[i]=x*inv
  n[i+1]=y*inv
  n[i+2]=z*inv
 }
 geometry.attributes.normal.needsUpdate=true
}

// The standard sphere pass recomputes the box. Derive both from the same
// packed coordinates without changing either the center or the radius.
export function updateBounds(geometry){
 const points=geometry.attributes.position.array
 const box=geometry.boundingBox??=new Box3()
 const sphere=geometry.boundingSphere??=new Sphere()
 let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity
 for(let i=0;i<points.length;i+=3){
  const x=points[i],y=points[i+1],z=points[i+2]
  minX=Math.min(minX,x);minY=Math.min(minY,y);minZ=Math.min(minZ,z)
  maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);maxZ=Math.max(maxZ,z)
 }
 box.min.set(minX,minY,minZ)
 box.max.set(maxX,maxY,maxZ)
 const center=box.getCenter(sphere.center)
 let radius=0
 for(let i=0;i<points.length;i+=3){
  const x=points[i]-center.x,y=points[i+1]-center.y,z=points[i+2]-center.z
  radius=Math.max(radius,x*x+y*y+z*z)
 }
 sphere.radius=Math.sqrt(radius)
}
