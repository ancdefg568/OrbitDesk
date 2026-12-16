from catalogs import *
from math import *
import numpy as np,tifffile as tf,io,zlib,threading
from datetime import datetime,timezone
import os
os.chdir(Path(__file__).resolve().parent)
cache=Path('cache');cache.mkdir(exist_ok=True)
def xy(lon,lat,epsg):
 a=6378137;e=0.0066943799901413165;k=.9996
 phi=radians(lat); h=cos(phi);t=tan(phi)**2;c=e/(1-e)*h*h
 n=a/sqrt(1-e*sin(phi)**2)
 u=radians(lon-((epsg-32600)*6-183))*h
 m=a*((1-e/4-3*e**2/64-5*e**3/256)*phi-(3*e/8+3*e**2/32+45*e**3/1024)*sin(2*phi)+(15*e**2/256+45*e**3/1024)*sin(4*phi)-35*e**3/3072*sin(6*phi))
 return 500000+k*n*(u+(1-t+c)*u**3/6+(5-18*t+t*t+72*c-58*e/(1-e))*u**5/120),k*(m+n*tan(phi)*(u*u/2+(5-t+9*c+4*c*c)*u**4/24+(61-58*t+t*t+600*c-330*e/(1-e))*u**6/720))
def ll(x,y,epsg,lon,lat):
 for _ in range(9):
  u,v=xy(lon,lat,epsg)
  lon+=(x-u)/111320/cos(radians(lat));lat+=(y-v)/110900
 return round(lon,7),round(lat,7)
def bands(t):return {'S2':['red','green','blue','nir'],'L8':['red','green','blue','nir08'],'S1':['vv','vh']}[t]
def plans():
 for row in json.loads(Path('sources.json').read_text('utf8')):
  yield row['area'],row['family'],row['item']
def tag(k,t,f):return k+'_'+t+'_'+f['properties']['datetime'][:10].replace('-','')
def gettoken(t):
 if t=='S2':return ''
 return '?'+json.loads(fetch('https://planetarycomputer.microsoft.com/api/sas/v1/token/'+sets[t]))['token']
def block(job):
 k,t,f,band,auth=job
 name=tag(k,t,f)+'_'+band
 try:
  dst=cache/(name+'.npz')
  if dst.exists():return
  url=f['assets'][band]['href']+auth.result()
  header=cache/(name+'.bin')
  if not header.exists():header.write_bytes(fetch(url,(0,32767)))
  page=tf.TiffFile(io.BytesIO(header.read_bytes())).pages[0]
  geo=page.geotiff_tags;epsg=int(geo['ProjectedCSTypeGeoKey'])
  assert epsg==f['properties']['proj:epsg']
  x,y=xy(*sites[k][:2],epsg)
  res=geo['ModelPixelScale'][0];l,top=geo['ModelTiepoint'][3:5]
  if int(geo['GTRasterTypeGeoKey'])==2:l-=res/2;top+=res/2
  w=page.tilewidth;h=page.tilelength
  c=floor((x-l)/res/w);r=floor((top-y)/res/h)
  i=r*ceil(page.imagewidth/w)+c;offset=page.dataoffsets[i];size=page.databytecounts[i]
  assert offset and size and int(page.compression)==8
  data=cache/(name+'.deflate')
  if not data.exists():data.write_bytes(fetch(url,(offset,offset+size-1)))
  raw=zlib.decompress(data.read_bytes())
  if page.predictor==3:
   a=np.frombuffer(raw,'uint8').reshape(h,w*4).cumsum(axis=1,dtype=np.uint8).reshape(h,4,w).transpose(0,2,1).copy().view('>f4').reshape(h,w).astype('float32')
  else:
   a=np.frombuffer(raw,'<u2').reshape(h,w)
   if page.predictor==2:a=a.cumsum(axis=1,dtype=np.uint16)
  np.savez(dst,pixels=a,crs=epsg,x=l+c*w*res,y=top-r*h*res,res=res)
  print('OK',name,round(float(np.median(a)),4),flush=True)
 except Exception as ex:print('FAIL',name,type(ex).__name__,str(ex).split('?')[0][:90],flush=True)
if __name__=='__main__':
 plans0=list(plans())
 print(len(plans0),[tag(*p) for p in plans0],flush=True)
 with ThreadPoolExecutor(14) as pool:
  tokens={t:pool.submit(gettoken,t) for t in sets}
  jobs=[(k,t,f,b,tokens[t]) for k,t,f in plans0 for b in bands(t)]
  list(pool.map(block,jobs))

