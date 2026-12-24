import numpy as np
from scipy.ndimage import gaussian_filter,maximum_filter
from anchors import mesh
import json,base64
from pathlib import Path
rng=np.random.default_rng(835)
def noise(r):
 v=gaussian_filter(rng.normal(size=(96,96,96)),r,mode='wrap')
 return v/v.std()
fine=noise(.45)
coarse=noise(2.8)
marble=noise(9)
pores=np.maximum(0,-fine-1.25)**2
val=np.clip(0.48+.095*fine+.12*coarse+.08*marble-.26*pores,0,1)
Path('texture.bin').write_bytes((val*255).astype('u1').tobytes())
data=json.load(open('geometry.json'))
keys=[k for k in data if k.isdigit() and (int(k)>=3000 or int(k)<1282)]
ms=[mesh(data,k) for k in keys]
v=np.vstack([m.vertices for m in ms])
norm=np.vstack([m.vertex_normals for m in ms])
p=v+norm*.95
samples=[]
for m in ms:
 tris=m.triangles
 count=np.clip(np.ceil(m.area_faces/1.6).astype(int),1,65)
 ti=np.repeat(np.arange(len(count)),count)
 bary=rng.random((len(ti),2))
 bary[bary.sum(1)>1]=1-bary[bary.sum(1)>1]
 samples.append(tris[ti,0]+(tris[ti,1]-tris[ti,0])*bary[:,0:1]+(tris[ti,2]-tris[ti,0])*bary[:,1:2])
surface=np.vstack([v,*samples])
ao=np.zeros(len(v))
total=ao.copy()
for j in range(42):
 y=(j+.5)/21-1
 r=(1-y*y)**.5
 d=np.array([r*np.cos(j*2.4),y,r*np.sin(j*2.4)])
 x=np.cross(d,[0,1,0])
 x=x/np.linalg.norm(x)
 frame=np.column_stack([x,np.cross(d,x),d])
 q=(surface-[0,105,-18])@frame
 uv=np.rint(q[:,:2]*1.35+320).astype(int)
 depth=np.full((640,640),-999.)
 np.maximum.at(depth,(uv[:,0],uv[:,1]),q[:,2])
 depth=maximum_filter(depth,size=3)
 at=(p-[0,105,-18])@frame
 pos=np.rint(at[:,:2]*1.35+320).astype(int)
 distance=depth[pos[:,0],pos[:,1]]-at[:,2]
 weight=np.maximum(0,norm@d)
 total+=weight
 ao+=weight*np.where(distance>1.5,np.exp(-distance/72),0)
ao=np.minimum(1,ao/np.maximum(total,.1))
shade=np.round(255*(1-ao*.85)).astype('u1')
offset=0
for k,m in zip(keys,ms):
 count=len(m.vertices)
 data[k].append(base64.b64encode(shade[offset:offset+count]).decode())
 offset+=count
Path('geometry.json').write_text(json.dumps(data))
print(len(v),len(surface),np.percentile(shade,[0,10,50,95]))
