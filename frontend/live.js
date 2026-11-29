const root = document.querySelector("#app");
const notice = document.querySelector("#notice");
let token = sessionStorage.getItem("jiuguan.session") || "";
let me = null;
let loading = false;
let renderVersion = 0;
let scoreSyncVersion = 0;
let scoreSyncRunning = false;
let noticeTimer;
let returnRoute = "";

const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
const nav = (path, label, css = "") => `<a href="#${path}" class="btn ${css}">${label}</a>`;
const action = (name, label, css = "") => `<button type="button" data-action="${name}" class="${css}">${label}</button>`;
const badge = (text, css = "") => `<span class="tag ${css}">${escape(text)}</span>`;
const statusLabel = { recruiting:"招募中", locked:"已锁定", disbanded:"已解散", cancelled:"已取消" };
const date = value => new Intl.DateTimeFormat("zh-CN", {
  timeZone:"Asia/Shanghai", month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit", hourCycle:"h23"
}).format(new Date(value));
const carTime = startsAt => startsAt ? date(startsAt) + " 开打" : "随时开打";
const pageHead = (title, text = "", controls = "") =>
  `<div class="page-head"><div><h1>${escape(title)}</h1><p>${escape(text)}</p></div><div class="actions">${controls}</div></div>`;

function storeSession(value) {
  token = value;
  if (value) sessionStorage.setItem("jiuguan.session", value);
  else { sessionStorage.removeItem("jiuguan.session"); me = null; }
}

async function api(path, method = "GET", body) {
  const headers = new Headers();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch("/api/v1" + path, {
    method, headers, cache:"no-store", body:body === undefined ? undefined : JSON.stringify(body)
  });
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/auth/")) storeSession("");
    throw new Error(result?.message || ({400:"请检查填写内容",401:"请先登录",403:"当前账号没有权限",404:"记录不存在"}[response.status] ?? "请求失败，请重试"));
  }
  return result;
}

function showNotice(text, error = false) {
  notice.textContent = text;
  notice.toggleAttribute("data-error", error);
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 4500);
}

function shell(content) {
  root.innerHTML = `<div class="live-shell"><div class="tavern-backdrop" aria-hidden="true"></div><header class="live-header">
    <a class="brand" href="#cars"><span class="brand-mark" aria-hidden="true"><span>✦</span></span><span>来酒馆喝一杯吧<small>国服酒馆战棋</small></span></a>
    <nav aria-label="主导航">${nav("cars","组队大厅","quiet")}${nav("events","赛事大厅","quiet")}${nav(me?"me":"login",me?escape(me.displayName):"登录","quiet")}</nav>
    </header><main>${content}</main></div>`;
}

function identityForm(register = false) {
  const title = register ? "创建酒馆账号" : "欢迎回到酒馆";
  return `<section class="auth-layout" aria-labelledby="auth-heading">
    <div class="auth-art"><div class="auth-art-copy"><span class="eyebrow">国服酒馆战棋</span><h2>来酒馆喝一杯吧</h2><p>找搭子，约一局，记录你的战绩。</p></div></div>
    <div class="auth-panel">
      <nav class="auth-tabs" aria-label="账号操作"><a href="#login" ${register?"":'aria-current="page"'}>登录</a><a href="#register" ${register?'aria-current="page"':""}>注册</a></nav>
      <div class="auth-heading"><h1 id="auth-heading">${title}</h1><p>${register?"战网 ID 将用作你的社群昵称。":"使用你的酒馆账号登录。"}</p></div>
      <form data-form="${register?"register":"login"}" class="auth-form">
        <label>用户名<input name="username" autocomplete="username" placeholder="输入用户名" pattern="[A-Za-z0-9_]{4,40}" title="4 至 40 个字母、数字或下划线" aria-describedby="${register?"username-hint":"auth-error"}" required></label>
        ${register?'<small id="username-hint">4 至 40 个字母、数字或下划线。</small><label>战网 ID<input name="gameId" autocomplete="nickname" placeholder="麦芽#2026" pattern="[^#\\s]+#[0-9]+" title="格式为昵称#数字编号，例如 麦芽#2026" aria-describedby="battletag-hint auth-error" maxlength="100" required></label><small id="battletag-hint">请输入完整的战网 ID，包含 # 后的数字编号。</small>':""}
        <div class="password-field"><label for="auth-password">密码</label><div class="password-input">
          <input id="auth-password" name="password" type="password" minlength="10" maxlength="72" placeholder="${register?"至少 10 个字符":"输入密码"}" autocomplete="${register?"new-password":"current-password"}" aria-describedby="auth-error" required>
          <button type="button" class="quiet password-toggle" data-action="password-toggle" aria-controls="auth-password" aria-pressed="false">显示密码</button>
        </div></div>
        <p class="auth-error" id="auth-error" role="alert" hidden></p>
        <button type="submit" class="primary auth-submit" data-idle="${register?"注册并登录":"登录酒馆"}">${register?"注册并登录":"登录酒馆"}</button>
      </form>
      <a href="#cars" class="auth-back">← 返回组队大厅</a>
    </div></section>`;
}

const caseStatus={pending:"待处理",investigating:"核查中",resolved:"已处理",dismissed:"已驳回"};
const caseKinds={result_appeal:"成绩异议",content_report:"内容举报"};

function submitCase(type,id) {
  const appeal=type==="event";
  return `<details class="panel"><summary>${appeal?"提交成绩异议":"举报此邀约"}</summary>
    <form class="stack reward-form" data-form="new-case" data-target-type="${type}" data-target-id="${id}">
    <label>${appeal?"异议说明":"举报原因"}<textarea name="description" required maxlength="2000" placeholder="${appeal?"填写桌次、局次及需要核对的名次":"说明需要核查的内容"}"></textarea></label>
    <div class="actions"><button>提交给平台管理员</button>${nav("me/cases","我的反馈","quiet")}</div></form></details>`;
}

