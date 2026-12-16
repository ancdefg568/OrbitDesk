// Keep active requests and drafts independent across OrbitDesk libraries.
const assistantStates = {};
function agentState(lib = space) {
  return (assistantStates[lib] ??= {
    lib,
    sid: null,
    rows: [],
    sessions: [],
    draft: "",
    info: { starting: true },
    generation: 0,
  });
}
const newSid = () => crypto.randomUUID().replaceAll("-", "");
const botNames = {
  exec: "执行命令",
  exec_session: "管理命令会话",
  list_exec_sessions: "列出命令会话",
  web_search: "网络搜索",
  web_fetch: "读取网页",
  subagent: "子智能体",
  read_file: "读取文件",
  write_file: "写入文件",
  edit_file: "编辑文件",
  apply_patch: "应用补丁",
  list_dir: "查看目录",
  find_files: "搜索文件",
  grep: "检索内容",
  rg: "检索文件与内容",
  read_session: "读取会话",
  search_sessions: "搜索会话",
  orbit_catalog: "检索资源",
  orbit_superresolve: "4× 超分辨率",
  orbit_detect: "运行目标检测",
  orbit_position: "推算卫星位置",
  orbit_propose: "提交审核",
  orbit_remember: "保存记忆",
};
const botCall = async (ctx, op, data) => {
  const res = await fetch("/api/v1/" + ctx.lib + "/agent/" + op, {
    method: data ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Orbit-UI": "1" },
    body: data ? JSON.stringify(data) : undefined,
  });
  const value = await res.json();
  if (!res.ok) throw Error(value.error);
  return value;
};
function inView(ctx) {
  return page === "agent" && space === ctx.lib && !!$("chatlog");
}
function chatText(text) {
  return esc(text)
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`\n]+)`/g, "<code>$1</code>");
}
function messageActions(ctx, r, i) {
  if (ctx.running || ctx.loading) return "";
  const query = r.role === "user" ? i : i - 1;
  let actions = "";
  if (r.role === "user") actions = btn("pencil", "编辑", "bot:edit:" + i);
  if (r.role === "assistant" && ctx.rows[query]?.role === "user")
    actions += btn(
      "refresh-cw",
      r.error ? "重新发送" : "重新生成",
      "bot:resend:" + query,
      "",
      "只读重试，不会重复创建任务或写入记忆",
    );
  if (r.text) actions += btn("copy", "复制", "bot:copy:" + i);
  return actions ? '<div class="message-actions">' + actions + "</div>" : "";
}
function imageExample(ctx, compare) {
  if (compare) return "比较武汉 2025 年 4 月 14 日至 20 日的多光谱影像整景云量，哪景云更少？";
  return ctx.info?.configured ? "查询上海的多光谱影像，按卫星平台统计数量。" : "/影像 上海";
}
function visualLinks(row,index){
  return (row.visuals||[]).map((v,j)=>{
    const detection=Array.isArray(v.detections);
    const title=detection?(v.superResolution?"查看超分检测详情":"查看检测详情"):"查看超分大图";
    const detail=detection?v.count+" 个候选目标":"4× 超分";
    return `<button type="button" class="visualLink" data-a="bot:visual:${index}-${j}">${icon("maximize",16)}<strong>${title}</strong><span>${esc(v.image)} · ${esc(detail)}</span></button>`;
  }).join("");
}
function drawMessages(ctx) {
  if (!inView(ctx)) return;
  const log = $("chatlog"),
    stay = log.scrollHeight - log.scrollTop - log.clientHeight < 100;
  if (!ctx.rows.length) {
    log.innerHTML = `<div class="intro"><div class="orbitlogo">${icon("orbit", 40)}</div><h2>今天要分析哪个区域？</h2><p>当前${ctx.lib === "work" ? "工作库" : "演示库"}有 ${state.images.length} 幅影像、${state.models.length} 个模型和 ${state.satellites.length} 颗卫星。</p><div class="ideas">${[
      ["images", "查找上海影像", "检索当前库影像"],
      [
        "scan-eye",
        "比较两期云量",
        ctx.lib === "work"
          ? "武汉 · 2025 年 4 月"
          : "使用工作库数据",
      ],
      ["list-checks", "梳理待审核任务", "查看优先级与时间冲突"],
    ]
      .map(
        ([i, label, hint], n) =>
          `<button data-a="bot:idea:${n}">${icon(i, 21)}<strong>${label}</strong><small>${hint}</small></button>`,
      )
      .join("")}</div></div>`;
  } else {
    log.innerHTML = ctx.rows
      .map(
        (r, i) =>
          `<div class="msg ${r.role}"><span class="avatar">${icon(r.role === "user" ? "user" : "bot", 19)}</span><div><b>${r.role === "user" ? "你" : "遥感助手"}</b><div class="words">${chatText(r.text || "")}</div>${r.error ? '<div class="problem">' + esc(r.error) + "</div>" : ""}${visualLinks(r,i)}${activityView(ctx, r, i)}${messageActions(ctx, r, i)}</div></div>`,
      )
      .join("");
  }
  log.querySelectorAll("details.runTrace").forEach((d) => {
    const row = ctx.rows[Number(d.dataset.step)];
    d.ontoggle = () => {
      if (!d.isConnected || (row.expanded ?? Boolean(ctx.running && row === ctx.rows.at(-1))) === d.open) return;
      row.expanded = d.open;
      if (d.open) {
        const bounds = log.getBoundingClientRect(),
          box = d.getBoundingClientRect();
        if (box.bottom > bounds.bottom)
          log.scrollTop += Math.min(
            box.bottom - bounds.bottom + 12,
            Math.max(0, box.top - bounds.top - 8),
          );
      }
    };
  });
  if (stay || !ctx.running) log.scrollTop = log.scrollHeight;
}
function updateAgent(ctx) {
  if (!inView(ctx)) return;
  const info = ctx.info;
  $("botStatus").innerHTML = info.ready
    ? '<span class="badge green">引擎就绪</span> ' +
      esc(info.model) +
      (info.configured ? "" : " · 未配置密钥")
    : info.starting
      ? "正在启动 nanobot…"
      : esc(info.error || "连接失败") +
        btn("refresh-cw", "重试", "bot:retry", "soft");
  $("conversations").innerHTML = ctx.sessions.length
    ? ctx.sessions
        .map(
          (s) =>
            `<div class="conversation ${ctx.sid === s.id ? "active" : ""}">${btn("history", s.name, "bot:open:" + s.id)}${mini("trash-2", "bot:drop:" + s.id, "删除会话")}</div>`,
        )
        .join("")
    : "<p>发送消息后会保存在这里</p>";
  $("sendChat").innerHTML =
    icon(ctx.running ? "circle-pause" : "send", 17) +
    (ctx.running ? "停止" : "发送");
  $("sendChat").disabled = !info.ready || ctx.loading;
  $("chatInput").disabled = !!ctx.loading;
}
async function agentView() {
  const ctx = agentState();
  clearTimeout(ctx.retry);
  $("main").innerHTML =
    `<div class="agentHead">${title("Agent 助手", btn("workflow", "工具", "bot:tools", "soft") + btn("book-open", "长期记忆", "bot:memory", "soft") + btn("plus", "新会话", "bot:new", "primary"))}</div><div class="workspace"><section class="card assistant"><div class="bar"><b>${icon("bot")} nanobot</b><div class="grow"></div><div id="botStatus"></div></div><div id="chatlog" aria-live="polite"></div>
 <div class="compose"><textarea id="chatInput" placeholder="输入遥感任务，或用 /影像 上海 直接查询工作台" rows="2" maxlength="24000" aria-label="对话内容"></textarea>
 <div class="line"><span>${icon("database", 14)} ${ctx.lib === "work" ? "工作库" : "演示库"}</span><div class="grow"></div><small>Enter 发送 · Shift + Enter 换行</small><button id="sendChat" data-a="bot:send" class="primary"></button></div></div>
 <div class="chatnote">重发与重新生成仅允许查询。新任务需人工审核。</div></section>
 <div class="chatRail"><section class="card"><div class="bar"><b>${icon("history")} 历史会话</b></div><div id="conversations"></div></section>
 <section class="card quick"><div class="bar"><b>${icon("terminal")} 本地快捷查询</b></div>${["影像", "模型", "卫星", "任务"].map((v, i) => btn(["images", "boxes", "satellite", "clipboard-list"][i], "/" + v, "bot:quick:" + i)).join("")}<p>可在指令后加空格和关键词，直接查询当前库。</p></section></div></div>`;
  const input = $("chatInput");
  input.value = ctx.draft;
  input.oninput = () => (ctx.draft = input.value);
  input.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!ctx.running && !ctx.loading && ctx.info.ready)
        sendChat(ctx).catch(error);
    }
  };
  drawMessages(ctx);
  updateAgent(ctx);
  await syncAgent(ctx);
}
async function syncAgent(ctx) {
  if (!inView(ctx)) return;
  try {
    ctx.info = await botCall(ctx, "status");
    if (ctx.info.ready) {
      ctx.sessions = await botCall(ctx, "sessions");
      const last = localStorage.getItem("orbit.chat." + ctx.lib);
      if (
        !ctx.sid &&
        last &&
        ctx.sessions.some((x) => x.id === last) &&
        !ctx.running
      )
        await openChat(ctx, last);
    } else if (ctx.info.starting)
      ctx.retry = setTimeout(() => syncAgent(ctx), 900);
  } catch (e) {
    ctx.info = { error: e.message };
  }
  updateAgent(ctx);
}
async function openChat(ctx, id) {
  if (ctx.running) throw Error("请等待当前回复或先停止生成");
  const g = ++ctx.generation;
  ctx.loading = true;
  updateAgent(ctx);
  try {
    const rows = id ? await botCall(ctx, "history", { sid: id }) : [];
    if (g !== ctx.generation) return;
    ctx.sid = id || newSid();
    ctx.rows = rows;
    ctx.draft = "";
    localStorage.setItem("orbit.chat." + ctx.lib, ctx.sid);
    if (inView(ctx)) {
      $("chatInput").value = "";
      drawMessages(ctx);
    }
  } finally {
    if (g === ctx.generation) {
      ctx.loading = false;
      drawMessages(ctx);
      updateAgent(ctx);
    }
  }
}
async function sendChat(ctx, retry = false) {
  if (ctx.running) {
    ctx.running.abort();
    return;
  }
  const text = ctx.draft.trim();
  if (!text || ctx.loading) return;
  if (!ctx.info.ready) throw Error("请等待智能体启动完成");
  ctx.sid ??= newSid();
  localStorage.setItem("orbit.chat." + ctx.lib, ctx.sid);
  const reply = { role: "assistant", text: "", tools: [] };
  ctx.rows.push({ role: "user", text }, reply);
  ctx.draft = "";
  $("chatInput").value = "";
  ctx.running = new AbortController();
  drawMessages(ctx);
  updateAgent(ctx);
  $("chatlog").scrollTop = $("chatlog").scrollHeight;
  try {
    const response = await fetch("/api/v1/" + ctx.lib + "/agent/chat", {
      method: "POST",
      signal: ctx.running.signal,
      headers: { "Content-Type": "application/json", "X-Orbit-UI": "1" },
      body: JSON.stringify({ sid: ctx.sid, text, retry }),
    });
    if (!response.ok) throw Error((await response.json()).error);
    const reader = response.body
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let buffer = "";
    for (;;) {
      let { value, done } = await reader.read();
      if (done) break;
      const pieces = (buffer + value).split("\n");
      buffer = pieces.pop();
      for (const piece of pieces) {
        if (!piece) continue;
        const m = JSON.parse(piece);
        if (m.trace) reply.trace = m.trace;
        if (m.error) throw Error(m.error);
        if (m.event === "visual") (reply.visuals ??= []).push(m.result);
        if (m.event === "delta") reply.text += m.text;
        if (m.event === "approval") {
          const approved = await askExecution(ctx, m);
          await botCall(ctx, "approve", { ticket: m.ticket, approved });
        }
        if (m.event === "tool") reply.tools.push(m.name);
      }
      drawMessages(ctx);
    }
    if (!reply.text) reply.error = "未收到文本回复。";
  } catch (e) {
    reply.error = e.name === "AbortError" ? "已停止生成" : e.message;
  } finally {
    ctx.running = null;
    if (reply.error && reply.trace && !reply.trace.steps.some(s => s.name === "end")) {
      for (const s of reply.trace.steps) if (s.state === "running") s.state = "stopped";
      reply.trace.steps.push({name:"end",state:"failed",detail:reply.error});
    }
    drawMessages(ctx);
    updateAgent(ctx);
    if (reply.tools.includes("orbit_propose") && space === ctx.lib)
      state = await api("state?compact=1");
    await syncAgent(ctx);
  }
}
async function agentAction(action, id) {
  const ctx = agentState();
  switch (action) {
    case "visual": {
      const [i,j]=id.split("-");
      const v=ctx.rows[i]?.visuals?.[j];
      if(!v || space!=="work")return toast("本次详情已失效");
      if(!find("images",v.image))state=await api("state?compact=1");
      if(!find("images",v.image))return toast("原始影像已移除");
      const detection=Array.isArray(v.detections);
      return openRaster(v.image,detection?v:null,{sr:!detection,sourceHash:v.sourceHash});
    }
    case "copy":
      await navigator.clipboard.writeText(ctx.rows[id].text);
      return toast("已复制");
    case "edit":
    case "resend": {
      const row = ctx.rows[id];
      if (ctx.running || ctx.loading || row?.role !== "user") return;
      if (
        ctx.draft.trim() &&
        ctx.draft !== row.text &&
        !confirm("替换输入框中的草稿？")
      )
        return;
      ctx.draft = row.text;
      $("chatInput").value = row.text;
      $("chatInput").focus();
      if (action === "resend") return sendChat(ctx, true);
      return;
    }
    case "tools": {
      const info = await botCall(ctx, "status");
      if (!inView(ctx)) return;
      const all = info.tools || [];
      const group = (title, items) =>
        "<h3>" +
        esc(title) +
        " · " +
        items.length +
        '</h3><div class="toolGrid">' +
        items
          .map(
            (t) =>
              "<div>" +
              esc(botNames[t] || "扩展工具") +
              "<code>" +
              esc(t) +
              "</code></div>",
          )
          .join("") +
        "</div>";
      return modal(
        "可用工具 · " + (ctx.lib === "work" ? "工作库" : "演示库"),
        group(
          "遥感",
          all.filter((t) => t.startsWith("orbit_")),
        ) +
          group(
            "nanobot",
            all.filter((t) => !t.startsWith("orbit_") && !t.startsWith("mcp_")),
          ) +
          group(
            "MCP",
            all.filter((t) => t.startsWith("mcp_")),
          ) +
          "<p>" +
          esc(
            info.mcpConfigured?.length
              ? "已连接 " +
                  info.mcpConnected.length +
                  " / " +
                  info.mcpConfigured.length +
                  " 个服务器，模型对话时连接。"
              : "当前库未配置 MCP 服务器。",
          ) +
          "</p><p>命令和 MCP 调用需逐次确认。重试仅开放查询工具。</p>",
      );
    }
    case "retry":
      await botCall(ctx, "restart", {});
      return syncAgent(ctx);
    case "new":
      return openChat(ctx, null);
    case "open":
      return openChat(ctx, id);
    case "drop":
      return modal(
        "删除会话",
        "删除后无法恢复。长期记忆单独保留。",
        btn("", "取消", "close", "soft") +
          btn("trash-2", "确认删除", "bot:delete:" + id, "danger"),
      );
    case "delete":
      await botCall(ctx, "delete", { sid: id });
      $("dialog").close();
      if (id === ctx.sid) await openChat(ctx, null);
      return syncAgent(ctx);
    case "memory": {
      const text = await botCall(ctx, "memory");
      if (!inView(ctx)) return;
      return modal(
        "长期记忆 · " + (space === "work" ? "工作库" : "演示库"),
        '<p>每次对话时可供模型参考。请勿填写密钥、密码或敏感信息。</p><textarea id="memEdit" rows="12" maxlength="24000" placeholder="例如，时间统一按北京时间展示。">' +
          esc(text) +
          "</textarea>",
        btn("", "取消", "close", "soft") +
          btn("save", "保存", "bot:save", "primary"),
      );
    }
    case "save":
      await botCall(ctx, "saveMemory", { text: $("memEdit").value });
      $("dialog").close();
      toast("已保存长期记忆");
      break;
    case "send":
      return sendChat(ctx);
    case "quick":
    case "idea":
      if (ctx.running || ctx.loading) return;
      if (action === "idea" && id === "1" && ctx.lib === "demo") {
        if (
          !confirm(
            "武汉两期影像位于工作库。切换至工作库，新建会话并填写对比问题？",
          )
        )
          return;
        const next = agentState("work");
        if (next.running || next.draft || next.loading)
          throw Error("请先切换到工作库，处理当前对话或草稿。");
        $("space").value = "work";
        await $("space").onchange({ target: $("space") });
        if (!inView(next)) return;
        await openChat(next, null);
        await syncAgent(next);
        if (!inView(next)) return;
        next.draft = imageExample(next, true);
        $("chatInput").value = next.draft;
        $("chatInput").focus();
        return;
      }
      ctx.draft =
        action === "quick"
          ? ["/影像 ", "/模型 ", "/卫星 ", "/任务 "][id]
          : [
              imageExample(ctx, false),
              imageExample(ctx, true),
              "查询待审核任务，按优先级整理并检查是否有同一卫星的时段冲突。",
            ][id];
      $("chatInput").value = ctx.draft;
      $("chatInput").focus();
      if (action === "idea" && ctx.draft.startsWith("/")) return sendChat(ctx);
  }
}

