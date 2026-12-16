const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const draw=vm.runInNewContext(fs.readFileSync(require.resolve("../public/viewer.js"),"utf8")+"\ndrawDetections");
test("selected objects stay unfilled and both overlay switches work independently",()=>{
  const d={num:1,label:"ship",confidence:0.95,polygon:[[40,2],[80,2],[80,42],[40,42]]};
  for(const boxes of [true,false])for(const labels of [true,false]){
    const text=[],rects=[];
    let strokes=0;
    const ctx={beginPath(){},lineTo(){},closePath(){},stroke(){strokes++},
      fill(){assert.fail("polygon fill")},measureText(){return {width:80}},
      fillRect(...r){rects.push(r)},fillText(s){text.push(s)}};
    draw(ctx,300,200,[d],d,0,0,1,boxes,labels);
    assert.equal(strokes,Number(boxes));
    assert.equal(text.length,Number(labels));
    assert.equal(rects.length,Number(labels));
    if(labels){
      assert.match(text[0],/#1 .*95\.0%/);
      assert.ok(rects[0][1]>42);
    }
  }
});

test("agent links open the correct in-memory result for each image without another inference",async()=>{
  const calls=[];
  const ui=vm.createContext({space:"work",icon:()=>"",esc:String,find:()=>true, openRaster:(...args)=>calls.push(args)});
  vm.runInContext(fs.readFileSync(require.resolve("../public/agent.js"),"utf8"),ui);
  const row={role:"assistant",visuals:[{image:"a",detections:[],count:0},{image:"b",model:"irr-diffsr-x4"},{image:"c",superResolution:{},count:1,detections:[{}]}]};
  ui.agentState().rows=[{},row];
  const markup=ui.visualLinks(row,1);
  const ids=Array.from(markup.matchAll(/data-a="bot:visual:([^"]+)"/g),m=>m[1]);
  assert.equal(ids.length,3);
  for(const id of ids)await ui.agentAction("visual",id);
  assert.deepEqual(calls.map(c=>c[0]),["a","b","c"]);
  assert.equal(calls[0][1],row.visuals[0]);
  assert.equal(calls[1][1],null);
  assert.equal(calls[1][2].sr,true);
  assert.equal(calls[2][1],row.visuals[2]);
  assert.equal(ui.visualLinks({role:"assistant"},0),"");
});
