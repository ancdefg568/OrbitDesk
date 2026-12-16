const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
process.env.ORBIT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-tests-"));
delete process.env.OPEN_BROWSER;
const launch = require("../server");
const key = fs.readFileSync(
  path.join(process.env.ORBIT_DATA, "agent.key"),
  "utf8",
);
test("桌面与 Agent 共用资源库", async (t) => {
  const server = launch(0);
  await new Promise((r) => server.on("listening", r));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    launch.closeDatabase();
    fs.rmSync(process.env.ORBIT_DATA, { recursive: true, force: true });
  });
  let v = 1;
  async function call(
    endpoint,
    method = "GET",
    data,
    status = 200,
    actor = "ui",
  ) {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/v1/" + endpoint,
      {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(actor === "ui"
            ? { "X-Orbit-UI": "1", "If-Match": String(v) }
            : { Authorization: "Bearer " + (actor === "agent" ? key : "bad") }),
        },
        body: data ? JSON.stringify(data) : undefined,
      },
    );
    const body = await res.json();
    assert.equal(res.status, status, JSON.stringify(body).slice(0, 150));
    if (res.ok && endpoint.startsWith("demo/"))
      v = +res.headers.get("X-Revision");
    return body;
  }
  await t.test("身份、分库与筛选", async () => {
    await call("demo/images", "GET", null, 401, "none");
    assert.equal((await call("work/images")).length, 0);
    assert.equal(
      (await call("demo/images?maxCloud=10", "GET", null, 200, "agent")).length,
      3,
    );
    const name = "长江中游武汉城区";
    assert.equal((await call("demo/images?q="+name+"&cloudBelow=4")).length, 0);
    assert.equal((await call("demo/images?q="+name+"&maxCloud=4")).length, 1);
    assert.equal((await call("demo/images?q="+name+"&maxResolution=0.001")).length, 0);
    for (const query of ["from=2025-02-29","from=2025-01-02&to=2025-01-01",
      "maxCloud=101","maxCloud=1&cloudBelow=1","maxResolution=0"])
      await call("demo/images?"+query, "GET", null, 422);
    await call("demo/models", "POST", {}, 403, "agent");
  });
  await t.test("示例数据可编辑、保护引用、冲突与回滚", async () => {
    const d = await call("demo/state");
    for (const k of ["satellites", "images", "models", "tasks"])
      for (const row of d[k])
        await call("demo/" + k + "/" + row.id, "PUT", row);
    await call("demo/satellites/RS-01", "DELETE", null, 409);
    await call(
      "demo/import",
      "POST",
      { models: [{ ...d.models[0], id: "abc" }, d.models[1]] },
      422,
    );
    await call("demo/models/abc", "GET", null, 404);
    const task = await call("demo/tasks", "POST", d.tasks[0], 201, "agent");
    assert.equal(task.status, "待审核");
    await call(
      "demo/tasks/" + task.id,
      "PUT",
      { ...task, status: "已计划" },
      409,
    );
    v--;
    await call("demo/tasks/" + task.id, "DELETE", null, 409);
    v++;
    await call("demo/tasks/" + task.id, "DELETE");
  });
  await t.test("SGP4、轨迹、星上预留接口", async () => {
    const sum = (l) =>
      l.slice(0, 68) +
      (l
        .slice(0, 68)
        .split("")
        .reduce((n, c) => n + (c === "-" ? 1 : +c || 0), 0) %
        10);
    const line1 = sum(
      "1 25544U 98067A   26346.52083333  .00001234  00000-0  12345-4 0  9999",
    );
    const line2 = sum(
      "2 25544  51.6400 120.0000 0005000  50.0000 310.0000 15.50000000123456",
    );
    const sat = await call(
      "demo/satellites",
      "POST",
      {
        name: "TLE fixture",
        sensor: "测试",
        resolution: 5,
        status: "可用",
        line1,
        line2,
      },
      201,
    );
    const url = "demo/satellites/" + sat.id;
    const p = await call(url + "/position?at=2026-12-12T12:30:00Z");
    assert.equal(p.mode, "SGP4");
    assert.ok(p.alt > 300 && p.alt < 500);
    assert.equal((await call(url + "/track")).length, 121);
    await call(url, "PUT", { ...sat, line1: "1 bad" }, 422);
    await call("work/onboard/reports", "POST", {}, 501, "agent");
    assert.equal((await call("work/onboard/capabilities")).enabled, false);
  });
  await t.test("影像交叉筛选、跨页聚合、覆盖范围、更新与删除",async()=>{
    const items=Array.from({length:17},(_,i)=>({
      id:"SQ"+i,name:"虹桥机场 "+i,province:"上海市",city:"上海市",origin:"自有卫星",dataset:"试验",
      platform:"test-01",sensor:"多光谱",date:"2025-01-01",lon:121.3,lat:31.2,
      resolution:10,uri:"file:///sample"+i,chipCloud:i,footprint:[[121,31],[122,31],[121,32],[121,31]]
    }));
    await call("demo/import","POST",{images:items},201);
    const q="demo/images?province=上海&city=上海市&sensor=多光谱&origin=自有卫星&dataset=试验&platform=TEST-01";
    const page=await call(q+"&group=platform&limit=15&offset=15");
    assert.equal(page.total,17);assert.equal(page.items.length,2);
    assert.equal(page.groups[0].n,17);assert.equal(page.groups[0].dates,1);
    assert.equal((await call(q+"&maxChipCloud=0")).length,1);
    assert.equal((await call(q+"&lon=121.5&lat=31.5")).length,17);
    assert.equal((await call(q+"&lon=121.8&lat=31.8")).length,0);
    await call(q+"&lon=121","GET",null,422);
    await call(q+"&group=bad","GET",null,422);
    const compact=await call("demo/state?compact=1");
    assert.ok(!("preview" in compact.images[0]));
    const before=await call("demo/images/SQ0");
    await call("demo/images/SQ0","PUT",{preview:"/assets/test.png"});
    await call("demo/images/SQ0","PUT",{name:"影像名称修改"});
    assert.equal((await call("demo/images/SQ0")).preview,"/assets/test.png");
    assert.equal((await call("demo/images/SQ0")).city,before.city);
    await call("demo/images/SQ0","PUT",{...items[0],footprint:null});
    assert.equal((await call(q+"&lon=121.2&lat=31.2")).length,16);
    await call("demo/images/SQ1","DELETE");
    assert.equal((await call(q+"&lon=121.2&lat=31.2")).length,15);
    assert.equal((await call("work/images?origin=自有卫星")).length,0);
  });
});
