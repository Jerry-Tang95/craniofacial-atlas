import json, numpy as np, trimesh as ts, manifold3d as md, base64
from pathlib import Path
from scipy.interpolate import PchipInterpolator
data={}
meshes={}
def encode(a):
 return base64.b64encode(a.tobytes()).decode()
def store(key,m,planes=(),caps=None):
 v=m.vertices
 f=m.faces
 if caps is None:caps=np.zeros(len(f),bool)
 for n,d in planes:
  caps|=(np.abs(v[f]@n-d)<.002).all(axis=1)
 edges=ts.grouping.group_rows(np.sort(ts.geometry.faces_to_edges(f[caps]),axis=1),require_count=1)
 lines=ts.geometry.faces_to_edges(f[caps])[edges] if caps.any() else []
 data[key]=[encode(v.astype('f')),encode(m.vertex_normals.astype('f')),encode(np.concatenate([f[~caps],f[caps]]).astype('u2')),int(caps.sum()*3),encode(v[lines].astype('f'))]
def make(m):
 a=md.Manifold(md.Mesh(m.vertices.astype('f'),m.faces.astype('u4')))
 assert a.status()==md.Error.NoError
 return a
def out(a):
 p=a.to_mesh()
 return ts.Trimesh(p.vert_properties,p.tri_verts,process=False)
def cut(m,n,d):
 n=np.array(n,dtype=float)
 return m.split_by_plane(n,d/np.linalg.norm(n))
def repair_anterior_maxilla(m,side):
 # Rebuild the thin facial wall of the incisor sockets under the nasal opening.
 # The two halves meet at the original midline. Keep the tooth sockets open below.
 u,y=np.meshgrid(np.linspace(0,15,31),np.linspace(45,57.4,32))
 x=-1.32+side*u
 z=80.45-.39*(y-46)-.16*u-.016*u**2
 z+=.72*np.exp(-((u-3.5)/2.5)**2)+.54*np.exp(-((u-9.5)/2.3)**2)
 z-=np.maximum(0,(u-12)/3)**2*2.2
 z-=np.maximum(0,(48-y)/3)**2*2.9
 z-=np.maximum(0,(y-56.5)/.9)**2*.7
 z+=1.25*np.exp(-(u/2.1)**2-((y-56)/2.4)**2)
 v=np.stack((x,y,z),axis=-1).reshape(-1,3)
 rows,cols=u.shape
 faces=[]
 for j in range(rows-1):
  for i in range(cols-1):
   a=j*cols+i
   faces.extend([[a,a+1,a+cols],[a+1,a+cols+1,a+cols]])
 shell=ts.creation.extrude_triangulation(v[:,:2],np.array(faces),1)
 shell.vertices[:,2]=np.tile(z.ravel(),2)-6*(shell.vertices[:,2]==0)
 shell.fix_normals()
 # Discard sealed internal pockets formed by the union, keeping the exterior.
 components=out(make(m)+make(shell)).split(only_watertight=False)
 repaired=max(components,key=lambda part:part.volume)
 assert repaired.is_volume and all(part is repaired or part.volume<0 for part in components)
 return repaired
for p in json.load(open('hi.json'))['parts']:
 path=Path('meshes/'+p['id']+'.bin')
 if not path.exists():continue
 v=np.fromfile(path,'f',p['vertexCount']*3).reshape(-1,3)*1000
 v[:,1]-=1500
 f=np.fromfile(path,'u4',offset=p['indices']).reshape(-1,3)
 m=ts.Trimesh(v,f)
 k=p['id'][2:]
 if k in ['3269','3375']:
  m=repair_anterior_maxilla(m,1 if k=='3269' else -1)
 if k=='2810':
  m=m.slice_plane([0,-35,0],[0,1,0])
  m=m.slice_plane([0,0,-108],[0,0,1])
  m.remove_unreferenced_vertices()
  m=m.split(only_watertight=False)[0]
  print('skin',m.bounds,len(m.vertices))
 meshes[k]=m
 store(k,m)
 if k in ['3269','3375','3273','3379','3395','3287','3392']:
  plane=([0,1,0],67)
  top,bottom=cut(make(m),*plane)
  store(k+'a',out(top),[plane])
  store(k+'b',out(bottom),[plane])