async function cases() {
  if(!me) return identityForm();
  const records=await api("/me/cases");
  return pageHead("我的反馈","查看我提交的举报、异议和处理结论。",nav("me","返回个人资料","quiet"))+
    `<div class="stack">${records.map(record=>{
      const target=record.targetType==="event"?"events/":"cars/";
      const open=["pending","investigating"].includes(record.status);
      return `<article class="panel"><div class="score-title"><h2>${escape(caseKinds[record.kind])} · ${escape(record.targetTitle)}</h2>${badge(caseStatus[record.status],open?"dim":"good")}</div>
        <p class="muted">${date(record.createdAt)}</p>
        <p class="event-instructions">${escape(record.description)}</p>
        ${record.resolution?`<p class="note event-instructions">处理结论：${escape(record.resolution)}</p>`:""}
        <div class="actions">${nav(target+record.targetId,"查看原记录","quiet")}</div></article>`;
    }).join("")||'<section class="panel"><p>暂无反馈记录。</p></section>'}</div>`;
}

const inviteStatus={pending:"待回应",accepted:"已接受",declined:"已拒绝",revoked:"已撤回",expired:"已失效"};
function inviteRows(records,received) {
  return records.length?records.map(invite=>`<div class="row"><div><strong>${escape(received?invite.carTitle:invite.invitee)}</strong><br><small>${received?escape(invite.inviter)+" 邀请你 · "+carTime(invite.startsAt):""}</small></div>
    <div class="actions">${badge(inviteStatus[invite.status],invite.status==="accepted"?"good":"dim")}
    ${received?nav("cars/"+invite.carId,"查看车队","quiet"):""}${received&&invite.status==="pending"?action("invite-accept:"+invite.id,"接受邀请","primary")+action("invite-decline:"+invite.id,"拒绝","quiet"):""}</div></div>`).join(""):"<p>暂无邀请记录。</p>";
}
async function invitationInbox() {
  if(!me) return identityForm();
  const records=await api("/cars/invitations/mine");
  return pageHead("我的邀请","接受邀请后，将加入车队并进入当前局名单。",nav("me","返回个人资料","quiet"))+
    `<section class="panel">${inviteRows(records,true)}</section>`;
}
function invitationPanel(records,canSend) {
  return `<section class="panel"><h2>定向邀请</h2>${canSend?`<form class="stack reward-form" data-form="send-invite">
    <label>受邀玩家的战网 ID<input name="gameId" placeholder="麦芽#2026" maxlength="100" required></label>
    <div class="actions"><button class="primary">发送邀请</button></div></form>`:"<p>开放招募后可以发出新邀请。</p>"}${inviteRows(records,false)}</section>`;
}

function performanceMetrics(result) {
  return [["累计积分",result.points],["场均分",result.games?(result.points/result.games).toFixed(2):"—"],
    ["已确认局数",result.games],["第一名",result.wins],["前四次数",result.topFour]];
}

function profileStatCard(title,metrics) {
  return `<section class="panel profile-stat-card"><h2>${title}</h2>
    <dl>${metrics.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>
  </section>`;
}

async function profile() {
  const stats=await api("/me/stats");
  return pageHead("我的资料", "", nav("me/cars","我的进行中车队","quiet")+nav("me/invitations","我的邀请","quiet")+nav("me/cases","我的反馈","quiet")+action("logout","退出登录")) +
    `<div class="stack profile-layout">
      <div class="profile-stat-grid">
        ${profileStatCard("日常车队",[["组队次数",stats.carsJoined],...performanceMetrics(stats.casual)])}
        ${profileStatCard("赛事战绩",[["参赛场次",stats.eventsPlayed],...performanceMetrics(stats.competition)])}
      </div>
      <p class="muted profile-stat-note">积分、场均分和名次仅统计已确认的单局。组队次数按加入过的车队去重，包含不足八人的邀约。参赛场次按有已确认成绩的赛事去重。</p>
      <section class="panel live-form"><h2>战网 ID</h2><p>战网 ID 同时用作社群昵称。</p>
        <form data-form="game-id" class="stack"><label>国服游戏 ID<input name="gameId" value="${escape(me.gameId)}" maxlength="100" placeholder="麦芽#2026" required></label>
        <div class="actions"><button class="primary">保存</button></div></form>
      </section>
    </div>`;
}

function createCar() {
  return pageHead("发起约局","锁车时按实际人数判断，满 8 人才开放报分。",nav("cars","返回大厅")) +
    `<section class="panel live-form"><form data-form="create" class="form-grid">
    <label class="full">邀约名称<input name="title" maxlength="160" required></label>
    <label>开打时间（选填，北京时间）<input name="startsAt" type="datetime-local"><small>留空表示随时开打。</small></label>
    <label class="full">语音偏好<select name="voicePreference"><option value="any">不限</option><option value="preferred">希望开麦</option><option value="off">无需开麦</option></select></label>
    <label class="full">邀约说明（选填）<textarea name="notes" maxlength="4000"></textarea></label>
    <div class="actions full"><button class="primary">发布邀约</button></div></form></section>`;
}

function lockedCarsPanel(cars) {
  return `<section class="my-locked-cars" aria-labelledby="locked-cars-title">
    <div class="section-head"><h2 id="locked-cars-title">我的进行中车队</h2></div>
    ${cars.length?`<div class="cards live-card-list">${cars.map(car=>`<a class="card car-card locked-card" href="#cars/${car.id}">
      <div class="car-card-status">${badge("已锁车","good")}<small>${car.captainId===me.id?"队长":"成员"}</small></div>
      <h3>${escape(car.title)}</h3><div class="cardfoot"><small>${carTime(car.startsAt)} · ${car.memberCount} 人</small><strong>${car.memberCount===8?"查看并报分":"查看车队"} <span aria-hidden="true">→</span></strong></div>
    </a>`).join("")}</div>`:'<p class="hall-empty">你还没有已锁车的队伍。</p>'}</section>`;
}

async function myLockedCars() {
  if(!me) return identityForm();
  return lockedCarsPanel(await api("/cars/mine/locked"));
}

async function hall() {
  const [cars,locked] = await Promise.all([api("/cars"),me?api("/cars/mine/locked"):[]]);
  return `<section class="hero hall-hero"><div><span class="eyebrow">国服酒馆战棋 · 单排</span><h1>组队大厅</h1><p>找人一起开打，满八人锁车可登记战绩。</p><div class="actions">${nav("cars/new","发起约局","primary")}</div></div><div class="hero-art" aria-hidden="true"></div></section>
    ${me?lockedCarsPanel(locked):""}
    <section class="recruiting-cars" aria-labelledby="recruiting-title">
      <div class="section-head"><h2 id="recruiting-title">正在招募</h2></div>
      ${cars.length?`<div class="cards live-card-list">${cars.map(car =>
        `<a class="card car-card recruiting-card" href="#cars/${car.id}">
          <div class="car-card-status">${badge(car.memberCount>=car.capacity?"已满员":"招募中",car.memberCount>=car.capacity?"dim":"good")}<small>${carTime(car.startsAt)}</small></div>
          <h3>${escape(car.title)}</h3>${car.notes?`<p>${escape(car.notes)}</p>`:""}
          <div class="car-capacity"><span>上车人数</span><strong>${car.memberCount} / ${car.capacity}</strong></div>
          <progress class="tavern-progress" value="${car.memberCount}" max="${car.capacity}" aria-label="上车人数"></progress>
        </a>`).join("")}</div>`:'<p class="hall-empty">暂无开放招募的车队。</p>'}
    </section>`;
}