async function askExecution(ctx, m) {
  if (!inView(ctx) || !ctx.running || ctx.running.signal.aborted) return false;
  const d = document.createElement("dialog");
  d.className = "toolConfirm";
  d.innerHTML =
    '<div class="bar"><b>确认工具调用 · ' +
    esc(m.name) +
    '</b></div><div class="content"><p>' +
    (ctx.lib === "work" ? "工作库" : "演示库") +
    ' · 请检查完整参数。命令可能修改本机文件，执行结果会返回给当前模型。</p><pre></pre></div><form method="dialog" class="foot"><button value="deny" autofocus>拒绝</button><button class="primary" value="allow">允许本次</button></form>';
  d.querySelector("pre").textContent = JSON.stringify(m.args, null, 2);
  document.body.append(d);
  const signal = ctx.running.signal;
  const deny = () => d.close("deny");
  const expiry = setTimeout(deny, 70000);
  signal.addEventListener("abort", deny);
  try {
    d.showModal();
    await new Promise((resolve) =>
      d.addEventListener("close", resolve, { once: true }),
    );
    return d.returnValue === "allow" && inView(ctx);
  } finally {
    clearTimeout(expiry);
    signal.removeEventListener("abort", deny);
    d.remove();
  }
}

const activityIcons = {
  orbit_catalog: "database",
  orbit_superresolve: "images",
  orbit_detect: "crosshair",
  orbit_position: "satellite",
  orbit_propose: "list-checks",
  orbit_remember: "book-open",
  web_search: "globe",
  web_fetch: "link",
  subagent: "network",
  exec: "terminal",
  exec_session: "square-terminal",
  list_exec_sessions: "terminal",
  list_dir: "folder-open",
  find_files: "search",
  grep: "search",
  rg: "search",
  read_session: "history",
  search_sessions: "history",
  read_file: "book-open",
  write_file: "save",
  edit_file: "pencil",
  apply_patch: "pencil",
  approval: "shield-check",
  model: "cpu",
  local: "zap",
  cloud: "chart-no-axes-combined",
  end: "circle-check",
};
const stageLabels = {
  model: "模型处理",
  local: "本地查询",
  cloud: "对比云量",
  approval: "人工确认",
  end: "回答完成",
};
function durationText(ms) {
  return ms == null
    ? ""
    : ms < 1
      ? "< 1 ms"
      : ms < 1000
        ? ms + " ms"
        : (ms / 1000).toFixed(2) + " 秒";
}
function stepDisplay(s) {
  const label = stageLabels[s.name] || botNames[s.name] || s.name;
  let title = label, detail = s.detail || "", glyph = activityIcons[s.name] || "cable";
  if (s.name === "orbit_catalog" && detail) {
    const [resource, ...params] = detail.split(" · ");
    const type = {影像:"images",卫星:"satellite",模型:"cpu",任务:"list-checks"}[resource];
    if (typeof type === "string") {
      glyph = type;
      const more = params.some(x => /^从第 \d+ 条开始$/.test(x));
      title = (more ? "继续读取" : "检索") + resource;
      detail = params.join(" · ") || "全部" + resource;
    }
  }
  if (s.name === "model") title = "接收请求";
  if (s.name === "end") {
    if (s.state === "unknown") title = "历史回答";
    else if (s.state === "failed") title = "回答中断";
  }
  const empty = s.empty || /返回 0 条$/.test(s.result || "");
  const failed = ["failed","stopped"].includes(s.state);
  const tone = failed ? "warn" : empty || s.name === "approval" ? "amber" :
    s.name === "end" ? "done" : s.kind === "tool" ? "tool" : "stage";
  return {title,detail,glyph,tone,empty};
}

