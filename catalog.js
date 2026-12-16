const { DatabaseSync } = require("node:sqlite");
const path = require("node:path");
const {fileURLToPath,pathToFileURL} = require("node:url");
const datasetsURL = pathToFileURL(path.join(__dirname, "datasets") + path.sep).href;

// Both SQLite and the legacy JSON seed can contain the previous machine's URI.
function localImageURI(uri) {
  if (!/^file:\/\/\//i.test(uri)) return uri;
  const suffix = uri.match(/\/datasets\/((?:ChinaEO|Shanghai2025|ShanghaiHR)\/[^?#]+)$/i);
  if (!suffix) return uri;
  try {
    const current = new URL(suffix[1], datasetsURL);
    return current.href.startsWith(datasetsURL) ? current.href : uri;
  } catch { return uri; }
}

const kinds = ["images","models","satellites","tasks"];
const dimensions = ["province","city","sensor","origin","platform","dataset","grid","series"];
const fields = [...dimensions,"date","acquired","name","bands","note","uri","crs","sha256","sceneId"];
const numbers = ["lon","lat","cloud","chipCloud","resolution"];
const check = (ok,msg) => { if(!ok) throw Object.assign(Error(msg),{status:422}); };
const normalize = v => String(v).trim().replace(/(省|市)$/,"");
function contains(raw,x,y) {
  if (!raw) return 0;
  const ring=JSON.parse(raw);
  let inside=false;
  for(let i=1;i<ring.length;i++){
    const [a,b]=ring[i-1], [c,d]=ring[i];
    if(Math.abs((x-a)*(d-b)-(y-b)*(c-a))<1e-12 && x>=Math.min(a,c)&&x<=Math.max(a,c)&&y>=Math.min(b,d)&&y<=Math.max(b,d))return 1;
    if((b>y)!==(d>y) && x < a+(c-a)*(y-b)/(d-b))inside=!inside;
  }
  return +inside;
}
function fillPixelSizes(rows) {
  const local = rows.filter(r=>/^file:\/\/\//i.test(r.uri) && localImageURI(r.uri).startsWith(datasetsURL));
  if (!local.length) return;
  const files = local.map(r=>{
    try { return fileURLToPath(localImageURI(r.uri)); } catch { return ""; }
  });
  const result = require("node:child_process").spawnSync(
    process.env.ORBIT_VISION_PYTHON || path.join(__dirname,"envs","vision","python.exe"),
    ["-I","-B",path.join(__dirname,"vision","dimensions.py")],
    {input:JSON.stringify(files),encoding:"utf8",windowsHide:true,timeout:30000});
  if(result.status!==0){ console.warn("无法读取影像尺寸，请检查 vision 环境"); return; }
  const sizes=JSON.parse(result.stdout);
  local.forEach((r,i)=>{
    if(sizes[i]) [r.pixelWidth,r.pixelHeight]=sizes[i];
  });
}

function open(dir) {
 const db=new DatabaseSync(path.join(dir,"resources.sqlite"));
 db.function("covers",{deterministic:true},contains);
 db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS libraries(space TEXT PRIMARY KEY,revision INTEGER NOT NULL,logs TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS resources(space TEXT,kind TEXT,id TEXT,body TEXT NOT NULL,PRIMARY KEY(space,kind,id));
 CREATE TABLE IF NOT EXISTS images(pk INTEGER PRIMARY KEY,space TEXT NOT NULL,id TEXT NOT NULL,
 ${fields.map(k=>k+" TEXT").join(",")},${numbers.map(k=>k+" REAL").join(",")},footprint TEXT, UNIQUE(space,id));
 -- Retire stored detection runs from older workspaces.
 DROP TRIGGER IF EXISTS remove_detections;
 DROP TABLE IF EXISTS detections;
 CREATE TABLE IF NOT EXISTS previews(space TEXT,id TEXT,preview TEXT,PRIMARY KEY(space,id));
 CREATE VIRTUAL TABLE IF NOT EXISTS bounds USING rtree(pk,west,east,south,north);
 CREATE INDEX IF NOT EXISTS region ON images(space,province,city);
 CREATE INDEX IF NOT EXISTS chronological ON images(space,date DESC,id);
 CREATE UNIQUE INDEX IF NOT EXISTS unique_file ON images(space,sha256) WHERE sha256 IS NOT NULL AND sha256<>'';
 ${dimensions.map(k=>"CREATE INDEX IF NOT EXISTS ix_"+k+" ON images(space,"+k+");").join("")}`);
 const pixelFields=["pixelWidth","pixelHeight"];
 transaction(()=>{
   const names=db.prepare("PRAGMA table_info(images)").all().map(c=>c.name);
   for(const field of pixelFields) if(!names.includes(field)) db.exec("ALTER TABLE images ADD COLUMN "+field+" INTEGER");
 });
 const missing=db.prepare("SELECT pk,space,uri FROM images WHERE pixelWidth IS NULL AND uri LIKE 'file:///%'").all();
 fillPixelSizes(missing);
 if(missing.some(r=>r.pixelWidth)) transaction(()=>{
   const update=db.prepare("UPDATE images SET pixelWidth=?,pixelHeight=? WHERE pk=? AND uri=? AND pixelWidth IS NULL");
   const changed=new Set();
   for(const r of missing) if(r.pixelWidth && update.run(r.pixelWidth,r.pixelHeight,r.pk,r.uri).changes) changed.add(r.space);
   for(const space of changed) db.prepare("UPDATE libraries SET revision=revision+1 WHERE space=?").run(space);
 });
 const cols=["space","id",...fields,...numbers,...pixelFields,"footprint"];
 const save=db.prepare(`INSERT INTO images(${cols}) VALUES(${cols.map(()=>"?")})
 ON CONFLICT(space,id) DO UPDATE SET ${cols.slice(2).map(k=>k+"=excluded."+k)} RETURNING pk`);
 function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {const value=fn();db.exec("COMMIT");return value;}
  catch(e){db.exec("ROLLBACK");throw e;}
 }
 const revision=space=>db.prepare("SELECT revision FROM libraries WHERE space=?").get(space)?.revision;
 function commit(space,prev,next) {
  const previous=new Map((prev?.images||[]).map(r=>[r.id,r]));
  fillPixelSizes(next.images.filter(r=>{
    const old=previous.get(r.id);
    return !old || old.uri!==r.uri || old.pixelWidth!==r.pixelWidth || old.pixelHeight!==r.pixelHeight;
  }));
  transaction(()=>{
   if(revision(space)!==prev?.revision)throw Object.assign(Error("数据库已更新，请刷新后重试"),{status:409});
   for(const kind of kinds){
    const old=new Map((prev?.[kind]||[]).map(r=>[r.id,r]));
    for(const row of next[kind]){
     const before=old.get(row.id);old.delete(row.id);
     if(before && JSON.stringify(before)===JSON.stringify(row))continue;
     if(kind==="images" && row.sha256){
       const same=db.prepare("SELECT id FROM images WHERE space=? AND sha256=? AND id<>?").get(space,row.sha256,row.id);
       check(!same,"该影像文件已入库 "+(same?.id||""));
     }
     if(kind!=="images"){
       db.prepare("INSERT OR REPLACE INTO resources VALUES(?,?,?,?)").run(space,kind,row.id,JSON.stringify(row));continue;
     }
     const {pk}=save.get(...cols.map(k=>k==="space"?space:k==="date"&&!row.date?null:k==="footprint"?(row.footprint?JSON.stringify(row.footprint):null):row[k]??null));
     db.prepare("DELETE FROM bounds WHERE pk=?").run(pk);
     if(row.footprint){
       const xs=row.footprint.map(p=>p[0]),ys=row.footprint.map(p=>p[1]);
       db.prepare("INSERT INTO bounds VALUES(?,?,?,?,?)").run(pk,Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys));
     }
     db.prepare("INSERT OR REPLACE INTO previews VALUES(?,?,?)").run(space,row.id,row.preview||"");
    }
    for(const id of old.keys()){
     if(kind==="images"){
      db.prepare("DELETE FROM bounds WHERE pk=(SELECT pk FROM images WHERE space=? AND id=?)").run(space,id);
      db.prepare("DELETE FROM previews WHERE space=? AND id=?").run(space,id);
      db.prepare("DELETE FROM images WHERE space=? AND id=?").run(space,id);
     }else db.prepare("DELETE FROM resources WHERE space=? AND kind=? AND id=?").run(space,kind,id);
    }
   }
   db.prepare("INSERT OR REPLACE INTO libraries VALUES(?,?,?)").run(space,next.revision,JSON.stringify(next.logs));
  });
 }
 function unpack({pk,space,footprint,...row}){
   if (row.uri) row.uri = localImageURI(row.uri);
   for(const k in row)if(row[k]===null)delete row[k];
   if(footprint)row.footprint=JSON.parse(footprint);
   return row;
 }
 function withPreview(space,row){
   const p=db.prepare("SELECT preview FROM previews WHERE space=? AND id=?").get(space,row.id);
   return {...row,preview:p?.preview||""};
 }
 function load(space,full=false){
   return transaction(()=>{
     const meta=db.prepare("SELECT * FROM libraries WHERE space=?").get(space);
     const d={revision:meta.revision,logs:JSON.parse(meta.logs),models:[],tasks:[],satellites:[]};
     d.images=db.prepare(full?"SELECT i.*,p.preview FROM images i LEFT JOIN previews p USING(space,id) WHERE i.space=? ORDER BY i.pk":"SELECT * FROM images WHERE space=? ORDER BY pk").all(space).map(unpack);
     for(const r of db.prepare("SELECT kind,body FROM resources WHERE space=?").all(space))d[r.kind].push(JSON.parse(r.body));
     return d;
   });
 }
 function search(space,q,local){
  let where=["i.space=?"],args=[space];
  function add(sql,...v){where.push(sql);args.push(...v);}
  for(const k of dimensions)if(q.has(k)){
   let v=q.get(k).trim();
   if(["province","city"].includes(k))v=normalize(v);
   check(v.length>0,"分类参数不能为空");
   if(v==="未分类")add("coalesce(i."+k+",'') IN ('','未分类')");
   else add("i."+k+" = ? COLLATE NOCASE",v);
  }
  if(q.get("q")?.trim()){
   const text=q.get("q").toLowerCase().replace(/[\s·]/g,"");
   add("instr(lower(replace(replace(concat_ws(' ',i.name,i.id,i.note,i.province,i.city,i.platform,i.dataset,i.bands,i.sceneId,i.date,i.acquired),' ',''),'·','')),?)>0",text);
  }
  if(q.has("from"))add("i.date>=?",q.get("from"));
  if(q.has("to"))add("i.date<=?",q.get("to"));
  for(const [k,expr] of Object.entries({maxCloud:"cloud<=",cloudBelow:"cloud<",maxResolution:"resolution<=",maxChipCloud:"chipCloud<="})){
    if(q.has(k))add("i."+expr+"?",Number(q.get(k)));
  }
  if(q.has("lon")||q.has("lat")){
   const x=Number(q.get("lon")),y=Number(q.get("lat"));
   check(q.get("lon")?.trim()&&q.get("lat")?.trim()&&Math.abs(x)<=180&&Math.abs(y)<=90,"请同时提供有效经纬度");
   add("i.pk IN (SELECT pk FROM bounds WHERE west<=? AND east>=? AND south<=? AND north>=?) AND covers(i.footprint,?,?)",x,x,y,y,x,y);
  }
  const clause=" FROM images i WHERE "+where.join(" AND ");
  const paged=q.has("limit"),limit=Number(q.get("limit")),offset=Number(q.get("offset")||0);
  check(!paged||(Number.isInteger(limit)&&limit>=1&&limit<=100&&Number.isSafeInteger(offset)&&offset>=0),"分页参数无效");
  const total=paged?db.prepare("SELECT count(*) n"+clause).get(...args).n:null;
  const group=q.get("group");
  check(!group||dimensions.includes(group),"不支持的分组");
  const groups=group?db.prepare("SELECT coalesce(nullif(i."+group+",''),'未分类') label,count(*) n,count(distinct date) dates,min(date) first,max(date) last"+clause+" GROUP BY label ORDER BY n DESC,label").all(...args):undefined;
  const preview=local&&q.get("preview")==="1"?",(SELECT preview FROM previews p WHERE p.space=i.space AND p.id=i.id) preview":"";
  const items=db.prepare("SELECT i.*"+preview+clause+" ORDER BY i.date DESC,i.acquired DESC,i.id"+(paged?" LIMIT ? OFFSET ?":"")).all(...args,...(paged?[limit,offset]:[])).map(unpack);
  return paged?{total,offset,items,groups}:items;
 }
 return {commit,load,withPreview,search,revision,close:()=>db.close()};
}
module.exports={open,normalize};