for s,cheek,temple in [(1,'3287','3281'),(-1,'3392','3386')]:
 for k,planes in [(cheek,[([s,0,0],44),([0,-1,0],-91)]),(temple,[([s,0,0],54),([0,-1,0],-90),([0,0,1],9)])]:
  original=make(meshes[k])
  segment=original
  for n,d in planes:
   segment,_=cut(segment,n,d)
  if k==temple:
   segment=max(segment.decompose(),key=lambda part:part.volume())
  stationary=original-segment
  store(k+'c',out(stationary),planes)
  store(k+'d',out(segment),planes)
  moved=segment.translate([-s*3,0,0])-stationary
  store('fixed'+k,max(out(moved).split(only_watertight=False),key=lambda part:part.volume))
  print(k,out(segment).bounds)
# Two intersecting planes define the long and short limbs in the cheek body.
# The inner parallel cut leaves room for the same medial shift as the arch.
for s,k,upper in [(1,'3287','3269'),(-1,'3392','3375')]:
 original=make(meshes[k])
 corner=43.5+(1.35 if s<0 else 0)
 planes=[([s,-slope,0],corner-74*slope) for slope in (.52,-.68)]
 inner=[(n,d-3) for n,d in planes]
 segment=wide=original
 for plane in planes:segment,_=cut(segment,*plane)
 for plane in inner:wide,_=cut(wide,*plane)
 base=original-wide
 # Clear the maxillary surface over the full travel of the moving segment.
 maxilla=make(meshes[upper])
 margin,_=cut(maxilla,[s,0,0],corner-3)
 segment=segment-(margin+margin.translate([s*3,0,0])).hull()
 strip=wide-segment
 assert abs(base.volume()+strip.volume()+segment.volume()-original.volume())<.01
 assert len(segment.decompose())==len(base.decompose())==1
 for offset in [0,1.5,3]:
  moved=segment.translate([-s*offset,0,0])
  assert (moved^base).volume()<.01 and (moved^maxilla).volume()<.01
 store('L'+k+'c',out(base),inner)
 store('L'+k+'g',out(strip),planes+inner)
 store('L'+k+'d',out(segment),planes)

jaw=make(meshes['3289'])
# Educational chin segment. The sagittal motions follow the cut surface.
chin_plane=([0,1,-.22],6.0-.22*70)
chin_base,chin=cut(jaw,*chin_plane)
store('chinbase',out(chin_base),[chin_plane])
store('chinsegment',out(chin),[chin_plane])
# Illustrative interposition volume, separate from the mobile segment.
graft_plane=(chin_plane[0],chin_plane[1]-1.5)
graft,_=cut(chin,*graft_plane)
store('chingraft',out(graft),[chin_plane,graft_plane])
short_plane=(chin_plane[0],chin_plane[1]-1.35)
strip,short=cut(chin,*short_plane)
store('chinshort',out(short),[short_plane])
store('chinstrip',out(strip),[chin_plane,short_plane])
print('Chin',out(chin).bounds,chin.volume())
normal=[0,1,.54]
for level in range(1,9):
 d=30+level
 planes=[(normal,d),([0,1,1.12],d+12)]
 keep,piece=cut(jaw,normal,d)
 chin,piece=cut(piece,*planes[1])
 keep=keep+chin
 store('angle_'+str(level),out(keep),planes)
 for s in [-1,1]:
  part,_=cut(piece,[s,0,0],0)
  store('angle_'+str(level)+'_'+str(s),out(part),planes)
 data['angle_'+str(level)].append(round(piece.volume()/1000,2))
