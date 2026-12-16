// Nanobot is a child process, never an additional public HTTP server.
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const root = path.dirname(__dirname);

module.exports = function createAgent(port, token) {
  const children = new Map();
  function launch(space) {
    const previous = children.get(space);
    if (previous?.child) return previous;
    const executable = process.env.ORBIT_PYTHON || path.join(root,"envs","agent","python.exe");
    const child = spawn(
      executable,
      ["-B", "-u", path.join(__dirname, "worker.py"), space],
      {
        cwd: root,
        windowsHide: true,
        env: {
          ...process.env,
          PYTHONPATH: "", PYTHONHOME: "",
          PYTHONIOENCODING: "utf-8",
          PYTHONUTF8: "1",
          PYTHONNOUSERSITE: "1",
        },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    const unit = {
      child,
      pending: new Map(),
      info: { ready: false, starting: true },
      active: null,
    };
    children.set(space, unit);
    const write = (m) => {
      if (child.stdin.writable) child.stdin.write(JSON.stringify(m) + "\n");
    };
    unit.write = write;
    function down() {
      if (!unit.child) return;
      unit.child = null;
      unit.info = {
        ready: false,
        starting: false,
        error: "智能体进程已退出，请检查 Python 环境和模型配置后重启。",
      };
      for (const fn of [...unit.pending.values()])
        fn({ error: unit.info.error });
    }
    child.on("error", down);
    child.on("exit", down);
    child.stdin.on("error", down);
    child.stderr.on("data", (chunk) => {
      // Do not log provider payloads, prompts or credentials.
      const match = chunk
        .toString()
        .match(/(?:^|\n)(?:operation \w+ )?(\w+(?:Error|Exception))\b/);
      if (match) console.warn("Nanobot", space, match[1]);
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      let evt;
      try {
        evt = JSON.parse(line);
      } catch {
        return;
      }
      if (evt.ready) {
        unit.info = evt;
        return;
      }
      if (evt.call) {
        invoke(space, evt.tool, evt.args, evt.parent).then(
          (value) => write({ call: evt.call, value }),
          (err) => write({ call: evt.call, error: err.message }),
        );
        return;
      }
      unit.pending.get(evt.req)?.(evt);
    });
    return unit;
  }
  // Never accept a model-supplied URL, filesystem path, token or library name.
  async function invoke(space, tool, args, parent) {
    let route, body;
    const query = new URLSearchParams();
    if (
      tool === "orbit_catalog" &&
      ["images", "models", "satellites", "tasks"].includes(args.resource)
    ) {
      route = args.resource;
      if (route === "images") {
        query.set("limit","15");
        query.set("offset",String(args.offset ?? 0));
        for(const k of ["province","city","origin","dataset","platform","series","grid","lon","lat","maxChipCloud","group"])
          if(args[k]!==undefined)query.set(k,String(args[k]));
      }
      for (const k of [
        "q",
        "kind",
        "sensor",
        "status",
        "from",
        "to",
        "maxCloud",
        "cloudBelow",
        "maxResolution",
      ])
        if (args[k] !== undefined) query.set(k, String(args[k]));
    } else if (
      tool === "orbit_position" &&
      /^[a-zA-Z0-9_-]{1,60}$/.test(args.id)
    ) {
      route = "satellites/" + args.id + "/position";
      if (args.at) query.set("at", args.at);
    } else if(tool==="orbit_superresolve" && typeof args.image==="string" && /^[a-zA-Z0-9_-]{1,60}$/.test(args.image)){
      route="detect/irr-diffsr-x4/"+args.image;
      body="{}";
    } else if(tool==="orbit_detect" && [args.model,args.image].every(
      id=>typeof id==="string" && /^[a-zA-Z0-9_-]{1,60}$/.test(id))){
      route="detect/"+args.model+"/"+args.image;
      if(args.superResolution===true)query.set("sr","1");
      if(args.confidence!==undefined) query.set("confidence",String(args.confidence));
      body="{}";
    } else if (tool === "orbit_propose") {
      route = "tasks";
      body = JSON.stringify({ ...args, priority: "普通" });
    } else throw Error("未授权的工具请求");
    const r = await fetch(
      "http://127.0.0.1:" +
        port +
        "/api/v1/" +
        space +
        "/" +
        route +
        "?" +
        query,
      {
        headers: {
          Authorization: "Bearer " + token,
          ...(parent && route.startsWith("detect/") ? {"X-Orbit-Request":parent} : {}),
          "Content-Type": "application/json",
        },
        method: body ? "POST" : "GET",
        body,
        redirect: "error",
        signal: AbortSignal.timeout(["orbit_detect","orbit_superresolve"].includes(tool) ? 790000 : 15000),
      },
    );
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "资源查询失败");
    if(route==="images" && Array.isArray(data.items)){
      const items=data.items.map(({uri,preview,note,footprint,sha256,...row})=>row);
      return {...data,items};
    }
    if (!Array.isArray(data)) return data;
    const start = Math.max(0, Math.floor(Number(args.offset) || 0));
    return {
      total: data.length,
      offset: start,
      items: data
        .slice(start, start + 15)
        .map(({ uri, preview, note, line1, line2, ...row }) => row),
    };
  }
  async function request(space, op, req, res, send) {
    if (
      ![
        "status",
        "sessions",
        "history",
        "memory",
        "saveMemory",
        "delete",
        "chat",
        "restart",
        "approve",
      ].includes(op)
    )
      return send({ error: "无效操作" }, 404);
    const get = ["status", "sessions", "memory"].includes(op);
    if (req.method !== (get ? "GET" : "POST"))
      return send({ error: "方法不匹配" }, 405);
    let data = {};
    if (!get) {
      if (!req.headers["content-type"]?.startsWith("application/json"))
        return send({ error: "需要 JSON" }, 415);
      let len = 0,
        chunks = [];
      for await (const part of req) {
        len += part.length;
        if (len > 128000) return send({ error: "内容过长" }, 413);
        chunks.push(part);
      }
      data = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    }
    const unit = children.get(space);
    if (op === "approve") {
      if (!unit.active || !unit.approvals?.delete(data.ticket))
        return send({ error: "确认请求已过期" }, 409);
      unit.write({ call: data.ticket, approved: data.approved === true });
      return send(true);
    }
    if (op === "status") return send({ ...unit.info, busy: !!unit.active });
    if (op === "restart" && !unit.child) {
      launch(space);
      return send({ starting: true });
    }
    if (!unit.info.ready)
      return send({ error: unit.info.error || "智能体正在启动" }, 503);
    if (
      ["chat", "delete", "history"].includes(op) &&
      !/^[a-f0-9]{32}$/.test(data.sid)
    )
      return send({ error: "无效会话" }, 400);
    if (
      ["chat", "saveMemory"].includes(op) &&
      (typeof data.text !== "string" ||
        data.text.length > 24000 ||
        (op === "chat" && !data.text.trim()))
    )
      return send({ error: "请检查输入，限 24000 字" }, 400);
    if (unit.active && ["chat", "delete", "saveMemory"].includes(op))
      return send({ error: "当前库有任务正在生成" }, 409);
    if (op === "restart") return send({ error: "正在运行" }, 409);
    const stream = op === "chat",
      id = randomUUID();
    if (stream) {
      unit.active = id;
      unit.approvals = new Set();
      res.writeHead(200, {
        "Content-Type": "application/x-ndjson; charset=utf-8",
      });
      res.flushHeaders();
      res.on("close", () => {
        if (unit.active === id) unit.write({ op: "stop" });
      });
    }
    const finish = (evt) => {
      if (evt.event) {
        if (evt.event === "approval" && unit.active === id)
          unit.approvals.add(evt.ticket);
        if (stream && !res.destroyed) res.write(JSON.stringify(evt) + "\n");
        return;
      }
      unit.pending.delete(id);
      clearTimeout(timer);
      if (unit.active === id) unit.active = null;
      if (res.destroyed) return;
      if (stream) res.end(JSON.stringify(evt) + "\n");
      else
        send(
          evt.error ? { error: evt.error } : evt.value,
          evt.error ? 400 : 200,
        );
    };
    const timer = setTimeout(
      () => {
        if (stream) unit.write({ op: "stop" });
        finish({ error: "请求超时，请重试" });
      },
      stream ? 900000 : 25000,
    );
    unit.pending.set(id, finish);
    unit.write({
      req: id,
      op,
      sid: data.sid,
      text: data.text,
      retry: data.retry === true,
    });
  }
  for (const space of ["demo", "work"]) launch(space);
  return {
    request,
    visual(space, requestId, result) {
      const unit = children.get(space);
      if (!requestId || unit?.active !== requestId) return;
      unit.pending.get(requestId)?.({event:"visual",result});
    },
    busy: () => [...children.values()].some((u) => u.pending.size),
    close() {
      for (const unit of children.values())
        if (unit.child) {
          const child = unit.child;
          child.stdin.end();
          setTimeout(() => {
            if (child.exitCode === null) child.kill();
          }, 3000).unref();
        }
    },
  };
};
