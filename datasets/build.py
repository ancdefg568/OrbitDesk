from download import *
from PIL import Image
import csv,base64,hashlib
from pyproj import Transformer
out=Path('ChinaEO');out.mkdir(exist_ok=True)
records=[];rows=[]
for k,t,f in plans():
 code=tag(k,t,f)
 paths=[cache/(code+'_'+band+'.npz') for band in bands(t)]
 if not all(p.exists() for p in paths):
  print('Missing',code);continue
 sources=[np.load(p) for p in paths]
 x,y,epsg,res=[sources[0][key].item() for key in ['x','y','crs','res']]
 a=np.stack([s['pixels'] for s in sources],axis=-1);h,w,n=a.shape
 assert all([s[j].item() for j in ['x','y','crs','res']]==[x,y,epsg,res] for s in sources)
 for idx,p in enumerate(paths):
  page=tf.TiffFile(io.BytesIO(p.with_suffix('.bin').read_bytes())).pages[0]
  decoded=page.decode(p.with_suffix('.deflate').read_bytes(),0)[0].squeeze()
  assert np.array_equal(decoded,a[:,:,idx],equal_nan=True)
 if k=='QD' and t in ('S1','S2'):
  a=a[:280 if t=='S1' else 736,:,:].copy();h=a.shape[0]
 tr=Transformer.from_crs(epsg,4326,always_xy=True)
 lon,lat=tr.transform(x+w*res/2,y-h*res/2)
 col,row=Transformer.from_crs(4326,epsg,always_xy=True).transform(*sites[k][:2])
 assert x<=col<=x+w*res and y-h*res<=row<=y
 pts=[tr.transform(e,north) for e,north in [(x,y),(x+w*res,y),(x+w*res,y-h*res),(x,y-h*res),(x,y)]]
 valid=((a>0).all(axis=2)&np.isfinite(a).all(axis=2))
 assert valid.mean()>.99
 prop=f['properties'];dt=prop['datetime']
 folder=out/t;folder.mkdir(exist_ok=True)
 file=folder/(code+'.tif')
 keys=[1,1,0,4,1024,0,1,1,1025,0,1,1,3072,0,1,epsg,3076,0,1,9001]
 tags=[(33550,'d',3,(res,res,0),False),(33922,'d',6,(0,0,0,x,y,0),False),(34735,'H',len(keys),keys,False),(42113,'s',0,'-32768' if t=='S1' else '0',False)]
 bnames={'S1':'VV,VH','L8':'B4,B3,B2,B5','S2':'B04,B03,B02,B08'}[t]
 tf.imwrite(file,a,metadata=None,description=json.dumps(dict(source=f['id'],acquired=dt,bands=bnames)),photometric='minisblack',planarconfig='contig',extrasamples=['unspecified']*(n-1),compression='deflate',extratags=tags)
 with tf.TiffFile(file) as tif:
  assert int(tif.pages[0].geotiff_tags['ProjectedCSTypeGeoKey'])==epsg
  assert np.array_equal(tif.asarray(),a,equal_nan=True)
 if t=='S1':
  db=10*np.log10(np.maximum(a,1e-8));arr=np.stack([db[:,:,0],db[:,:,1],db[:,:,0]-db[:,:,1]],axis=-1)
 else:arr=a[:,:,:3].astype('float32')
 lo,hi=np.percentile(arr[valid],[1,99],axis=0)
 rgb=(np.clip((arr-lo)/(hi-lo+1e-7),0,1)**.85*255).astype('uint8');rgb[~valid]=0
 preview=Image.fromarray(rgb);preview.thumbnail((512,512));prev=file.with_suffix('.jpg');preview.save(prev,quality=90)
 sat=prop['platform'].upper()
 cloud=prop.get('eo:cloud_cover')
 stac=next(v['href'] for v in f['links'] if v['rel']=='self')
 meta=dict(original=f,chip={'coords':pts,'id':code,'location':sites[k][2],'platform':sat,'bands':bnames,'crs':epsg,'center':[lon,lat],'pixel_size':res,'shape':[h,w,n],'source_url':stac,'sha256':hashlib.sha256(file.read_bytes()).hexdigest()})
 file.with_suffix('.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2),encoding='utf8')
 rec=dict(name=sites[k][2]+' · '+sat,id=code,sensor='SAR' if t=='S1' else '多光谱',date=dt[:10],acquired=dt,resolution=res,lon=round(lon,7),lat=round(lat,7),bands=bnames,uri=file.resolve().as_uri(),preview='data:image/jpeg;base64,'+base64.b64encode(prev.read_bytes()).decode(),note=f"{f['id']} | {w}×{h} | EPSG:{epsg} | "+('雷达伪彩预览，10 m 为像元间距。' if t=='S1' else '云量来自完整源景，不代表本裁片。')+' '+stac)
 if cloud is not None:rec['cloud']=cloud
 records.append(rec)
 rows.append({**{key:rec.get(key,'') for key in ['id','name','sensor','acquired','lon','lat','resolution','cloud','bands']},'epsg':epsg,'width':w,'height':h,'path':str(file.relative_to(out).as_posix()),'source':stac,'sha256':meta['chip']['sha256']})
 print(code,epsg,w,round(valid.mean(),4),round(lon,4),round(lat,4))
if rows:
 with (out/'catalog.csv').open('w',encoding='utf-8-sig',newline='') as c:
  m=csv.DictWriter(c,fieldnames=list(rows[0]));m.writeheader();m.writerows(rows)
 (out/'OrbitDesk.json').write_text(json.dumps(dict(images=records),ensure_ascii=False),encoding='utf8')
print('Total',len(records))
