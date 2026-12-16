from download import *
from PIL import Image
import hashlib, csv, base64,zipfile
root=Path('SH2025_cache')
out=Path('Shanghai2025')
months=[13,14,3,4,17,18,19,20,9,22,11,12,1,2,5,6,7,8,10]
names=['西北','中北','东北','西南·虹桥','中南·黄浦江','东南·浦东']
def write(file,a,res):
 keys=[1,1,0,4,1024,0,1,1,1025,0,1,1,3072,0,1,32651,3076,0,1,9001]
 tags=[(33550,'d',3,(res,res,0),False),(33922,'d',6,(0,0,0,x,y,0),False),(34735,'H',len(keys),keys,False),(42113,'s',0,'0',False)]
 opts=dict(planarconfig='contig',extrasamples=['unspecified']*3) if res==10 else {}
 tf.imwrite(file,a,metadata=None,description=json.dumps(dict(source=f['id'],acquired=dt,bands='B04,B03,B02,B08' if res==10 else 'SCL')),photometric='minisblack',compression='deflate',extratags=tags,**opts)
 with tf.TiffFile(file) as tif:
  assert tif.pages[0].geotiff_tags['ProjectedCSTypeGeoKey']==32651 and np.array_equal(tif.asarray(),a)
rows=[]; records=[];features=[]
for m in months:
 month=(m-1)%12+1
 candidates=json.loads((root/f'{month}.json').read_text())
 f=min((q for q in candidates if m<=12 or q['bbox'][0]<121),key=lambda q:q['properties']['eo:cloud_cover'])
 prop=f['properties'];dt=prop['datetime'];sat=prop['platform'].upper()
 series='Monthly' if m in months[:12] else 'Extra'
 folder=out/series/(dt[:10]+'_'+sat)
 folder.mkdir(parents=True,exist_ok=True)
 stac=next(v['href'] for v in f['links'] if v['rel']=='self')
 (folder/'source.json').write_text(json.dumps(f,ensure_ascii=False,indent=2),encoding='utf8')
 for r in [3,4]:
  for c in range(4 if series=='Monthly' else 5,7):
   load=lambda b:np.load(root/f'{m}_{r}_{c}_{b}.npy')
   if not all((root/f'{m}_{r}_{c}_{b}.npy').exists() for b in ['scl']+bands('S2')):continue
   grid=(r-3)*3+c-3
   code=f"SHG{grid}_{sat[-3:]}_{dt[:10].replace('-','')}"
   file=folder/(code+'.tif')
   a=np.stack([load(b) for b in bands('S2')],axis=-1);scl=load('scl')
   valid=(a>0).all(axis=2).mean()
   if valid<.999 or (scl==0).mean()>.001:
    print('BAD',m,r,c,valid);continue
   x,y=300000+c*10240,3500040-r*10240
   pts=[ll(u,v,32651,121.5,31.2) for u,v in [(x,y),(x+10240,y),(x+10240,y-10240),(x,y-10240),(x,y)]]
   lon,lat=ll(x+5120,y-5120,32651,121.5,31.2)
   prev=file.with_suffix('.jpg')
   if not file.with_suffix('.json').exists():
    write(file,a,10);write(folder/(code+'_SCL.tif'),scl,20)
    rgb=a[::2,::2,:3].astype('float32')
    lo,hi=np.percentile(rgb,[1,99],axis=(0,1))
    Image.fromarray((np.clip((rgb-lo)/(hi-lo+1e-5),0,1)**.85*255).astype('uint8')).save(prev,quality=86)
   digest=hashlib.sha256(file.read_bytes()).hexdigest()
   local=round(100*np.isin(scl,[8,9,10]).sum()/int((scl>0).sum()),4)
   rec=dict(id=code,name='上海 · '+names[grid-1]+' · '+sat,sensor='多光谱',date=dt[:10],acquired=dt,resolution=10,lon=lon,lat=lat,bands='B04,B03,B02,B08',cloud=prop['eo:cloud_cover'])
   row={**rec,'series':series,'grid':grid,'platform':sat,'crs':'EPSG:32651','chip_cloud_pct':local,'valid_pct':round(100*valid,5),'path':file.relative_to(out).as_posix(),'source':stac,'sha256':digest}
   rows.append(row)
   feature=dict(type='Feature',geometry=dict(type='Polygon',coordinates=[pts]),properties=row)
   features.append(feature)
   file.with_suffix('.json').write_text(json.dumps(feature,ensure_ascii=False,indent=2),encoding='utf8')
   if not (grid==4 and dt[:10]=='2025-03-20'):
    records.append(dict(**rec,uri=file.resolve().as_uri(),preview='data:image/jpeg;base64,'+base64.b64encode(prev.read_bytes()).decode(),note=f"{f['id']} | G{grid} | 1024×1024 | 裁片SCL云量约 {local}% | 云量字段为整景 | "+stac))
print('ready',len(rows))
if len(rows)==100:
 with (out/'catalog.csv').open('w',encoding='utf-8-sig',newline='') as h:
  w=csv.DictWriter(h,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
 (out/'footprints.geojson').write_text(json.dumps(dict(type='FeatureCollection',features=features),ensure_ascii=False),encoding='utf8')
 (root/'ImportShanghai.json').write_text(json.dumps(dict(images=records),ensure_ascii=False),encoding='utf8')
 print('stats',len(set(r['date'] for r in rows)),sum(r['chip_cloud_pct']<=10 for r in rows),min(r['valid_pct'] for r in rows),sum(f.stat().st_size for f in out.rglob('*') if f.is_file()))