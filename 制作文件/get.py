import requests,json,concurrent.futures as cf,os
parts=json.load(open('hi.json'))['parts']
ids=[2810,2812,2813,2814,1289,1297,1340,1348,1317,1368]
os.makedirs('meshes',exist_ok=True)
def download(p):
 path='meshes/'+p['id']+'.bin'
 if os.path.exists(path) and os.stat(path).st_size==p['bytes']:return
 for host in ['https://raw.githubusercontent.com/zuxine/OMFAtlas/main/public','https://omfatlas.xera.ac','https://raw.githubusercontent.com/zuxine/OMFAtlas/main/public']:
  try:
   r=requests.get(host+p['url'],timeout=25)
   if len(r.content)==p['bytes']:
    open(path,'wb').write(r.content)
    return
  except Exception:pass
 print('missing',p['id'])
with cf.ThreadPoolExecutor(10) as pool:
 list(pool.map(download,[p for p in parts if p['id'] in ['FJ'+str(i) for i in ids]]))