const eventStatus = {registration_open:"报名中",draw_blocked:"待处理",drawn:"已分桌",running:"进行中",results_public:"成绩已公示",completed:"已结束",cancelled:"已取消"};
const yuan = fen => "¥" + (Number(fen)/100).toLocaleString("zh-CN",{maximumFractionDigits:2});
function fen(value) {
  if (!value) return 0;
  const [whole,fraction=""] = value.split(".");
  return Number(whole)*100+Number(fraction.padEnd(2,"0"));
}

async function eventHall() {
  const events = await api("/events");
  return `<section class="event-stage"><div class="event-stage-copy"><h1>赛事大厅</h1><p>玩家自建单排赛事，报名截止后系统自动分桌。</p>
      <div class="actions">${nav("events/new","创建赛事","primary")}${nav("events/templates","赛制模板","quiet")}</div></div></section>`+
    `<div class="cards live-card-list">${events.length?events.map(event=>`<a class="card event-card" href="#events/${event.id}">
    <div class="event-card-top"><span class="card-emblem" aria-hidden="true">♜</span>${badge(eventStatus[event.status]||event.status,event.status==="registration_open"?"good":"dim")}</div>
    <div><h3>${escape(event.title)}</h3><p>${escape(event.template)}</p></div><div class="card-dates"><span><small>开赛</small><strong>${date(event.startsAt)}</strong></span><span><small>报名截止</small><strong>${date(event.signupClosesAt)}</strong></span></div>
    <div class="cardfoot"><span class="amount">${yuan(event.poolFen)}</span><small>${event.confirmed}/${event.capacity} 人 · 候补 ${event.waiting}</small></div></a>`).join(""):'<p class="muted">暂无社群赛事。</p>'}</div>`;
}

async function createEvent() {
  const rules=await api("/event-rule-templates");
  return pageHead("创建赛事","国服单排 · 报名截止后自动抽签",nav("events","返回赛事大厅"))+
    `<section class="panel live-form"><form data-form="create-event" class="form-grid">
    <label class="full">赛事名称<input name="title" maxlength="160" required></label>
    <label>参赛人数<input name="capacity" type="number" min="8" max="256" value="16" required></label>
    <label>赛制模板<select name="templateId">${rules.map(rule=>`<option value="${rule.id}">${escape(rule.title)}</option>`).join("")}</select></label>
    <label>报名截止（北京时间）<input name="signupClosesAt" type="datetime-local" required></label>
    <label>开赛时间（北京时间）<input name="startsAt" type="datetime-local" required></label>
    <label class="full">比赛说明<textarea name="instructions" maxlength="8000" required></textarea></label>
    <label class="full">初始奖金（人民币，可选）<input name="initial" type="number" min="0" max="1000000" step="0.01"></label>
    <div class="actions full"><button class="primary">发布赛事</button></div></form></section>`;
}

function eventHistory(history) {
  if (!history?.length) return "";
  return `<section class="panel event-history"><h2>各轮战绩与积分</h2>
    <p>仅统计主办方已确认的成绩。积分相同按各局最佳名次、最后一局名次依次排序。</p>
    ${history.map(table=>`<details class="history-round" data-event-history="${table.stage}-${table.table}">
      <summary>第 ${table.stage} 轮 · 第 ${table.table} 桌</summary>
      <ol class="event-standings">${table.standings.map(row=>`<li>
        <div class="event-standing-head"><strong>${row.place}. ${escape(row.name)}</strong>
          ${row.advanced===true?badge("已晋级","good"):row.advanced===false?badge("未晋级","dim"):""}
          <strong class="score-points">${row.points} 分</strong></div>
        <ul class="event-game-results">${row.games.map(game=>`<li>第 ${game.game} 局 · 第 ${game.rank} 名 · +${game.points} 分</li>`).join("")}</ul>
      </li>`).join("")}</ol>
    </details>`).join("")}</section>`;
}

function eventScores(board) {
  const history=eventHistory(board.history);
  if (board.results.length) {
    return `<section class="panel"><h2>最终排名</h2>${board.results.map(row=>`<div class="score-entry"><div class="score-player"><span class="rank-medal">${row.rank}</span><strong>${escape(row.name)}</strong></div><strong class="score-points">${row.points} 分</strong></div>`).join("")}</section>`+history;
  }
  if (!board.desks.length) return history;
  const desks=[...board.desks].sort((a,b)=>Number(b.myTable)-Number(a.myTable));
  return `<section class="panel event-report"><h2>第 ${board.stageNo} 轮 · 比赛报分</h2>
    <p>${board.gameLimit?`本轮每桌 ${board.gameLimit} 局`:`本桌有人累计达到 ${board.pointsThreshold} 分后结算`}。每局名次自动保存，主办方确认后才能进入下一局。</p>
    ${desks.map((desk,index)=>{
      const canEdit=desk.seats.some(seat=>seat.editable);
      const registered=desk.seats.filter(seat=>seat.rank).length;
      const seats=[...desk.seats].sort((a,b)=>Number(b.mine)-Number(a.mine));
      const current=desk.complete?0:desk.nextGame;
      const games=Array.from({length:board.gameLimit??(desk.complete?desk.nextGame-1:desk.nextGame)},(_,index)=>{
        const number=index+1;
        const status=number<desk.nextGame?"已确认":number===current&&desk.open?"登记中":"待开始";
        return `<li data-state="${status}" ${number===current?'aria-current="step"':""}>第 ${number} 局 <small>${status}</small></li>`;
      }).join("");
      return `<details class="event-desk" data-score-desk="${desk.id}" ${desk.myTable||index===0&&board.organizer?"open":""}>
        <summary><strong>第 ${desk.number} 桌</strong>${desk.myTable?badge("我的桌","good"):""}<small>${desk.complete?"本桌已完成":`第 ${current} 局`}</small></summary>
        <ol class="event-game-steps" aria-label="本桌局次">${games}</ol>
        ${desk.complete?"":`<div class="event-report-body">
          ${!desk.open?"<p>开赛后可登记本局名次。</p>":desk.myTable||board.organizer?`<div class="score-progress"><div class="car-capacity"><span>第 ${current} 局登记进度</span><strong>${registered} / ${seats.length}</strong></div><progress class="tavern-progress" value="${registered}" max="${seats.length}" aria-label="本局登记进度"></progress></div>`:""}
          <div class="score-entries">${seats.map(seat=>`<div class="score-entry ${seat.mine?"event-own-seat":""}">
            <div class="event-seat-name"><strong>${escape(seat.name)}</strong>${seat.mine?badge("我","good"):""}</div>
            ${seat.editable?scoreInput({playerId:seat.id,displayName:seat.name,rank:seat.rank},seat.occupiedRanks,{desk:desk.id,game:current}):seat.rank?`<small>第 ${seat.rank} 名</small>`:desk.open&&(desk.myTable||board.organizer)?"<small>待登记</small>":""}
          </div>`).join("")}</div>
          ${canEdit&&board.organizer?`<div class="actions score-actions"><button class="primary" data-action="event-confirm:${desk.id}:${current}" ${registered===seats.length?"":"disabled"}>确认第 ${current} 局成绩</button></div>`:""}
        </div>`}
      </details>`;
    }).join("")}</section>`+history;
}