function renderSteps(steps) {
  let round, index = 0;
  return steps.map(s => {
    const {title,detail,glyph,tone,empty} = stepDisplay(s);
    const isTool = s.kind === "tool";
    let heading = "";
    if (s.round && s.round !== round) {
      round = s.round;
      const peers = steps.filter(t => t.round === round);
      const labels = [...new Set(peers.map(t => stepDisplay(t).title))];
      heading = '<li class="roundHeading"><b>第 ' + esc(round) + ' 轮</b><span>' +
        esc(labels.join("、")) + '</span><small>' + peers.length + ' 次调用</small></li>';
    }
    const status = s.state === "stopped" ? "已中止" : s.state === "failed" ? "失败" :
      s.state === "running" ? "进行中" : empty ? "无结果" : "";
    const samples = (s.samples || []).map(x => '<div>' + esc(x) + '</div>').join("");
    const result = s.result && s.result !== "已返回结果" ? s.result : "";
    const code = isTool && botNames[s.name] ? '<code>' + esc(s.name) + '</code>' : "";
    const meta = s.kind === "stage" && s.name !== "approval";
    return heading + '<li class="' + tone + '"><span class="stepIcon">' +
      icon(tone === "warn" ? "triangle-alert" : glyph, 16) + '</span><div class="stepBody">' +
      '<div class="stepName">' +
      (isTool ? '<span class="stepIndex">' + String(++index).padStart(2,"0") + '</span>' : "") +
      '<strong>' + esc(title) + '</strong>' +
      (status ? '<em>' + status + '</em>' : "") + code + '</div>' +
      (detail ? '<div class="stepInfo">' + esc(detail) + '</div>' : "") +
      (result ? '<div class="' + (meta ? "stepInfo" : "stepResult") + '">' +
        (meta ? "" : icon("chevron-right",13)) + esc(result) + '</div>' : "") +
      (samples ? '<div class="stepSamples">' + samples + '</div>' : "") +
      '</div><time>' + esc(durationText(s.ms)) + '</time></li>';
  }).join("");
}