# Sagittal profiles of the two extreme teaching cuts on the reference jaw.
# Both taper into the inferior border below the mental foramen.
depths=[-6,-3,0,5,12,21,30,36,42,48,54,58,61]
small=np.array([48,42,36,30.6,25.3,20.2,15.3,11.5,7.9,4.75,2.12,.54,-1])
large=np.array([53,48,42,37.5,30.5,23.5,16.9,12.55,8.78,5.3,2.5,.62,-1])
z=np.arange(-6,62,dtype=float)
for level in range(1,9):
 y=PchipInterpolator(depths,small+(large-small)*(level-1)/7)(z)
 outline=[[-z[-1],-30],[-z[0],-30]]+list(zip(-z,y))
 cutter=md.Manifold.extrude(md.CrossSection([outline]),140)
 cutter=cutter.transform([[0,0,1,-70],[0,1,0,0],[-1,0,0,0]])
 retained=jaw-cutter
 pieces=(jaw^cutter).decompose()
 assert len(pieces)==2 and len(retained.decompose())==1
 volume=sum(p.volume() for p in pieces)
 assert abs(retained.volume()+volume-jaw.volume())<.01
 key='angleCurve_'+str(level)
 def store_curve(name,part):
  m=out(part)
  x,height,depth=m.vertices.T
  on_cut=np.abs(height-np.interp(depth,z,y))<.0001
  store(name,m,caps=on_cut[m.faces].all(axis=1))
 store_curve(key,retained)
 data[key].append(round(volume/1000,2))
 for piece in pieces:
  side=1 if piece.bounding_box()[0]>0 else -1
  assert piece.bounding_box()[5]>55
  store_curve(key+'_'+str(side),piece)
# The appearance simulator uses one widened reference jaw for all twelve cuts.
# Build the retained jaw and the two pieces from complementary Boolean volumes.
def simulate_angle(source):
 def smooth(t):
  t=np.clip(t,0,1)
  return t*t*(3-2*t)
 wide=source.copy()
 x,y,z=wide.vertices.T
 region=smooth((y-5)/15)*(1-smooth((y-30)/30))*(1-smooth((z-18)/27))*smooth((z+12)/14)
 corner=(1-smooth((y-26)/8))*(1-smooth((z-16)/9))
 wide.vertices[:,0]+=np.sign(x)*(4+3*corner)*smooth((abs(x)-20)/21)*region
 base=make(wide)
 store('simangle_0',wide)
 z=np.arange(-3.5,57,1.)
 # A curved sagittal profile joins the posterior border and the lower body.
 profile=-.54*z-.58*3.5*np.logaddexp(0,(z-20.7)/3.5)+2.5*np.logaddexp(0,-z/1.5)
 # Round the two lateral corners where the cut turns into the mandibular body.
 # The same cutter defines the retained jaw and the removed pieces.
 def round_corner(vertices):
  x,y,depth=vertices.T
  outer=smooth((np.abs(x)-35)/12)
  transition=np.exp(-((depth-18)/12)**2)
  vertices[:,1]=y+5.2*strength*outer*transition
  return vertices
 for level in range(1,13):
  strength=smooth((level-6)/6)
  outline=[[-z[-1],-30],[-z[0],-30]]+list(zip(-z,30+level+profile))
  cutter=md.Manifold.extrude(md.CrossSection([outline]),140,139 if strength else 0)
  cutter=cutter.transform([[0,0,1,-70],[0,1,0,0],[-1,0,0,0]])
  if strength:
   cutter=cutter.warp_batch(round_corner)
  retained=base-cutter
  pieces=(base^cutter).decompose()
  assert len(pieces)==2 and len(retained.decompose())==1
  assert abs(retained.volume()+sum(p.volume() for p in pieces)-base.volume())<.01
  key='simangle_'+str(level)
  store(key,out(retained))
  for piece in pieces:
   side=1 if piece.bounding_box()[0]>0 else -1
   store(key+'_'+str(side),out(piece))
simulate_angle(meshes['3289'])
# Additional bimaxillary teaching example. The strip and moving segment
# partition the original upper jaw, so the gap closes at the final position.
for k in ['3269','3375','3273','3379','3395']:
 _,base=cut(make(meshes[k]),[0,1,0],67)
 strip,segment=cut(base,[0,1,0],64.6)
 store('lift_'+k,out(segment),[([0,1,0],64.6)])
 store('liftGap_'+k,out(strip),[([0,1,0],64.6),([0,1,0],67)])
 # Keep each cheek intact and fit its underside to the raised maxilla.
 if k in ['3269','3375']:
  cheek='3287' if k=='3269' else '3392'
  raised=segment.translate([0,2.4,0])
  fitted=make(meshes[cheek])-raised
  assert len(fitted.decompose())==1 and (fitted^raised).volume()<.01
  store('liftCheek_'+cheek,out(fitted))
