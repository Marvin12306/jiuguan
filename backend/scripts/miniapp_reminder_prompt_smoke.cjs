// 前端提醒提示逻辑的回归测试。
//
// 小程序页面跑不了 Node，这里用 Module._load 拦截依赖、mock 全局 wx 和 Page，
// 把 detail/index.js 的页面配置对象取出来直接调用它的方法，验证三件事：
//   1. 未订阅用户按后端 reason 拿到准确提示（没上车 / 没绑微信 / 已满员）
//   2. 未登录时不请求接口（会 401），本地给出提示
//   3. 主动建议的频次控制：同一个车队/赛事只弹一次，force 时必定弹
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

const storage = new Map();
const requests = [];
const dialogs = [];
let requestHandler = () => ({});
let dialogResult = false;
let inTap = false;

global.wx = {
  getStorageSync: key => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: key => storage.delete(key),
  navigateTo: () => {},
  showToast: () => {},
  requestSubscribeMessage: async () => ({})
};

// Page 捕获页面配置对象，供测试直接调用其中的方法。
let page = null;
global.Page = config => { page = config; };

const mockApi = {
  copyGameId: () => {},
  request: async (p, method, data) => {
    requests.push({ path: p, method, data });
    return requestHandler(p, method, data);
  },
  sessionKey: "jiuguan-session",
  carStatus: {},
  eventStatus: {},
  beijingTime: () => "",
  openRecruitingCar: () => {}
};
const mockSync = { watchScores: () => () => {}, versionedRefresh: () => () => {} };
const mockShare = { shareLobby: () => ({}), shareDetail: () => ({}) };
const mockDialog = {
  confirm: async options => {
    dialogs.push(options);
    // Vant 在点击时调用 beforeClose，退场后才 resolve / reject。
    inTap = true;
    try { options.beforeClose?.(dialogResult ? "confirm" : "cancel"); }
    finally { inTap = false; }
    await Promise.resolve();
    if (!dialogResult) throw new Error("cancel");
    return {};
  }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "../../api") return mockApi;
  if (request === "../../score-sync") return mockSync;
  if (request === "../../share-card") return mockShare;
  if (request.includes("vant/dialog")) return { default: mockDialog };
  return originalLoad.apply(this, arguments);
};

// 小程序源码在仓库根的 miniapp/ 下，本脚本在 backend/scripts/。
// 注意：main 分支的 miniapp/ 只有 project.private.config.json，
// 这个脚本只在 release/personal-miniapp 分支上有意义。
require(path.join(__dirname, "..", "..", "miniapp", "pages", "detail", "index.js"));
Module._load = originalLoad;

assert.ok(page, "页面配置应当被 Page() 捕获");

// 造一个最小可用的页面实例：setData 直接写 data，data 用页面的初始值。
function newPage(kind, id) {
  const instance = Object.create(page);
  instance.data = { ...page.data, kind };
  instance.path = `/${kind}/${id}`;
  instance.setData = function (patch) { Object.assign(this.data, patch); };
  instance.detailRevision = 0;
  instance.visibilityGeneration = 0;
  instance.reminderWriteRevision = 0;
  instance.reminderDialogOpen = false;
  return instance;
}

const note = label => console.log(`  ✓ ${label}`);