function eventRewards(plan) {
  const states={pending:"待发放",issued:"已发放",exception:"异常"};
  const description=item=>item.kind==="cash"?yuan(item.amountFen):escape(item.goodsName)+" × "+item.quantity;
  return `<section class="panel"><div class="score-title"><h2>奖励分配与发放</h2>${badge(plan.locked?"方案已锁定":"方案未锁定",plan.locked?"good":"dim")}</div>
    <p>已分配奖金 ${yuan(plan.allocatedFen)}。主办方在线下发放，系统登记状态。</p>
    ${plan.items.length&&!plan.locked&&!plan.editable&&plan.organizer?'<p class="note">本场方案未在开赛前锁定，系统不会生成发放记录。</p>':""}
    ${plan.items.length?plan.items.map(item=>`<div class="row"><div><strong>第 ${item.rank} 名 · ${description(item)}</strong>${item.sponsor?`<br><small>${escape(item.sponsor)} 提供</small>`:""}</div>${plan.editable?action("reward-remove:"+item.id,"移除","danger"):""}</div>`).join(""):"<p>暂无奖励方案。</p>"}
    ${plan.editable?`<details class="history-round"><summary>添加现金奖励</summary><form class="form-grid reward-form" data-form="reward-item" data-kind="cash">
      <label>奖励名次<input name="rank" type="number" min="1" max="8" required></label>
      <label>人民币金额<input name="amount" type="number" min="0.01" max="1000000" step="0.01" required></label>
      <div class="actions full"><button>添加现金奖励</button></div></form></details>
      <details class="history-round"><summary>添加实物奖品</summary><form class="form-grid reward-form" data-form="reward-item" data-kind="goods">
      <label>奖励名次<input name="rank" type="number" min="1" max="8" required></label>
      <label>数量<input name="quantity" type="number" min="1" max="10000" value="1" required></label>
      <label class="full">奖品名称<input name="goodsName" maxlength="160" required></label>
      <label class="full">赞助方（选填）<input name="sponsor" maxlength="160"></label>
      <div class="actions full"><button>添加实物奖品</button></div></form></details>
      <div class="actions score-actions">${action("reward-lock","锁定奖励方案","primary")}</div>`:""}
    ${plan.payouts.length?`<div class="section-head"><h3>发放清单</h3></div>${plan.payouts.map(payout=>`<div class="row"><div><strong>第 ${payout.rank} 名 · ${escape(payout.name)}</strong><br><small>${description(payout)}</small></div>${badge(states[payout.status],payout.status==="issued"?"good":"dim")}</div>
      ${plan.organizer&&payout.status!=="issued"?`<form class="form-grid reward-form" data-form="reward-payout" data-payout="${payout.id}"><label>发放状态<select name="status">${Object.entries(states).map(([value,label])=>`<option value="${value}" ${value===payout.status?"selected":""}>${label}</option>`).join("")}</select></label><label>备注（选填）<input name="note" value="${escape(payout.note)}" maxlength="1000"></label><div class="actions full"><button>保存发放状态</button></div></form>`:""}`).join("")}`:""}
    </section>`;
}

function cancellationPanel(event, detail, organizer) {
  if(event.status==="cancelled") return `<section class="panel"><h2>赛事已取消</h2>
    <p class="event-instructions">${escape(detail.cancellationReason||"主办方已取消本场比赛。")}</p></section>`;
  if(!organizer||!["registration_open","draw_pending","draw_blocked","drawn"].includes(event.status)) return "";
  return `<details class="panel"><summary>取消赛事</summary><form data-form="event-cancel" class="stack reward-form">
    <label>取消原因<textarea name="reason" maxlength="500" required placeholder="原因将在赛事页公开"></textarea></label>
    <div class="actions"><button class="danger">确认取消赛事</button></div></form></details>`;
}

function eventDraws(detail) {
  const rounds=detail.rounds;
  return `<section class="panel event-draws"><h2>各轮分桌</h2>
    ${detail.drawIssue?`<p class="note">${escape(detail.drawIssue)}</p>`:""}
    ${rounds.length?[...rounds].reverse().map((round,index)=>`<details class="event-draw-round" data-draw-round="${round.number}" ${index===0?"open":""}>
      <summary><strong>第 ${round.number} 轮</strong> <small>${round.tables.length} 桌 · ${round.complete?"已结算":"已分桌"}</small></summary>
      <div class="event-draw-grid">${round.tables.map(table=>`<section class="event-draw-table">
        <header><h3>第 ${table.number} 桌</h3>${badge(table.advanceCount?`前 ${table.advanceCount} 晋级`:"决赛")}</header>
        <ol>${table.seats.map(seat=>`<li><span class="seat-number">${seat.number}</span><strong>${escape(seat.displayName)}</strong>${seat.advanced===true?badge("已晋级","good"):seat.advanced===false?badge("未晋级","dim"):""}</li>`).join("")}</ol>
      </section>`).join("")}</div>
    </details>`).join(""):detail.drawIssue?"":"<p>报名截止后自动公布抽签结果。</p>"}
  </section>`;
}

