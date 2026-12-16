from pathlib import Path
import json,csv,rasterio as rio,hashlib,numpy as np,urllib.request as u
from urllib.parse import urlparse,unquote
root=Path('ChinaEO')
catalog=json.loads((root/'OrbitDesk.json').read_text('utf8'))['images']
assert len(catalog)==24
for r in csv.DictReader(open('ChinaEO/catalog.csv',encoding='utf-8-sig')):
 p=root/r['path']
 with rio.open(p) as im:
  assert im.crs.to_epsg()==int(r['epsg']) and im.count==len(r['bands'].split(','))
  assert im.read().shape==(im.count,int(r['height']),int(r['width']))
  assert im.transform.a==float(r['resolution'])
  assert hashlib.sha256(p.read_bytes()).hexdigest()==r['sha256']
  assert im.dataset_mask().mean()>250
for pref in ['WH','SH','PY']:
 views=[]
 for p in root.glob('S2/'+pref+'*.tif'):
  with rio.open(p) as im:views.append((im.crs,im.bounds))
 assert len(views)==3 and len(set(views))==1
api='http://127.0.0.1:8787/api/v1/work/'
op=u.build_opener(u.ProxyHandler({}))
h={'X-Orbit-UI':'1','Content-Type':'application/json'}
st=json.load(op.open(u.Request(api+'state',headers=h)))
h['If-Match']=str(st['revision'])
payload=[r for r in catalog if r['id'] not in {a['id'] for a in st['images']}]
if payload: print(op.open(u.Request(api+'import',headers=h,data=json.dumps(dict(images=payload)).encode())).read())
for query in ['images','images?sensor=SAR','images?maxCloud=10','images?from=2025-04-14&to=2025-04-20']:
 rows=json.load(op.open(u.Request(api+query,headers=h)));print(query,len(rows))
print('MiB',sum(p.stat().st_size for p in root.glob('*/*.tif'))/2**20)

