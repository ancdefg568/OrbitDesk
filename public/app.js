const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        x
      ],
  );
const icon = (n, w = 18) =>
  `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[n] || icons.box}</svg>`;
const btn = (i, text, a, cls = "", title = text) =>
  `<button type="button" data-a="${a}" class="${cls}" title="${esc(title)}">${i ? icon(i, 17) : ""}${esc(text)}</button>`;
const mini = (i, a, t) => btn(i, "", a, "mini", t);
const nav = {
  home: ["layout-dashboard", "地面总览"],
  images: ["images", "遥感数据"],
  models: ["boxes", "视觉模型"],
  satellites: ["satellite", "卫星资源"],
  tasks: ["clipboard-list", "任务中心"],
  logs: ["history", "操作记录"],
  agent: ["bot","Agent 助手"],
  api: ["cable", "Agent 接口"],
  space: ["orbit", "星上仿真"],
};
const singular = {
  images: "影像",
  models: "模型",
  satellites: "卫星",
  tasks: "任务",
};
const modelEntry = location.hash === "#work-models";
const imageEntry = location.hash === "#work-images";
const agentEntry=location.hash==="#agent";
let space = modelEntry || agentEntry ? "work" : imageEntry ? "work" : localStorage.getItem("orbitSpace") || "demo",
  state,
  page = modelEntry ? "models" : agentEntry ? "agent" : imageEntry ? "images" : "home",
  focusId = "",
  solo = false,
  offset = 0,
  paused = null,
  search = "",
  filter = "",
  fromDate="", toDate="", filter2 = "",
  listingPage = 0,
  timer;
const simTime = () => (paused ?? Date.now()) + offset * 60000;
const fmt = (date, part = "all") => {
  let d = new Date(date);
  if (!isFinite(d)) return "—";
  let s = new Date(+d + 28800000).toISOString().replace("T", " ");
  return part === "time"
    ? s.slice(11, 19)
    : part === "short"
      ? s.slice(5, 16)
      : s.slice(0, 19);
};
const selected = () =>
  state.satellites.find((s) => s.id === focusId) || state.satellites[0];
const find = (k, id) => state[k].find((x) => x.id === id);
const val = (k, id) => esc(find(k, id)?.name || "—");
const badge = (s) =>
  `<span class="badge ${["进行中", "已计划"].includes(s) ? "blue" : ["待审核", "紧急", "高"].includes(s) ? "amber" : ["可用", "已完成", "启用"].includes(s) ? "green" : "gray"}">${esc(s)}</span>`;
