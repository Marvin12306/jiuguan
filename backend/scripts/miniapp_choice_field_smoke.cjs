const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../../miniapp");
const look=require(path.join(root,"ui/achievement-look"));
let def;
vm.runInNewContext(fs.readFileSync(path.join(root,"ui/choice-field/index.js"),"utf8"),{
  Component:definition=>{def=definition;}
});
const events=[];
const picker={
  data:{...def.data,value:0,disabled:false},
  setData(patch){Object.assign(this.data,patch);},
  triggerEvent(type,detail){events.push([type,detail.value]);},
  ...def.methods
};
const load=(items,key="",unit="")=>def.observers["range,rangeKey,unit"].call(picker,items,key,unit);
const choose=index=>picker.choose({currentTarget:{dataset:{index}}});
const range=look.backgroundChoices({runnerUp:2},"auto",2);
load(range,"name");
assert(picker.data.items.some(row=>row.icon==="crown-treasure-fox.png"));
for(const row of picker.data.items) if(!["off","layers"].includes(row.icon)) {
  assert(fs.existsSync(path.join(root,"assets",row.icon)),row.icon);
}
picker.open();
choose(0);
assert(!picker.data.expanded);
picker.open();
choose(2);
choose(2);
assert.deepEqual(events,[["change",2]]);
assert.equal(picker.data.value,0); // Parent owns the selection until saved.
picker.data.disabled=true;
picker.open();
assert(!picker.data.expanded);
picker.data.disabled=false;
load([{name:"可报名"},{name:"满员",disabled:true}],"name");
picker.open();
choose(1);
assert(picker.data.expanded);
load([{name:"新战队"}],"name");
assert(!picker.data.expanded);
choose(0);
assert.equal(events.length,1);
load(Array.from({length:31},(_,i)=>i+1),""," 局");
picker.data.value=29;
picker.open();
assert.equal(picker.data.anchor,"item-27");
assert.equal(picker.data.items[29].name,"30 局");
def.pageLifetimes.hide.call(picker);
assert(!picker.data.expanded);
load([]);
picker.open();
assert(!picker.data.expanded);
console.log("PASS: shared choice component, saves, dynamic lists, busy state and local artwork");
