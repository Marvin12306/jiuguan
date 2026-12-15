const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const detail = path.join(__dirname, "../../miniapp/pages/detail");
const calls = [];
let refreshes = 0;
const toasts = [];
let approve = false;
let dialog;
const Dialog={confirm:options=>{
  dialog=options;
  return approve ? Promise.resolve() : Promise.reject();
}};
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
  require: name => name.endsWith("/api") ? {request} : name.endsWith("/dialog") ? {default:Dialog} : {},
  Page: definition => { page = definition; },
  wx: {showToast: ({title}) => toasts.push(title)}
});
page.path = "/cars/12";
page.data = {busy:false, kind:"cars", canEditCar:true, round:{id:"31"}, desks:[]};
page.setData = patch => Object.assign(page.data, patch);
page.load = async () => { refreshes++; return true; };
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
  assert.deepEqual(toasts.splice(0), ["已保存第 2 名","已取消名次","成绩已变动，请重新选择"]);
  assert.equal(page.data.rankPending,"");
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
  assert.deepEqual(toasts, ["已保存第 1 名","成绩已变动，请重新选择"]);
  calls.length=0;
  const event={currentTarget:{dataset:{desk:"5",number:2,game:1,version:"card1"}}};
  await page.confirmEvent(event);
  assert.match(dialog.message,/第 2 桌 · 第 1 局/);
  assert.equal(calls.length,0);
  approve=true;
  await page.confirmEvent(event);
  assert.equal(calls.pop()[0],"/events/12/scores/desks/5/games/1/confirm?snapshot=card1");
  page.path="/cars/12";
  Object.assign(page.data,{busy:false,kind:"cars",scorecardVersion:"v1",round:{id:"31",number:3}});
  await page.carAction({currentTarget:{dataset:{key:"confirm-disband",round:"30",card:"v0"}}});
  assert.equal(calls.length,0);
  const close=page.carAction({currentTarget:{dataset:{key:"confirm-disband",round:"31",card:"v1"}}});
  page.data.round={id:"32",number:4};
  page.data.scorecardVersion="v2";
  await close;
  assert.equal(calls.pop()[0],"/cars/12/rounds/31/disband?snapshot=v1");
  Object.assign(page.data,{busy:false,round:{id:"31"},canEditCar:true});
  page.load=async()=>false;
  await click({rank:3,version:2});
  assert.match(page.data.syncWarning,/未同步/);
  assert.match(toasts.at(-1),/刷新失败/);
  page.path="/events/12";
  Object.assign(page.data,{busy:false,canWithdraw:true,withdrawalVersion:"waiting"});
  const pending=page.withdraw({currentTarget:{dataset:{version:"waiting"}}});
  page.data.withdrawalVersion="confirmed";
  await pending;
  assert.equal(calls.pop()[0],"/events/12/registration?snapshot=waiting");
  assert.match(fs.readFileSync(path.join(detail, "index.wxml"), "utf8"), /version:seat\.version/);
  assert.match(fs.readFileSync(path.join(detail, "index.wxml"), "utf8"), /version:item\.version/);
  assert.match(fs.readFileSync(path.join(detail, "../../ui/player-controls.wxml"), "utf8"), /data-version=/);
  console.log("PASS: car report and cancellation versions, conflict refresh, event report and cancellation versions");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