function eventScoreSections(detail,board) {
  return eventScores(board)+eventDraws(detail);
}

async function eventDetail(id) {
  const path="/events/"+id;
  const [detail,sponsors,board,rewards]=await Promise.all([api(path),api(path+"/sponsors"),api(path+"/scores"),api(path+"/rewards")]);
  const event=detail.event;
  const open=event.status==="registration_open"&&Date.now()<Date.parse(event.signupClosesAt);
  const joined=["confirmed","waitlisted"].includes(detail.myRegistration);
  const cancelled=event.status==="cancelled";
  const sponsorStatus={confirmed:"已确认",pending:"待确认",rejected:"已关闭",refunded:"已退款"};
  const refundable=sponsors.filter(item=>item.kind==="additional"&&item.status==="confirmed")
    .reduce((sum,item)=>sum+item.amountFen,0);
  const cancellation=cancellationPanel(event,detail,rewards.organizer);
  const canAppeal=me&&["running","results_public","completed"].includes(event.status)&&detail.myRegistration==="confirmed";
  return pageHead(event.title,`${event.template} · ${eventStatus[event.status]||event.status} · ${date(event.startsAt)} 开赛`,
    (open?action(joined?"event-withdraw":"event-join",joined?"取消报名":event.confirmed>=event.capacity?"加入候补":"报名参赛","primary"):"")+
    action("retry","刷新","quiet")+nav("events","返回大厅","quiet"))+
    `<div class="grid event-detail-grid" data-event="${id}">
      <div class="stack event-main-column">
        ${cancelled?cancellation:""}
        <div class="stack" data-score-sync>${eventScoreSections(detail,board)}</div>
        ${canAppeal?submitCase("event",id):""}
      </div>
      <div class="stack event-support-column">
        <section class="panel event-summary"><h2>赛事说明</h2><p class="event-instructions">${escape(event.instructions)}</p>
          <dl class="event-facts">
            <div><dt>主办方</dt><dd>${escape(event.organizer)}</dd></div>
            <div><dt>报名截止</dt><dd>${date(event.signupClosesAt)}</dd></div>
            <div><dt>正式报名</dt><dd>${event.confirmed} / ${event.capacity} 人</dd></div>
            <div><dt>候补</dt><dd>${event.waiting} 人</dd></div>
            ${joined?`<div><dt>我的报名</dt><dd>${badge(detail.myRegistration==="confirmed"?"已报名":"候补中","good")}</dd></div>`:""}
          </dl>
        </section>
      <section class="panel event-prize-pool"><div class="event-pool-total"><h2>${cancelled?"待登记退款":"人民币奖金池"}</h2><strong>${yuan(cancelled?refundable:event.poolFen)}</strong></div>
      <details class="event-pool-details"><summary>${cancelled?"查看退款记录":"查看赞助与登记"}</summary>
      <p>${cancelled?"上方为尚未登记退款的追加赞助总额。主办方完成线下退款后登记。":"赞助只做登记，主办方确认到账后计入奖金池。"}</p>
      ${sponsors.filter(sponsor=>!cancelled||sponsor.kind==="additional").map(sponsor=>`<div class="row"><div><strong>${escape(sponsor.name)}</strong><br><small>${cancelled&&sponsor.status==="confirmed"?"待退款":sponsorStatus[sponsor.status]}</small></div><div class="actions">${yuan(sponsor.amountFen)}${sponsor.canConfirm?action("sponsor-confirm:"+sponsor.id,"确认到账","quiet"):""}${sponsor.canRefund?action("sponsor-refund:"+sponsor.id,"登记退款","quiet"):""}</div></div>`).join("")}
      ${cancelled||rewards.locked||Date.now()>=Date.parse(event.startsAt)?"<p>赞助登记已结束。</p>":me?`<form data-form="sponsor" class="stack"><label>追加赞助（人民币）<input type="number" name="amount" min="0.01" max="1000000" step="0.01" required></label><label><span><input type="checkbox" name="anonymous"> 匿名展示</span></label><label>留言（选填）<input name="note" maxlength="500"></label><button class="primary">登记赞助</button></form>`:nav("login","登录后登记赞助","quiet")}</details></section>
      ${eventRewards(rewards)}
      ${cancelled?"":cancellation}
      </div>
    </div>`;
}

function templateExample(item, finalRule) {
  const qualifier=number=>({
    title:`第 ${number} 轮`,
    tables:number===1?4:2,
    rule:`每桌 ${item.regularGames} 局 · 前 ${item.advancePerTable} 晋级`
  });
  const rounds=item.singleTable?[]:[qualifier(1),qualifier(2)];
  rounds.push({title:item.singleTable?"单桌赛":"决赛",tables:1,rule:finalRule});
  return `<figure class="template-example">
    <figcaption>${item.singleTable?"8 人单桌示例":"32 人晋级示例"}</figcaption>
    <ol class="template-flow">${rounds.map(round=>`<li>
      <h4>${round.title} <small>${round.tables*8} 人</small></h4>
      <div class="template-tables">${Array.from({length:round.tables},(_,index)=>`<span>第 ${index+1} 桌 · 8 人</span>`).join("")}</div>
      <p>${round.rule}</p>
    </li>`).join("")}</ol>
  </figure>`;
}

async function templates() {
  const values = await api("/event-rule-templates");
  return pageHead("赛事赛制模板","选择模板，查看分桌、晋级和决赛结算方式。",nav("events","返回赛事大厅","quiet")) +
    `<div class="stack template-list">${values.map(item=>{
      const finalRule=item.finalKind==="points_threshold"?`有人累计达到 ${item.finalThreshold} 分，本局确认后结算`:`打满 ${item.finalGames} 局后按累计积分排名`;
      const qualifier=item.singleTable?"8 人一桌，直接排名":`常规轮每桌 ${item.regularGames} 局 · 前 ${item.advancePerTable} 晋级`;
      return `<article class="panel"><h2>${escape(item.title)}</h2><p>${qualifier}</p>
        <details class="template-details"><summary>查看赛制与晋级示例</summary>
          ${templateExample(item,finalRule)}
          <h3>赛制介绍</h3>
          <ul>
            <li>${item.singleTable?"报名截止后，8 位选手进入同一桌。":`报名截止后系统随机分桌，常规轮每桌打 ${item.regularGames} 局，积分排名前 ${item.advancePerTable} 的选手进入下一轮，晋级选手重新随机分桌，直至剩下 8 人决赛。`}</li>
            <li>${item.singleTable?"结算":"决赛"}规则：${finalRule}。</li>
            <li>第 1 至第 8 名依次得 9、7、6、5、4、3、2、1 分。同分时逐项比较各局由好到差的名次，再比较最后一局名次。</li>
          </ul>
        </details>
      </article>`;
    }).join("")}</div>`;
}

