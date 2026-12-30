const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const centerPath = path.join(__dirname, "../../miniapp/pages/achievements");
const look=require("../../miniapp/ui/achievement-look");
const calls = [];
let rejectNext = false;
let hall;
let page;
const center = {
  presentation:{visible:true,primaryVisible:true,background:"auto"},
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
  if (args[0].startsWith("/me/crown")) return hall && JSON.parse(JSON.stringify(hall));
  if (rejectNext) {
    rejectNext = false;
    throw new Error("保存失败");
  }
  if(args[0]==="/me/achievements/presentation") Object.assign(center.presentation,args[2]);
  if (args[0] === "/me/achievements/display") {
    const {primary,hidden,replaceCrownSeason} = args[2];
    Object.assign(center,{primary,hidden});
    if (replaceCrownSeason) {
      assert.equal(replaceCrownSeason,hall.season);
      delete hall.badge.medals[hall.badge.main];
      hall.badge.main=hall.wear.main=null;
    }
  }
};
vm.runInNewContext(fs.readFileSync(path.join(centerPath, "index.js"), "utf8"), {
  require: name => name.endsWith("/config")?{apiOrigin:"https://fixture.invalid"}:name.endsWith("/achievement-look")?look:name.endsWith("/api") ? {request, sessionKey: "session"} : {},
  Page: definition => { page = definition; },
  wx: {showToast: () => {}, getStorageSync: () => "token"}
});
page.revision = 1;
page.data = {achievementCenterOpen: true, achievementSaving: false};
page.setData = patch => Object.assign(page.data, patch);

