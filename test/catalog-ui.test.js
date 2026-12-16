const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

test("catalog retains sibling groups and fills complete grid rows",async()=>{
  const all=Array.from({length:43},(_,i)=>({id:String(i),dataset:i<31?"A":"B",date:"2025-01-01"}));
  Object.assign(all[0],{resolution:10,pixelWidth:1024,pixelHeight:736});
  const groups={dataset:{},scrollLeft:0,querySelectorAll:()=>[]};
  const box={isConnected:true};
  let columns=5, resize;
  const ctx=vm.createContext({
    page:"images",listingPage:0,state:{revision:1},space:"work",URLSearchParams,
    $:id=>id==="groups"?groups:id==="list"||id==="columnProbe"?box:{},
    ResizeObserver:class{constructor(fn){resize=fn}observe(){}},
    document:{querySelectorAll:()=>[]},getComputedStyle:()=>({gridTemplateColumns:Array(columns).fill("280px").join(" ")}),
    icon:()=>"",esc:String,mini:()=>"",actions:()=>"",rowName:()=>"",
    api:async url=>{
      const q=new URL(url,"http://localhost").searchParams;
      const rows=all.filter(x=>!q.has("dataset")||q.get("dataset")===x.dataset);
      const start=+q.get("offset");
      return {total:rows.length,items:rows.slice(start,start+Number(q.get("limit"))),
        groups:[...new Set(rows.map(x=>x.dataset))].map(label=>({label}))};
    }
  });
  const run=s=>vm.runInContext(s,ctx);
  run(fs.readFileSync(path.join(__dirname,"../public/catalog.js"),"utf8"));
  run("bindCatalog()");
  const ids=()=>Array.from(box.innerHTML.matchAll(/view:images:(\d+)/g),x=>x[1]);
  for(let n=1;n<=7;n++)assert.equal(run("imageCapacity("+n+")")%n,0);
  await run('imageFilters.dataset="A";imageList()');
  assert.equal(ids().length,15);
  assert.match(box.innerHTML,/10 m · 1024 × 736 像素/);
  assert.match(box.innerHTML,/尺寸未知/);
  assert.match(groups.innerHTML,/>B</);
  const first=ids();
  await run("listingPage=1;imageList()");
  const second=ids();
  await run("listingPage=2;imageList()");
  assert.deepEqual([...first,...second,...ids()],all.slice(0,31).map(x=>x.id));
  await run('listingPage=0;imageFilters.dataset="B";imageList()');
  assert.match(groups.innerHTML,/>A</);
  assert.equal(ids().length,12);
  columns=4; resize();
  await run("delete imageFilters.dataset;imageList()");
  assert.equal(ids().length,12);
});