function scoreInput(score,occupied,event) {
  return `<details class="rank-picker" name="${event?"event":"car"}-rank-picker" data-player="${score.playerId}" ${event?`data-desk="${event.desk}" data-game="${event.game}"`:""}>
    <summary aria-label="${escape(score.displayName)}的名次，${score.rank?`当前第 ${score.rank} 名`:"待登记"}">
      <span>${score.rank?`第 ${score.rank} 名`:"选名次"}</span><span class="rank-chevron" aria-hidden="true"></span>
    </summary>
    <div class="rank-choices" role="group" aria-label="${escape(score.displayName)}的可选名次">
      ${Array.from({length:8},(_,index)=>{
        const rank=index+1;
        const taken=occupied.includes(rank)&&score.rank!==rank;
        return `<button type="button" class="rank-choice" data-pick-rank="${rank}" aria-label="第 ${rank} 名${taken?"，已占用":""}" aria-pressed="${score.rank===rank}" ${taken?"disabled":""}>${rank}</button>`;
      }).join("")}
    </div>
  </details>`;
}

async function carDetail(id, scoreOnly=false) {
  const [detail, history] = await Promise.all([api("/cars/" + id), api("/cars/" + id + "/history")]);
  const { car, members, currentRound, scores, scoringEnabled } = detail;
  const captain = me?.id === car.captainId;
  const invitations = captain&&!scoreOnly ? await api("/cars/"+id+"/invitations") : [];
  const member = members.some(person => person.id === me?.id);
  const active = car.status === "recruiting" || car.status === "locked";
  const confirmed = currentRound.status === "confirmed";
  const duplicates = new Set(scores.map(score=>score.rank).filter(rank=>rank && scores.filter(s=>s.rank===rank).length > 1));
  const registered = scores.filter(score=>score.rank).length;
  const canConfirm = scores.length > 0 && registered === scores.length && !duplicates.size;
  const actions = [
    active && !member && car.status === "recruiting" ? action("join","加入约局","primary") : "",
    active && member && !captain ? action("leave","退出约局") : "",
    active && captain && !scoringEnabled ? action("disband","解散车队","danger") : "",
    active && captain ? action(car.status==="locked"?"reopen":"lock",car.status==="locked"?"开放招募":"锁车") : "",
  ].join("");
  return pageHead(car.title,`${carTime(car.startsAt)} · ${statusLabel[car.status]} · ${car.memberCount}/${car.capacity} 人`,actions+action("retry","刷新成绩","quiet")+nav("cars","返回大厅","quiet")) +
    `<div class="score-layout" data-car="${id}" data-round="${currentRound.id}">
      <div class="stack" data-score-sync>${scoringEnabled&&active?`<section class="panel current-score"><div class="score-title"><h2>第 ${currentRound.number} 局</h2>${badge(confirmed?"已确认":"登记中",confirmed?"good":"dim")}</div>
      <p>${confirmed?"本局成绩已结算。":member?"选择名次后自动保存，同车成员可同步查看。":"开放局的成绩由车队成员共同登记。"}</p>
      ${!confirmed&&scores.length?`<div class="score-progress"><div class="car-capacity"><span>名次登记进度</span><strong>${registered} / ${scores.length}</strong></div><progress class="tavern-progress" value="${registered}" max="${scores.length}" aria-label="名次登记进度"></progress></div>`:""}
      <div class="score-entries">${scores.map(score=>`<div class="score-entry"><div class="score-player"><span class="rank-medal" data-rank="${score.rank??""}" aria-label="${score.rank?`第 ${score.rank} 名`:"待登记"}">${score.rank??"–"}</span><div><strong>${escape(score.displayName)}</strong><small>${confirmed?`+${score.points} 分`:duplicates.has(score.rank)?"名次重复":score.rank?"已登记":"待登记"}</small></div></div>${active&&member&&!confirmed?scoreInput(score,scores.filter(other=>other.playerId!==score.playerId&&other.rank).map(other=>other.rank)):""}</div>`).join("")}</div>
      ${active&&captain?`<div class="actions score-actions">${confirmed?action("next","开始下一局","primary")+action("disband","解散车队","danger"):`<button data-action="confirm" class="primary" ${canConfirm?"":"disabled"}>确认本局成绩</button>`}</div>`:""}</section>`:`<section class="panel"><h2>${car.status==="locked"?"日常约车":"成绩登记"}</h2><p>${!active?"车队已结束。":car.status==="locked"?"锁车时未满 8 人，无需登记成绩。":"满 8 人并锁车后才开放成绩登记。"}</p></section>`}
      ${scoringEnabled||history.length?`<section class="panel"><h2>历史积分</h2>${history.length?history.map(score=>`<div class="row"><strong>${escape(score.displayName)}</strong><small>第 ${score.roundNo} 局 · 第 ${score.rank} 名 · +${score.points} 分</small></div>`).join(""):"<p>暂无已确认战绩。</p>"}</section>`:""}</div>
      <div class="stack"><aside class="panel live-roster"><h2>本车阵容</h2>${members.map(person=>`<div class="row"><div><strong>${escape(person.displayName)}</strong><br><small>${person.id===car.captainId?"队长":"成员"}</small></div>${active&&captain&&person.id!==me.id?action("remove:"+person.id,"移出","danger"):""}</div>`).join("")}</aside>${captain?invitationPanel(invitations,car.status==="recruiting"):""}${me?submitCase("car",id):""}</div>
    </div>`;
}

function requireGameId() {
  if (me?.gameId) return true;
  returnRoute = location.hash.slice(1) || "cars";
  location.hash = me ? "me" : "login";
  showNotice(me ? "请先登记国服游戏 ID" : "登录后可回到当前页面");
  return false;
}
function resumeRoute() {
  const route = returnRoute || "cars";
  returnRoute = "";
  location.hash = route;
}

