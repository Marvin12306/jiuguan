// 回归「未登录看不到任何页面」这条门禁。
//
// 小程序页面跑不了 Node，这里用 Module._load 拦截依赖、mock 全局 wx 和 Page，
// 把各页面的配置对象取出来直接调用生命周期，验证四件事：
//   1. 未登录时受保护页面不请求任何接口，改为跳到首页的「我的」登录页
//   2. 被拦下的页面会被记住，登录成功后回到它；过期或退出登录后不再回跳
//   3. 首页未登录时强制停在登录页，不渲染大厅内容，也不显示底部导航
//   4. 已登录时各页面照常加载
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

const root = path.join(__dirname, "..", "..", "miniapp");
const storage = new Map();
const requests = [];
const redirects = [];
let requestHandler = () => ({});
let currentPages = [];

global.getCurrentPages = () => currentPages;
global.wx = {
  getStorageSync: key => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: key => storage.delete(key),
  redirectTo: options => {
    redirects.push(options.url);
    // 真实环境里 redirectTo 是异步回调的，标志靠回调复位。
    options.success?.();
  },
  navigateTo: () => {},
  setNavigationBarTitle: () => {},
  showToast: () => {},
  login: async () => ({code: "mock-code"}),
  requestSubscribeMessage: async () => ({})
};

// Page 捕获页面配置对象，供测试直接调用其中的方法。
let page = null;
global.Page = config => { page = config; };

const mockApi = {
  copyGameId: () => {},
  request: async (p, method, data) => {
    requests.push({path: p, method, data});
    return requestHandler(p, method, data);
  },
  carStatus: {},
  eventStatus: {},
  beijingTime: () => "",
  openRecruitingCar: () => false
};
const mockSync = {watchScores: () => () => {}, versionedRefresh: () => () => {}};
const mockShare = {shareLobby: () => ({}), shareDetail: () => ({})};
const mockDialog = {confirm: async () => false};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "../../api") return mockApi;
  if (request === "../../score-sync") return mockSync;
  if (request === "../../share-card") return mockShare;
  if (request.includes("vant/dialog")) return {default: mockDialog};
  return originalLoad.apply(this, arguments);
};

// 真实的 api.js：登录判定、跳转和待回页面都要用它的实现来验证，mock 出来的没有意义。
// 只替换 config，接口地址不影响这里测的逻辑。
const realApi = require(path.join(root, "api.js"));
Object.assign(mockApi, {
  sessionKey: realApi.sessionKey,
  saveSession: realApi.saveSession,
  clearSession: realApi.clearSession,
  signedIn: realApi.signedIn,
  requireLogin: realApi.requireLogin,
  takePendingRoute: realApi.takePendingRoute
});

function loadPage(relative) {
  page = null;
  const file = path.join(root, relative);
  delete require.cache[require.resolve(file)];
  require(file);
  assert.ok(page, relative + " 的页面配置应当被 Page() 捕获");
  return page;
}

function newInstance(definition, data = {}) {
  const instance = Object.create(definition);
  instance.data = {...definition.data, ...data};
  instance.setData = function (patch) { Object.assign(this.data, patch); };
  return instance;
}

const note = label => console.log(`  ✓ ${label}`);
const signIn = () => storage.set("jiuguan-session", "token");
const signOut = () => { storage.clear(); };

// 每个页面实例都要有自己的身份：api.js 靠页面实例去重，同一个实例只跳一次。
let pageSerial = 0;
function enterPage(route, options = {}) {
  const instance = {route, options, id: ++pageSerial};
  currentPages = [instance];
  return instance;
}

