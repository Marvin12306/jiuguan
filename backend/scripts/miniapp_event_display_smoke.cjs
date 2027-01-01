// 让小程序页面实际加载共享 API 的含资金数据。检查 setData、分享路径以及所有请求。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {createRequire} = require("node:module");
const root = path.resolve(__dirname, "../../miniapp");
const {eventForDisplay} = require(path.join(root, "event-display"));
const calls = [];
const event = {
  id:"42", title:"10元奶茶赛", status:"registration_open", capacity:24, confirmed:12,
  teamMode:"individual", startsAt:"2031-03-12T12:00:00Z", signupClosesAt:"2031-03-12T11:00:00Z",
  template:"BO5", instructions:"提前上线。赞助池 120 元。以总积分晋级。\n奖金按名次发放。",
  poolFen:12000, initialFen:10000, initialPrizeSource:"pool", sponsors:[{amountFen:2000}]
};
const routes = {
  "/me":{id:"3"}, "/events":[event], "/events/mine/history":[event],
  "/events/42":{event,registrants:[],rounds:[],roundStartsAt:{1:event.startsAt}},
  "/events/42/scores":{desks:[],results:[]}, "/events/42/wechat-reminder":{reason:"closed"},
  "/cars/invitations/mine":[], "/events/reserve-invitations/mine":[{eventId:event.id,title:event.title}],
  "/event-rule-templates":[{id:"1",title:"奖金池 100 元"},{id:"2",title:"BO5"}]
};
const api = {
  signedIn:()=>true,requireLogin:()=>true,beijingTime:value=>value,sessionKey:"fixture",
  carStatus:{},eventStatus:{},async request(url) {
    calls.push(url);
    if (!Object.hasOwn(routes,url)) throw new Error("未预期的请求 "+url);
    return routes[url];
  }
};

function loadPage(name) {
  const filename=path.join(root,"pages",name,"index.js");
  const localRequire=createRequire(filename);
  let page;
  vm.runInNewContext(fs.readFileSync(filename,"utf8"),{
    Page:definition=>{page=definition;},
    wx:{getStorageSync:()=>true, setNavigationBarTitle:()=>{}, showToast:()=>{}},
    require:id=>id==="../../api" ? api : id.includes("vant/dialog") ? {default:{confirm:async()=>true}} : localRequire(id)
  },{filename});
  page.setData=patch=>Object.assign(page.data,patch);
  return page;
}

function check(data) {
  assert.doesNotMatch(JSON.stringify(data),/poolFen|initialFen|initialPrizeSource|sponsors|amountFen|rewardPlan|奖金|奖品|赞助池|10元|120 元|待退款/);
}