async function render() {
  const version = ++renderVersion;
  const route = location.hash.slice(1) || "cars";
  root.dataset.page = route.split("/")[0];
  shell('<p class="muted" role="status">加载中…</p>');
  try {
    if (token && !me) {
      try { me = await api("/me"); } catch (error) { if (token) throw error; }
    }
    let html;
    if (route === "login" || route === "register") html = me ? await profile() : identityForm(route === "register");
    else if (route === "me") html = me ? await profile() : identityForm();
    else if (route === "me/cars") html = await myLockedCars();
    else if (route === "me/cases") html = await cases();
    else if (route === "me/invitations") html = await invitationInbox();
    else if (route === "cars/new") { if (!requireGameId()) return; html = createCar(); }
    else if (/^cars\/\d+$/.test(route)) html = await carDetail(route.split("/")[1]);
    else if (route === "events") html = await eventHall();
    else if (route === "events/templates") html = await templates();
    else if (route === "events/new") { if (!requireGameId()) return; html = await createEvent(); }
    else if (/^events\/\d+$/.test(route)) html = await eventDetail(route.split("/")[1]);
    else html = await hall();
    if (version === renderVersion) shell(html);
  } catch (error) {
    if (version === renderVersion) {
      shell(pageHead("暂时无法加载", error.message, action("retry","重试")+nav("cars","返回大厅")));
    }
  }
}

async function perform(work, form) {
  if (loading) return;
  loading = true;
  root.setAttribute("aria-busy", "true");
  const errorBox = form?.querySelector(".auth-error");
  const submit = errorBox ? form.querySelector("[type=submit]") : null;
  if (errorBox) {
    errorBox.hidden = true;
    submit.disabled = true;
    submit.textContent = form.dataset.form === "register" ? "正在注册…" : "正在登录…";
  }
  try { await work(); }
  catch (error) {
    if (errorBox) { errorBox.textContent = error.message; errorBox.hidden = false; }
    else showNotice(error.message, true);
  }
  finally {
    loading = false;
    root.removeAttribute("aria-busy");
    if (submit) { submit.disabled = false; submit.textContent = submit.dataset.idle; }
  }
}

root.addEventListener("submit", event => {
  const form = event.target;
  const type = form.dataset.form;
  if (!type) return;
  event.preventDefault();
  perform(async () => {
    const data = Object.fromEntries(new FormData(form));
    if (type === "register" || type === "login") {
      if (type === "register") await api("/auth/register","POST",data);
      const session = await api("/auth/login","POST",{username:data.username,password:data.password});
      storeSession(session.token);
      me = await api("/me");
      if (me.gameId) resumeRoute();
      else location.hash = "me";
      await render();
    } else if (type === "game-id") {
      me = await api("/me/game-id","PUT",{gameId:data.gameId.trim()});
      showNotice("游戏 ID 已保存");
      if (returnRoute) resumeRoute();
      await render();
    } else if (type === "create") {
      if (!requireGameId()) return;
      const result = await api("/cars","POST",{...data,startsAt:data.startsAt?new Date(data.startsAt+":00+08:00").toISOString():null});
      location.hash = "cars/" + result.car.id;
    } else if (type === "send-invite") {
      const car=form.closest("[data-car]").dataset.car;
      await api("/cars/"+car+"/invitations","POST",{gameId:data.gameId.trim()});
      showNotice("邀请已发送");
      await render();
    } else if (type === "new-case") {
      const {targetType,targetId}=form.dataset;
      const path=targetType==="event"?"/events/"+targetId+"/appeals":"/cars/"+targetId+"/reports";
      await api(path,"POST",{description:data.description});
      showNotice("反馈已提交");
      location.hash="me/cases";
    } else if (type === "event-cancel") {
      if (!window.confirm("取消赛事后将停止报名、抽签和赞助登记。确认取消？")) return;
      const event = form.closest("[data-event]").dataset.event;
      await api("/events/"+event+"/cancel","POST",{reason:data.reason});
      showNotice("赛事已取消");
      await render();
    } else if (type === "create-event") {
      if (!requireGameId()) return;
      const result = await api("/events","POST",{title:data.title,instructions:data.instructions,capacity:Number(data.capacity),
        templateId:Number(data.templateId),initialFen:fen(data.initial),
        startsAt:new Date(data.startsAt+":00+08:00").toISOString(),
        signupClosesAt:new Date(data.signupClosesAt+":00+08:00").toISOString()});
      location.hash = "events/" + result.event.id;
    } else if (type === "sponsor") {
      const event = form.closest("[data-event]").dataset.event;
      form.dataset.requestKey ||= crypto.randomUUID();
      await api("/events/"+event+"/sponsors","POST",{amountFen:fen(data.amount),anonymous:data.anonymous==="on",
        note:data.note,requestKey:form.dataset.requestKey});
      showNotice("赞助已登记，等待主办方确认");
      await render();
    } else if (type === "reward-item" || type === "reward-payout") {
      const event = form.closest("[data-event]").dataset.event;
      const path = "/events/"+event+"/rewards";
      if (type === "reward-item") {
        const kind=form.dataset.kind;
        await api(path,"POST",{rank:Number(data.rank),kind,...(kind==="cash"?{amountFen:fen(data.amount)}:
          {goodsName:data.goodsName,quantity:Number(data.quantity),sponsor:data.sponsor||null})});
      } else {
        if (data.status==="issued"&&!window.confirm("确认已在线下发放这项奖励？")) return;
        await api(path+"/payouts/"+form.dataset.payout,"PUT",data);
      }
      showNotice("奖励记录已保存");
      await render();
    }
  }, form);
});