function toast(t) {
  $("toast").textContent = t;
  $("toast").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("toast").hidden = true), 3500);
}
const base = () => "/api/v1/" + space + "/";
async function api(path, method = "GET", data) {
  let r = await fetch(base() + path, {
    method,
    headers: {
      "X-Orbit-UI": "1",
      "If-Match": String(state?.revision),
      "Content-Type": "application/json",
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const res = await r.json();
  if (!r.ok) throw Error(res.error);
  return res;
}
async function load() {
  const first = !state;
  state = await api("state?compact=1");
  if (first && selected()) {
    const p = safePos(selected(), simTime());
    if (p && project(p.lon, p.lat)[2] < 0.5) centerSat();
  }
  render();
  if (first && imageEntry) {
    const id = new URLSearchParams(location.search).get("image");
    if (id && find("images", id)) await openRaster(id);
  }
}
function go(k) {
  if(k==="agent"||location.hash==="#agent")history.replaceState(null,"",location.pathname+(k==="agent"&&space==="work"?"#agent":""));
  page = k;
  clearImageFilters();
  search = filter = filter2 = fromDate = toDate = "";
  listingPage = 0;
  document.body.classList.remove("open", "wide");
  window.scrollTo(0, 0);
  render();
}
function shell() {
  $("header").innerHTML =
    `<div class="brand"><span>${icon("orbit", 30)}</span>OrbitDesk</div>${btn("menu", "", "menu", "mobile", "导航")}<div class="tabs">${btn("earth", "地面系统", "go:home", page !== "space" ? "active" : "")}${btn("satellite", "星上仿真", "go:space", page === "space" ? "active" : "")}</div><div class="grow"></div><span id="clock"></span><div class="switch">${icon("database", 15)}<select id="space" aria-label="资源库"><option value="demo">演示库</option><option value="work">工作库</option></select></div>${mini("refresh-cw", "refresh", "刷新资源")}`;
  $("space").value = space;
  $("space").onchange = async (e) => {
    if(location.hash === "#work-images")history.replaceState(null,"",location.pathname);
    space = e.target.value;
    localStorage.setItem("orbitSpace", space);
    state = await api("state?compact=1");
    focusId = "";
    pin = null;
    offset = 0;
    paused = null;
    solo = false;
    camera.follow = false;
    centerSat();
    go(page==="agent"?"agent":"home");
  };
  const n = (k) =>
    btn(nav[k][0], nav[k][1], "go:" + k, k === page ? "chosen" : "");
  $("side").innerHTML =
    (page === "space"
      ? "<small>星上系统</small>" + n("space")
      : "<small>工作台</small>" +
        n("home") +
        n("agent") +
        n("tasks") +
        "<small>资源管理</small>" +
        n("images") +
        n("models") +
        n("satellites") +
        "<small>系统</small>" +
        n("logs") +
        n("api")) +
    `<div class="grow"></div><div class="bottom">${btn("download", "导出资源", "export")}${btn("upload", "导入资源", "import")}<div class="connection" id="connection"><i></i> 本地服务在线</div></div>`;
}
function title(s, extra = "") {
  return `<div class="title"><h1>${s}</h1><div class="grow"></div>${extra}</div>`;
}
function render() {
  shell();
  if(page==="agent"){agentView();return;}
  let html = "";
  if (page === "home") {
    let live = state.tasks.filter((x) => x.status === "进行中").length,
      avail = state.satellites.filter((x) => x.status === "可用").length;
    html =
      title("地面总览", btn("plus", "新建任务", "add:tasks", "primary")) +
      `<div class="metrics">${[
        ["satellites", "卫星资源", avail + " 可用", "satellite"],
        [
          "images",
          "遥感影像",
          new Set(state.images.map((x) => x.sensor)).size + " 种模态",
          "layers",
        ],
        [
          "models",
          "视觉模型",
          state.models.filter((x) => x.status === "启用").length + " 已启用",
          "boxes",
        ],
        ["tasks", "任务总数", live + " 进行中", "list-checks"],
      ]
        .map(
          ([k, t, s, i], j) =>
            `<button class="stat card color${j}" data-a="go:${k}"><em>${icon(i, 23)}</em><div>${t}<div class="numbers"><strong>${state[k].length}</strong><span>${s}</span></div></div>${icon("chevron-right", 16)}</button>`,
        )
        .join("")}</div>
 <div class="monitor"><section class="card globe"><div class="maptop"><b>${icon("orbit")} 轨道态势</b><span class="sim">${space === "demo" ? "模拟轨道" : "轨道推算"}</span><div class="grow"></div>${mini("layers", "layers", "图层与轨迹")}${mini("maximize", "wide", "切换大屏")}</div>
 <div class="scene"><canvas id="world" aria-label="拖动旋转地球，滚轮缩放，点击星标查看信息"></canvas><div class="tools">${mini("plus", "in", "放大")}${mini("minus", "out", "缩小")}${mini("locate-fixed", "locate", "定位选中卫星")}${mini("rotate-ccw", "reset", "重置视角")}</div>
 <div class="legend"><span>已过轨迹</span><span>预测轨迹</span></div></div>
 <div class="timeline"><button data-a="play" id="play" title="暂停 / 播放"></button><span id="time"></span><input type="range" min="-90" max="90" step="0.5" value="${offset}" id="slider" aria-label="推演时间，前后90分钟"><button data-a="now" id="now">当前</button></div></section>
 <div class="card detail" id="detail"></div></div>
 <section class="card recent"><div class="bar"><b>${icon("list-checks")} 任务动态</b><div class="grow"></div>${btn("arrow-right", "全部任务", "go:tasks", "link")}</div>${taskTable(sorted().slice(0, 5), true)}</section>`;
  } else if (page in singular) {
    html =
      title(
        nav[page][1],
        btn("upload", "导入", "import", "soft") +
          btn("plus", "新增" + singular[page], "add:" + page, "primary"),
      ) +
      (page==="images" ? imageControls() : `<div class="filters"><label>${icon("search")}<input id="search" placeholder="搜索名称、编号或备注" value="${esc(search)}"></label>${selectFilter("filter", page === "tasks" ? "状态" : page === "models" ? "类型" : "模态", field1())}${selectFilter("filter2", page === "tasks" ? "任务类型" : "状态", page === "tasks" ? "kind" : "status")}</div><div id="list"></div>`);
  } else if (page === "logs")
    html =
      title("操作记录") +
      table(
        ["时间（北京时间）", "来源", "模块", "操作", "资源编号"],
        state.logs.map((x) => [
          fmt(x.at),
          esc(x.actor),
          nav[x.kind]?.[1] || "导入",
          esc(x.action),
          esc(x.id),
        ]),
      );
  else if (page === "api") html = apiView();
  else
    html =
      title("星上仿真") +
      `<section class="card placeholder">${icon("satellite", 60)}<h2>仿真环境尚未启用</h2><p>预留任务接收、遥测状态与质量报告接口。当前不执行星上任务。</p><code>GET ${base()}onboard/capabilities</code>${btn("terminal", "检查接口状态", "cap", "soft")}<pre id="cap"></pre></section>`;
  $("main").innerHTML = html;
  if (page === "home") {
    detail();
    bindGlobe();
    $("slider").oninput = (e) => {
      offset = +e.target.value;
      tick();
    };
  }
  if(page==="images")bindCatalog();
  else if (page in singular) {
    $("search").oninput = (e) => {
      search = e.target.value;
      listingPage = 0;
      list();
    };
    for (let id of ["filter", "filter2"]) {
      $(id).value = id === "filter" ? filter : filter2;
      $(id).onchange = (e) => {
        if (id === "filter") filter = e.target.value;
        else filter2 = e.target.value;
        listingPage = 0;
        list();
      };
    }
    list();
  }
  tick();
}
function detail() {
  let s = selected(),
    box = $("detail");
  if (!s) {
    box.innerHTML =
      '<div class="empty">尚未登记卫星<br>' +
      btn("plus", "添加卫星", "add:satellites", "soft") +
      "</div>";
    return;
  }
  const tasks = sorted().filter(
    (x) =>
      x.satellite === s.id &&
      !["已完成", "已取消", "已拒绝"].includes(x.status),
  );
  box.innerHTML = `<div class="bar"><b>${icon("satellite")} 卫星详情</b><div class="grow"></div>${mini("pencil", "edit:satellites:" + s.id, "编辑卫星")}</div>
 <div class="satpick"><span class="swatch" style="background:${palette[state.satellites.indexOf(s) % 6]}"></span><select aria-label="选择卫星" id="satselect">${state.satellites.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join("")}</select>${badge(s.status)}</div>
 <div class="sub">${esc(s.id)}　/　${esc(s.sensor)}　·　${s.resolution} m</div>
 <div id="telemetry"></div><div class="subtle">${s.line1 ? "SGP4 推算" : "圆轨道估算"} · 非实测遥测</div>
 <div class="split"><b>关联任务 <span>${tasks.length}</span></b>${mini("plus", "plantask:" + s.id, "为此星新建任务")}</div>
 ${
   tasks.length
     ? tasks
         .slice(0, 2)
         .map(
           (x) =>
             `<button class="job" data-a="view:tasks:${x.id}"><span>${esc(x.name)}<small>${fmt(x.start, "short")} – ${fmt(x.end, "time").slice(0, 5)}</small></span>${badge(x.status)}</button>`,
         )
         .join("")
     : '<div class="muted">暂无待执行任务</div>'
 }
 <div class="grow"></div>${btn("crosshair", camera.follow ? "停止跟随" : "跟随卫星", "follow", "soft full")}`;
  $("satselect").value = s.id;
  $("satselect").onchange = (e) => pick(e.target.value, true);
}
function tick() {
  if ($("clock")) $("clock").textContent = fmt(new Date()) + "  UTC+8";
  if (!$("world")) return;
  const t = simTime(),
    s = selected(),
    pos = s && safePos(s, t);
  $("time").textContent =
    fmt(t, "time") +
    (offset ? "  " + (offset > 0 ? "+" : "") + offset + "m" : "");
  $("now").className = !offset && !paused ? "live" : "";
  $("play").innerHTML = icon(paused ? "play" : "pause", 16);
  if (s)
    $("telemetry").innerHTML = pos
      ? `<div class="tele">${[
          [
            "经度",
            Math.abs(pos.lon).toFixed(2) + "°" + (pos.lon < 0 ? "W" : "E"),
          ],
          [
            "纬度",
            Math.abs(pos.lat).toFixed(2) + "°" + (pos.lat < 0 ? "S" : "N"),
          ],
          ["轨道高度", pos.alt.toFixed(1) + " km"],
          ["轨道速度", pos.speed.toFixed(2) + " km/s"],
        ]
          .map(([a, b]) => "<div>" + a + "<strong>" + b + "</strong></div>")
          .join("")}</div>`
      : "轨道参数不可用";
  draw();
}
function pick(id, locate) {
  focusId = id;
  if (locate) centerSat();
  detail();
  tick();
}
function centerSat() {
  const p = selected() && safePos(selected(), simTime());
  if (p) {
    camera.lon = p.lon;
    camera.lat = p.lat;
  }
}
function sorted() {
  return state.tasks
    .slice()
    .sort(
      (a, b) =>
        ["进行中", "待审核", "已计划", "已完成", "已取消", "已拒绝"].indexOf(
          a.status,
        ) -
          ["进行中", "待审核", "已计划", "已完成", "已取消", "已拒绝"].indexOf(
            b.status,
          ) || a.start.localeCompare(b.start),
    );
}
function selectFilter(id, name, key) {
  return (
    '<select id="' +
    id +
    '"><option value="">全部' +
    name +
    "</option>" +
    [...new Set(state[page].map((r) => r[key]))]
      .map((v) => "<option>" + esc(v) + "</option>")
      .join("") +
    "</select>"
  );
}
function field1() {
  return page === "tasks" ? "status" : page === "models" ? "kind" : "sensor";
}
function table(head, rows) {
  return (
    '<div class="tablewrap"><table><thead><tr>' +
    head.map((x) => "<th>" + x + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (row) =>
          "<tr>" + row.map((x) => "<td>" + x + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table>" +
    (!rows.length ? '<div class="empty">暂无记录</div>' : "") +
    "</div>"
  );
}
const actions = (k, x) =>
  mini("eye", "view:" + k + ":" + x.id, "详情") +
  mini("pencil", "edit:" + k + ":" + x.id, "编辑") +
  mini("trash-2", "del:" + k + ":" + x.id, "删除");
function rowName(k, x) {
  return (
    '<button class="rowname" data-a="view:' +
    k +
    ":" +
    x.id +
    '">' +
    esc(x.name) +
    "</button>"
  );
}
function taskTable(rows, short = false) {
  return table(
    [
      "任务名称",
      "类型",
      "执行资源",
      "计划时间 (UTC+8)",
      "来源",
      "状态",
      "操作",
    ],
    rows.map((x) => [
      rowName("tasks", x),
      x.kind,
      x.satellite ? val("satellites", x.satellite) : val("models", x.model),
      fmt(x.start, "short") +
        " – " +
        (fmt(x.end, "short").slice(0, 5) === fmt(x.start, "short").slice(0, 5)
          ? fmt(x.end, "short").slice(6)
          : fmt(x.end, "short")),
      esc(x.source),
      badge(x.status),
      short
        ? mini("chevron-right", "view:tasks:" + x.id, "打开任务")
        : actions("tasks", x),
    ]),
  );
}
function list() {
  if(page==="images")return imageList();
  const k = page,
    arr = (k === "tasks" ? sorted() : state[k]).filter(
      (x) =>
        [x.name,x.id,x.note].join(" ").toLowerCase().includes(search.toLowerCase()) &&
        (!filter || x[field1()]===filter) &&
        (!filter2 || x[k==="tasks"?"kind":"status"]===filter2)
    );
  listingPage = Math.min(
    listingPage,
    Math.max(0, Math.ceil(arr.length / 12) - 1),
  );
  const rows = arr.slice(listingPage * 12, listingPage * 12 + 12);
  let h = "";
  if (k === "tasks") h = taskTable(rows);
  if (k === "models")
    h = table(
      ["模型名称", "任务类型", "版本", "输入模态", "状态", "操作"],
      rows.map((x) => [
        rowName(k, x),
        esc(x.kind),
        esc(x.version),
        esc(x.sensor),
        badge(x.status),
        detectionButton(k,x) + actions(k, x),
      ]),
    );
  if (k === "satellites")
    h = table(
      [
        "卫星",
        "载荷",
        "轨道来源",
        "位置快照 (经度 / 纬度)",
        "状态",
        "任务数",
        "操作",
      ],
      rows.map((x) => {
        let p = safePos(x, Date.now());
        return [
          rowName(k, x),
          esc(x.sensor),
          p?.mode || "不可用",
          p ? p.lon.toFixed(2) + "° / " + p.lat.toFixed(2) + "°" : "—",
          badge(x.status),
          state.tasks.filter((t) => t.satellite === x.id).length,
          mini("locate-fixed", "loc:" + x.id, "轨道定位") + actions(k, x),
        ];
      }),
    );
  $("list").innerHTML =
    (rows.length ? h : '<div class="empty card">没有匹配的记录</div>') +
    '<div class="pager">共 ' +
    arr.length +
    " 条　" +
    (listingPage + 1) +
    " / " +
    Math.max(1, Math.ceil(arr.length / 12)) +
    mini("chevron-left", "prev", "上一页") +
    mini("chevron-right", "next", "下一页") +
    "</div>";
}
