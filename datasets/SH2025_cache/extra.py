from download import *
import contextlib
root=Path('SH2025_cache')
def pick(m):
 rows=[x for x in json.loads((root/f'{m-12}.json').read_text()) if x['bbox'][0]<121]
 return min(rows,key=lambda f:f['properties']['eo:cloud_cover'])
def run(job):
 m,b=job
 f=pick(m);url=f['assets'][b]['href']
 name=root/(f['id']+'_'+b)
 try:
  def bytes_at(key,a,z):
   file=Path(str(name)+key)
   if not file.exists():
    buf=fetch(url,(a,z-1),tries=3)
    assert len(buf)==z-a,(len(buf),a,z)
    file.write_bytes(buf)
   return file.read_bytes()
  p=tf.TiffFile(io.BytesIO(bytes_at('.hdr',0,32768))).pages[0]
  w=p.tilewidth;g=p.geotiff_tags
  assert w==(512 if b=='scl' else 1024) and p.tilelength==w and g['ModelTiepoint'][3:5]==[300000.,3500040.] and g['ProjectedCSTypeGeoKey']==32651 and int(p.compression)==8 and g['ModelPixelScale'][0]*w==10240
  for r in [4,3]:
   i=r*ceil(p.imagewidth/w)+4
   a=p.dataoffsets[i];z=p.dataoffsets[i+2]+p.databytecounts[i+2]
   assert 0<z-a<9000000
   buf=bytes_at('.row'+str(r),a,z)
   for j in range(i,i+3):
    offset=p.dataoffsets[j]-a
    raw=buf[offset:offset+p.databytecounts[j]]
    arr=p.decode(raw,j)[0].squeeze()
    assert arr.shape==(w,w)
    np.save(root/f'{m}_{r}_{4+j-i}_{b}.npy',arr)
  print('OK',m,b)
 except Exception as e:print('FAIL',m,b,type(e).__name__,str(e)[:120])
if __name__=='__main__':
 jobs=[(m,b) for m in [13,14,17,18,19,20,22] for b in ['scl','red','green','blue','nir'] if not (root/f'{m}_3_6_{b}.npy').exists()]
 with ThreadPoolExecutor(8) as pool:list(pool.map(run,jobs))
