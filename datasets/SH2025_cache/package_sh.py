from pathlib import Path
import csv,zipfile,json,hashlib
import numpy as np,tifffile as tf
out=Path('Shanghai2025')
rows=list(csv.DictReader((out/'catalog.csv').open(encoding='utf-8-sig')))
assert len(rows)==len({x['id'] for x in rows})==100
foot={}
for row in rows:
 f=out/row['path'];geo=json.loads(f.with_suffix('.json').read_text('utf8'))
 grid=row['grid'];coords=geo['geometry']['coordinates']
 assert foot.setdefault(grid,coords)==coords
 assert hashlib.sha256(f.read_bytes()).hexdigest()==row['sha256']
 with tf.TiffFile(f) as t:
  a=t.asarray()
  assert a.shape==(1024,1024,4) and a.dtype==np.uint16 and (a>0).all(2).mean()>=.999
  assert t.pages[0].geotiff_tags['ProjectedCSTypeGeoKey']==32651
 with tf.TiffFile(f.with_name(f.stem+'_SCL.tif')) as t:
  assert t.asarray().shape==(512,512)
assert len(foot)==6
for month in range(1,13):
 group=[r for r in rows if int(r['date'][5:7])==month and r['series']=='Monthly']
 assert len({r['grid'] for r in group})==6 and len({r['source'] for r in group})==1
 print(month,group[0]['date'],round(np.mean([float(r['chip_cloud_pct']) for r in group]),2))
(out/'README.txt').write_text("""上海 Sentinel-2 L2A 多时相数据 2025
Monthly 为每月一组的 6 格完整覆盖，Extra 为补充时相的中部、东部四格。相同格号可跨期检索。各期按源影像采集时间 UTC 分组。覆盖区域为上海市区局部，不含全市。格号由西向东排列，北排 G1、G2、G3，南排 G4、G5、G6。
每个主 TIFF 保留 10 米 B04、B03、B02、B08 原始产品像元值，坐标系 EPSG:32651。SCL.tif 是配套 20 米分类图，不能直接用作 10 米像素标签。JPEG 仅供预览，已分别拉伸。文件同名 JSON 含 WGS84 覆盖多边形、采集时间和来源，source.json 为原始 STAC 元数据。反射率计算请按源资产的比例系数和偏移量处理。
catalog.csv 和 footprints.geojson 为全年索引。cloud 是源景云量，chip_cloud_pct 是裁片内 SCL 8、9、10 类占非零分类像元的百分比，未计云影，属于估算值。valid_pct 为四个波段均非零的像元比例。每个压缩包保留全年索引，合并时相同索引只需保留一份。
来源 Contains modified Copernicus Sentinel data (2025). Sentinel-2 Cloud-Optimized GeoTIFFs, Earth Search / Element 84. https://registry.opendata.aws/sentinel-2-l2a-cogs/
""",encoding="utf-8-sig")
for half in [1,2]:
 dst=Path(f'Shanghai2025_H{half}.zip')
 with zipfile.ZipFile(dst,'w') as z:
  for f in sorted(out.rglob('*')):
   if f.is_file() and (f.parent==out or (int(f.parent.name[5:7])<=6)==(half==1)):
    z.write(f,f.as_posix(),compress_type=zipfile.ZIP_DEFLATED if f.suffix in ['.json','.geojson','.csv'] else zipfile.ZIP_STORED)
 with zipfile.ZipFile(dst) as z:
  assert not z.testzip()
  print(dst,dst.stat().st_size,len([n for n in z.namelist() if n.endswith('.jpg')]))