(async()=>{
  const clean=eventForDisplay({...event,title:"2026元旦杯",instructions:"首轮 24 人，前 8 名晋级。"});
  assert.equal(clean.title,"2026元旦杯");
  assert.equal(clean.instructions,"首轮 24 人，前 8 名晋级。");
  const mixed=eventForDisplay({...event,title:"奖金 200 元",instructions:"开赛前签到，奖金200元，20点开始。"});
  assert.equal(mixed.title,"赛事 #42");
  assert.equal(mixed.instructions,"开赛前签到，20点开始。");
  const home=loadPage("home");
  home.onLoad({tab:"events"});
  await home.load();
  assert.equal(home.data.eventGroups[0].items[0].title,"奶茶赛");
  check(home.data);

  const detail=loadPage("detail");
  detail.onLoad({type:"events",id:"42"});
  for(const status of ["registration_open","running","results_public","completed","cancelled"]) {
    event.status=status;
    detail.data.activeSection="prizes";
    assert.equal(await detail.load(status!=="registration_open"),true,detail.data.error);
    await detail.reminderLoad;
    check(detail.data);
    assert.deepEqual(Array.from(detail.data.registrationNotice.sections,s=>s.title),
      ["正式报名与候补","赛程与分桌","弃权与比赛纪律","成绩登记与确认"]);
    assert.equal(detail.data.record.instructions,"提前上线。以总积分晋级。");
    assert(!detail.data.sections.includes("prizes"));
    assert(detail.data.sections.includes(detail.data.activeSection));
    if(status==="registration_open")assert.equal(detail.data.button,"报名参赛");
    if(status==="completed")assert(detail.data.sections.includes("play"));
    const share=detail.onShareAppMessage();
    check(share);
    if(status!=="cancelled")assert.equal(share.path,"/pages/detail/index?type=events&id=42");
  }

  const entry=routes["/events/42"];
  Object.assign(event,{status:"registration_open",capacity:32,confirmed:30,teamMode:"free",teamSize:2});
  entry.teams=["a","b","c"].map(id=>({id,name:id,members:[]}));
  assert(await detail.load(),detail.data.error);
  detail.selectTeam({detail:{value:1}});
  entry.teams[0].members=["a1","a2"];
  assert(await detail.load(true),detail.data.error);
  assert.equal(detail.data.joinableTeams[detail.data.teamIndex].id,"b");
  entry.teams[1].members=["b1","b2"];
  assert(await detail.load(true),detail.data.error);
  assert.equal(detail.data.teamIndex,-1);
  await detail.join({currentTarget:{dataset:{teamAction:"join"}}});
  assert(!detail.pendingRegistration);
  event.confirmed=32;
  assert(await detail.load(true),detail.data.error);
  assert.equal(detail.data.button,"加入候补");
  assert.equal(detail.data.teamSignup,false);
  entry.teams=[];
  Object.assign(event,{status:"draw_blocked",confirmed:30});
  Object.assign(entry,{reserveSignupOpen:true,editVersion:"v2",
    cutoffPlan:{tables:3,players:24,toWaitlist:["候补#1234"],snapshot:"v1"}});
  assert(await detail.load(),detail.data.error);
  assert.equal(detail.data.button,"报名替补");
  assert.equal(detail.data.teamSignup,false);
  assert.equal(detail.data.cutoffPlan.tables,3);
  await detail.join({currentTarget:{dataset:{}}});
  assert.equal(detail.data.reserveNotice,true);
  assert.equal(detail.data.showRegistrationNotice,true);
  entry.myRegistration="waitlisted";
  routes["/events/42/reserve-registration"]={status:"waitlisted"};
  await detail.confirmRegistrationNotice();
  assert(calls.includes("/events/42/reserve-registration"));
  assert.equal(detail.data.button,"");
  routes["/events/42/confirm-reduction?snapshot=v1"]={};
  await detail.confirmReduction();
  assert(calls.includes("/events/42/confirm-reduction?snapshot=v1"));
  routes["/events/42/extend-signup"]={};
  detail.toggleExtension();
  assert.equal(detail.data.extending,true);
  await detail.extendSignup();
  assert(calls.includes("/events/42/extend-signup"));
  check(detail.data);
  for(const status of ["removed","confirmed"]) {
    entry.myRegistration=status;
    assert(await detail.load());
    assert.equal(detail.data.button,"");
  }
  Object.assign(entry,{myRegistration:null,cutoffPlan:null,reserveSignupOpen:false});
  event.status="running";
  assert(await detail.load());
  assert.equal(detail.data.button,"");
  assert.equal(detail.data.extending,false);
  assert(!calls.includes("/events/42/registration"));
  console.log("PASS: reserve signup, host confirmation, extension and closed window");

  const candidate={playerId:"9007199254740997",gameId:"旅人#2026"};
  const searchUrl="/events/42/reserve-candidates?q="+encodeURIComponent(candidate.gameId);
  detail.reserveQueryChanged({detail:{value:candidate.gameId}});
  await detail.searchReserves();
  assert(!calls.includes(searchUrl));
  entry.canAddReserve=true;
  assert(await detail.load());
  detail.toggleReserves();
  assert(detail.data.reserveExpanded);
  routes[searchUrl]=[candidate];
  detail.reserveQueryChanged({detail:{value:candidate.gameId}});
  await detail.searchReserves();
  assert.equal(detail.data.reserveCandidates[0].gameId,candidate.gameId);
  detail.reserveQueryChanged({detail:{value:"另一个人"}});
  assert.equal(detail.data.reserveCandidates.length,0);
  detail.reserveQueryChanged({detail:{value:candidate.gameId}});
  await detail.searchReserves();
  routes["/events/42/reserves"]={};
  const tap={currentTarget:{dataset:{id:candidate.playerId}}};
  await Promise.all([detail.addReserve(tap),detail.addReserve(tap)]);
  assert.equal(calls.filter(url=>url==="/events/42/reserves").length,1);
  assert.equal(detail.data.reserveExpanded,false);
  check(detail.data);
  console.log("PASS: organizer search, stale result removal and direct addition without duplicate taps");
  const history=loadPage("records");
  history.onLoad({type:"events"});
  await history.load();
  assert.equal(history.data.items[0].title,"奶茶赛");
  check(history.data);
  routes["/events/reserve-invitations/mine"][0].status="added";
  const invites=loadPage("invitations");
  await invites.load();
  assert.equal(invites.data.items[0].carTitle,"奶茶赛");
  assert.equal(invites.data.items[0].actionable,false);
  assert.equal(invites.data.items[0].label,"管理方添加");
  check(invites.data);
  const templates=loadPage("event-form");
  await templates.loadRules();
  assert.equal(templates.data.rules[1].title,"BO5");
  check(templates.data);
  assert.equal(event.poolFen,12000);
  assert.equal(event.title,"10元奶茶赛");
  assert.deepEqual(calls.filter(url=>!Object.hasOwn(routes,url)),[]);
  console.log("PASS: event display, notice, refresh, sharing, history, invitations and templates without prize data or requests");
})().catch(error=>{console.error(error);process.exitCode=1;});
