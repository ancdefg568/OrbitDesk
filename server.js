const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const position = require("./public/orbit"),
  seed = require("./seed");
const dir = process.env.ORBIT_DATA || path.join(__dirname, "data"),
  pub = path.join(__dirname, "public");
fs.mkdirSync(dir, { recursive: true });
function atomic(file, data) {
  fs.writeFileSync(file + ".tmp", data, { mode: 0o600 });
  fs.renameSync(file + ".tmp", file);
}
const keyfile = path.join(dir, "agent.key");
if (!fs.existsSync(keyfile))
  atomic(keyfile, crypto.randomBytes(24).toString("hex"));
const token = fs.readFileSync(keyfile, "utf8").trim();
const sets = ["images", "models", "satellites", "tasks"];
const db = {};
const catalog = require("./catalog");
const store = catalog.open(dir);
for (const space of ["demo", "work"]) {
  if(store.revision(space)!=null){ db[space]=store.load(space);continue; }
  const file = path.join(dir, space + ".json");
  if (!fs.existsSync(file))
    atomic(
      file,
      JSON.stringify(
        space === "demo"
          ? seed()
          : {
              images: [],
              models: [],
              satellites: [],
              tasks: [],
              logs: [],
              revision: 1,
            },
      ),
    );
  const initial=JSON.parse(fs.readFileSync(file));
  if(space==="demo") for(const row of initial.images) row.origin ||= "演示数据";
  store.commit(space,null,initial);
  db[space]=store.load(space);
}
function assert(ok, msg, status = 422) {
  if (!ok) throw Object.assign(Error(msg), { status });
}
const iso = (x) => new Date(x).toISOString(),
  fields = {
    images: "province city origin platform dataset grid series chipCloud crs sha256 sceneId name sensor bands date acquired resolution pixelWidth pixelHeight cloud lon lat uri preview note",
    models: "name kind version sensor bands runtime output uri status note",
    satellites:
      "name sensor resolution status line1 line2 epoch inc alt lon lat note",
    tasks:
      "name kind satellite image model target start end priority status note",
  };
