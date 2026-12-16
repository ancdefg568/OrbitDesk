const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {DatabaseSync}=require("node:sqlite");
const {open}=require("../catalog");
test("upgrade removes detection history without affecting images",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"orbit-history-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const db=open(dir);
  const image={id:"scene",sha256:"abc",uri:"scene.tif"};
  db.commit("work",undefined,{images:[image],models:[],satellites:[],tasks:[],logs:[],revision:1});
  db.close();
  const file=path.join(dir,"resources.sqlite");
  const old=new DatabaseSync(file);
  old.exec("CREATE TABLE detections(image_pk INTEGER); INSERT INTO detections SELECT pk FROM images; CREATE TRIGGER remove_detections AFTER DELETE ON images BEGIN DELETE FROM detections WHERE image_pk=OLD.pk; END;");
  old.close();
  open(dir).close();
  open(dir).close();
  const current=new DatabaseSync(file);
  try{
    assert.equal(current.prepare("SELECT count(*) n FROM sqlite_master WHERE name IN ('detections','remove_detections')").get().n,0);
    assert.equal(current.prepare("SELECT id FROM images").get().id,"scene");
  }finally{current.close()}
});
