const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const centerPath = path.join(__dirname, "../../miniapp/pages/achievements");
const calls = [];
let rejectNext = false;
let page;
const center = {
  streaks: {
    wins: {current: 0, best: 3, unlockedAt: 3, nextGoal: 5},
    eighths: {current: 2, best: 2, unlockedAt: 2, nextGoal: 3}
  },
  goldenDriver: true,
  belowMao: true,
  sponsorPlace: 2,
  hidden: ["sponsor"],
  primary: "wins",
  history: []
};
const request = async (...args) => {
  calls.push(JSON.parse(JSON.stringify(args)));
  if (args[0] === "/me/achievements") return JSON.parse(JSON.stringify(center));
  if (rejectNext) {
    rejectNext = false;
    throw new Error("保存失败");
  }
  if (args[0] === "/me/achievements/display") Object.assign(center, args[2]);
};
vm.runInNewContext(fs.readFileSync(path.join(centerPath, "index.js"), "utf8"), {
  require: name => name.endsWith("/api") ? {request, sessionKey: "session"} : {},
  Page: definition => { page = definition; },
  wx: {showToast: () => {}, getStorageSync: () => "token"}
});
page.revision = 1;
page.data = {achievementCenterOpen: true, achievementSaving: false};
page.setData = patch => Object.assign(page.data, patch);

(async () => {
  await page.loadAchievementCenter();
  assert.equal(page.data.achievementCenter.primary, "wins");
  assert.equal(page.data.achievementCenter.earnedCount,3);
  assert.equal(page.data.achievementCenter.preview.sponsorPlace,null);
  assert.equal(page.data.achievementCenter.displays[1].status,"第 2 名 · 银锭");
  page.toggleGuide({currentTarget:{dataset:{key:"sponsor"}}});
  assert.equal(page.data.openGuide,"sponsor");
  page.toggleGuide({currentTarget:{dataset:{key:"sponsor"}}});
  assert.equal(page.data.openGuide,"");
  assert.equal(page.data.achievementCenter.cards.filter(card => card.selected).length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(page.data.achievementCenter.displays.map(item => [item.key, item.unlocked, item.visible]))), [
    ["goldenDriver", true, true], ["sponsor", true, false], ["belowMao", true, true]
  ]);

  await page.selectPrimaryAchievement({currentTarget: {dataset: {key: "eighths"}}});
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find(call => call[1] === "PUT"))), ["/me/achievements/display", "PUT", {primary: "eighths", hidden: ["sponsor"]}]);
  assert.equal(page.data.achievementCenter.primary, "eighths");
  assert.equal(page.data.achievementCenter.preview.eighths, 2);
  assert.equal(page.data.achievementCenter.preview.wins, 0);
  assert.equal(page.data.achievementCenter.cards.filter(card => card.selected).length, 1);

  await page.toggleAchievementDisplay({currentTarget: {dataset: {key: "sponsor"}}, detail: {value: true}});
  assert.deepEqual(JSON.parse(JSON.stringify(calls.filter(call => call[1] === "PUT").at(-1))), ["/me/achievements/display", "PUT", {primary: "eighths", hidden: []}]);

  rejectNext = true;
  const before = page.data.achievementCenter;
  await page.toggleAchievementDisplay({currentTarget: {dataset: {key: "goldenDriver"}}, detail: {value: false}});
  assert.equal(page.data.achievementCenter, before);
  assert.equal(page.data.achievementSaving, false);

  page.revision = 2;
  await page.selectPrimaryAchievement({currentTarget: {dataset: {key: "wins"}}});
  assert.equal(page.data.achievementSaving, false);

  for (const [place,art] of [[1,"金元宝"],[2,"银锭"],[3,"铜板"],[null,null],[4,null]]) {
    center.sponsorPlace=place;
    await page.loadAchievementCenter();
    const data=page.data.achievementCenter;
    assert.equal(data.preview.sponsorPlace,art ? place : null);
    assert.equal(data.displays[1].status,art ? `第 ${place} 名 · ${art}` : "未解锁");
    assert.equal(data.earnedCount,art ? 3 : 2);
  }
  let board;
  vm.runInNewContext(fs.readFileSync(path.join(centerPath,"../leaderboard/index.js"),"utf8"),{
    Page:def=>{board=def;},require:()=>({request:async()=>[true,false].map(anonymous=>({anonymous,badges:{sponsorPlace:1,wins:3}}))})
  });
  board.setData=patch=>Object.assign(board.data,patch);
  await board.load();
  assert.equal(board.data.rows[0].badges,null);
  assert.equal(board.data.rows[0].theme,"");
  assert.equal(board.data.rows[1].badges.sponsorPlace,1);
  for(const asset of ["driver","sycee","silver","copper","sun-2","sun-3","sun-5","sun-corona"]) {
    assert.ok(fs.existsSync(path.join(centerPath,"../../assets/tavern-"+asset+".svg")));
  }
  console.log("PASS: sponsor tiers, hidden preview, anonymous rankings and artwork");
  const wxml = fs.readFileSync(path.join(centerPath, "index.wxml"), "utf8");
  assert.match(wxml, /role="radiogroup"/);
  assert.match(wxml, /aria-checked="\{\{item\.selected\}\}"/);
  assert.match(wxml, /bindchange="toggleAchievementDisplay"/);
  assert.doesNotMatch(wxml, /saveAchievementVisibility/);
  console.log("PASS: primary achievement is single-select, switches persist and failures roll back");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