root.addEventListener("click", event => {
  const choice = event.target.closest("[data-pick-rank]");
  if (choice) {
    const picker = choice.closest(".rank-picker");
    if (loading || choice.getAttribute("aria-pressed")==="true") return;
    const {player,desk,game}=picker.dataset;
    const event=picker.closest("[data-event]")?.dataset.event;
    const car=picker.closest("[data-car]")?.dataset;
    const path=event?`/events/${event}/scores/desks/${desk}/games/${game}/seats/${player}`:
      `/cars/${car.car}/rounds/${car.round}/players/${player}`;
    saveRank(path,Number(choice.dataset.pickRank),()=>{
      picker.open=false;
      picker.querySelector("summary").focus();
    });
    return;
  }
  const control = event.target.closest("[data-action]");
  if (!control) return;
  if (control.dataset.action === "password-toggle") {
    const password = root.querySelector("#auth-password");
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    control.textContent = show ? "隐藏密码" : "显示密码";
    control.setAttribute("aria-pressed", String(show));
    return;
  }
  perform(async () => {
    const command = control.dataset.action;
    if (command === "retry") { await render(); return; }
    if (command === "logout") {
      await api("/auth/logout","POST");
      storeSession("");
      location.hash = "cars";
      await render();
      return;
    }
    if (command.startsWith("invite-")) {
      const [intent,id]=command.split(":");
      const accept=intent==="invite-accept";
      await api("/cars/invitations/"+id+(accept?"/accept":"/decline"),"POST");
      showNotice(accept?"已加入车队":"已拒绝邀请");
      await render();
      return;
    }
    if (command.startsWith("reward-")) {
      const event = root.querySelector("[data-event]").dataset.event;
      const path = "/events/"+event+"/rewards";
      if (command==="reward-lock") {
        if (!window.confirm("锁定后将停止追加赞助和修改分配。确认锁定？")) return;
        await api(path+"/lock","POST");
      } else await api(path+"/"+command.split(":")[1],"DELETE");
      await render();
      return;
    }
    if (command.startsWith("event-") || command.startsWith("sponsor-confirm:") || command.startsWith("sponsor-refund:")) {
      if (command.startsWith("event-") && !requireGameId()) return;
      const event = root.querySelector("[data-event]").dataset.event;
      if (command.startsWith("sponsor-refund:")) {
        if (!window.confirm("确认这笔追加赞助已在线下全额退回？")) return;
        await api("/events/"+event+"/sponsors/"+command.split(":")[1]+"/refund","POST",{});
        showNotice("退款已登记");
      } else if (command.startsWith("sponsor-confirm:"))
        await api("/events/"+event+"/sponsors/"+command.split(":")[1]+"/confirm","POST");
      else if (command.startsWith("event-confirm:")) {
        const [,desk,game]=command.split(":");
        await api(`/events/${event}/scores/desks/${desk}/games/${game}/confirm`,"POST");
        showNotice("本局成绩已确认");
        await syncScores(true);
        return;
      } else await api("/events/"+event+"/registration",command==="event-join"?"POST":"DELETE");
      await render();
      return;
    }
    if (!requireGameId()) return;
    const {car,round} = root.querySelector("[data-car]").dataset;
    const path = "/cars/" + car;
    if (command === "join") await api(path+"/join","POST");
    else if (command === "leave") await api(path+"/members/"+me.id,"DELETE");
    else if (command.startsWith("remove:")) await api(path+"/members/"+command.split(":")[1],"DELETE");
    else if (command === "lock" || command === "reopen") await api(path+"/recruitment","PUT",{locked:command==="lock"});
    else {
      if (command === "disband" && !window.confirm("解散车队？已确认的战绩会保留。")) return;
      await api(path+"/rounds/"+round+"/"+command,"POST");
    }
    await render();
  });
});

async function syncScores(force=false) {
  const current = root.querySelector("[data-score-sync]");
  const event = root.querySelector("[data-event]")?.dataset.event;
  const car = root.querySelector("[data-car]");
  if (!current || (!event&&!car) || (!force&&(loading||scoreSyncRunning||document.hidden))) return;
  const version = ++scoreSyncVersion;
  scoreSyncRunning = true;
  try {
    const fragment=document.createElement("template");
    if(event) {
      const path="/events/"+event;
      const [detail,board]=await Promise.all([api(path),api(path+"/scores")]);
      fragment.innerHTML=eventScoreSections(detail,board);
    } else {
      fragment.innerHTML=await carDetail(car.dataset.car,true);
    }
    if(version!==scoreSyncVersion || current!==root.querySelector("[data-score-sync]") || (!force&&loading)) return;
    const replacement=event?fragment.content:fragment.content.querySelector("[data-score-sync]");
    if (!replacement) return;
    for(const history of current.querySelectorAll("[data-event-history][open]")) {
      const next=replacement.querySelector(`[data-event-history="${history.dataset.eventHistory}"]`);
      if(next) next.open=true;
    }
    for(const round of current.querySelectorAll("[data-draw-round]")) {
      const next=replacement.querySelector(`[data-draw-round="${round.dataset.drawRound}"]`);
      if(next) next.open=round.open;
    }
    for(const desk of current.querySelectorAll("[data-score-desk]")) {
      const next=replacement.querySelector(`[data-score-desk="${desk.dataset.scoreDesk}"]`);
      if(next) next.open=desk.open;
    }
    const openPicker=current.querySelector(".rank-picker[open]");
    if(openPicker) {
      const nextPicker=replacement.querySelector(rankPickerSelector(openPicker));
      if(nextPicker) nextPicker.open=true;
    }
    const focused=document.activeElement;
    const focusedPicker=focused?.closest(".rank-picker");
    const nextHtml=event?Array.from(replacement.children,child=>child.outerHTML).join(""):replacement.innerHTML;
    if((event?Array.from(current.children,child=>child.outerHTML).join(""):current.innerHTML)!==nextHtml) {
      current.replaceChildren(...replacement.childNodes);
      if(focusedPicker) {
        const picker=current.querySelector(rankPickerSelector(focusedPicker));
        const choice=focused.dataset.pickRank&&picker?.querySelector(`[data-pick-rank="${focused.dataset.pickRank}"]:enabled`);
        (choice||picker?.querySelector("summary"))?.focus({preventScroll:true});
      }
    }
    if(car) car.dataset.round=fragment.content.querySelector("[data-car]").dataset.round;
  } catch (error) {
    if(force) throw error;
  } finally {
    if(version===scoreSyncVersion) scoreSyncRunning=false;
  }
}

function rankPickerSelector(picker) {
  const {player,game}=picker.dataset;
  return `.rank-picker[data-player="${player}"]`+(game?`[data-game="${game}"]`:"");
}

function saveRank(path, rank, onSaved) {
  perform(async()=>{
    try {
      await api(path,"PUT",{rank});
      onSaved?.();
      showNotice("名次已自动保存");
    } catch (error) {
      showNotice(error.message,true);
    } finally {
      await syncScores(true);
    }
  });
}
setInterval(syncScores,1800);

window.addEventListener("hashchange", render);
render();