(async () => {
  await page.loadAchievementCenter();
  assert.equal(page.data.achievementCenter.primary, "wins");
  page.toggleAppearance();
  assert.equal(page.data.appearanceOpen,true);
  page.toggleGuide({currentTarget:{dataset:{key:"appearance"}}});
  assert.equal(page.data.appearanceOpen,true);
  page.toggleAppearance();
  assert.equal(page.data.appearanceOpen,false);
  assert.equal(page.data.achievementCenter.earnedCount,3);
  assert.equal(page.data.achievementCenter.preview.sponsorPlace,null);
  assert.equal(page.data.achievementCenter.displays[1].status,"灵狐邀月");
  page.toggleGuide({currentTarget:{dataset:{key:"sponsor"}}});
  assert.equal(page.data.openGuide,"sponsor");
  const writes=calls.length;
  page.selectSpirit({currentTarget:{dataset:{place:3}}});
  assert.equal(page.data.spiritPreview,3);
  assert.equal(page.data.achievementCenter.preview.sponsorPlace,null);
  assert.equal(calls.length,writes);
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

  for (const [place,art] of [[1,"烛龙巡夜"],[2,"灵狐邀月"],[3,"锦鲤送灯"],[null,null],[4,null]]) {
    center.sponsorPlace=place;
    await page.loadAchievementCenter();
    const data=page.data.achievementCenter;
    assert.equal(data.preview.sponsorPlace,art ? place : null);
    assert.equal(data.displays[1].status,art || "未解锁");
    const withBanner=look.decorateBadges({wins:3,sponsorPlace:place,background:"sponsor"});
    assert.equal(withBanner.scene,art?"sponsor":"wins");
    assert.equal(withBanner.realmLevel,art?place:3);
    assert.equal(withBanner.shown.length,1);
    assert.equal(look.decorateBadges({sponsorPlace:place,background:"none"}).scene,"none");
    assert.equal(look.decorateBadges({sponsorPlace:place}).scene,art?"sponsor":"none");
    assert.equal(look.decorateBadges({sponsorPlace:place,background:"sponsor",hidden:["sponsor"]}).scene,"none");
    assert.equal(data.earnedCount,art ? 3 : 2);
  }
  assert.equal(page.data.section,"streaks");
  hall={
    enabled:true,season:"7",seasons:[{id:"7",name:"S1",active:true}],mine:true,
    progress:{takeovers:0,bestDefenses:5,comebacks:0,topFour:2,bestTopFour:4,seconds:0,bestSeconds:2,rankMask:9},
    tiers:{throne:2,runnerUp:1},goals:{throne:[1,5,10]},reign:{defenses:2,holder:"星夜旅人#2026"},changes:[],
    badge:{king:false,main:"throne",medals:{throne:2,runnerUp:1}},wear:{season:"7",hideCrown:true,main:"throne",extras:["runnerUp"]}
  };
  page.data.section="";
  await page.loadAchievementCenter();
  assert.equal(page.data.section,"crown");
  assert.equal(page.data.crown.holderName,"星夜旅人");
  assert.equal(page.data.crown.holderTag,"#2026");
  const beforePreview=calls.length;
  const chosen=page.data.achievementCenter;
  const tierEvent=(key,tier)=>({currentTarget:{dataset:{key,tier}}});
  page.previewStreak(tierEvent("wins","3"));
  assert.equal(page.data.orderPreview.title,"连冠");
  assert.equal(page.data.orderTier,3);
  page.previewTier(tierEvent("wins",5));
  assert.equal(page.data.orderTier,5);
  page.previewTier(tierEvent("wins",4));
  assert.equal(page.data.orderTier,5);
  page.closeOrder();
  page.previewStreak(tierEvent("eighths",2));
  assert.equal(page.data.orderPreview.title,"连八");
  assert.equal(page.data.orderTier,2);
  page.closeOrder();
  for(const key of ["throne","kingSlayer","comeback","topFour","runnerUp"]) {
    page.previewOrder(tierEvent(key));
    const triptych=["comeback","kingSlayer","throne","runnerUp","topFour"].includes(key);
    const artwork=triptych?key+"-atlas":key;
    assert.equal(page.data.orderPreview.panorama,"https://fixture.invalid/tavern-realm-"+artwork+".jpg");
    assert(fs.existsSync(path.join(centerPath,"../../assets/tavern-realm-"+artwork+".jpg")));
    const names=new Set();
    for(const tier of [1,2,3]) {
      page.previewTier(tierEvent(key,String(tier)));
      assert.equal(page.data.orderTier,tier);
      names.add(page.data.orderPreview.effects[tier-1]);
      const file=triptych?"crown-"+key+"-"+tier+".png":"tavern-order-"+key+"-"+tier+".svg";
      const icon=path.join(centerPath,"../../assets",file);
      if(key==="comeback") {
        assert.equal(page.data.orderPreview.effects[tier-1],["烬中火羽","赤凤掠水","浴火重生"][tier-1]);
        assert.equal(page.data.orderPreview.levels[tier-1].goal,[1,5,10][tier-1]+" 次");
      }
      assert(fs.existsSync(icon));
      if(triptych) {
        const png=fs.readFileSync(icon);
        assert.equal(png.toString("ascii",1,4),"PNG");
        assert.equal(png.readUInt32BE(16),png.readUInt32BE(20));
        assert(png.readUInt32BE(16)>=100);
      }
      if(key==="topFour") {
        assert.equal(page.data.orderPreview.effects[tier-1],["萤光初绽","碧潭灵鹿","万木鹿冠"][tier-1]);
        assert.equal(page.data.orderPreview.levels[tier-1].goal,[5,10,20][tier-1]+" 局");
      }
      if(key==="runnerUp") assert.equal(page.data.orderPreview.effects[tier-1],["月下启航","双帆竞渡","星鲸逐光"][tier-1]);
      if(key==="throne") assert.equal(page.data.orderPreview.effects[tier-1],["月下孤城","紫晶壁垒","永恒王座"][tier-1]);
      if(key==="kingSlayer") assert.equal(page.data.orderPreview.effects[tier-1],["寒锋出鞘","一剑碎冕","日蚀加冕"][tier-1]);
      if(triptych) assert(fs.existsSync(path.join(centerPath,"../../assets/tavern-realm-"+key+"-"+tier+".svg")));
    }
    assert.equal(names.size,3);
    page.closeOrder();
  }
  page.previewOrder(tierEvent("king"));
  assert.equal(page.data.orderPreview.effects[0],"狮心加冕");
  assert.equal(page.data.orderPreview.panorama,"");
  const icon=look.backgroundChoices({},"king").find(item=>item.key==="king").icon;
  assert.equal(icon,"crown-king-1.png");
  for(const asset of [icon,"tavern-realm-king.jpg","tavern-realm-king-3.svg"]) {
    assert(fs.existsSync(path.join(centerPath,"../../assets",asset)));
    assert(!require("../../miniapp/project.config.json").packOptions.ignore.some(item=>item.value==="assets/"+asset));
  }
  assert.equal(page.data.orderTier,1);
  page.closeOrder();
  assert.equal(page.data.achievementCenter,chosen);
  assert.equal(calls.length,beforePreview);
  assert.equal(chosen.cards[0].ratio,0);
  assert.equal(chosen.cards[0].goalText,"距 5 连还差 5 局");
  assert.equal(chosen.primaryName,"不败王座");
  const throne=()=>page.data.crown.cards.find(c=>c.key==="throne");
  assert.equal(throne().levels.map(v=>v.goal).join(","),"1 次,5 次,10 次");
  assert.equal(throne().meter.record,"最佳 5 次");
  assert.equal(throne().meter.percent,20);
  assert.equal(page.data.crown.earnedCount,2);
  const change=(pref,value)=>page.changePresentation({currentTarget:{dataset:{pref}},detail:{value}});
  const preview=()=>page.data.achievementCenter.preview;
  const choice=key=>page.data.achievementCenter.options.findIndex(x=>x.key===key);
  assert.equal(preview().scene,"throne");
  assert.equal(choice("rollerCoaster"),-1);
  await change("background",choice("goldenDriver"));
  assert.equal(preview().scene,"goldenDriver");
  assert.match(page.data.achievementCenter.sceneCaption,/赛事 · 不败王座/);
  const beforeSample=calls.length;
  const sample=mode=>page.switchWearMode({currentTarget:{dataset:{mode}}});
  page.toggleAppearance();
  sample("event");
  assert.equal(preview().scene,"throne");
  assert.equal(preview().goldenDriver,false);
  assert.equal(page.data.achievementCenter.goldenDriver,true);
  sample("daily");
  assert.equal(preview().scene,"goldenDriver");
  sample("event");
  page.toggleAppearance();
  assert.equal(preview().scene,"goldenDriver");
  assert.equal(calls.length,beforeSample);
  await change("primaryVisible",false);
  assert.equal(preview().crown.medals.throne,undefined);
  assert.equal(preview().wins,0);
  await change("visible",false);
  assert.equal(page.data.achievementCenter.canCompare,false);
  assert.equal(page.data.achievementCenter.cards[0].action,"选择");
  assert.equal(page.data.achievementCenter.displays[0].switchLabel,"已保留");
  assert.equal(preview().scene,"none");
  assert.equal(preview().shown.length,0);
  assert(!preview().belowMao);
  await change("visible",true);
  assert.equal(preview().scene,"goldenDriver");
  assert.equal(preview().crown.medals.runnerUp,1);
  rejectNext=true;
  await change("primaryVisible",true);
  assert(!preview().crown.medals.throne);
  await change("primaryVisible",true);
  await change("background",choice("none"));
  assert.equal(preview().scene,"none");
  assert.equal(preview().shown.length,3);
  await change("background",choice("auto"));
  assert.equal(preview().scene,"throne");
  const many=look.decorateBadges({wins:5,goldenDriver:true,background:"allRanks",
    crown:{king:true,medals:{runnerUp:1,allRanks:1,rollerCoaster:1}}});
  assert.equal(many.more,4);
  assert.equal(many.shown.map(x=>x.key).join(","),"wins,king");
  assert.equal(many.scene,"allRanks");
  assert.equal(many.realmLevel,3);
  assert.equal(many.theme,"order-theme");
  assert.equal(look.decorateBadges({background:"king",wins:3}).scene,"wins");
  console.log("PASS: presentation switches, preferred background, failed save and public badge limit");
  assert.equal(page.data.achievementCenter.cards.filter(c=>c.selected).length,0);
  page.selectSection({currentTarget:{dataset:{section:"streaks"}}});
  const selectWins=()=>page.selectPrimaryAchievement({currentTarget:{dataset:{key:"wins"}}});
  rejectNext=true;
  await selectWins();
  assert.equal(page.data.achievementCenter.primaryName,"不败王座");
  await selectWins();
  assert.equal(calls.filter(call=>call[1]==="PUT").at(-1)[2].replaceCrownSeason,"7");
  assert.equal(page.data.section,"streaks");
  assert.equal(page.data.achievementCenter.preview.wins,3);
  assert.equal(page.data.achievementCenter.preview.crown.medals.runnerUp,1);
  assert.equal(page.data.crown.wear.hideCrown,true);
  hall.mine=false;
  await page.loadAchievementCenter();
  assert.equal(throne().meter.percent,0);
  assert.equal(throne().meter.next,"夺冠后卫冕 10 次");
  hall.seasons[0].active=false;
  await page.loadAchievementCenter();
  assert.equal(throne().meter.next,"");
  assert.equal(throne().selected,false);
  console.log("PASS: crown thresholds, reign reset, atomic primary switch, rollback and history");
  let board;
  vm.runInNewContext(fs.readFileSync(path.join(centerPath,"../leaderboard/index.js"),"utf8"),{
    Page:def=>{board=def;},require:name=>name.endsWith("/achievement-look")?look:({request:async()=>[true,false].map(anonymous=>({anonymous,badges:{sponsorPlace:1,wins:3}}))})
  });
  board.setData=patch=>Object.assign(board.data,patch);
  await board.load();
  assert.equal(board.data.rows[0].badges,null);
  assert.equal(board.data.rows[0].theme,"");
  assert.equal(board.data.rows[1].badges.sponsorPlace,1);
  board.showAwards({currentTarget:{dataset:{badges:board.data.rows[0].badges}}});
  assert(!board.data.awardList);
  board.showAwards({currentTarget:{dataset:{badges:many}}});
  assert.equal(board.data.awardList.shown.length,6);
  assert.equal(board.data.awardList.scene,many.scene);
  assert.equal(many.shown.length,2);
  board.closeAwards();
  assert.equal(board.data.awardList,null);
  const ignored=require(path.join(centerPath,"../../project.config.json")).packOptions.ignore.map(row=>row.value);
  for(const key of ["driver","dragon","fox","koi"]) {
    const asset="assets/crown-treasure-"+key+".png";
    const bytes=fs.readFileSync(path.join(centerPath,"../../",asset));
    assert(!ignored.includes(asset));
    assert.equal(bytes.toString("ascii",1,4),"PNG");
    assert.equal(bytes.readUInt32BE(16),bytes.readUInt32BE(20));
    assert(bytes.readUInt32BE(16)>=60);
  }
  assert.match(page.data.achievementCenter.displays[0].description,/本赛季发车次数最多.*并列第一/);
  for(const asset of ["sun-2","sun-3","sun-5","sun-corona"]) {
    assert.ok(fs.existsSync(path.join(centerPath,"../../assets/tavern-"+asset+".svg")));
  }
  console.log("PASS: sponsor tiers, hidden preview, anonymous rankings and artwork");
  const wxml = fs.readFileSync(path.join(centerPath, "index.wxml"), "utf8");
  assert.doesNotMatch(wxml, /公共池|赞助池|赞助榜|到账|第 {{item.place}} 名/);
  assert.doesNotMatch(page.data.achievementCenter.displays[1].description, /公共池|赞助池|赞助榜|到账/);
  assert.match(wxml, /role="radiogroup"/);
  assert.match(wxml, /aria-checked="\{\{item\.selected\}\}"/);
  assert.match(wxml, /bindchange="toggleAchievementDisplay"/);
  assert.doesNotMatch(wxml, /saveAchievementVisibility/);
  console.log("PASS: primary achievement is single-select, switches persist and failures roll back");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
