// Run offline with node backend/scripts/event_console_smoke.mjs.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=await readFile(new URL("../../frontend/event-console.js",import.meta.url),"utf8");
const {consoleModel,eventConsole,managementTools,quotaPreview}=await import("data:text/javascript,"+encodeURIComponent(source));

const detail={event:{id:"28",status:"running",teamMode:"random",advanceByTeamScore:true},
  schedule:[{number:1,state:"playing",desks:[{number:1,capacity:2}]}]};
const board={stageNo:1,gameLimit:3,qualifyingPlaces:8,organizer:true,desks:[
  {id:1,number:1,nextGame:4,complete:true,seats:[{name:"A"},{name:"B"}]},
  {id:2,number:2,nextGame:2,open:true,canConfirm:true,seats:[{rank:1,name:"C",captain:true},{rank:2,name:"D"}]},
  {id:3,number:3,nextGame:2,open:true,canConfirm:true,seats:[{rank:1,name:"E"},{name:"<F>"}]},
  {id:4,number:4,nextGame:2,waitingForTables:true,seats:[{name:"G"}]}
]};
const model=consoleModel(detail,board);
assert.deepEqual([model.done,model.ready,model.missing],[1,1,1]);
assert.equal(model.rule,"战队总分前 8 队晋级");
assert.deepEqual(model.desks.map(t=>t.state),["done","ready","partial","waiting"]);
assert.deepEqual(model.desks.filter(t=>t.pending).map(t=>t.number),[2,3]);
assert.equal(model.desks[1].captain,"C");
assert.equal(eventConsole(detail,{...board,organizer:false}),"");
assert.equal(eventConsole({...detail,event:{status:"completed"}},board),"");
assert.equal(managementTools({stage:{individual:false}}),"");
assert.match(eventConsole(detail,board),/&lt;F&gt;/);
const seated=consoleModel({...detail,seating:{canFill:true}},{stageNo:1,organizer:true,desks:[
  {id:1,number:1,nextGame:1,seats:[{name:"A"}]}
]});
assert.equal(seated.desks[0].state,"seating");
assert.equal(seated.desks[0].pending,true);
assert.equal(seated.missing,0);

const previous=Array.from({length:24},(_,i)=>({snapshot:"玩家"+(i+1),registration:i+1}));
const data={previous,active:previous.slice(0,12).map(r=>r.registration),desks:[{},{}],quotaLimits:{min:9,max:23,issue:""}};
assert.throws(()=>quotaPreview(data,8),/9 至 23/);
assert.throws(()=>quotaPreview(data,24),/9 至 23/);
assert.throws(()=>quotaPreview(data,10.5),/整数/);
assert.throws(()=>quotaPreview({...data,quotaLimits:{issue:"已有递补"}},13),/已有递补/);
assert.match(quotaPreview(data,10),/退出 2 人.*玩家11、玩家12/);
assert.match(quotaPreview(data,16),/保留座位并补齐/);
assert.doesNotMatch(quotaPreview(data,17),/保留座位并补齐/);
assert.doesNotMatch(quotaPreview({...data,active:[...data.active,19]},16),/保留座位并补齐/);
console.log("PASS: event console, permissions, pending desks, quota preview and seat retention");
