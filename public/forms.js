let pin = null;
const labels = {
  province:"省份 / 直辖市",city:"城市",origin:"来源类型",dataset:"数据集",platform:"卫星平台",
  grid:"网格",series:"时相组",chipCloud:"裁片云量 (%)",sceneId:"源景编号",crs:"坐标参考系",footprint:"覆盖范围（经度, 纬度）",
  target: "目标区域 / AOI",
  bands: "波段及顺序",
  runtime: "推理框架",
  output: "输出格式",
  name: "名称",
  id: "编号",
  sensor: "传感器 / 模态",
  resolution: "分辨率 (m)", pixelWidth:"宽度 (像素)", pixelHeight:"高度 (像素)",
  date: "采集日期 (UTC)", acquired: "采集时刻 (UTC)",
  cloud: "整景云量 (%)",
  lon: "经度 (°)",
  lat: "纬度 (°)",
  uri: "数据路径 / URI",
  kind: "类型",
  status: "状态",
  epoch: "轨道历元 (UTC+8)",
  alt: "高度 (km)",
  inc: "倾角 (°)",
  line1: "TLE 第一行",
  line2: "TLE 第二行",
  satellite: "卫星",
  image: "输入影像",
  model: "视觉模型",
  start: "开始时间 (UTC+8)",
  end: "结束时间 (UTC+8)",
  priority: "优先级",
  note: "备注 / 任务目标",
  source: "来源",
  version: "版本",
  preview: "预览图",
};
const allFields = {
  images: "name province city origin dataset platform grid series sensor resolution pixelWidth pixelHeight date cloud chipCloud lon lat acquired bands uri preview note",
  models: "name kind sensor version status bands runtime output uri note",
  satellites:
    "name sensor resolution status mode line1 line2 epoch alt inc lon lat note",
  tasks:
    "name kind target satellite image model start end priority status note",
};
function modal(title, content, footer = "") {
  const d = $("dialog");
  d.innerHTML =
    '<div class="bar"><b>' +
    esc(title) +
    '</b><div class="grow"></div>' +
    mini("x", "close", "关闭") +
    '</div><div class="content">' +
    content +
    '<div id="err"></div></div>' +
    (footer ? '<div class="foot">' + footer + "</div>" : "");
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
function error(e) {
  if ($("dialog").open) $("err").textContent = e.message;
  else toast(e.message);
}
function view(k, id) {
  let x = find(k, id);
  if (!x) return;
  let rows = Object.keys(x)
    .filter(
      (key) =>
        labels[key] && !["pixelWidth","pixelHeight"].includes(key) && key !== "preview" && x[key] !== "" && key !== "name",
    )
    .map((f) => [
      k === "models" && f === "uri" ? "权重 / 服务地址" : labels[f],
      ["start", "end", "epoch"].includes(f)
        ? fmt(x[f])
        : ["image", "model", "satellite"].includes(f)
          ? find(f + "s", x[f])?.name + " (" + x[f] + ")"
          : f==="footprint" ? x[f].map(p=>p.join(", ")).join(" | ") : x[f],
    ]);
  if(k==="images") rows.splice(rows.findIndex(([label])=>label===labels.resolution)+1,0,
    ["像素尺寸（宽 × 高）",x.pixelWidth && x.pixelHeight ? x.pixelWidth+" × "+x.pixelHeight+" 像素" : "尺寸未知"]);
  if(k==="images" && !x.date)rows.push(["采集日期","未知"]);
  if(k==="images" && x.cloud==null) rows.push(["整景云量",x.sensor==="SAR"?"不适用":"未提供"]);
  if (k === "satellites") {
    let p = safePos(x, Date.now());
    if (p)
      rows.push(
        [
          "当前推算位置",
          p.lon.toFixed(3) +
            "°, " +
            p.lat.toFixed(3) +
            "° · " +
            p.alt.toFixed(2) +
            " km",
        ],
        ["轨道周期", p.period.toFixed(1) + " min"],
        ["计算方式", p.mode + " · 历元 " + fmt(p.epoch)],
      );
  }
  let transition = "";
  if (k === "tasks") {
    const next = { 待审核: "已计划", 已计划: "进行中", 进行中: "已完成" }[
      x.status
    ];
    if (next)
      transition =
        btn(
          "x",
          x.status === "待审核" ? "拒绝" : "取消任务",
          "status:" + id + ":" + (x.status === "待审核" ? "已拒绝" : "已取消"),
          "soft",
        ) +
        btn(
          "check",
          { 已计划: "批准计划", 进行中: "标为进行中", 已完成: "标为完成" }[
            next
          ],
          "status:" + id + ":" + next,
          "primary",
        );
  } else
    transition = btn("plus", "关联任务", "plan:" + k + ":" + id, "primary");
  const links =
    k !== "tasks"
      ? state.tasks.filter((t) => [t.model, t.image, t.satellite].includes(id))
      : [];
  modal(
    x.name,
    (k==="images" && space==="work" && x.uri?.startsWith("file:///") ? btn("maximize","查看大图","raster:"+id,"primary") : "")+
    (x.preview ? '<img class="preview" src="' + esc(x.preview) + '">' : "") +
      "<dl>" +
      rows
        .map(([a, b]) => "<dt>" + a + "</dt><dd>" + esc(b) + "</dd>")
        .join("") +
      "</dl>" +
      (links.length
        ? "<h3>关联任务</h3>" +
          links.map((t) => rowName("tasks", t)).join("<br>")
        : "") +
      (k === "tasks"
        ? "<p>状态由人工或外部执行结果确认，登记任务不会向卫星发指令。</p>"
        : ""),
    mini("trash-2", "del:" + k + ":" + id, "删除") +
      btn("pencil", "编辑", "edit:" + k + ":" + id, "soft") +
      (k === "satellites"
        ? btn("crosshair", "轨道定位", "loc:" + id, "soft")
        : k === "images"
          ? btn("map-pin", "区域定位", "pin:" + id, "soft")
          : "") +
      detectionButton(k,x) + transition,
  );
}
function form(k, id, pre = {}) {
  const old = id ? find(k, id) : null;
  const x = old || {
    ...{
      status: { tasks: "已计划", satellites: "可用", models: "启用" }[k],
      priority: "普通",
      date: fmt(Date.now()).slice(0, 10),
      start: Date.now() + 3600000,
      end: Date.now() + 4200000,
      epoch: Date.now(),
      kind: k === "tasks" ? "观测调度" : "",
      sensor: "多光谱",
      resolution: 2,
      version: "1.0",
      alt: 520,
      inc: 97,
      lon: 110,
      lat: 30,
    },
    ...pre,
  };
  const options = {
    mode: ["圆轨道估算", "TLE 轨道"],
    priority: ["普通", "高", "紧急"],
    status: {
      tasks: ["待审核", "已计划", "进行中", "已完成", "已取消", "已拒绝"],
      satellites: ["可用", "维护中"],
      models: ["启用", "停用"],
    }[k],
  };
  if (k === "images") options.origin=[...new Set(["未分类","自有卫星","外部开放","商业采购","合作共享","演示数据",x.origin].filter(Boolean))];
  if (k === "tasks") options.kind = ["观测调度", "视觉分析"];
  const fields = allFields[k]
    .split(" ")
    .map((f) => {
      let v =
        f === "mode" ? (x.line1 ? "TLE 轨道" : "圆轨道估算") : (x[f] ?? "");
      let label =
        f === "mode"
          ? "轨道来源"
          : k === "models" && f === "uri"
            ? "权重路径 / 模型服务 URL"
            : f === "preview"
              ? "本地预览图（可选，≤ 1 MB）"
              : labels[f];
      let inp = "";
      const time = ["epoch", "start", "end"].includes(f);
      if (time && v) v = fmt(v).replace(" ", "T");
      if (["image", "model", "satellite"].includes(f)) {
        let all = state[f + "s"];
        inp =
          '<select name="' +
          f +
          '" required><option value="">请选择' +
          (all.length ? "" : "（请先登记资源）") +
          "</option>" +
          all
            .map(
              (r) =>
                '<option value="' +
                r.id +
                '" ' +
                (r.id === v ? "selected" : "") +
                ">" +
                esc(r.name) +
                " · " +
                esc(r.sensor) +
                "</option>",
            )
            .join("") +
          "</select>";
      } else if (options[f])
        inp =
          '<select name="' +
          f +
          '">' +
          options[f]
            .map(
              (z) =>
                "<option " +
                (v === z ? "selected" : "") +
                ">" +
                esc(z) +
                "</option>",
            )
            .join("") +
          "</select>";
      else if(f==="date" && x.series==="单期 · 日期未知") inp = `<input name="date" type="date" value="${esc(v)}">`;
      else if (f==="pixelWidth" || f==="pixelHeight")
        inp = `<input name="${f}" type="number" min="1" step="1" value="${esc(v)}" placeholder="可选，本地原图自动读取">`;
      else if (f === "note")
        inp = '<textarea name="note" rows="3">' + esc(v) + "</textarea>";
      else if (f === "preview")
        inp =
          '<input type="file" accept="image/jpeg,image/png,image/webp" name="preview">' +
          (v
            ? '<span><input type="checkbox" name="clear"> 移除原预览图</span>'
            : "");
      else
        inp = `<input name="${f}" ${["bands", "runtime", "output", "target", "acquired","cloud","province","city","platform","grid","dataset","series","chipCloud"].includes(f) ? "" : "required"} type="${time ? "datetime-local" : f === "date" ? "date" : ["resolution", "cloud", "chipCloud", "inc", "alt", "lon", "lat"].includes(f) ? "number" : "text"}" step="${time ? 1 : "any"}" value="${esc(v)}" placeholder="${f === "acquired" ? "可选，如 2025-03-24T03:04:05Z" : f === "sensor" ? "多光谱 / SAR / 通用" : f === "kind" ? "如 语义分割" : ""}">`;
      return (
        '<label class="' +
        ([
          "note",
          "uri",
          "preview","acquired",
          "target",
          "line1",
          "line2",
          "mode",
          "satellite",
        ].includes(f)
          ? "span"
          : "") +
        '">' +
        label +
        inp +
        "</label>"
      );
    })
    .join("");
  modal(
    (id ? "编辑" : "新增") + singular[k],
    '<form id="editor">' +
      fields +
      "</form>" +
      (k === "satellites"
        ? "<p>圆轨道模式按历元位置向北过境估算。TLE 模式请粘贴完整的两行轨道根数。</p>"
        : k === "tasks"
          ? "<p>本地计划登记，时间统一为北京时间。模型模态需与影像一致，或登记为“通用”。</p>"
          : ""),
    btn("", "取消", "close", "soft") +
      '<button class="primary" form="editor">保存</button>',
  );
  let el = $("editor");
  function toggle() {
    for (let field of el.elements) {
      let f = field.name;
      let hide =
        k === "tasks"
          ? (["image", "model"].includes(f) &&
              el.elements.kind.value === "观测调度") ||
            (f === "satellite" && el.elements.kind.value === "视觉分析")
          : k === "satellites"
            ? (["line1", "line2"].includes(f) &&
                el.elements.mode.value !== "TLE 轨道") ||
              (["epoch", "alt", "inc", "lat", "lon"].includes(f) &&
                el.elements.mode.value === "TLE 轨道")
            : false;
      field.disabled = hide;
      field.parentElement.hidden = hide;
    }
  }
  el.onchange = toggle;
  toggle();
  el.onsubmit = async (e) => {
    e.preventDefault();
    try {
      let obj = Object.fromEntries(new FormData(el));
      for (let f of ["epoch", "start", "end"])
        if (obj[f]) obj[f] = new Date(obj[f] + "+08:00").toISOString();
      if (k === "images") {
        let f = obj.preview;
        obj.preview = obj.clear ? "" : old?.preview || "";
        if (f.size > 1000000) throw Error("预览图请控制在 1 MB 内");
        if (f.size)
          obj.preview = await new Promise((ok, no) => {
            const r = new FileReader();
            r.onload = () => ok(r.result);
            r.onerror = no;
            r.readAsDataURL(f);
          });
      }
      await save(k + (id ? "/" + id : ""), id ? "PUT" : "POST", obj);
    } catch (err) {
      error(err);
    }
  };
}
async function save(path, m, obj) {
  await api(path, m, obj);
  $("dialog").close();
  await load();
  toast(m === "DELETE" ? "已删除" : "已保存");
}
function apiView() {
  let root = location.origin + base();
  return (
    title("Agent 接口") +
    `<div class="card doc"><h2>本地 REST API</h2><p>当前连接${space === "demo" ? "演示库" : "工作库"}。Agent 可查询资源、读取任务并提交待审核提案，人工确认后进入计划。</p><code>${root}</code> ${btn("copy", "复制令牌", "key", "soft")}<p>使用 Authorization: Bearer &lt;token&gt;。仅供本机受信任程序访问。</p>
${table(
  ["动作", "路径", "功能"],
  [
    ["GET", "images?city=上海&origin=外部开放&sensor=多光谱&group=platform&limit=12", "按城市、来源、模态筛选，按卫星分组"],
    ["GET", "images?lon=121.336&lat=31.197&maxChipCloud=10", "查覆盖指定点、裁片云量不超过 10% 的影像"],
    ["GET", "images?maxCloud=20", "筛选低云量影像"],
    ["GET", "models?status=启用", "查询模型地址与模态"],
    ["GET", "satellites", "查询卫星资源"],
    ["GET", "satellites/{id}/position", "当前位置推算"],
    ["GET", "satellites/{id}/track", "一圈地面轨迹"],
    ["GET", "tasks?status=已计划", "读取计划"],
    ["POST", "tasks", "提交任务，等待人工审核"],
    ["GET", "onboard/capabilities", "星上接口状态"],
  ],
)}
<h3>调用示例</h3><pre>curl -H "Authorization: Bearer &lt;token&gt;" "${root}images?maxCloud=20"</pre>${btn("play", "测试资源查询", "test", "soft")}<pre id="response"></pre></div>`
  );
}
async function download() {
  const full = await api("state");
  const blob = new Blob(
    [
      JSON.stringify(
        Object.fromEntries(Object.keys(singular).map((k) => [k, full[k]])),
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "OrbitDesk-" + space + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
let pending;
async function action(act) {
  const [a, k, id] = act.split(":");
  if(a==="superresolve")return srDialog(k);
  if(a==="raster")return openRaster(k);
  if(a==="detect")return detectionDialog(k,id);
  if(a==="bot")return agentAction(k,id);
  if(k==="images" && id && ["view","edit"].includes(a)){
    const snapshot=state;
    const fresh=await api("images/"+id);
    if(snapshot!==state)return;
    Object.assign(find(k,id),fresh);
  }
  switch (a) {
    case "go":
      go(k);
      break;
    case "menu":
      document.body.classList.toggle("open");
      break;
    case "refresh":
      await load();
      toast("已同步本地资源");
      break;
    case "wide":
      document.body.classList.toggle("wide");
      draw();
      break;
    case "layers":
      modal(
        "轨道图层",
        ["grid", "tracks", "solo"]
          .map(
            (v, i) =>
              '<label class="flag"><input type="checkbox" id="flag' +
              v +
              '" ' +
              ((v === "solo" ? solo : camera[v]) ? "checked" : "") +
              ">" +
              ["经纬网格", "过去与预测星下点轨迹", "仅显示选中卫星"][i] +
              "</label>",
          )
          .join("") +
          "<p>拖动地球改变视角，滚轮缩放。定位可查看背面的卫星。推演只改变地图时间，不会更改任务。</p>",
        btn("check", "应用", "apply", "primary"),
      );
      break;
    case "apply":
      camera.grid = $("flaggrid").checked;
      camera.tracks = $("flagtracks").checked;
      solo = $("flagsolo").checked;
      $("dialog").close();
      draw();
      break;
    case "locate":
      centerSat();
      draw();
      break;
    case "reset":
      pin = null;
      Object.assign(camera, { lon: 111, lat: 27, zoom: 1, follow: false });
      solo = false;
      detail();
      draw();
      break;
    case "follow":
      camera.follow = !camera.follow;
      detail();
      draw();
      break;
    case "in":
      zoom(1.2);
      break;
    case "out":
      zoom(0.83);
      break;
    case "play":
      if (paused) {
        offset = clamp(offset + (paused - Date.now()) / 60000, -90, 90);
        offset = Math.round(offset * 2) / 2;
        paused = null;
        $("slider").value = offset;
      } else paused = Date.now();
      tick();
      break;
    case "now":
      paused = null;
      offset = 0;
      $("slider").value = 0;
      tick();
      break;
    case "prev":
      listingPage = Math.max(0, listingPage - 1);
      list();
      break;
    case "next":
      listingPage++;
      list();
      break;
    case "view":
      view(k, id);
      break;
    case "add":
    case "edit":
      form(k, id);
      break;
    case "plan":
      form("tasks", null, {
        kind: k === "satellites" ? "观测调度" : "视觉分析",
        [k.slice(0, -1)]: id,
      });
      break;
    case "plantask":
      form("tasks", null, { satellite: k });
      break;
    case "pin":
      pin = find("images", k);
      camera.follow = false;
      camera.lon = pin.lon;
      camera.lat = pin.lat;
      $("dialog").close();
      go("home");
      break;
    case "loc":
      $("dialog").close();
      focusId = k;
      centerSat();
      go("home");
      break;
    case "del":
      modal(
        "确认删除",
        "删除「" + esc(find(k, id).name) + "」后无法撤销。",
        btn("", "取消", "close", "soft") +
          btn("trash-2", "确认删除", "remove:" + k + ":" + id, "danger"),
      );
      break;
    case "remove":
      await save(k + "/" + id, "DELETE");
      break;
    case "status":
      await save("tasks/" + k, "PUT", { ...find("tasks", k), status: id });
      break;
    case "close":
      $("dialog").close();
      break;
    case "export":
      await download();
      break;
    case "import":
      modal(
        "导入资源",
        "<p>支持资源 JSON、STAC Item / FeatureCollection 以及双行或三行 TLE 文本。记录会追加到当前" +
          (space === "demo" ? "演示库" : "工作库") +
          '，重复 ID 或引用错误将取消整批导入。</p><input id="file" type="file" accept=".json,.geojson,.tle,.txt"><div id="tleopts" hidden><p>本批卫星的载荷和分辨率（米）</p><input id="payload" placeholder="载荷模态"><input type="number" id="gsd" min="0" step="any" placeholder="分辨率 (m)"></div><p id="summary"></p>',
        btn("download", "导出当前格式", "export", "soft") +
          btn("upload", "确认导入", "commit", "primary"),
      );
      pending = null;
      $("file").onchange = async (e) => {
        pending = null;
        $("summary").textContent = "";
        try {
          const f = e.target.files[0];
          if (!f || f.size > 24 * 1024 * 1024)
            throw Error("请选择 24 MB 以内的文件");
          const raw = (await f.text()).replace(/^\uFEFF/, "").trim();
          $("tleopts").hidden = true;
          pending = convertInput(raw);
          $("summary").textContent = Object.keys(singular)
            .map((k) => singular[k] + " " + (pending[k]?.length || 0))
            .join(" · ");
          $("err").textContent = "";
        } catch (e) {
          error(e);
        }
      };
      break;
    case "commit":
      if (!pending) throw Error("请先选择 JSON 文件");
      if (!$("tleopts").hidden)
        for (let s of pending.satellites) {
          s.sensor = $("payload").value;
          s.resolution = $("gsd").value;
        }
      await save("import", "POST", pending);
      break;
    case "key":
      await navigator.clipboard.writeText((await api("key")).token);
      toast("已复制本地令牌，请勿分享");
      break;
    case "cap":
      $("cap").textContent = JSON.stringify(
        await api("onboard/capabilities"),
        null,
        2,
      );
      break;
    case "test": {
      let r = await api("images?maxCloud=20");
      $("response").textContent =
        "匹配 " +
        r.length +
        " 条，首条示例\n" +
        JSON.stringify(r[0] || {}, null, 2);
      break;
    }
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]");
  if (b) action(b.dataset.a).catch(error);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("dialog").open) {
    document.body.classList.remove("wide", "open");
    draw();
  }
});
setInterval(tick, 1000);
setInterval(async () => {
  if (!state || document.hidden) return;
  let current = space;
  try {
    let r = await fetch(base() + "logs", { headers: { "X-Orbit-UI": "1" } });
    if (!r.ok) throw Error();
    if (current !== space) return;
    if ($("connection")) $("connection").innerHTML = "<i></i> 本地服务在线";
    if (
      page !== "agent" && Number(r.headers.get("X-Revision")) !== state.revision &&
      !$("dialog").open &&
      !document.activeElement.matches("input,select,textarea")
    ) {
      await load();
      toast("资源已更新");
    }
  } catch {
    if ($("connection")) $("connection").textContent = "本地服务离线";
  }
}, 6000);
load().catch(error);

function convertInput(raw) {
  if (!raw.startsWith("{")) {
    const lines = raw
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    let satellites = [];
    for (let j = 0; j < lines.length; ) {
      let name = lines[j].startsWith("1 ") ? "" : lines[j++].replace(/^0 /, "");
      const line1 = lines[j++],
        line2 = lines[j++];
      if (!line1?.startsWith("1 ") || !line2?.startsWith("2 "))
        throw Error("请提供有效的 TLE 或资源 JSON 文件");
      const id = "NORAD-" + line1.slice(2, 7).trim();
      satellites.push({ id, name: name || id, line1, line2, status: "可用" });
    }
    $("tleopts").hidden = false;
    return { satellites };
  }
  const doc = JSON.parse(raw);
  if (!["FeatureCollection", "Feature"].includes(doc.type)) return doc;
  return {
    images: (doc.features || [doc]).map((feature) => {
      const p = feature.properties || {},
        box = feature.bbox,
        assets = Object.values(feature.assets || {});
      const asset = assets.find((a) => a.roles?.includes("data")) || assets[0];
      const uri = asset?.href, shape = asset?.["proj:shape"] ?? p["proj:shape"];
      if (
        box?.length !== 4 ||
        !p.datetime ||
        !uri ||
        !p.gsd
      )
        throw Error(
          "STAC 需提供四值 bbox、datetime、gsd 和数据资产",
        );
      return {
        id: feature.id,sceneId:feature.id,platform:p.platform?.toUpperCase()||"",dataset:feature.collection||"",
        origin:"未分类",footprint:feature.geometry?.type==="Polygon" && feature.geometry.coordinates.length===1 && box[0]<=box[2] ? feature.geometry.coordinates[0].map(pt=>pt.slice(0,2)) : undefined,
        name: p.title || feature.id,
        uri,
        date: new Date(p.datetime).toISOString().slice(0,10), acquired: p.datetime.endsWith("Z")?p.datetime:new Date(p.datetime).toISOString(),
        resolution: p.gsd, pixelWidth:shape?.[1], pixelHeight:shape?.[0],
        cloud: p["eo:cloud_cover"],
        sensor: p.instruments?.[0] || p.platform || "未分类",
        lat: (box[1] + box[3]) / 2,
        lon:
          box[0] <= box[2]
            ? (box[0] + box[2]) / 2
            : ((box[0] + box[2] + 720) % 720) / 2 - 180,
        note: feature.collection || "",
      };
    }),
  };
}
function deployed(m) {
  return m.id==="yolo26s-obb" &&
    m.status==="启用" && m.uri==="vision/weights/"+m.id+".pt";
}
function highResImage(x){
  return ["上海航拍 OAM","上海城区 ImageryDataset"].includes(x.dataset);
}
function detectionButton(k,x) {
  if(space!=="work")return "";
  const sr=srEnabled() && (k==="images"?srCapable(x):k==="models" && x.id==="irr-diffsr-x4")
    ? btn("images","4× 超分","superresolve:"+(k==="images"?x.id:"SHG5_-2B_20250122"),"soft") : "";
  if((k==="models" && deployed(x)) ||
     (k==="images" && (x.dataset==="Shanghai2025" || highResImage(x) || (srEnabled() && srCapable(x))) && state.models.some(deployed)))
    return sr+btn("crosshair","检测","detect:"+k+":"+x.id,"soft");
  return sr;
}
function detectionDialog(k,id){
  const option=(x,label,selected)=>'<option value="'+esc(x.id)+'"'+(selected?' selected':'')+'>'+esc(label)+'</option>';
  const models=state.models.filter(deployed);
  const images=state.images.filter(im=>im.dataset==="Shanghai2025" || highResImage(im) || (srEnabled() && srCapable(im)));
  const imageId=k==="images"?id:"SHG5_-2B_20250122";
  const modelId="yolo26s-obb";
  modal("本地目标检测",
    '<label>检测模型<select style="width:100%" id="detectModel">'+models.map(m=>option(m,m.name,m.id===modelId)).join("")+'</select></label>'+
    '<p><label>输入影像<select style="width:100%" id="detectImage">'+images.map(im=>option(im,(im.date||"日期未知")+" · "+im.resolution+" m · "+im.name+" · "+im.id,im.id===imageId)).join("")+'</select></label></p>'+
    '<label>置信度阈值 <input id="detectConf" type="number" min="0.05" max="1" step="0.01" value="0.40"></label>'+
    '<p id="srChoice"><label><input id="useSR" type="checkbox"> 先用 IRR-DiffSR 4× 超分，再分块检测</label></p>'+
    '<p id="detectHint"></p><div id="detectResult" aria-live="polite"></div>',
    '<button type="button" class="primary" id="runDetect">运行检测</button>');
  const model=$("detectModel"),image=$("detectImage"),conf=$("detectConf"),run=$("runDetect"),out=$("detectResult");
  const sr=$("useSR");
  function reset(){
    const im=find("images",image.value);
    const available=srEnabled() && srCapable(im);
    $("srChoice").hidden=!available;
    if(!available)sr.checked=false;
    sr.disabled=!available || im.dataset==="ChinaEO";
    if(available && im.dataset==="ChinaEO")sr.checked=true;
    out.innerHTML="";
    $("detectHint").textContent=models.find(m=>m.id===model.value)?.note || "";
    run.disabled=!image.value || !model.value;
  }
  function updateImages(){
    const previous=image.value;
    image.innerHTML=images.filter(im=>im.dataset==="Shanghai2025"||model.value==="yolo26s-obb")
      .map(im=>option(im,(im.date||"日期未知")+" · "+im.resolution+" m · "+im.name+" · "+im.id,im.id===previous)).join("");
    reset();
  }
  updateImages();
  $("dialog").addEventListener("close",()=>out.replaceChildren(),{once:true});
  model.onchange=updateImages;
  sr.onchange=image.onchange=conf.oninput=reset;
  run.onclick=async()=>{
    if(!conf.reportValidity() || !conf.value)return;
    run.disabled=model.disabled=image.disabled=conf.disabled=true;
    const enhanced=sr.checked;
    sr.disabled=true;
    out.textContent=enhanced?"正在超分并分块检测，请稍候…":"正在本机加载模型并检测…";
    try{
      const r=await api("detect/"+model.value+"/"+image.value+"?confidence="+conf.value+(enhanced?"&sr=1":""),"POST");
      if(!out.isConnected || !$("dialog").open)return;
      out.innerHTML="<h3>本次检出 "+r.count+" 个候选目标</h3><p>"+
        Object.entries(r.classes).map(([key,n])=>esc(objectStyle(key).name)+" × "+n).join("　")+
        "</p><p>"+esc(r.device)+(r.superResolution?" · 超分后检测，需复核":"")+
        '</p><button type="button" class="primary">查看大图与分类标注</button>';
      out.querySelector("button").onclick=()=>openRaster(r.image,r);
      await openRaster(r.image,r);
    }catch(e){out.textContent=e.message;}
    finally{run.disabled=model.disabled=image.disabled=conf.disabled=false;sr.disabled=find("images",image.value)?.dataset==="ChinaEO";}
  };
}
function srCapable(im){
  return im && ["ChinaEO","Shanghai2025"].includes(im.dataset) &&
    ["B04,B03,B02,B08","B4,B3,B2,B5"].includes(im.bands);
}
function srEnabled(){
  return state.models.some(m=>m.id==="irr-diffsr-x4" && m.status==="启用" && m.uri==="vision/weights/irr-diffsr-x4.pth");
}
function srDialog(id){
  const images=state.images.filter(srCapable);
  modal("IRR-DiffSR · 4× 超分辨率",
    '<label>光学影像<select id="srImage" style="width:100%">'+images.map(x=>
      '<option value="'+esc(x.id)+'" '+(x.id===id?"selected":"")+'>'+esc(x.date+" · "+x.name+" · "+x.id)+'</option>').join("")+
    '</select></label><p id="srSize"></p><p>输出为增强 RGB，保留地理范围。生成细节可能失真，不能作为实测分辨率或定量反射率。</p>'+
    '<div id="srOutput" aria-live="polite"></div>',
    '<button type="button" id="srDownload" hidden>下载 GeoTIFF</button>'+
    '<button type="button" class="primary" id="srRun">运行超分</button>');
  const sel=$("srImage"),out=$("srOutput"),run=$("srRun"),save=$("srDownload");
  sel.onchange=()=>{
    const x=find("images",sel.value);
    run.disabled=!x;
    save.hidden=true;
    out.textContent="";
    $("srSize").textContent=x?.pixelWidth ? x.pixelWidth+" × "+x.pixelHeight+" → "+4*x.pixelWidth+" × "+4*x.pixelHeight+" 像素 · 输出像元间距 "+x.resolution/4+" m" : "";
  };
  sel.onchange();
  run.onclick=async()=>{
    sel.disabled=run.disabled=true;
    save.hidden=true;
    out.textContent="正在分块超分并拼接，首次运行可能需要几分钟…";
    try{
      const r=await api("detect/irr-diffsr-x4/"+sel.value,"POST");
      out.innerHTML="<p>"+(r.cached?"复用已有结果":"已保存")+" · "+esc(r.device)+" · "+r.width+" × "+r.height+'</p><img style="width:100%" alt="超分结果缩略预览" src="'+esc(r.preview)+'">';
      save.hidden=false;
    }catch(e){out.textContent=e.message;}
    finally{sel.disabled=run.disabled=false;}
  };
  save.onclick=async()=>{
    const imageId=sel.value;
    try{
      const resp=await fetch(base()+"superresolution/"+imageId,{headers:{"X-Orbit-UI":"1"}});
      if(!resp.ok)throw Error("未找到超分结果，请重新运行");
      const a=document.createElement("a");
      a.href=URL.createObjectURL(await resp.blob());
      a.download=imageId+"_x4.tif";
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }catch(e){error(e);}
  };
}
