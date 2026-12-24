import numpy as np,trimesh as ts,json,base64
def mesh(data,id):
 v,n,f,*_=data[id]
 return ts.Trimesh(np.frombuffer(base64.b64decode(v),'f').reshape(-1,3),np.frombuffer(base64.b64decode(f),'u2').reshape(-1,3),process=False)
def targets(data):
 result={}
 def shoot(name,ids,points,direction):
  m=ts.util.concatenate([mesh(data,k) for k in ids])
  points=np.array(points,float)
  d=np.tile(direction,(len(points),1))
  pos,ray,faces=m.ray.intersects_location(points,d)
  hits=[]
  for i,start in enumerate(points):
   indices=np.where(ray==i)[0]
   if not len(indices):
    hits.append(None)
    continue
   j=indices[np.argmin(np.linalg.norm(pos[indices]-start,axis=1))]
   hits.append([pos[j].round(3).tolist(),m.face_normals[faces[j]].round(4).tolist()])
  if all(hits):
   # Sample the intervening cortical surface for the connecting strip.
   guide=np.array([p[0] for p in hits])
   course=np.vstack([np.linspace(a,b,11)[:-1] for a,b in zip(guide,guide[1:])]+[guide[-1:]])
   rays=np.tile(direction,(len(course),1))
   surface,idx,tri=m.ray.intersects_location(course-rays*8,rays)
   for i,point in enumerate(course):
    candidates=surface[idx==i]
    if len(candidates):
     near=candidates[np.argmin(np.linalg.norm(candidates-point,axis=1))]
     if np.linalg.norm(near-point)<3:
      course[i]=near
   result[name]={'hits':hits,'course':course.round(3).tolist()}
  print(name,[None if not p else np.round(p[0],1).tolist() for p in hits])
 for s in [1,-1]:
  for direction in [1,-1]:
   locations=[19,25,36,41] if direction==1 else [17,23,33,37]
   shoot('lower'+str(s)+'_'+str(direction),['ramus'+str(s),'post'+str(direction)],[[s*100,31,z] for z in locations],[-s,0,0])
  id='3269' if s==1 else '3375'
  shoot('upper'+str(s)+'_15',['fixed'+id],[[s*x,y,100] for x,y in [(15,62),(15,67),(15,76),(13,81)]],[0,0,-1])
  shoot('upper'+str(s)+'_30',['fixed'+id],[[s*100,y,45] for y in [62,67,76,81]],[-s,0,0])
  id='3287' if s==1 else '3392'
  for y in [75]:
   shoot('cheek'+str(s)+'_'+str(y),['fixed'+id],[[s*x,y,100] for x in [36,40,47,51]],[0,0,-1])
 for name,dy,dz in [('forward',.704,3.2),('back',-.616,-2.8),('short',1.35,0),('long',-1.5,0)]:
  segment=mesh(data,'chinshort' if name=='short' else 'chinsegment')
  segment.apply_translation([0,dy,dz])
  base=mesh(data,'chinbase')
  for s in [-1,1]:
   x=5*s
   # Each pair of screw heads follows the actual surface of the two segments.
   nameplate='chin_'+name+'_'+str(s)
   m=ts.util.concatenate([base,segment])
   positions=np.array([[x,11,95],[x,2.65+dy,95]])
   p,idx,tri=m.ray.intersects_location(positions,np.tile([0,0,-1],(2,1)))
   hits=[]
   for i in range(2):
    ids=np.where(idx==i)[0]
    j=ids[np.argmax(p[ids,2])]
    assert tri[j]<len(base.faces) if i==0 else tri[j]>=len(base.faces)
    hits.append([p[j].round(3).tolist(),m.face_normals[tri[j]].round(4).tolist()])
   course=np.linspace(hits[0][0],hits[1][0],11)
   if name=='long':m=ts.util.concatenate([m,mesh(data,'chingraft')])
   for i,pt in enumerate(course):
    p,idx,tri=m.ray.intersects_location([[x,pt[1],95]],[[0,0,-1]])
    if len(p):pt[2]=max(pt[2],p[:,2].max())
   # Bridge the step in the bone surface with a continuous outer contour.
   for i in range(1,10):
    course[i,2]=max(course[i,2],course[i-1,2]-.35)
   for i in range(9,0,-1):
    course[i,2]=max(course[i,2],course[i+1,2]-.35)
   result[nameplate]={'hits':hits,'course':course.round(3).tolist()}
   print(nameplate,[p[0] for p in hits])
 open('anchors.json','w').write(json.dumps(result))