async function main() {
  console.log("=== 1. 未登录时受保护页面不请求接口，直接跳登录页 ===");
  const protectedPages = [
    ["pages/detail/index.js", {type: "cars", id: "12"}],
    ["pages/leaderboard/index.js", {mode: "casual"}],
    ["pages/records/index.js", {type: "cars"}],
    ["pages/achievements/index.js", {}],
    ["pages/event-form/index.js", {mode: "rules"}],
    ["pages/invitations/index.js", {}]
  ];
  for (const [file, options] of protectedPages) {
    signOut();
    requests.length = 0;
    redirects.length = 0;
    enterPage(file.replace(/\.js$/, "").replace(/^pages/, "/pages"), options);
    const definition = loadPage(file);
    const instance = newInstance(definition);
    if (instance.onLoad) instance.onLoad(options);
    if (instance.onShow) await instance.onShow();
    assert.equal(requests.length, 0, `${file} 未登录不应发起请求`);
    assert.deepEqual(redirects, ["/pages/home/index?tab=me"], `${file} 应跳到登录页`);
  }
  note("六个受保护页面未登录时零请求，并统一跳到登录页");

  console.log("\n=== 2. 已登录时页面照常加载 ===");
  for (const [file, options] of protectedPages) {
    signIn();
    requests.length = 0;
    redirects.length = 0;
    enterPage(file.replace(/\.js$/, "").replace(/^pages/, "/pages"), options);
    requestHandler = () => ({rows: [], items: [], rules: [], seasons: []});
    const definition = loadPage(file);
    const instance = newInstance(definition);
    if (instance.onLoad) instance.onLoad(options);
    if (instance.onShow) await instance.onShow();
    assert.deepEqual(redirects, [], `${file} 已登录不应跳转`);
  }
  note("已登录时六个页面都不跳转");

  console.log("\n=== 3. 首页未登录时强制停在登录页 ===");
  signOut();
  requests.length = 0;
  const home = loadPage("pages/home/index.js");
  const anonymous = newInstance(home, {tab: "cars"});
  anonymous.onLoad({});
  await anonymous.load();
  assert.equal(anonymous.data.tab, "me", "未登录应停在「我的」页签");
  assert.equal(anonymous.data.authed, false);
  assert.equal(requests.length, 0, "未登录不应请求大厅数据");
  assert.deepEqual(anonymous.data.items, []);
  note("首页未登录时不请求大厅，强制停在登录页");

  console.log("\n=== 4. 首页未登录时点别的页签也回登录页 ===");
  requests.length = 0;
  anonymous.openTab("events");
  await Promise.resolve();
  assert.equal(anonymous.data.tab, "me");
  assert.equal(anonymous.data.error, "请先登录");
  assert.equal(requests.length, 0);
  note("点赛事页签被挡回登录页，且不请求数据");

  console.log("\n=== 5. 首页已登录时照常加载大厅 ===");
  signIn();
  requests.length = 0;
  requestHandler = () => ([{id: 1, title: "车1", capacity: 8, memberCount: 3}]);
  const signed = newInstance(home, {tab: "cars"});
  signed.onLoad({});
  await signed.load();
  assert.equal(signed.data.tab, "cars");
  assert.equal(signed.data.authed, true);
  assert.equal(signed.data.items.length, 1);
  note("已登录时组队大厅正常加载");
  assert.equal(signed.data.canCreateCar,false,"未知权限时不显示发车入口");
  requestHandler = (p, method) => {
    if (p === "/me") return {canCreateCar:true};
    if (method === "POST") return {car:{id:"18"}};
    return [];
  };
  await signed.load();
  assert.equal(signed.data.canCreateCar,true);
  await signed.createCar();
  assert.equal(requests.filter(r=>r.method==="POST" && r.path==="/cars").length,1);
  requestHandler = p => p==="/me" ? {canCreateCar:false} : [];
  const loading=signed.load();
  assert.equal(signed.data.canCreateCar,false,"刷新期间不能沿用上一个账号的权限");
  await loading;
  assert.equal(signed.data.canCreateCar,false);
  await signed.createCar();
  assert.equal(requests.filter(r=>r.method==="POST").length,1,"受限玩家不能直接触发发车请求");
  await signed.openTab("events");
  assert.equal(signed.data.canCreateCar,false);
  note("发车入口跟随账号权限，正常发车不受影响");

  console.log("\n=== 6. 底部导航只在登录后出现 ===");
  const wxml = require("node:fs").readFileSync(path.join(root, "pages/home/index.wxml"), "utf8");
  assert.match(wxml, /<view wx:if="\{\{authed\}\}" class="mini-nav">/);
  assert.ok(wxml.includes("tab === 'cars' && canCreateCar"));
  assert.doesNotMatch(wxml, /赛制模[板版]|pages\/event-form/);
  note("底部导航由 authed 控制，赛事大厅不再展示赛制模板按钮");

  console.log("\n=== 7. 登录成功后回到被拦下的页面 ===");
  signOut();
  redirects.length = 0;
  const gated = newInstance(home, {tab: "me"});
  gated.onLoad({tab: "me"});
  storage.set("jiuguan-pending-route", {route: "/pages/detail/index?type=cars&id=12", at: Date.now()});
  requestHandler = () => ({token: "fresh-token", needsGameId: false, needsPassword: false});
  await gated.wechatLogin({});
  assert.deepEqual(redirects, ["/pages/detail/index?type=cars&id=12"]);
  assert.equal(storage.get("jiuguan-session"), "fresh-token");
  assert.equal(storage.get("jiuguan-pending-route"), undefined, "回跳后应清掉待回页面");
  note("微信登录成功后回到被拦下的页面");

  console.log("\n=== 8. 没有待回页面时留在当前页 ===");
  signOut();
  redirects.length = 0;
  const fresh = newInstance(home, {tab: "me"});
  fresh.onLoad({tab: "me"});
  requestHandler = () => ({token: "fresh-token"});
  await fresh.authenticate({detail: {value: {username: "tester", password: "password123"}}});
  assert.deepEqual(redirects, []);
  assert.equal(fresh.data.authed, true);
  note("没有待回页面时登录后留在首页");

  console.log("\n=== 结论 ===");
  console.log("PASS: 未登录时所有页面都不可看，登录后回到原页面");
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => { Module._load = originalLoad; });
