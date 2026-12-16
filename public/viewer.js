const objectStyles = new Map([
  ["plane","飞机","#56dfff"],["ship","船舶","#20f4bc"],["storage tank","储油罐","#fc87c9"],
  ["baseball diamond","棒球场","#d9a7ff"],["tennis court","网球场","#b2ec67"],
  ["basketball court","篮球场","#ff8c58"],["ground track field","田径场","#c89bff"],
  ["harbor","港口","#83adff"],["bridge","桥梁","#ffbf47"],["large vehicle","大型车辆","#ff7481"],
  ["small vehicle","小型车辆","#dfff53"],["helicopter","直升机","#76f0ff"],
  ["roundabout","环岛","#ff94a0"],["soccer ball field","足球场","#54e386"],["swimming pool","游泳池","#50b4ff"]
].map(([key,name,color])=>[key.replaceAll(" ","-"),{name,color}]));
function objectStyle(label){
  return objectStyles.get(label.replace(/[ _]/g,"-"))||{name:label,color:"#fff"};
}
function drawDetections(ctx,w,h,visible,selected,dx,dy,scale,showBoxes,showLabels){
  if(!showBoxes&&!showLabels)return;
  const targets=[];
  for(const d of visible){
    const points=d.polygon.map(([x,y])=>[dx+x*scale,dy+y*scale]);
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    if(left>w||top>h||right<0||bottom<0)continue;
    targets.push({d,points,left,right,top,bottom,style:objectStyle(d.label)});
  }
  // Draw the selected outline last, then give its label first choice of space.
  if(selected)targets.sort((a,b)=>Number(a.d===selected)-Number(b.d===selected));
  if(showBoxes)for(const {d,points,style} of targets){
    ctx.beginPath();points.forEach(([x,y])=>ctx.lineTo(x,y));ctx.closePath();
    ctx.lineWidth=d===selected?2.5:1.5;
    ctx.strokeStyle=style.color;ctx.stroke();
  }
  if(!showLabels)return;
  ctx.font="bold 12px Microsoft YaHei, sans-serif";
  const occupied=targets.slice();
  for(const {d,left,right,top,bottom,style} of targets.reverse()){
    const label="#"+d.num+" "+style.name+(d===selected?" "+(d.confidence*100).toFixed(1)+"%":"");
    const width=ctx.measureText(label).width+10;
    const x0=Math.max(0,Math.min(w-width,left)),y0=Math.max(0,Math.min(h-18,top));
    for(const [x,y] of [[x0,top-22],[x0,bottom+4],[right+4,y0],[left-width-4,y0]]){
      if(x<0||y<0||x+width>w||y+18>h)continue;
      if(occupied.some(r=>x<r.right+1&&x+width+1>r.left&&y<r.bottom+1&&y+19>r.top))continue;
      occupied.push({left:x,right:x+width,top:y,bottom:y+18});
      ctx.fillStyle=style.color;ctx.fillRect(x,y,width,18);
      ctx.fillStyle="#07111d";ctx.fillText(label,x+5,y+13);
      break;
    }
  }
}
async function openRaster(id,run,options={}){
  const im=find("images",id);
  if(!im || space!=="work")return;
  const dialog=document.createElement("dialog");
  dialog.className="rasterViewer";
  dialog.innerHTML=`<div class="rvHead"><b>${esc(im.name)}</b><span class="grow"></span>
    <button class="soft" id="rvClose">关闭 ×</button></div>
    <div class="rvBody"><section><div class="rvTools">
    <select aria-label="底图" id="rvSource"><option value="original">原图</option></select>
    <button id="rvFit">适应窗口</button><button id="rvActual">1:1</button>
    <button id="rvMinus" aria-label="缩小">−</button><span id="rvZoom"></span><button id="rvPlus" aria-label="放大">＋</button>
    ${run?`<label><input type="checkbox" checked id="rvBoxes"> 检测框</label>
    <label><input type="checkbox" checked id="rvNames"> 图上标签</label>`:""}</div>
    <div id="rvStage"><canvas></canvas><span id="rvMessage">正在读取影像…</span></div>
    <div class="rvHint" id="rvHint"></div></section>
    ${run?`<div class="rvSide"><b>本次检测</b>
    <div id="rvSummary"></div><div id="rvClasses"></div><div id="rvList"></div></div>`:""}</div>`;
  dialog.classList.toggle("imageOnly",!run);
  document.body.append(dialog);
  dialog.showModal();
  const el=key=>dialog.querySelector("#rv"+key), canvas=dialog.querySelector("canvas"),ctx=canvas.getContext("2d");
  let bitmap,scale=1,dx=0,dy=0,seq=0,drag,all=[],visible=[],selected,filter="",request;
  const boxes=el("Boxes"),names=el("Names"),source=el("Source");
  const mult=()=>source.value==="sr"?4:1;
  const center=()=>[canvas.clientWidth/2,canvas.clientHeight/2];
  function draw(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    ctx.clearRect(0,0,w,h);
    if(!bitmap)return;
    el("Zoom").textContent=Math.round(scale*100)+"%";
    ctx.imageSmoothingEnabled=scale<2;
    ctx.drawImage(bitmap,dx,dy,bitmap.width*scale,bitmap.height*scale);
    if(run)drawDetections(ctx,w,h,visible,selected,dx,dy,scale*mult(),boxes.checked,names.checked);
  }
  function fit(){
    if(!bitmap)return;
    const [x,y]=center();
    scale=Math.min(2*x/bitmap.width,2*y/bitmap.height);
    dx=x-bitmap.width*scale/2;dy=y-bitmap.height*scale/2;draw();
  }
  function zoom(z,[x,y]=center()){
    if(!bitmap)return;
    const next=Math.max(.01,Math.min(32,z)),ratio=next/scale;
    dx=x-(x-dx)*ratio;dy=y-(y-dy)*ratio;scale=next;draw();
  }
  function focus(d){
    if(!bitmap)return;
    selected=d;
    const xs=d.polygon.map(p=>p[0]*mult()),ys=d.polygon.map(p=>p[1]*mult());
    const [x,y]=center();
    scale=Math.min(12,x/(Math.max(...xs)-Math.min(...xs)+12),y/(Math.max(...ys)-Math.min(...ys)+12));
    dx=x-(Math.min(...xs)+Math.max(...xs))*scale/2;dy=y-(Math.min(...ys)+Math.max(...ys))*scale/2;
    const row=el("List").querySelector('[data-num="'+d.num+'"]');
    el("List").querySelector(".chosen")?.classList.remove("chosen");
    row?.classList.add("chosen");row?.scrollIntoView({block:"nearest"});draw();
  }
  function list(){
    visible=all.filter(d=>!filter||d.label===filter);
    selected=null;
    el("List").innerHTML=visible.map(d=>`<button data-num="${d.num}"><i style="background:${objectStyle(d.label).color}"></i>#${d.num}　${esc(objectStyle(d.label).name)}<span class="grow"></span>${(100*d.confidence).toFixed(1)}%</button>`).join("");
    draw();
  }
  function showResult(){
    filter="";
    all=(run.detections||[]).map((d,i)=>({...d,num:i+1}));
    el("Summary").textContent="候选 "+all.length+" 个 · 阈值 "+run.threshold+(run.superResolution?" · 超分结果需复核":" · 原图检测");
    const classes=el("Classes");
    classes.replaceChildren();
    for(const [key,n] of [["",all.length],...Object.entries(run.classes||{})]){
      const b=document.createElement("button");
      b.textContent=(key?objectStyle(key).name:"全部")+" "+n;
      b.style.color=objectStyle(key).color;b.classList.toggle("chosen",!key);
      b.onclick=()=>{filter=key;classes.querySelector(".chosen")?.classList.remove("chosen");b.classList.add("chosen");list()};
      classes.append(b);
    }
    list();
  }
  async function loadRaster(){
    const version=++seq;
    request?.abort();request=new AbortController();
    const previous=bitmap;
    el("Message").textContent="正在读取大图…";
    try{
      const r=await fetch(base()+"images/"+id+"/raster?sr="+(mult()===4?"1":"0"),{headers:{"X-Orbit-UI":"1"},signal:request.signal});
      if(!r.ok)throw Error((await r.json()).error);
      const img=await createImageBitmap(await r.blob());
      if(version!==seq){img.close();return}
      bitmap=img;
      el("Message").textContent="";
      el("Hint").textContent=img.width+" × "+img.height+" 像素 · "+(mult()===4?"4× 超分生成图，仅供辅助判读":"原始尺寸显示图")+" · 滚轮缩放，拖动平移，双击复位";
      if(previous){scale*=previous.width/img.width;previous.close();draw()}else fit();
    }catch(e){if(version===seq){bitmap?.close();bitmap=null;draw();el("Message").textContent=e.message}}
  }
  canvas.onwheel=e=>{e.preventDefault();zoom(scale*Math.exp(-e.deltaY*.0015),[e.offsetX,e.offsetY])};
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,dx,dy]};
  canvas.onpointermove=e=>{if(drag){dx=drag[2]+e.clientX-drag[0];dy=drag[3]+e.clientY-drag[1];draw()}};
  canvas.onpointercancel=()=>drag=null;
  canvas.onpointerup=e=>{
    const click=drag&&Math.hypot(e.clientX-drag[0],e.clientY-drag[1])<4;drag=null;
    if(!click||!boxes?.checked)return;
    for(const d of visible){
      ctx.beginPath();d.polygon.forEach(([x,y])=>ctx.lineTo(dx+x*scale*mult(),dy+y*scale*mult()));ctx.closePath();
      if(ctx.isPointInPath(e.offsetX*devicePixelRatio,e.offsetY*devicePixelRatio)){focus(d);break}
    }
  };
  canvas.ondblclick=el("Fit").onclick=fit;
  el("Actual").onclick=()=>zoom(1);el("Plus").onclick=()=>zoom(scale*1.4);el("Minus").onclick=()=>zoom(scale/1.4);
  if(run)el("List").onclick=e=>{const b=e.target.closest("[data-num]");if(b)focus(all[Number(b.dataset.num)-1])};
  if(run)boxes.onchange=names.onchange=draw;
  source.onchange=loadRaster;
  el("Close").onclick=()=>dialog.close();
  const observer=new ResizeObserver(()=>{
    canvas.width=canvas.clientWidth*devicePixelRatio;canvas.height=canvas.clientHeight*devicePixelRatio;
    ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);fit();
  });
  observer.observe(el("Stage"));
  dialog.onclose=()=>{seq++;request?.abort();bitmap?.close();observer.disconnect();dialog.remove()};
  try{
    const data=await api("images/"+id+"/raster-info");
    if(!dialog.open)return;
    if(options.sourceHash && options.sourceHash!==data.sourceHash)throw Error("原始影像已更换，请重新分析");
    if(options.sr && !data.sr)throw Error("超分文件已移除，请重新运行超分");
    if(data.sr)source.add(new Option("4× 超分","sr"));
    if(data.sr&&(options.sr||run?.superResolution))source.value="sr";
    if(run)showResult();
    loadRaster();
  }catch(e){el("Message").textContent=e.message}
}
