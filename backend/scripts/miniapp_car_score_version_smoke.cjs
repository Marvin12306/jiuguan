const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const detail = path.join(__dirname, "../../miniapp/pages/detail");
const calls = [];
let refreshes = 0;
let toasts = 0;
let rejectNext = false;
let page;
const request = async (...args) => {
  calls.push(JSON.parse(JSON.stringify(args)));
  if (rejectNext) {
    rejectNext = false;
    throw Object.assign(new Error("该玩家的名次已更新"), {status:409});
  }
};
vm.runInNewContext(fs.readFileSync(path.join(detail, "index.js"), "utf8"), {
  require: name => name.endsWith("/api") ? {request} : {},
  Page: definition => { page = definition; },
  wx: {showToast: () => { toasts++; }}
});
page.path = "/cars/12";
page.data = {busy:false, kind:"cars", canEditCar:true, round:{id:"31"}, desks:[]};
page.setData = patch => Object.assign(page.data, patch);
page.load = async () => { refreshes++; };
const click = dataset => page.chooseRank({currentTarget:{dataset:{round:"31",player:"50",...dataset}}});

(async () => {
  const seat = "/cars/12/rounds/31/players/50";
  await click({rank:2, version:0});
  assert.deepEqual(calls.pop(), [seat,"PUT",{rank:2,version:0}]);
  await click({rank:2, clear:"yes", version:1});
  assert.deepEqual(calls.pop(), [seat+"?rank=2&version=1","DELETE"]);
  rejectNext = true;
  await click({rank:1, version:0});
  assert.deepEqual(calls, [[seat,"PUT",{rank:1,version:0}]]);
  assert.equal(refreshes, 3);
  assert.equal(toasts, 1);
  assert.equal(page.data.busy, false);
  assert.equal(page.data.rankError, "该玩家的名次已更新");

  page.path = "/events/12";
  Object.assign(page.data, {kind:"events",desks:[{id:"5",nextGame:1,open:true,seats:[{id:"50",editable:true}]}]});
  await click({desk:"5",game:"1",rank:1,version:8});
  assert.deepEqual(calls.pop(), ["/events/12/scores/desks/5/games/1/seats/50","PUT",{rank:1,version:8}]);
  rejectNext = true;
  await click({desk:"5",game:"1",rank:1,version:9,clear:"yes"});
  assert.deepEqual(calls.pop(), ["/events/12/scores/desks/5/games/1/seats/50?rank=1&version=9","DELETE"]);
  assert.equal(refreshes, 5);
  assert.equal(toasts, 2);
  assert.match(fs.readFileSync(path.join(detail, "index.wxml"), "utf8"), /version:seat\.version/);
  assert.match(fs.readFileSync(path.join(detail, "index.wxml"), "utf8"), /version:item\.version/);
  assert.match(fs.readFileSync(path.join(detail, "../../ui/player-controls.wxml"), "utf8"), /data-version=/);
  console.log("PASS: car report and cancellation versions, conflict refresh, event report and cancellation versions");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