async function main() {
  console.log("=== 1. 按 reason 给未订阅用户准确提示 ===");
  const cases = [
    ["cars", "not_member", "加入约局后可以订阅微信提醒。"],
    ["events", "not_member", "报名成功后可以订阅开赛提醒。"],
    ["cars", "no_wechat", "绑定微信后可以订阅提醒。"],
    ["cars", "full", "车队已满员，下次记得提前订阅。"],
    // closed 和 unconfigured 不提示：已结束没必要提醒，模板没配是运维问题。
    ["cars", "closed", ""],
    ["events", "unconfigured", ""]
  ];
  for (const [kind, reason, expected] of cases) {
    const p = newPage(kind, "1");
    assert.equal(p.reminderBlockedHint(reason), expected, `${kind}/${reason}`);
  }
  note("五种 reason 的提示文案都正确，closed/unconfigured 不提示");

  console.log("\n=== 2. 未登录时不请求接口 ===");
  storage.clear();
  requests.length = 0;
  const anonymous = newPage("cars", "1");
  await anonymous.loadReminder(0);
  assert.equal(requests.length, 0, "未登录不应发起请求");
  assert.equal(anonymous.data.reminderHint, "登录后可以订阅微信提醒。");
  assert.equal(anonymous.data.reminder, null);
  note("未登录不请求接口，本地提示登录后可以订阅");

  console.log("\n=== 3. 已登录时按后端返回设置提示 ===");
  storage.set("jiuguan-session", "token");
  requests.length = 0;
  requestHandler = () => ({ templateId: null, subscribed: false, kind: null, reason: "not_member" });
  const guest = newPage("cars", "1");
  await guest.loadReminder(0);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, "/cars/1/wechat-reminder");
  assert.equal(guest.data.reminderHint, "加入约局后可以订阅微信提醒。");
  assert.equal(guest.data.reminder.reason, "not_member");
  note("已登录时请求接口，并按 reason 设置提示");

  console.log("\n=== 4. 主动建议的频次控制 ===");
  storage.clear();
  storage.set("jiuguan-session", "token");
  requestHandler = () => ({ templateId: "tpl", subscribed: false, kind: "full" });
  dialogResult = false; // 用户点「暂不」
  dialogs.length = 0;

  const first = newPage("cars", "7");
  await first.loadReminder(0);
  await first.suggestReminder(false);
  assert.equal(dialogs.length, 1, "首次进入应当建议一次");
  note("首次进入未订阅的车队会建议一次");

  // 同一个车队再进一次：已经提示过，不再弹。
  const second = newPage("cars", "7");
  await second.loadReminder(0);
  await second.suggestReminder(false);
  assert.equal(dialogs.length, 1, "同一个车队不应重复弹窗");
  note("同一个车队再次进入不再弹窗");

  // 换另一个车队：没提示过，应当弹。
  const other = newPage("cars", "8");
  await other.loadReminder(0);
  await other.suggestReminder(false);
  assert.equal(dialogs.length, 2, "另一个车队应当建议一次");
  note("另一个车队独立计数，照常建议");

  // force=true：刚加入成功，即使提示过也要弹。
  await other.suggestReminder(true);
  assert.equal(dialogs.length, 3, "force 时应当忽略已提示记录");
  note("force 时忽略已提示记录（刚加入成功后必定建议）");

  console.log("\n=== 5. 不可订阅或已订阅时不建议 ===");
  dialogs.length = 0;
  requestHandler = () => ({ templateId: null, subscribed: false, kind: null, reason: "not_member" });
  const blocked = newPage("cars", "9");
  await blocked.loadReminder(0);
  await blocked.suggestReminder(false);
  assert.equal(dialogs.length, 0, "没有 templateId 时不应弹窗");
  note("没有 templateId（不可订阅）时不弹窗");

  requestHandler = () => ({ templateId: null, subscribed: true, kind: "full" });
  const subscribed = newPage("cars", "10");
  await subscribed.loadReminder(0);
  await subscribed.suggestReminder(false);
  assert.equal(dialogs.length, 0, "已订阅时不应弹窗");
  note("已订阅时不弹窗");

  console.log("\n=== 6. 赛事弹窗文案 ===");
  dialogs.length = 0;
  // 只清提示记录，保留登录态：清掉 session 会让 loadReminder 直接跳过接口请求。
  storage.clear();
  storage.set("jiuguan-session", "token");
  requestHandler = () => ({ templateId: "tpl", subscribed: false, kind: "event" });
  const eventPage = newPage("events", "11");
  await eventPage.loadReminder(0);
  await eventPage.suggestReminder(false);
  assert.equal(dialogs.length, 1);
  // confirmAction 把文案放在 message 字段。
  assert.match(dialogs[0].message, /^赛事开赛时，微信会通知你。/);
  assert.match(dialogs[0].message,/总是保持以上选择，不再询问/);
  note("赛事用开赛文案，不是开打文案");

  dialogResult = true;
  for (const kind of ["cars","events"]) {
    const p = newPage(kind, 23);
    const key = "jiuguan-reminder-suggested-"+kind+"-23";
    const option = {templateId:"tpl",subscribed:false,kind:kind==="cars"?"full":"event"};
    p.data.reminder=option;
    const taps=[];
    let posts=0;
    wx.requestSubscribeMessage=async ({tmplIds})=>{
      taps.push(inTap);
      assert.deepEqual(tmplIds,["tpl"]);
      return {tpl:"accept"};
    };
    requestHandler=(url,method)=>{
      if(method!=="POST") return option;
      assert.equal(url,"/"+kind+"/23/wechat-reminder");
      posts++;
    };
    await p.suggestReminder(true);
    assert.deepEqual(taps,[true]);
    assert.equal(posts,1);
    assert.equal(p.data.reminder.subscribed,true);
    assert.equal(storage.get(key),true);
    note(kind+" 首次点击同步授权并登记一次");

    const retry=newPage(kind,23);
    retry.data.reminder=option;
    const accept=wx.requestSubscribeMessage;
    wx.requestSubscribeMessage=async()=>{throw {errCode:10003}};
    await retry.suggestReminder(true);
    assert.match(retry.data.reminderError,/10003/);
    assert.equal(storage.has(key),false);
    assert.equal(posts,1);
    await retry.loadReminder(0);
    assert.match(retry.data.reminderError,/10003/);
    wx.requestSubscribeMessage=accept;
    const send=requestHandler;
    requestHandler=()=>{throw new Error("登记超时")};
    await retry.suggestReminder(false);
    assert.equal(retry.data.reminderAuthorized,true);
    assert.match(retry.data.reminderError,/登记超时/);
    await retry.loadReminder(0);
    requestHandler=send;
    await retry.subscribeReminder();
    assert.deepEqual(taps,[true,true]);
    assert.equal(posts,2);
    assert.equal(retry.data.reminder.subscribed,true);
    note(kind+" 授权失败可再次提示，登记失败无需重复授权");

    const reject=newPage(kind,24);
    reject.data.reminder=option;
    let calls=0;
    wx.requestSubscribeMessage=async()=>{calls++;return {tpl:"reject"}};
    await reject.suggestReminder(false);
    await reject.suggestReminder(false);
    assert.equal(calls,1);
    assert.equal(posts,2);
    note(kind+" 拒绝后不重复提示，不发登记请求");
  }
  for(const [settings,expected] of [
    [{mainSwitch:false,itemSettings:{tpl:"accept"}},"off"],
    [{itemSettings:{tpl:"reject"}},"reject"],
    [{itemSettings:{tpl:"ban"}},"ban"],
    [{itemSettings:{tpl:"accept"}},"accept"],
    [{itemSettings:{other:"accept"}},""],
    [null,""]
  ]) {
    const pref=newPage("cars",31);
    let sends=0,auth=0;
    dialogResult=false;
    wx.getSetting=async opts=>{
      assert.equal(opts.withSubscriptions,true);
      if(!settings) throw Error("unsupported");
      return {subscriptionsSetting:settings};
    };
    wx.requestSubscribeMessage=async()=>{auth++;return {tpl:"accept"}};
    requestHandler=(url,method)=>{
      if(method==="POST") sends++;
      return {templateId:"tpl",kind:"full",subscribed:false};
    };
    dialogs.length=0;
    await pref.loadReminder(0);
    assert.equal(pref.data.reminderPreference,expected);
    await pref.suggestReminder(true);
    assert.equal(dialogs.length,expected?0:1);
    assert.equal(auth+sends,0);
    if(expected==="reject" || expected==="off"){
      wx.openSetting=async()=>{wx.getSetting=async()=>({subscriptionsSetting:{itemSettings:{tpl:"accept"}}})};
      await pref.openReminderSettings();
      assert.equal(pref.data.reminderPreference,"accept");
      assert.equal(auth+sends,0);
    }
    if(pref.data.reminderPreference==="accept"){
      await pref.subscribeReminder();
      assert.equal(auth,1);
      assert.equal(sends,1);
    }
  }
  note("记住选择、主开关、设置返回、模板隔离及读取失败降级");
  console.log("\n=== 结论 ===");
  console.log("PASS: 未订阅用户能拿到准确提示，主动建议有频次控制，赛事与车队文案区分正确");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
