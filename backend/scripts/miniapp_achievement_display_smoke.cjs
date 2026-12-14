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
  if (args[0] === "/me/achievements/display") Object.assign(center, args[2]);
  if (rejectNext) {
    rejectNext = false;
    throw new Error("保存失败");
  }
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
