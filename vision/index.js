const fs = require("node:fs"), path = require("node:path");
const {fileURLToPath} = require("node:url");
const {execFile} = require("node:child_process");
const root = path.join(__dirname,"..","datasets");
const models = [
  {id:"yolo26s-obb", name:"YOLO26s-OBB · 遥感目标检测",version:"26s",sensor:"通用",
   output:"15 类旋转框、置信度",note:"DOTA-v1.0 高分辨率模型。10 米影像仅供试验，细小目标不可靠。"},
].map(m=>({...m,kind:"目标检测",bands:"RGB",runtime:"PyTorch CUDA / CPU",
            status:"启用",uri:"vision/weights/"+m.id+".pt"}));
const srId="irr-diffsr-x4";
models.push({id:srId,name:"IRR-DiffSR · 4× 超分辨率",kind:"超分辨率",version:"S2 EMA",
  sensor:"多光谱",bands:"RGB",runtime:"PyTorch CUDA / CPU",status:"启用",uri:"vision/weights/"+srId+".pth",
  output:"4× RGB GeoTIFF",note:"仅用于可见光显示与辅助判读。生成细节可能失真，不能视为真实观测或定量反射率。"});
function resultPath(image){
  check(/^[a-f0-9]{64}$/.test(image?.sha256),"缺少影像校验值");
  return path.join(__dirname,"..","results",srId,image.sha256+".tif");
}
function python(script,args,timeout){
  return new Promise((resolve,reject)=>execFile(
    process.env.ORBIT_VISION_PYTHON || path.join(__dirname,"..","envs","vision","python.exe"),
    ["-I","-B",path.join(__dirname,script),...args],
    {windowsHide:true,timeout,maxBuffer:16*1024*1024,cwd:__dirname},
    (err,stdout,stderr)=>{
      if(err){console.error(script,stderr);return reject(err);}
      try{resolve(JSON.parse(stdout.trim().split("\n").pop()));}catch(e){reject(e);}
    }));
}
function check(ok,message,status=422){
  if(!ok)throw Object.assign(Error(message),{status});
}
function sourceFile(image){
  check(/^file:\/\/\//i.test(image.uri),"未关联本地原图");
  let file;
  try {
    // Imported catalogs can still contain the previous machine's absolute file URI.
    const original=fileURLToPath(image.uri);
    const suffix=original.split(path.sep+"datasets"+path.sep).pop();
    const candidate=suffix===original ? original : path.resolve(root,suffix);
    const relative=path.relative(root,candidate);
    if(relative.startsWith("..") || path.isAbsolute(relative)) throw Error("Invalid dataset path");
    file=fs.realpathSync(candidate);
  } catch {check(false,"影像原文件不可用");}
  const rel=path.relative(fs.realpathSync(root),file);
  check(!rel.startsWith("..")&&!path.isAbsolute(rel),"仅可读取 datasets 内影像");
  return file;
}
async function raster(image,enhanced){
  const file=enhanced?resultPath(image):sourceFile(image);
  check(fs.existsSync(file) && /\.(tiff?|png|jpe?g)$/i.test(file),"原图或超分结果不可用",404);
  const bytes=await new Promise((resolve,reject)=>execFile(
    process.env.ORBIT_VISION_PYTHON || path.join(__dirname,"..","envs","vision","python.exe"),
    ["-I","-B",path.join(__dirname,"display.py"),file,image.bands||"",enhanced?"":image.sha256||""],
    {windowsHide:true,timeout:60000,encoding:"buffer",maxBuffer:64*1024*1024},
    (err,data)=>err?reject(Object.assign(Error("无法解码大图或原文件校验不符"),{status:422})):resolve(data)));
  return bytes;
}
let busy=false;
async function run(model,image,confidence,local,srModel){
  const spec=models.find(m=>m.id===model?.id && m.uri===model.uri);
  check(spec && model.status==="启用","模型未部署或已停用");
  check(image && image.sensor!=="SAR" && /^file:\/\/\//i.test(image.uri),"请选择工作库本地光学影像");
  check(Number.isFinite(confidence)&&confidence>=0.05&&confidence<=1,"置信度范围 0.05 至 1");
  let file=sourceFile(image);
  const rel=path.relative(fs.realpathSync(root),file);
  const sh=image.dataset==="Shanghai2025" && image.bands==="B04,B03,B02,B08" && /\.tif$/i.test(file);
  const hr=spec.id==="yolo26s-obb" && ["上海航拍 OAM","上海城区 ImageryDataset"].includes(image.dataset) &&
    ["RGB","RGBA"].includes(image.bands) && rel.startsWith("ShanghaiHR"+path.sep) && file.endsWith(".tif");
  const standalone=spec.id===srId, enhance=standalone || !!srModel;
  if(enhance){
    const sr=standalone?model:srModel;
    check(sr.status==="启用" && sr.id===srId && sr.uri===models.find(m=>m.id===srId).uri,"超分模型未启用");
    check(["Shanghai2025","ChinaEO"].includes(image.dataset) &&
      ["B04,B03,B02,B08","B4,B3,B2,B5"].includes(image.bands) && /\.tif$/i.test(file),"超分仅支持已入库的 Sentinel-2 或 Landsat 四波段影像");
  }
  check(enhance || sh || hr || (spec.id==="yolo26s-obb" && /\.(png|jpe?g)$/i.test(file)),"请选择支持的本地 RGB 或多光谱影像");
  check(!busy,"本地模型正在运行，请稍后再试",409);
  busy=true;
  try {
    let sr;
    if(enhance){
      sr=await python("superresolve.py",[file,image.sha256,image.bands],600000);
      sr.warning=models.find(m=>m.id===srId).note;
      sr.pixelSpacing=image.resolution/4;
      if(!local || !standalone)delete sr.preview;
      if(standalone)return {...sr,model:srId,image:image.id};
      file=resultPath(image);
    }
    const result=await python("detect.py",[spec.id,file,String(confidence)],180000);
    return {...result,superResolution:sr,coordinateSpace:"原始影像像素",model:spec.id,image:image.id,threshold:confidence,warning:spec.note};
  } catch {
    check(false,"推理失败，请检查原图格式、模型校验和及 Python 环境",500);
  } finally {busy=false;}
}
module.exports={models,run,resultPath,srId,raster};
if(require.main===module){
  const db=require("../catalog").open(path.join(__dirname,"..","data"));
  try {
    const prev=db.load("work",true), next=structuredClone(prev);
    const added=models.filter(m=>!prev.models.some(row=>row.id===m.id));
    if(added.length){
      next.models.push(...added);
      next.revision++;
      next.logs.unshift({at:new Date().toISOString(),actor:"系统",action:"部署 "+added.map(m=>m.id).join("、"),kind:"models"});
      db.commit("work",prev,next);
    }
    console.log(db.load("work").models.map(x=>x.id));
  } finally {db.close();}
}
