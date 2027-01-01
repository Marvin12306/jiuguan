const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const detail = path.join(__dirname, "../../miniapp/pages/detail");
const standings = require(path.join(detail, "standings"));
let page;
const moduleShim = {exports: {}};
vm.runInNewContext(fs.readFileSync(path.join(detail, "index.js"), "utf8"), {
  module: moduleShim,
  require: name => name === "./standings" ? standings : {},
  Page: definition => { page = definition; },
  wx: {showToast: () => {}}
});
const {availableSections, resolveSection} = moduleShim.exports;

const base = {
  kind: "events", results: [], showFinalScores: false, liveRanking: null, desks: [], seating: null,
  roundWaiting: false, registrations: [], teams: [], rounds: [], roundSchedule: {}, drawIssue: "",
  members: [], canInvite: false, carScores: [], carActions: [], carHistory: []
};
assert.deepEqual(Array.from(availableSections({...base})), []);
assert.deepEqual(Array.from(availableSections({...base, registrations: [{}]})), ["roster"]);
assert.deepEqual(Array.from(availableSections({...base, registrations: [{}], roundSchedule: {1: "2026-12-14T10:00:00Z"}})),
  ["roster", "schedule"]);
assert.deepEqual(Array.from(availableSections({...base, desks: [{}], poolFen: 25000})), ["play"]);
assert.deepEqual(Array.from(availableSections({...base, registrations: [], members: [{}], carScores: [{}], carHistory: [{}], kind: "cars"})),
  ["score", "members", "past"]);

assert.equal(resolveSection({...base, registrations: [{}], activeSection: "roster", beforeDraw: true}, ["roster"]), "roster");
assert.equal(resolveSection({...base, activeSection: "play", beforeDraw: true}, ["roster", "schedule"]), "roster");
assert.equal(resolveSection({...base, activeSection: "roster", beforeDraw: false}, ["play", "roster"]), "roster");
assert.equal(resolveSection({...base, activeSection: "prizes", beforeDraw: false}, ["play", "roster"]), "play");
assert.equal(resolveSection({...base, kind: "cars", activeSection: "past"}, ["score", "members"]), "score");
assert.equal(resolveSection({...base, activeSection: "play"}, []), "");

assert.deepEqual(Array.from(standings.carHistoryGroups([
  {roundNo: 1, playerId: "a", displayName: "A", rank: 3, points: 6},
  {roundNo: 2, playerId: "b", displayName: "B", rank: 2, points: 7},
  {roundNo: 1, playerId: "b", displayName: "B", rank: 1, points: 8}
]).map(group => [group.roundNo, group.rows.map(row => [row.rank, row.pointsLabel])])), [
  [2, [[2, "+7 分"]]],
  [1, [[1, "+8 分"], [3, "+6 分"]]]
]);

page.data = {sections: ["play", "roster"], activeSection: "play", selectedRow: "old", rankError: "old"};
page.setData = patch => Object.assign(page.data, patch);
page.selectSection({currentTarget: {dataset: {section: "roster"}}});
assert.deepEqual(JSON.parse(JSON.stringify(page.data)), {
  sections: ["play", "roster"], activeSection: "roster", selectedRow: "", rankError: "",
  sectionTabs: [{key: "play", label: "赛况", active: false}, {key: "roster", label: "名单", active: true}]
});
page.selectSection({currentTarget: {dataset: {section: "prizes"}}});
assert.equal(page.data.activeSection, "roster");

const wxml = fs.readFileSync(path.join(detail, "index.wxml"), "utf8");
assert.match(wxml, /activeSection === 'play' && \(record\.championTeam\.name \|\| record\.champion\)/);
assert.doesNotMatch(wxml, /prizes|赞助|奖金|奖励分配|发放清单|退款/);
assert.match(wxml, /activeSection === 'past'/);
assert.match(wxml, /role="tablist"/);
assert.match(wxml, /aria-selected="\{\{item\.active\}\}"/);
assert.match(wxml, /历史战绩/);
assert.doesNotMatch(wxml, /id="match-links"|href="#/);
console.log("PASS: detail sections, defaults, refresh fallback, no prize tabs and car history");

const {openScore, filteredRoster, scoreDesk} = moduleShim.exports;
const roster = [{people:[{number:1,displayName:"AAA#1"},{number:2,displayName:"Sol#53939"}]}];
assert.equal(filteredRoster(roster," sol# ")[0].people[0].number,2);
assert.equal(filteredRoster(roster,"missing").length,0);
assert.equal(filteredRoster(roster)[0].people.length,2);
const desk = scoreDesk({id:1,open:true,nextGame:2,seats:[
  {id:1,rank:2,name:"Sol"},
  {id:2,mine:true,editable:true,occupiedRanks:[2],version:3}
]},5);
assert.equal(desk.seats[0].id,2);
assert.equal(desk.seats[0].options[1].owner,"Sol");
assert.match(desk.seats[0].rankHint,/7 个/);
const full=scoreDesk({open:true,nextGame:1,seats:[
  {id:1,rank:3,editable:true,occupiedRanks:[1,2,4,5,6,7,8]},
  {id:2,rank:1,name:"很长的玩家名称#51215"}
]},1).seats[0];
assert.equal(full.options.filter(item=>!item.blocked).length,1);
assert.equal(full.options[2].selected,true);
assert.match(full.rankHint,/取消/);
assert.equal(full.options[0].owner,"很长的玩家名称#51215");
assert.equal(full.options[0].shortName,"很长的玩家名称");
const last=scoreDesk({open:true,nextGame:1,seats:[
  {id:1,editable:true,occupiedRanks:[1,2,3,4,6,7,8]}
]},1).seats[0];
assert.match(last.rankHint,/仅剩第 5 名/);
assert.equal(last.options[4].blocked,false);
assert.equal(desk.games.filter(game=>game.done).length,1);
assert.equal(openScore({desks:[desk]},"1-2").version,3);
assert.equal(openScore({desks:[{...desk,open:false}]},"1-2"),undefined);
assert.equal(openScore({canEditCar:true,carScores:[{playerId:3,version:2}]},"car-3").version,2);
console.log("PASS: roster filter, seat order, progress, rank ownership and editable score lookup");

const {signupActions}=moduleShim.exports;
const freeTeam={teamMode:"free",confirmed:23,capacity:24};
const signupState=(record,join,post,car=false)=>({...signupActions(record,join,post,car)});
assert.deepEqual(signupState(freeTeam,true,false),{teamSignup:true,button:""});
assert.deepEqual(signupState({...freeTeam,confirmed:24},true,false),{teamSignup:false,button:"加入候补"});
assert.deepEqual(signupState(freeTeam,false,true),{teamSignup:false,button:"报名替补"});
assert.deepEqual(signupState(freeTeam,false,false),{teamSignup:false,button:""});
assert.deepEqual(signupState({},true,false,true),{teamSignup:false,button:"加入约局"});
console.log("PASS: free team signup, waiting at capacity, post-cutoff reserve, car signup");