const numberFields = ["pixelWidth","pixelHeight","chipCloud", "resolution", "cloud", "lon", "lat", "inc", "alt"];
function clean(kind, input, id) {
  assert(input && typeof input === "object", "记录格式不正确");
  let a = { id };
  for (const k of fields[kind].split(" ")) {
    let x = input[k] ?? "";
    if (numberFields.includes(k)) {
      if (x === "") continue;
      assert(
        ["number", "string"].includes(typeof x) &&
          String(x).trim() &&
          Number.isFinite(+x),
        "数值无效 " + k,
      );
      a[k] = Number(x);
    } else {
      assert(
        typeof x === "string" && x.length <= (k === "preview" ? 1500000 : 1800),
        "字段格式或长度错误 " + k,
      );
      a[k] = x.trim();
    }
  }
  assert(a.name && a.name.length <= 80, "请填写名称，最多 80 字");
  if (kind !== "tasks") assert(a.sensor, "请填写传感器或适用模态");
  if (["satellites", "images"].includes(kind))
    assert(a.resolution > 0, "分辨率应大于零");
  if (kind === "images") {
    for(const k of ["province","city"]) a[k]=catalog.normalize(a[k]);
    assert((a.pixelWidth==null && a.pixelHeight==null) ||
      [a.pixelWidth,a.pixelHeight].every(n=>Number.isSafeInteger(n)&&n>0),"像素宽度和高度须同时填写正整数或同时留空");
    a.origin ||= "未分类";
    assert(a.chipCloud==null || (a.chipCloud>=0 && a.chipCloud<=100),"裁片云量范围 0–100");
    assert(!a.sha256 || /^[a-f0-9]{64}$/.test(a.sha256),"文件摘要格式错误");
    if(input.footprint!=null){
      const ring=input.footprint;
      assert(Array.isArray(ring)&&ring.length>=4&&ring.length<=2000&&
        ring.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90)
        && ring[0].every((n,i)=>n===ring.at(-1)[i]),"覆盖范围需为闭合经纬度坐标环");
      a.footprint=ring;
    }
    assert(
      a.uri && (a.cloud == null || (a.cloud >= 0 && a.cloud <= 100)),
      "请填写数据地址和 0–100 的云量",
    );
    assert(
      (!a.date && !a.acquired && a.series==="单期 · 日期未知") || /^\d{4}-\d\d-\d\d$/.test(a.date) &&
        Number.isFinite(Date.parse(a.date)) &&
        iso(a.date).startsWith(a.date),
      "日期无效",
    );
    assert(
      !a.acquired || (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(a.acquired) && a.acquired.startsWith(a.date+"T") && isFinite(Date.parse(a.acquired)) && iso(a.acquired).startsWith(a.date)),
      "采集时刻请填写与日期一致的 UTC 时间，如 2025-03-24T03:04:05Z",
    );
    assert(
      !a.preview ||
        /^\/assets\/[a-z]+\.png$/.test(a.preview) ||
        /^data:image\/(jpeg|png|webp);base64,[\w+/=]+$/.test(a.preview),
      "只支持本地 PNG、JPEG、WebP 预览图",
    );
  }
  if (kind === "models")
    assert(
      a.kind && a.version && a.uri && ["启用", "停用"].includes(a.status),
      "请检查模型信息、版本及状态",
    );
  if (kind === "satellites") {
    assert(["可用", "维护中"].includes(a.status), "卫星状态无效");
    if (a.line1 || a.line2) {
      for (const [j, line] of [a.line1, a.line2].entries()) {
        assert(
          line.startsWith(j + 1 + " ") &&
            line.length === 69 &&
            line
              .slice(0, 68)
              .split("")
              .reduce((s, c) => s + (c === "-" ? 1 : Number(c) || 0), 0) %
              10 ===
              Number(line[68]),
          "TLE 第 " + (j + 1) + " 行长度或校验和错误",
        );
      }
      assert(a.line1.slice(2, 7) === a.line2.slice(2, 7), "TLE 编号不一致");
      for (const k of ["lat", "lon", "inc", "alt", "epoch"]) delete a[k];
    } else
      assert(
        a.alt >= 160 &&
          a.alt <= 50000 &&
          a.inc > 0 &&
          a.inc < 180 &&
          Math.abs(a.lat) <= Math.min(a.inc, 180 - a.inc) &&
          isFinite(Date.parse(a.epoch)),
        "请检查轨道高度、历元和倾角，纬度不能超出倾角范围",
      );
    try {
      position(a, Date.now());
    } catch {
      assert(false, "无法计算卫星位置，请检查轨道参数");
    }
  }
  if (kind === "images" || (kind === "satellites" && !a.line1))
    assert(Math.abs(a.lon) <= 180 && Math.abs(a.lat) <= 90, "经纬度超出范围");
  if (kind === "tasks") {
    assert(
      ["观测调度", "视觉分析"].includes(a.kind) &&
        ["普通", "高", "紧急"].includes(a.priority),
      "任务类型或优先级错误",
    );
    assert(
      ["待审核", "已计划", "进行中", "已完成", "已取消", "已拒绝"].includes(
        a.status,
      ),
      "任务状态错误",
    );
    assert(Date.parse(a.start) < Date.parse(a.end), "结束时间应晚于开始时间");
    a.start = iso(a.start);
    a.end = iso(a.end);
    if (a.kind === "观测调度") {
      assert(a.satellite, "请选择卫星");
      a.image = a.model = "";
    } else {
      assert(a.image && a.model, "请选择影像与模型");
      a.satellite = "";
    }
  }
  return a;
}
function validate(d) {
  const find = (k, id) => d[k].find((x) => x.id === id);
  const busy = {};
  for (const t of d.tasks) {
    const active = ["已计划", "进行中"].includes(t.status);
    if (t.satellite) {
      let s = find("satellites", t.satellite);
      assert(
        s,
        "任务「" + t.name + "」引用的卫星不存在，请先处理关联任务",
        409,
      );
      if (active) {
        assert(
          s.status === "可用",
          "卫星维护中，与任务「" + t.name + "」冲突",
          409,
        );
        const arr = (busy[s.id] ??= []);
        for (const b of arr)
          assert(
            t.start >= b.end || t.end <= b.start,
            "同星时段冲突：" + b.name + " / " + t.name,
            409,
          );
        arr.push(t);
      }
    } else {
      const m = find("models", t.model),
        im = find("images", t.image);
      assert(
        m && im,
        "任务「" + t.name + "」引用的影像或模型不存在，请先处理关联任务",
        409,
      );
      if (active)
        assert(
          m.status === "启用" &&
            (m.sensor === "通用" || m.sensor === im.sensor),
          "任务「" + t.name + "」的模型已停用或模态不匹配",
          409,
        );
    }
  }
}
function launch(port = 8787, withAgent = require.main === module) {
  let agent;
  const server = http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'",
    );
    const send = (obj, code = 200) => {
      res.writeHead(code, { "Content-Type": "application/json;charset=utf-8" });
      res.end(JSON.stringify(obj));
    };
    try {
      const { headers: h, method } = req;
      assert(
        ["localhost", "127.0.0.1"].some(
          (host) => h.host === host + ":" + server.address().port,
        ) &&
          (!h.origin || h.origin === "http://" + h.host),
        "仅限本机同源访问",
        403,
      );
      const url = new URL(req.url, "http://localhost"),
        q = url.searchParams;
      if (!url.pathname.startsWith("/api/")) {
        const file =
          url.pathname === "/" ? "index.html" : url.pathname.slice(1);
        assert(
          /^(assets\/)?[\w.-]+$/.test(file) &&
            !file.includes("..") &&
            fs.existsSync(path.join(pub, file)) &&
            fs.statSync(path.join(pub, file)).isFile(),
          "文件不存在",
          404,
        );
        res.setHeader(
          "Content-Type",
          {
            js: "text/javascript;charset=utf-8",
            css: "text/css",
            html: "text/html;charset=utf-8",
            jpg: "image/jpeg",
            png: "image/png",
          }[file.split(".").pop()] || "text/plain",
        );
        return fs.createReadStream(path.join(pub, file)).pipe(res);
      }
      const local = h["x-orbit-ui"] === "1" && !h.authorization;
      assert(
        local || h.authorization === "Bearer " + token,
        "需要有效的 Agent 访问令牌",
        401,
      );
      const [, api, v, space, k, id, sub, ...rest] = url.pathname.split("/");
      assert(
        v === "v1" && ["demo", "work"].includes(space) && !rest.length,
        "路径错误",
        404,
      );
      if(store.revision(space)!==db[space].revision) db[space]=store.load(space);
      const d = db[space],
        isSet = sets.includes(k);
      res.setHeader("X-Revision", String(d.revision));
      // The desktop launcher can replace a temporary preview without inheriting its network settings.
      if (k === "release-preview" && local && method === "POST" && process.env.ORBIT_PREVIEW==="1" && !h.origin && !agent?.busy()) {
        send({released:true});
        server.close();
        server.closeIdleConnections?.();
        return;
      }
      if(space==="work" && k==="superresolution" && id && !sub && local && method==="GET"){
        const img=d.images.find(im=>im.id===id);
        assert(img,"影像不存在",404);
        const file=require("./vision").resultPath(img);
        assert(fs.existsSync(file),"请先运行超分辨率",404);
        res.setHeader("Content-Type","image/tiff");
        res.setHeader("Content-Disposition",'attachment; filename="'+id+'_x4.tif"');
        return fs.createReadStream(file).on("error",()=>res.destroy()).pipe(res);
      }
      if(space==="work" && local && method==="GET" && k==="images" && ["raster","raster-info"].includes(sub)){
        const img=d.images.find(i=>i.id===id);
        assert(img,"影像不存在",404);
        const vision=require("./vision");
        if(sub==="raster-info")return send({sourceHash:img.sha256,sr:!!img.sha256 && fs.existsSync(vision.resultPath(img))});
        const bytes=await vision.raster(img,q.get("sr")==="1");
        res.writeHead(200,{"Content-Type":"image/jpeg"});
        return res.end(bytes);
      }
      if (space==="work" && k==="detect" && method==="POST" && id && sub) {
        const confidence = q.has("confidence") ? Number(q.get("confidence")) : 0.4;
        const img=d.images.find(im=>im.id===sub);
        const result=await require("./vision").run(d.models.find(m=>m.id===id),img,confidence,local,
          q.get("sr")==="1" ? (d.models.find(m=>m.id===require("./vision").srId)||{}) : null);
        if(!local){
          delete result.preview;
          // Send all boxes only to the initiating UI stream, before trimming the LLM response.
          agent?.visual(space,h["x-orbit-request"],{...result,sourceHash:img?.sha256});
          if(result.detections)result.detections=result.detections.slice(0,30);
        }
        return send(result);
      }
      if (k === "agent") {
        if (!local || sub || !agent) return send({error:"仅限 OrbitDesk 本机界面"},403);
        return await agent.request(space,id,req,res,send);
      }
      if (k === "onboard") {
        if (method === "GET" && id === "capabilities")
          return send({
            enabled: false,
            version: 1,
            operations: ["simulations", "telemetry", "reports"],
          });
        return send({ error: "星上仿真尚未启用", enabled: false }, 501);
      }
      if (method === "GET") {
        if (k === "key" && local) return send({ token });
        if (k === "state" && local) return send(q.has("compact") ?
          {...d,images:d.images.map(({preview,footprint,sha256,note,uri,...r})=>r)} : store.load(space,true));
        if(k==="database" && local)return send({engine:"SQLite",schema:1,detectionHistory:false,visualLinks:true});
        if (k === "logs") return send(d.logs);
        assert(isSet, "未找到资源", 404);
        if (!id) {
          if (k === "images") {
            for (const field of ["from","to"]) {
              const value = q.get(field);
              if (value !== null)
                assert(/^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
                  iso(value).startsWith(value), "日期必须为有效的 YYYY-MM-DD");
            }
            assert(!q.has("from") || !q.has("to") || q.get("from") <= q.get("to"), "日期范围颠倒");
            assert(!q.has("maxCloud") || !q.has("cloudBelow"), "云量上限只能指定一种");
            for (const field of ["maxCloud","cloudBelow","maxResolution","maxChipCloud"]) {
              if (!q.has(field)) continue;
              const n = Number(q.get(field));
              assert(q.get(field).trim() && Number.isFinite(n) &&
                (field === "maxResolution" ? n > 0 : n >= 0 && n <= 100), "无效筛选条件 " + field);
            }
            return send(store.search(space,q,local));
          }
          let rows = d[k].filter(
            (x) =>
              ["sensor", "status", "kind", "satellite", "model", "image"].every(
                (f) => !q.has(f) || x[f] === q.get(f),
              ) &&
              [x.name,x.id,x.note].join(" ").toLowerCase().includes((q.get("q")||"").toLowerCase()),
          );
          return send(rows);
        }
        let x = d[k].find((a) => a.id === id);
        assert(x, "资源不存在", 404);
        if (k === "satellites" && ["position", "track"].includes(sub)) {
          let time = q.has("at") ? Date.parse(q.get("at")) : Date.now();
          assert(isFinite(time), "at 应为 ISO 时间");
          let pos = position(x, time);
          if (sub === "position") return send({ ...pos, at: iso(time) });
          return send(
            Array.from({ length: 121 }, (_, i) => {
              let t = time + pos.period * 60000 * (i / 120 - 0.5);
              let { lat, lon, alt } = position(x, t);
              return { at: iso(t), lat, lon, alt };
            }),
          );
        }
        assert(!sub, "未知接口", 404);
        return send(k==="images"?store.withPreview(space,x):x);
      }
      assert(
        !sub &&
          ((isSet && ["POST", "PUT", "DELETE"].includes(method)) ||
            (k === "import" && method === "POST")),
        "不支持的操作",
        405,
      );
      assert(
        local || (k === "tasks" && method === "POST" && !id),
        "Agent 仅可提交待审核任务",
        403,
      );
      assert(
        h["content-type"]?.startsWith("application/json"),
        "需要 JSON 请求",
        415,
      );
      let chunks = [],
        size = 0;
      for await (const c of req) {
        size += c.length;
        assert(size <= 24 * 1024 * 1024, "单次请求超过 24 MB", 413);
        chunks.push(c);
      }
      let body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      assert(
        d === db[space] && (!local || h["if-match"] === String(d.revision)),
        "资源已更新，请刷新后再试",
        409,
      );
      const next = structuredClone(d);
      let result, action;
      function insert(kind, row, keepId = false) {
        const code =
          keepId && row.id
            ? row.id
            : kind[0].toUpperCase() + "-" + crypto.randomUUID().slice(0, 8);
        assert(
          typeof code === "string" &&
            /^[a-zA-Z0-9_-]{1,60}$/.test(code) &&
            !next[kind].some((x) => x.id === code),
          "ID 无效或重复：" + code,
        );
        const r = clean(kind, row, code);
        if (kind === "tasks")
          r.source = local
            ? keepId && row.source === "Agent"
              ? "Agent"
              : "人工"
            : "Agent";
        next[kind].push(r);
        return r;
      }
      if (k === "import") {
        let n = 0;
        for (const kind of sets)
          if (body[kind]) {
            assert(Array.isArray(body[kind]), "导入字段须为数组");
            for (const row of body[kind]) {
              insert(kind, row, true);
              n++;
            }
          }
        assert(n, "导入文件为空");
        action = "批量导入 " + n + " 条记录";
        result = { count: n };
      } else if (method === "POST") {
        assert(!id, "新增路径不能带 ID");
        if (!local) body.status = "待审核";
        result = insert(k, body);
        action = "新增 " + result.name;
      } else {
        let i = next[k].findIndex((x) => x.id === id);
        assert(i >= 0, "未找到记录", 404);
        const old = next[k][i];
        if (method === "DELETE") {
          next[k].splice(i, 1);
          action = "删除 " + old.name;
          result = { id };
        } else {
          result = clean(k, k==="images" ? {...store.withPreview(space,old),...body} : body, id);
          if (k === "tasks") result.source = old.source;
          next[k][i] = result;
          action =
            "更新 " +
            result.name +
            (result.status ? " · " + result.status : "");
        }
      }
      validate(next);
      next.revision++;
      next.logs.unshift({
        at: iso(Date.now()),
        actor: local ? "人工" : "Agent",
        action,
        kind: k,
        id: result.id,
      });
      next.logs.length = Math.min(300, next.logs.length);
      store.commit(space,d,next);
      db[space] = {...next,images:next.images.map(({preview,...r})=>r)};
      res.setHeader("X-Revision", String(next.revision));
      send(result, method === "POST" ? 201 : 200);
    } catch (e) {
      send(
        {
          error: e.status
            ? e.message
            : e instanceof SyntaxError
              ? "JSON 格式错误"
              : "请求处理失败，请检查输入或本地文件",
        },
        e.status || 400,
      );
    }
  });
  server.listen(port, "127.0.0.1", () => {
    const u = "http://127.0.0.1:" + server.address().port;
    if(withAgent) agent=require("./agent/bridge")(server.address().port,token);
    server.once("close",()=>agent?.close());
    console.log("OrbitDesk  " + u);
    if (process.env.OPEN_BROWSER === "1" && process.platform === "win32")
      require("node:child_process").spawn("explorer.exe", [u], {
        windowsHide: true,
      });
  });
  return server;
}
module.exports = launch;
launch.migrateImages = function(transform) {
  const prev=store.load("work",true),next=structuredClone(prev);
  next.images=transform(next.images).map(row=>clean("images",row,row.id));
  assert(new Set(next.images.map(r=>r.id)).size===next.images.length,"导入影像编号重复");
  validate(next);
  next.revision++;
  next.logs.unshift({at:iso(Date.now()),actor:"系统",kind:"import",action:"同步上海影像与空间索引，新增 "+(next.images.length-prev.images.length)+" 幅"});
  store.commit("work",prev,next);
  db.work=store.load("work");
  return next.images.length;
};
launch.closeDatabase=()=>store.close();
if (require.main === module) launch(Number(process.env.PORT || 8787));