function activityView(ctx, r, i) {
  if (r.role !== "assistant") return "";
  const live = ctx.running && i === ctx.rows.length - 1;
  if (live && !r.trace?.steps?.length)
    return (
      '<div class="liveActivity">' +
      icon("activity", 15) +
      esc(botNames[r.tools?.at(-1)] || r.tools?.at(-1) || "处理请求") +
      "…</div>"
    );
  const trace = r.trace;
  let steps = trace?.steps;
  if (!steps?.length) {
    const local = ctx.rows[i - 1]?.text?.startsWith("/");
    steps = (r.tools || []).map((name) => ({
      name,
      kind: "tool",
      state: "unknown",
    }));
    if (!steps.length && local && r.text?.startsWith("本地"))
      steps.push({
        name: "local",
        detail: r.text.split("\n")[0],
        state: "unknown",
      });
    steps.push({
      name: "end",
      detail: r.error || "仅保留了回答，缺少完整执行记录",
      state: r.error ? "failed" : "unknown",
    });
  }
  const calls = steps.filter((s) => s.kind === "tool");
  const failed = steps.some(
    (s) => s.state === "failed" || s.state === "stopped",
  );
  const marks = [
    ...new Set(calls.map((s) => stepDisplay(s).glyph)),
  ].slice(0, 4);
  const pending = calls.filter(s => s.state === "running");
  const caption = [
    live ? (pending.length ? "执行中" : "生成回复中") : "",
    trace?.retry ? "只读重试" : "",
    calls.some(s => s.round) ? new Set(calls.map(s => s.round).filter(Boolean)).size + " 轮" : "",
    calls.some(s => stepDisplay(s).empty) ? "含空结果" : "",
    calls.length
      ? calls.length + " 次调用"
      : trace
        ? "无工具调用"
        : "记录不完整",
    live ? "" : durationText(trace?.ms),
  ]
    .filter(Boolean)
    .join(" · ");
  const rows = renderSteps(steps);
  const groups = new Map();
  calls.forEach((s, j) => {
    const key = s.round ?? ("call" + j);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(stepDisplay(s).title);
  });
  const path = [...groups.values()].map(names => [...new Set(names)].join("、"));
  const flow = path.length ? '<div class="traceFlow">' +
    path.map(x => '<span>' + esc(x) + '</span>').join(icon("chevron-right",12)) +
    '</div>' : "";
  return (
    '<details class="runTrace ' +
    (failed ? "withIssue" : "") +
    '" data-step="' +
    i +
    '" ' +
    ((r.expanded ?? live) ? "open" : "") +
    '><summary><span class="traceArrow">' +
    icon("chevron-right", 15) +
    '</span><strong>执行过程</strong><span class="traceMarks">' +
    marks.map((n) => icon(n, 14)).join("") +
    '</span><span class="traceStats">' +
    esc(caption) +
    "</span></summary>" + flow + "<ol>" +
    rows +
    "</ol></details>"
  );
}
