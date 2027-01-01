import numpy as np,trimesh as ts,json,base64
def mesh(data,id):
 v,n,f,*_=data[id]
 return ts.Trimesh(np.frombuffer(base64.b64decode(v),'f').reshape(-1,3),np.frombuffer(base64.b64decode(f),'u2').reshape(-1,3),process=False)
def targets(data):
 result={}
 def shoot(name,ids,points,direction,shift=None):
  direction=np.asarray(direction,dtype=float)
  parts=[mesh(data,k) for k in ids]
  if shift is not None:parts[1].apply_translation(shift)
  m=ts.util.concatenate(parts)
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
   assert (faces[j]<len(parts[0].faces))==(i<len(points)//2),(name,i)
   hits.append([pos[j].round(3).tolist(),m.face_normals[faces[j]].round(4).tolist()])
  assert all(hits),name
  if all(hits):
   # Sample the intervening cortical surface for the connecting strip.
   guide=np.array([p[0] for p in hits])
   course=np.vstack([np.linspace(a,b,11)[:-1] for a,b in zip(guide,guide[1:])]+[guide[-1:]])
   rays=np.tile(direction,(len(course),1))
   surface,idx,tri=m.ray.intersects_location(course-rays*8,rays,multiple_hits=False)
   for i,point in enumerate(course):
    candidates=surface[idx==i]
    if len(candidates):
     delta=np.dot(candidates[0]-point,direction)
     if -4<delta<.45 or (name.startswith('liftUpper') and name.endswith('_30') and delta<0):
      course[i]=candidates[0]
   # Bridge a step instead of tracing down a cut wall.
   for j in range(3):
    for i in range(1,len(course)-1):
     if i%10==0:continue
     mid=(course[i-1]+course[i+1])*.5
     course[i]+=direction*min(0,np.dot(mid-course[i],direction))
   result[name]={'hits':hits,'course':course.round(3).tolist()}
  print(name,[None if not p else np.round(p[0],1).tolist() for p in hits])
 for s in [1,-1]:
  for direction in [1,-1]:
   locations=[22,28,37,41] if direction==1 else [22,28,35,39]
   shoot('lower'+str(s)+'_'+str(direction),['ramus'+str(s),'post'+str(direction)],[[s*100,31,z] for z in locations],[-s,0,0])
  id='3269' if s==1 else '3375'
  shoot('upper'+str(s)+'_15',[id+'a',id+'b'],[[s*x,y,100] for x,y in [(15,76),(16.5,71),(16.5,64),(21,62.5)]],[0,0,-1],[0,0,2.4])
  # Match each demonstration's final surface, including the stepped edges.
  shoot('liftUpper'+str(s)+'_15',[id+'a','lift_'+id],[[s*x,y,100] for x,y in [(15,76),(16.5,71),(16.5,64),(21,62.5)]],[0,0,-1],[0,2.4,0])
  cheek='3287' if s==1 else '3392'
  shoot('liftUpper'+str(s)+'_30',['liftCheek_'+cheek,'lift_'+id],[[s*100,y,z] for y,z in [(76,51),(71,52),(63,55),(59,56)]],[-s,0,0],[0,2.4,0])
  shoot('liftLower'+str(s),['liftRamus_'+str(s),'liftBody'],[[s*100,31,z] for z in [22,28,35,39]],[-s,0,0])
  # Bridge the lateral corner of the anterior segment, from the fixed
  # maxilla toward the repositioned tooth-bearing segment.
  points=[(29.5,68),(25.5,65.5),(18.8,61.5),(12.7,60.7)]
  shoot('frontUpper'+str(s),['frontBase_'+id,'frontMove_'+id],[[s*x,y,100] for x,y in points],[0,0,-1],[0,0,-4.2])
  shoot('frontLower'+str(s),['frontBase_3289','frontMove_3289'],[[s*100,10,z] for z in [47,50.5,56,59]],[-s,0,0],[0,0,-4.2])
  id='3287' if s==1 else '3392'
  shoot('upper'+str(s)+'_30',[id+'a',id+'b'],[[s*100,y,z] for y,z in [(76,48),(71,49),(64,50),(62,53)]],[-s,0,0],[0,0,2.4])
  shoot('cheek'+str(s)+'_body',[id+'c','fixed'+id],[[s*x,y,100] for x,y in [(36,74),(40,74),(45,74),(49,74)]],[0,0,-1])
  offset=0 if s==1 else 1.35
  shoot('cheekL'+str(s)+'_body',['L'+id+'c','L'+id+'d'],[[s*(x+offset),74,100] for x in [34.5,38.5,43,47]], [0,0,-1],[-3*s,0,0])
  id='3281' if s==1 else '3386'
  shoot('cheek'+str(s)+'_arch',[id+'c','fixed'+id],[[s*100,83,z] for z in [4,12]],[-s,0,0])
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