# Separate the anterior tooth-bearing segments and the intervening spaces.
# These coordinates are specific to the reference model.
front_width=4.2
for k in ['3269','3375','3289','1252','1253']:
 up=k in ['3269','3375','1252']
 source=make(meshes[k])
 height=([0,-1,0],-63.5) if up else ([0,1,0],4.8)
 direction=[0,0,1] if up else [0,-.27,1]
 limit=66.2 if up else 56.5
 arch,rest=cut(source,*height)
 segment,rear=cut(arch,direction,limit)
 gap,stationary=cut(rear,direction,limit-front_width)
 base=rest+stationary
 planes=[height,(direction,limit),(direction,limit-front_width)]
 store('frontBase_'+k,out(base),planes)
 store('frontMove_'+k,out(segment),planes)
 store('frontGap_'+k,out(gap),planes)
 assert abs(source.volume()-base.volume()-segment.volume()-gap.volume())<.01
 shift=[0,0,-front_width]
 assert (base^segment.translate(shift)).volume()<.01
 if k in ['3269','3375','3289']:
  teeth=['1265','1266','1267','1279','1280','1281'] if up else ['1258','1259','1260','1272','1273','1274']
  for tooth in teeth:
   assert (base^make(meshes[tooth]).translate(shift)).volume()<.01
# Separate an outer ramus shell from the tooth-bearing segment.
# The medial and lateral boundaries meet along the anterior ridge.
def split_jaw(slope=0):
 planes=[]
 lowerjaw=None
 rami={}
 for s in [-1,1]:
  n=[s,-.14,.04]
  d=34.2
  side,_=cut(jaw,[s,0,0],0)
  lateral,inner=cut(side,n,d)
  outer_planes=[([0,slope,-1],-34+32*slope),([0,-.24,-1],-43.72)]
  proximal=lateral
  for plane in outer_planes:
   proximal,_=cut(proximal,*plane)
  high,base=cut(inner,[0,1,0],53)
  high,_=cut(high,[0,0,-1],-31)
  crown,_=cut(lateral,[0,1,0],53)
  crown,_=cut(crown,[0,0,-1],-31)
  tail,base=cut(base,[0,0,-1],-6)
  proximal=proximal+high+tail+crown
  distal=side-proximal
  lowerjaw=distal if lowerjaw is None else lowerjaw+distal
  planes.extend([(n,d),*outer_planes,([0,1,0],53),([0,0,1],6)])
  rami[s]=proximal
 return lowerjaw,rami,planes

lowerjaw,rami,planes=split_jaw()
for s in [-1,1]:
 store('ramus'+str(s),out(rami[s]),planes)
store('body',out(lowerjaw),planes)
for sign in [1,-1]:
 delta=sign*2.4
 moving=lowerjaw.translate([0,0,delta])
 if sign==1:
  def settle(vertex):
   x,y,z=vertex
   return [x,y-1.15*max(0,min(1,(z-8)/37)),z]
  moving=moving.warp(settle)
 fixed=rami[1]+rami[-1]
 # Trim the interfering portion on the inside of the split.
 moving=max((moving-fixed).decompose(),key=lambda part:part.volume())
 store('post'+str(sign),out(moving))
 print('split',sign,'contact', (moving+fixed).decompose().__len__(), 'parts')
# Match the occlusal plane after upper impaction and lower setback.
slope=.32
lowerjaw,rami,planes=split_jaw(slope)
fixed=rami[1]+rami[-1]
for s in [-1,1]:
 store('liftRamus_'+str(s),out(rami[s]),planes)
store('liftLower',out(lowerjaw),planes)
# The highlighted area is a partition of the moving jaw, not an extra shell.
mark=None
for s in [-1,1]:
 band=lowerjaw
 for plane in [([s,0,0],31),([0,-1,0],-39),([0,-slope,1],34-32*slope),([0,slope,-1],-34+32*slope-6.4)]:
  band,_=cut(band,*plane)
 mark=band if mark is None else mark+band
rest=lowerjaw-mark
assert abs(rest.volume()+mark.volume()-lowerjaw.volume())<.01
store('liftMark',out(mark))
store('liftRest',out(rest))
lifted=lowerjaw.translate([0,2.4,-2.4])-fixed
lifted=max(lifted.decompose(),key=lambda part:part.volume())
store('liftBody',out(lifted))
Path('geometry.json').write_text(json.dumps(data))
from anchors import targets
targets(data)
print(len(data),[(k,len(data[k][0]),data[k][3]) for k in data if not k.isdigit()])
