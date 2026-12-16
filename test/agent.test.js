const test = require("node:test"),
  assert = require("node:assert/strict"),
  http = require("node:http"),
  path = require("node:path"),
  fs = require("node:fs"),
  os = require("node:os");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "desk-nano-"));
process.env.ORBIT_DATA = path.join(temp, "db");
process.env.ORBIT_AGENT_DATA = path.join(temp, "agent");
process.env.ORBIT_MODEL_KEY = "local-test";
delete process.env.OPEN_BROWSER;
const launch = require("../server");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test(
  "Nanobot session, memory, tool calling and review",
  { timeout: 90000 },
  async (t) => {
    const seen = [];
    const mock = http.createServer(async (req, res) => {
      let str = "";
      for await (const c of req) str += c;
      const body = JSON.parse(str);
      seen.push(body);
      const last = body.messages.at(-1);
      const tool = last.role === "tool";
      const proposal = JSON.stringify(last).includes("提案测试");
      let reply = tool
        ? { role: "assistant", content: "验证完成" }
        : {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_" + seen.length,
                index: 0,
                type: "function",
                function: proposal
                  ? {
                      name: "orbit_propose",
                      arguments: JSON.stringify({
                        name: "提案测试",
                        kind: "观测调度",
                        start: "2027-01-01T11:00:00+08:00",
                        end: "2027-01-01T12:00:00+08:00",
                        target: "武汉",
                        satellite: "RS-01",
                      }),
                    }
                  : {
                      name: "orbit_catalog",
                      arguments: '{"resource":"images","q":"武汉"}',
                    },
              },
            ],
          };
      if (!tool && JSON.stringify(last).includes("命令验证"))
        reply.tool_calls[0].function = {
          name: "exec",
          arguments: JSON.stringify({ command: "echo orbit-confirmed" }),
        };
      if(!tool && JSON.stringify(last).includes("来源分组"))
        reply.tool_calls[0].function={name:"orbit_catalog",arguments:JSON.stringify({resource:"images",origin:"演示数据",group:"origin"})};
      if(!tool && JSON.stringify(last).includes("视觉入口测试"))
        reply.tool_calls[0].function={name:"orbit_detect",arguments:JSON.stringify({image:"scene",model:"yolo26s-obb"})};
      if(!tool && JSON.stringify(last).includes("超分入口测试"))
        reply.tool_calls[0].function={name:"orbit_superresolve",arguments:JSON.stringify({image:"scene"})};
      const obj = {
        id: "chatcmpl-test",
        created: 1797200000,
        model: "test-model",
        object: "chat.completion" + (body.stream ? ".chunk" : ""),
        choices: [
          {
            index: 0,
            [body.stream ? "delta" : "message"]: reply,
            finish_reason: tool ? "stop" : "tool_calls",
          },
        ],
      };
      res.writeHead(200, {
        "Content-Type": body.stream ? "text/event-stream" : "application/json",
      });
      res.end(
        body.stream
          ? "data: " + JSON.stringify(obj) + "\n\ndata: [DONE]\n\n"
          : JSON.stringify(obj),
      );
    });
    mock.listen(0, "127.0.0.1");
    await new Promise((r) => mock.once("listening", r));
    fs.mkdirSync(process.env.ORBIT_AGENT_DATA);
    fs.writeFileSync(
      path.join(process.env.ORBIT_AGENT_DATA, "provider.json"),
      JSON.stringify({
        provider: "custom",
        apiBase: "http://127.0.0.1:" + mock.address().port + "/v1",
        model: "test-model",
      }),
    );
    const server = launch(0, true);
    await new Promise((r) => server.once("listening", r));
    t.after(() => {
      server.close();
      server.closeAllConnections();
      mock.close();
      mock.closeAllConnections();
    });
    const sid = "0123456789abcdef0123456789abcdef";
    async function rpc(op, data, lib = "demo") {
      const res = await fetch(
        "http://127.0.0.1:" +
          server.address().port +
          "/api/v1/" +
          lib +
          "/agent/" +
          op,
        {
          method: data ? "POST" : "GET",
          headers: { "X-Orbit-UI": "1", "Content-Type": "application/json" },
          body: data ? JSON.stringify(data) : undefined,
        },
      );
      const s = await res.text();
      assert.equal(res.status, 200, s);
      return op === "chat" ? s : JSON.parse(s);
    }
    for (const lib of ["demo", "work"]) {
      for (let i = 0; i < 80; i++) {
        let st = await rpc("status", null, lib);
        if (st.ready) break;
        assert.ok(st.starting, JSON.stringify(st));
        await wait(500);
      }
    }
    await rpc("saveMemory", { text: "Prefer UTC" });
    assert.equal(await rpc("memory"), "Prefer UTC");
    assert.equal((await rpc("memory", null, "work")).trim(), "");
    const chat = await rpc("chat", { sid, text: "/影像 武汉" });
    assert.match(chat, /IMG-001/);
    const firstTrace = JSON.parse(chat.trim().split("\n").at(-1)).trace;
    assert.deepEqual(
      firstTrace.steps.map((s) => s.name),
      ["local", "orbit_catalog", "end"],
    );
    const updates = chat.trim().split("\n").map(line => JSON.parse(line)).filter(m => m.event === "progress");
    assert.deepEqual(updates.map(m => m.trace.steps.at(-1).state), ["running","ok"]);
    assert.match(firstTrace.steps[1].samples[0], /IMG-001.*云量 4%/);
    assert.ok(!JSON.stringify(firstTrace).includes("file:///"));
    assert.deepEqual((await rpc("history", { sid }))[1].trace, firstTrace);
    assert.equal((await rpc("history", { sid })).length, 2);
    assert.equal((await rpc("sessions")).length, 1);
    assert.equal((await rpc("sessions", null, "work")).length, 0);
    const stream = await rpc("chat", { sid, text: "检索影像" });
    console.log("model calls", seen.length, stream.slice(-300));
    assert.match(stream, /验证完成/);
    const names = seen[0].tools.map((x) => x.function.name);
    for (const name of [
      "exec",
      "web_search",
      "web_fetch",
      "subagent",
      "read_file",
      "orbit_catalog",
      "orbit_superresolve",
      "orbit_detect",
      "orbit_remember",
      "orbit_position",
      "orbit_propose",
    ])
      assert.ok(names.includes(name), name);
    assert.ok(names.includes("grep") || names.includes("rg"));
    assert.match(JSON.stringify(seen[0].messages), /Prefer UTC/);
    assert.match(JSON.stringify(seen.at(-1).messages.at(-1)), /IMG-001/);
    assert.match(await rpc("chat", { sid, text: "提案测试" }), /验证完成/);
    assert.match(JSON.stringify(seen.at(-1).messages.at(-1)), /待审核/);
    assert.match(
      await rpc("chat", { sid, text: "提案测试", retry: true }),
      /验证完成/,
    );
    assert.match(JSON.stringify(seen.at(-1).messages.at(-1)), /只读重试/);
    assert.match(
      await rpc("chat", { sid, text: "/对比 武汉 2025-04-14 2025-04-20" }),
      /本地查询支持/,
    );
    assert.ok(!names.includes("orbit_compare_clouds"));
    assert.doesNotMatch(JSON.stringify(seen[0].messages), /orbit_compare_clouds/);
    await rpc("chat", {sid, text:"检索影像", retry:true});
    const result = JSON.parse(seen.at(-1).messages.at(-1).content);
    assert.equal(result.items[0].cloud, 4);
    assert.ok(!("bestId" in result));
    assert.ok(!("uri" in result.items[0]));
    await rpc("chat",{sid,text:"来源分组"});
    const summary=JSON.parse(seen.at(-1).messages.at(-1).content);
    assert.equal(summary.groups[0].label,"演示数据");
    assert.equal(summary.groups[0].n,summary.total);
    assert.ok(!("uri" in summary.items[0]));
    for (const approved of [false, true]) {
      const url =
        "http://127.0.0.1:" + server.address().port + "/api/v1/demo/agent/chat";
      const res = await fetch(url, {
        method: "POST",
        headers: { "X-Orbit-UI": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ sid, text: "命令验证" }),
      });
      let buffer = "",
        prompted = false;
      for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
        const lines = (buffer + part).split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          const e = JSON.parse(line);
          if (e.event === "approval") {
            prompted = true;
            assert.equal(e.args.command, "echo orbit-confirmed");
            await rpc("approve", { ticket: e.ticket, approved });
          }
        }
      }
      assert.ok(prompted);
      const track = (await rpc("history", { sid })).at(-1).trace;
      assert.equal(
        track.steps.find((s) => s.name === "approval").result,
        approved ? "已允许" : "已拒绝",
      );
      assert.ok(!JSON.stringify(track).includes("orbit-confirmed"));
      assert.match(
        seen.at(-1).messages.at(-1).content,
        approved ? /orbit-confirmed/ : /拒绝/,
      );
    }
    const vision=require("../vision");
    const original=vision.run;
    try {
      vision.run=async()=>({image:"scene",count:35,preview:"hidden",detections:Array.from({length:35},(_,i)=>({label:"ship",num:i+1}))});
      const events=(await rpc("chat",{sid,text:"视觉入口测试"},"work")).trim().split("\n").map(line=>JSON.parse(line));
      const visual=events.find(e=>e.event==="visual")?.result;
      assert.equal(visual?.detections.length,35);
      assert.equal(visual.preview,undefined);
      assert.equal(JSON.parse(seen.at(-1).messages.at(-1).content).detections.length,30);
      vision.run=async()=>({image:"scene",model:"irr-diffsr-x4",width:4096});
      const sr=await rpc("chat",{sid,text:"超分入口测试"},"work");
      assert.match(sr,/"event":"visual"/);
      assert.match(sr,/"width":4096/);
    } finally {vision.run=original}
    assert.ok(await rpc("delete", { sid }));
    assert.equal((await rpc("sessions")).length, 0);
  },
);
