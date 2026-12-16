// Image catalog. Filters and grouping are orthogonal; only the visible page loads previews.
const facets={province:"省份",city:"城市",sensor:"模态",origin:"来源类型",platform:"卫星平台",dataset:"数据集",grid:"网格",series:"时相组"};
let imageFilters={}, groupBy="dataset", imageRequest=0, imageTimer;
let imageResize, imagePageSize=12, groupScroll=0, facetCache;
function imageCapacity(columns){
  return Math.ceil(12 / columns) * columns;
}
function clearImageFilters(){
  imageResize?.disconnect();
  groupScroll=0;
  facetCache=null;
  imageFilters={}; listingPage=0; search=filter=filter2=fromDate=toDate="";
}
function imageControls(){
  const dropdown=(k,label)=>{
    const values=new Set(state.images.filter(x=>k!=="city"||!imageFilters.province||
      (x.province||"未分类")===imageFilters.province).map(x=>x[k]||"未分类"));
    if(imageFilters[k])values.add(imageFilters[k]);
    return '<label>'+label+'<select data-criterion="'+k+'"><option value="">全部</option>'+
      [...values].sort((a,b)=>a.localeCompare(b,"zh")).map(v=>'<option '+(v===imageFilters[k]?'selected':'')+'>'+esc(v)+'</option>').join("")+'</select></label>';
  };
  const input=(k,label,type,placeholder="")=>'<label>'+label+'<input type="'+type+'" step="any" data-criterion="'+k+'" placeholder="'+placeholder+'" value="'+esc(imageFilters[k]??"")+'"></label>';
  return '<section class="catalogHead card"><div class="facetBar"><b>'+icon("database",16)+' 分类浏览</b>'+
    '<select id="groupBy" aria-label="分组依据">'+Object.entries(facets).map(([k,v])=>'<option value="'+k+'" '+(groupBy===k?'selected':'')+'>按'+v+'分组</option>').join("")+
    '</select><span class="grow"></span><button id="resetImages" class="soft">重置筛选</button></div><div id="groups"></div>'+
    '<div class="criterion">'+input("q","关键词","search","地点、编号、名称")+Object.entries(facets).map(([k,v])=>dropdown(k,v)).join("")+
    input("from","起始","date")+input("to","截止","date")+input("maxCloud","整景云量 ≤","number","%")+
    input("maxChipCloud","裁片云量 ≤","number","%")+input("maxResolution","分辨率 ≤","number","米")+
    input("lon","覆盖经度","number","121.336")+input("lat","覆盖纬度","number","31.197")+
    '</div></section><div id="columnProbe" class="gallery" aria-hidden="true"></div><div id="list" aria-live="polite"></div>';
}
function bindCatalog(){
  imageResize?.disconnect();
  facetCache=null;
  const probe=$("columnProbe");
  const capacity=()=>imageCapacity(getComputedStyle(probe).gridTemplateColumns.trim().split(/\s+/).length);
  const resize=()=>{
    if(!probe.isConnected || page!=="images")return;
    const next=capacity();
    if(next===imagePageSize)return;
    listingPage=Math.floor(listingPage*imagePageSize/next);
    imagePageSize=next;
    imageList();
  };
  imagePageSize=capacity();
  imageResize=new ResizeObserver(resize);
  imageResize.observe(probe);
  $("resetImages").onclick=()=>{clearImageFilters();render()};
  $("groupBy").onchange=e=>{groupBy=e.target.value;groupScroll=0;listingPage=0;imageList()};
  document.querySelectorAll("[data-criterion]").forEach(el=>{
    const k=el.dataset.criterion;
    el.oninput=()=>{
      if(el.value)imageFilters[k]=el.value;else delete imageFilters[k];
      listingPage=0;imageRequest++;clearTimeout(imageTimer);
      if(k==="province"){
        groupScroll=$("groups").scrollLeft;
        delete imageFilters.city;render();return;
      }
      imageTimer=setTimeout(imageList,el.tagName==="SELECT"?0:240);
    };
  });
  imageList();
}
async function imageList(){
  if(page!=="images")return;
  const seq=++imageRequest, box=$("list"), groups=$("groups");
  const size=imagePageSize;
  const q=new URLSearchParams({...imageFilters,preview:"1",limit:String(size),offset:String(listingPage*size)});
  // Facet counts ignore their own selection. Keep all independent filters.
  const facetQuery=new URLSearchParams({...imageFilters,group:groupBy,limit:"1"});
  facetQuery.delete(groupBy);
  if(groupBy==="province")facetQuery.delete("city");
  const key=space+"|"+state.revision+"|"+facetQuery;
  try {
    if(facetCache?.key!==key){
      facetCache={key,request:api("images?"+facetQuery).then(r=>r.groups)};
    }
    const [{items,total},data]=await Promise.all([api("images?"+q),facetCache.request]);
    if(seq!==imageRequest||!box.isConnected||page!=="images")return;
    const pages=Math.max(1,Math.ceil(total/size));
    if(listingPage>=pages){listingPage=pages-1;return imageList()}
    if(groups.dataset.dimension===groupBy) groupScroll=groups.scrollLeft;
    groups.dataset.dimension=groupBy;
    groups.innerHTML=data.map((g,i)=>`<button class="facetTile" data-index="${i}" aria-pressed="${imageFilters[groupBy]===g.label}"><span>${esc(g.label)}</span><b>${g.n} 幅</b><small>${g.dates ? g.dates+" 个日期 · "+esc(g.first)+" 至 "+esc(g.last) : "采集日期未知"}</small></button>`).join("");
    groups.scrollLeft=groupScroll;
    groups.querySelectorAll("button").forEach(b=>b.onclick=()=>{
      const v=data[b.dataset.index].label;
      const select=document.querySelector('select[data-criterion="'+groupBy+'"]');
      select.value=imageFilters[groupBy]===v?"":v;
      select.oninput();
    });
    box.innerHTML='<div class="facetBar"><strong>匹配 '+total+' 幅</strong><span class="grow"></span><small>按采集时间由新到旧 · UTC</small></div>'+
      (items.length?'<div class="gallery">'+items.map(x=>{
        const cloud=n=>n==null?"—":Number(n.toFixed(3))+"%";
        return `<article class="card shot"><button class="pic" data-a="${typeof space!=="undefined" && space==="work" && x.uri?.startsWith("file:///")?"raster:":"view:images:"}${x.id}">${x.preview?'<img loading="lazy" alt="" src="'+esc(x.preview)+'">':icon("image",40)}${typeof space!=="undefined" && space==="work" && x.uri?.startsWith("file:///")?'<span class="rvOpen">查看大图</span>':""}</button>
        <div class="pad">${rowName("images",x)}
        <div class="imageTags">${[x.city||x.province,x.origin,x.dataset,x.grid].filter(Boolean).map(s=>'<span>'+esc(s)+'</span>').join("")}</div>
        <p>${esc(x.sensor)} · ${esc(x.platform||"卫星未知")}</p>
        <p>${x.dataset==="上海城区 ImageryDataset"?"投影像元 ":""}${x.resolution} m · ${x.pixelWidth && x.pixelHeight ? x.pixelWidth+" × "+x.pixelHeight+" 像素" : "尺寸未知"}</p>
        <p>${x.sensor==="SAR"?"雷达影像 · 云量不适用":"整景云量 "+cloud(x.cloud)+" · 裁片 "+cloud(x.chipCloud)}</p>
        <div class="line">${esc(x.acquired?.slice(0,19).replace("T"," ")||x.date||"采集日期未知")}<div class="grow"></div>${actions("images",x)}</div></div></article>`;
      }).join("")+'</div>':'<div class="empty card">没有匹配的影像，请调整筛选条件</div>')+
      '<div class="pager">第 '+(listingPage+1)+' / '+pages+' 页'+(listingPage?mini("chevron-left","prev","上一页"):"")+
      (listingPage+1<pages?mini("chevron-right","next","下一页"):"")+'</div>';
  }catch(e){
    if(seq===imageRequest&&box.isConnected){facetCache=null;box.innerHTML='<div class="empty card">'+esc(e.message)+'</div>'}
  }
}
