// Run explicitly once after migrating the legacy catalog. Never modify raster files.
const fs=require("node:fs"), path=require("node:path"), crypto=require("node:crypto");
const {pathToFileURL,fileURLToPath}=require("node:url");
const launch=require("../server");
const read=p=>JSON.parse(fs.readFileSync(p,"utf8"));
const root=path.join(__dirname,"Shanghai2025");
const areas={SH:["上海","上海"],BJ:["北京","北京"],WH:["湖北","武汉"],GZ:["广东","广州"],QD:["山东","青岛"],PY:["江西",""]};
const hash=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
try {
 const total=launch.migrateImages(rows=>{
  for(const row of rows){
    const [key,family]=row.id.split("_");
    if(!Object.hasOwn(areas,key)||!["S1","S2","L8"].includes(family))continue;
    const meta=path.join(__dirname,"ChinaEO",family,row.id+".json");
    if(!fs.existsSync(meta))continue;
    const {chip,original}=read(meta);
    if(hash(fileURLToPath(row.uri))!==chip.sha256)throw Error("源文件不匹配 "+row.id);
    const [province,city]=areas[key];
    Object.assign(row,{province,city,origin:"外部开放",dataset:"ChinaEO",platform:chip.platform,
      footprint:chip.coords,sha256:chip.sha256,sceneId:original.id,crs:"EPSG:"+chip.crs});
  }
  const entries=read(path.join(root,"footprints.geojson")).features;
  if(entries.length!==92)throw Error("上海批次不完整");
  for(const {properties:p,geometry:g} of entries){
    const file=path.resolve(root,p.path);
    if(!file.startsWith(root+path.sep)||hash(file)!==p.sha256)throw Error("校验失败 "+p.id);
    const original=read(path.join(path.dirname(file),"source.json"));
    const existing=rows.find(x=>x.id===p.id || (x.acquired===p.acquired && x.platform===p.platform && Math.abs(x.lon-p.lon)<1e-5 && Math.abs(x.lat-p.lat)<1e-5));
    if(existing && existing.id!==p.id && !(existing.id==="SH_S2_20250320" && p.grid===4))throw Error("需确认重复影像 "+p.id);
    if(existing?.id===p.id)continue;
    const row=existing||{id:p.id,name:p.name,uri:pathToFileURL(file).href,
      preview:"data:image/jpeg;base64,"+fs.readFileSync(file.replace(/\.tif$/i,".jpg")).toString("base64"),
      note:original.id+" | "+p.source};
    Object.assign(row,{province:"上海",city:"上海",origin:"外部开放",dataset:"Shanghai2025",
      platform:p.platform,grid:"G"+p.grid,series:p.series==="Monthly"?"月度主序列":"补充时相",
      date:p.date,acquired:p.acquired,lon:p.lon,lat:p.lat,cloud:p.cloud,chipCloud:p.chip_cloud_pct,
      sensor:p.sensor,bands:p.bands,resolution:p.resolution,crs:p.crs,sceneId:original.id,
      footprint:g.coordinates[0],sha256:existing?.sha256||p.sha256});
    if(!existing)rows.push(row);
  }
  return rows;
 });
 console.log("Work images:",total);
} finally {launch.closeDatabase();}

