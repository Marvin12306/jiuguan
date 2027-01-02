import { aiAdminPage, eventAiPanel, bindTavernAi, refreshTavernAi } from "./tavern-ai.js";
import { eventConsole, bindConsole, restoreConsole } from "./event-console.js";
import { operations, bindOperations } from "./operations.js";
import { poolAmount, poolLedger, poolPage, poolPaging, poolStatistics, poolTotals, poolYuan } from "./prize-pool-ui.js";
import { confirmAction } from "./dialog-ui.js";
import { bindReserveSearch, reservePicker, submitReserve } from "./event-reserves.js";
import { bindRoundScheduleFields, readRoundSchedule, roundScheduleFields, scheduleChart, cutoffControls, reductionMessage } from "./event-round-schedule.js";

const root = document.querySelector("#app");
bindTavernAi(root,api,showNotice,true);
bindReserveSearch(root);
bindRoundScheduleFields(root);
const notice = document.querySelector("#notice");
let token = sessionStorage.getItem("jiuguan.session") || "";
let me = null;
let renderVersion = 0;
let noticeTimer;
let loading = false;

const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
const nav = (path, label, css = "") => `<a href="#${path}" class="btn ${css}">${label}</a>`;
const action = (name, label, css = "") => `<button type="button" data-action="${name}" class="${css}">${label}</button>`;
const badge = (text, css = "") => `<span class="tag ${css}">${escape(text)}</span>`;
const statusLabel = { recruiting:"招募中", locked:"已锁定", disbanded:"已解散", cancelled:"已取消" };
const date = value => new Intl.DateTimeFormat("zh-CN", {
  timeZone:"Asia/Shanghai", month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit", hourCycle:"h23"
}).format(new Date(value));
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

const eventStatus = {registration_open:"报名中",draw_pending:"待分桌",draw_blocked:"分桌受阻",drawn:"已分桌",running:"进行中",results_public:"成绩已公示",completed:"已结束",cancelled:"已取消"};
const caseStatus={pending:"待处理",investigating:"核查中",resolved:"已处理",dismissed:"已驳回"};
const caseKinds={result_appeal:"成绩异议",content_report:"内容举报"};
let caseFilters={status:"",kind:""};


function shell(content) {
  root.innerHTML=`<div class="live-shell admin-shell"><header class="live-header">
    <a class="brand" href="#admin"><span class="brand-mark" aria-hidden="true">✦</span><span>酒馆运营后台</span></a>
    ${me?`<div class="actions"><span>${escape(me.displayName)}</span>${nav("admin/password","修改密码","quiet")}${action("logout","退出登录","quiet")}</div>`:""}
  </header><main>${content}</main></div>`;
  refreshTavernAi(root);
}

function loginForm() {
  return `<section class="panel admin-login"><h1>管理员登录</h1>
    <form class="stack" data-form="login">
      <label>用户名或战网 ID<input name="username" autocomplete="username" maxlength="100" required></label>
      <label>密码<input name="password" type="password" autocomplete="current-password" required></label>
      <p role="alert" class="auth-error" hidden></p>
      <button class="primary">登录后台</button>
    </form>
  </section>`;
}

const adminSections={overview:"运营概览",players:"玩家管理",cars:"车队管理",events:"赛事管理",seasons:"赛季管理",pool:"公共奖金池",ai:"AI 管理",cases:"举报与异议",audit:"操作记录"};

function adminShell(section, content) {
  return '<div class="admin-context"><span>运营管理</span><h1>'+adminSections[section]+'</h1></div>'+
    `<div class="admin-layout"><nav class="panel admin-nav" aria-label="后台导航">
      ${Object.entries(adminSections).map(([key,label])=>`<a href="#admin${key==="overview"?"":"/"+key}" ${key===section?'aria-current="page"':""}>${label}</a>`).join("")}
    </nav><div class="stack admin-content">${content}</div></div>`;
}

const playersStatus={active:"正常",restricted:"受限",closed:"已关闭"};
const auditKinds={ai:"AI 服务",player:"玩家",car:"车队",event:"赛事",moderation_case:"反馈"};
const auditActions={
  "ai.settings":"调整 AI 服务",
  "event.details_updated":"修改赛事",
  "event.reserve_invited":"邀请赛事替补",
  "event.reserve_added":"直接添加赛事替补",
  "event.reserve_accepted":"接受替补邀请",
  "event.reserve_declined":"拒绝替补邀请",
  "player.status_updated":"变更账号状态",
  "player.permissions_updated":"修改用户权限",
  "admin.password_reset":"重置玩家密码",
  "car.moderation_cancelled":"关闭车队",
  "car.idle_disbanded":"系统自动解散",
  "admin.password_changed":"修改管理员密码",
  "event.cancelled":"取消赛事",
  "event.absent_removed":"移除未参赛选手",
  "event.game_confirmed":"确认比赛成绩",
  "event.absent_replaced":"安排候补补位",
  "event.organizer_changed":"更换主办方",
  "event.community_pool_requested":"申请公共池划拨",
  "event.community_pool_request_confirmed":"确认公共池划拨申请",
  "event.community_pool_request_rejected":"驳回公共池划拨申请",
  "event.community_pool_allocated":"公共池划拨到账",
  "moderation.case_updated":"处理反馈"
};

function auditList(entries) {
  if(!entries.length) return "<p>暂无符合条件的操作记录。</p>";
  return `<ol class="admin-audit-list">${entries.map(entry=>{
    const paths={player:"players",car:"cars",event:"events"};
    const target=entry.targetType==="ai"?nav("admin/ai","AI 管理","quiet"):paths[entry.targetType]&&/^\d+$/.test(entry.targetId)?
      nav(`admin/${paths[entry.targetType]}/${entry.targetId}`,escape(entry.targetName),"quiet"):escape(entry.targetName);
    const statuses={player:playersStatus,car:statusLabel,event:eventStatus,moderation_case:caseStatus}[entry.targetType]||{};
    const transition=entry.beforeStatus&&entry.afterStatus?
      ` · ${escape(statuses[entry.beforeStatus]||entry.beforeStatus)} → ${escape(statuses[entry.afterStatus]||entry.afterStatus)}`:"";
    const details=[];
    const adminLabel=value=>["1","true"].includes(value)?"平台管理员":"普通玩家";
    if(entry.beforeAdministrator!=null&&entry.afterAdministrator!=null)
      details.push(adminLabel(entry.beforeAdministrator)+" → "+adminLabel(entry.afterAdministrator));
    if(entry.stageNumber!=null) details.push(`第 ${entry.stageNumber} 轮`);
    if(entry.tableNumber!=null) details.push(`第 ${entry.tableNumber} 桌`);
    if(entry.gameNumber!=null) details.push(`第 ${entry.gameNumber} 局`);
    if(entry.seatNumber!=null) details.push(`座位 ${entry.seatNumber}`);
    if(entry.withdrawnPlayer) details.push(entry.replacementPlayer
      ? entry.withdrawnPlayer+" → "+entry.replacementPlayer : entry.withdrawnPlayer);
    return `<li><div class="admin-audit-title"><strong>${escape(auditActions[entry.action]||entry.action)}</strong>
      <span class="tag">${escape(auditKinds[entry.targetType]||entry.targetType)}</span></div>
      <div class="admin-audit-target">${target}</div>
      <small>${date(entry.occurredAt)} · ${escape(entry.actor||"系统维护")}${transition}</small>
      ${details.length?`<p class="admin-audit-reason">${escape(details.join(" · "))}</p>`:""}
      ${entry.reason?`<p class="admin-audit-reason">${escape(entry.reason)}</p>`:""}</li>`;
  }).join("")}</ol>`;
}

function adminPagination(page,hasNext,pageLink) {
  return `<div class="actions admin-pagination">${page>1?nav(pageLink(page-1),"上一页","quiet"):""}<span>第 ${page} 页</span>${hasNext?nav(pageLink(page+1),"下一页","quiet"):""}</div>`;
}

async function auditPage(params) {
  const kind=params.get("kind")||"";
  const page=Number(params.get("page")||1);
  const operation=params.get("action")||"";
  const q=params.get("q")||"";
  const target=params.get("target")||"";
  const filters={kind,action:operation,q,target};
  const data=await api("/admin/audit?"+new URLSearchParams({...filters,page}));
  return adminShell("audit",`<section class="panel"><h2>操作记录</h2>
    ${target?`<div class="actions"><span class="tag">${escape(auditKinds[kind]||kind)} #${escape(target)}</span>${nav("admin/audit","查看全部操作","quiet")}</div>`:""}
    <form class="admin-search admin-audit-filters" data-form="audit-search" data-kind="${escape(kind)}" data-target="${escape(target)}">
      <label>关键词<input name="q" value="${escape(q)}" maxlength="160" placeholder="对象、操作者、编号或原因"></label>
      <label>记录类型<select name="kind" ${target?"disabled":""}><option value="">全部类型</option>
        ${Object.entries(auditKinds).map(([value,label])=>`<option value="${value}" ${kind===value?"selected":""}>${label}</option>`).join("")}
      </select></label>
      <label>操作<select name="action"><option value="">全部操作</option>
        ${Object.entries(auditActions).map(([value,label])=>`<option value="${value}" ${operation===value?"selected":""}>${label}</option>`).join("")}
      </select></label><button class="primary">筛选</button>
      ${operation||q||kind&&!target?nav(target?"admin/audit?"+new URLSearchParams({kind,target}):"admin/audit","清除筛选","quiet"):""}
    </form>
    ${auditList(data.entries)}
    ${adminPagination(page,data.hasNext,number=>"admin/audit?"+new URLSearchParams({...filters,page:number}))}
  </section>`);
}

function playerLoginLabels(player) {
  return [
    player.webPassword?badge("网页密码","good"):"",
    player.wechatBound?badge("微信已绑定","good"):"",
    !player.webPassword&&!player.wechatBound?badge("暂无登录方式","dim"):""
  ].join("");
}

async function prizePoolPage(query) {
  const page = poolPage(query);
  const pool = await api("/admin/prize-pool?page="+page);
  const options = pool.events.map(event => `<option value="${escape(event.id)}">${escape(event.title)} · #${escape(event.id)}</option>`).join("");
  const requests = pool.requests.map(item => `<li class="pool-donation">
    <div class="pool-donation-heading">
      <div><strong>${escape(item.eventTitle)}</strong>
        <div class="pool-entry-meta"><span>申请 #${escape(item.id)}</span>
          <span>${escape(item.requester)} · ${date(item.createdAt)}</span></div>
      </div>
      <strong class="pool-entry-amount">${poolYuan(item.amountFen)}</strong>
    </div>
    <div class="actions">
      <button class="primary" data-action="pool-request-approve" data-id="${escape(item.id)}"
        data-title="${escape(item.eventTitle)}" data-amount="${poolYuan(item.amountFen)}">确认划拨</button>
      <button class="quiet" data-action="pool-request-reject" data-id="${escape(item.id)}"
        data-title="${escape(item.eventTitle)}">驳回</button>
    </div>
  </li>`).join("");
  const donations = pool.donations.map(item => `<li class="pool-donation">
    <div class="pool-donation-heading">
      <div><strong>${escape(item.name)}</strong> ${item.anonymous ? badge("对外匿名","dim") : ""}
        <div class="pool-entry-meta"><span>#${escape(item.id)}</span>
          <span>${item.confirmed ? "可划拨 "+poolYuan(item.availableFen) : "待确认到账"}</span></div>
        ${item.note ? `<div class="pool-entry-note">${escape(item.note)}</div>` : ""}
      </div>
      <strong class="pool-entry-amount">${poolYuan(item.amountFen)}</strong>
    </div>
    ${item.confirmed ? (options ? `<details class="pool-allocation">
      <summary>划拨赛事</summary>
      <form class="pool-allocation-form" data-form="pool-allocate" data-id="${escape(item.id)}">
        <label>划拨赛事<select name="eventId" required><option value="">请选择</option>${options}</select></label>
        <label>划拨金额（元）<input name="amount" inputmode="decimal" required></label>
        <button class="primary">确认划拨</button>
        <p class="auth-error" role="alert" hidden></p>
      </form>
    </details>` : "<p class='pool-entry-meta'>暂无可划拨赛事。</p>") : `<form data-form="pool-confirm" data-id="${escape(item.id)}">
      <button class="primary">确认线下到账</button>
    </form>`}
  </li>`).join("");
  return adminShell("pool",`<section class="panel pool-overview">${poolTotals(pool.availableFen,pool.confirmedFen)}</section>
    ${poolStatistics(pool.statistics)}
    <section class="panel pool-admin-donations"><h2>赛事划拨申请</h2>
      <p>主办方创建赛事时申请从公共池划拨的初始奖金。确认后才从奖金池扣款并计入赛事。</p>
      ${requests ? `<ul class="pool-donations">${requests}</ul>` : "<p class='pool-empty'>暂无待处理的划拨申请。</p>"}</section>
    <section class="panel pool-admin-donations"><h2>赞助处理</h2>
      ${donations ? `<ul class="pool-donations">${donations}</ul>` : "<p class='pool-empty'>本页暂无待处理赞助。</p>"}</section>
    <section class="panel pool-ledger-panel"><h2>奖金池流水</h2>${poolLedger(pool.entries,"admin/events")}
      ${poolPaging("admin/pool",page,pool.entries.length===50||pool.donations.length===50||pool.requests.length===50)}</section>`);
}

async function seasonPage() {
  const [seasons,crowns]=await Promise.all([api("/admin/seasons"),api("/admin/crown")]);
  const active=seasons.find(item=>item.endsAt==null);
  return adminShell("seasons",`<section class="panel stack"><h2>赛季管理</h2>
    <p>当前赛季：${active?escape(active.name):"尚未开启"}</p>
    <p>开启新赛季后，后续结算的有效发车计入新赛季。既有排行和历史赛季保留。</p>
    <form class="stack" data-form="switch-season" data-current="${active?.id||"0"}">
      <label>新赛季名称<input name="name" maxlength="80" required></label>
      <p class="auth-error" role="alert" hidden></p>
      <button type="submit" class="primary">开启新赛季</button>
    </form></section>
    ${active?`<section class="panel stack"><h2>王冠争夺战</h2><p>从启用后第一场完整八人局开始统计，切季后自动开启新一季，不补历史。</p>
      ${crowns.some(row=>row.id===active.id)?"本赛季已启用":`<button data-activate-crown="${active.id}" class="primary">启用王冠争夺战</button>`}</section>`:""}
    <section class="panel"><h2>赛季记录</h2>
      ${seasons.length?seasons.map(season=>`<div class="row"><strong>${escape(season.name)}</strong>
        <span>${date(season.startsAt)} 至 ${season.endsAt?date(season.endsAt):"现在"}</span></div>`).join(""):"<p>暂无赛季记录。</p>"}
    </section>`);
}

async function adminPage(route) {
  const [path,query=""]=route.split("?");
  const [,resource,id]=path.split("/");
  const section=resource||"overview";
  if(id) return adminRecord(section,id,new URLSearchParams(query));
  if(section==="ai") return adminShell(section,aiAdminPage());
  if(section==="seasons") return seasonPage();
  if(section==="pool") return prizePoolPage(query);
  if(section==="cases") return adminShell(section,await cases());
  if(section==="audit") return auditPage(new URLSearchParams(query));
  if(section==="overview"){
    const [overview,audit]=await Promise.all([api("/admin/overview"),api("/admin/audit?limit=5")]);
    const metrics=[["players","注册玩家",overview.players],["cars","招募或锁定中的车队",overview.activeCars],
      ["events","报名或进行中的赛事",overview.activeEvents],["cases","待处理反馈",overview.openCases]];
    return adminShell(section,operations("deliveries")+`<section class="panel admin-work-queue" aria-labelledby="admin-work-title">
      <h2 id="admin-work-title">待处理事项</h2>
      <div class="actions">
        ${nav("admin/events?status=draw_blocked",`分桌受阻 · ${overview.blockedEvents} 场`,"quiet")}
        ${nav("admin/cases",`待处理反馈 · ${overview.openCases} 条`,"quiet")}
      </div>
      </section><section aria-labelledby="admin-overview"><h2 id="admin-overview">运营数据</h2>
      <div class="admin-metric-grid">${metrics.map(([key,label,count])=>`<a class="card admin-stat" href="#admin/${key}"><span>${label}</span><strong>${count}</strong><small>${adminSections[key]} →</small></a>`).join("")}</div></section>
      <section class="panel"><div class="score-title"><h2>最近操作</h2>${nav("admin/audit","查看全部","quiet")}</div>${auditList(audit.entries)}</section>`);
  }
  const params=new URLSearchParams(query);
  const search=params.get("q")||"";
  const page=Number(params.get("page")||1);
  const status=params.get("status")||"";
  const playerDirectory=section==="players";
  const login=playerDirectory?params.get("login")||"":"";
  const data=await api("/admin/directory/"+section+"?"+new URLSearchParams({q:search,status,page,login}));
  const labels=section==="players"?playersStatus:
    section==="cars"?statusLabel:{...eventStatus,draft:"草稿",draw_pending:"待分桌"};
  const related={players:"战网 ID",cars:"队长",events:"主办方"}[section];
  const pageLink=number=>`admin/${section}?`+new URLSearchParams({q:search,status,login,page:number});
  return adminShell(section,`<section class="panel"><h2>${adminSections[section]}</h2>
    <form class="admin-search" data-form="admin-search" data-section="${section}">
      <label>搜索<input name="q" value="${escape(search)}" maxlength="160" placeholder="${playerDirectory?"昵称、战网 ID、用户名或编号":`名称、${related}或编号`}"></label>
      <label>状态<select name="status"><option value="">全部状态</option>
        ${Object.entries(labels).map(([value,label])=>`<option value="${value}" ${status===value?"selected":""}>${label}</option>`).join("")}
      </select></label>
      ${playerDirectory?`<label>登录方式<select name="login">${Object.entries({"":"全部",web:"已设网页密码",wechat:"已绑定微信",wechat_only:"仅微信登录"}).map(([value,label])=>`<option value="${value}" ${value===login?"selected":""}>${label}</option>`).join("")}</select></label>`:""}
      <button class="primary">查询</button>${search||status||login?nav("admin/"+section,"清除","quiet"):""}
    </form>
    ${data.entries.length?`<div class="admin-table-wrap" role="region" aria-label="${escape(adminSections[section])}列表，可横向滚动" tabindex="0"><table class="admin-table">
      <thead><tr><th scope="col">编号</th><th scope="col">名称</th><th scope="col">${related}</th>${playerDirectory?'<th scope="col">用户名与登录方式</th>':""}<th scope="col">状态</th><th scope="col">创建时间</th></tr></thead>
      <tbody>${data.entries.map(row=>`<tr><td>${row.id}</td><th scope="row">${nav("admin/"+section+"/"+row.id+"?"+new URLSearchParams({q:search,status,login,page}),escape(row.name),"quiet")}</th>
        <td>${escape(row.relatedName||"—")}</td>${playerDirectory?`<td><div class="admin-player-login">${row.username?`<span>${escape(row.username)}</span>`:""}<div>${playerLoginLabels(row)}</div></div></td>`:""}<td>${badge(labels[row.status]||row.status,"dim")}</td><td>${date(row.createdAt)}</td></tr>`).join("")}</tbody>
    </table></div>`:"<p>没有匹配的记录。</p>"}
    ${adminPagination(page,data.hasNext,pageLink)}
  </section>`);
}

function managementForm(section,id,label,description,status="") {
  return `<details class="panel admin-management"><summary>${label}</summary>
    <p>${description}</p>
    <form class="stack" data-form="management" data-section="${section}" data-id="${id}" data-status="${status}">
      <label>操作原因<textarea name="reason" rows="3" maxlength="500" required></textarea></label>
      <button class="${status==="active"?"primary":"danger"}">${label}</button>
    </form></details>`;
}

function permissionsForm(player) {
  const ownAccount = player.id === me.id;
  return `<details class="panel admin-management"><summary>权限设置</summary>
    <form class="stack" data-form="player-permissions" data-id="${player.id}">
      <label><span><input type="checkbox" name="administrator" ${player.administrator?"checked":""} ${ownAccount?"disabled":""}> 平台管理员 · 可协办赛事</span></label>
      <label>操作原因<textarea name="reason" rows="2" maxlength="500" required></textarea></label>
      <button class="primary">保存权限</button>
    </form></details>`;
}

function resetPasswordForm(id) {
  return `<details class="panel admin-management"><summary>重置密码</summary>
    <p>重置后，玩家需要用新密码重新登录。</p>
    <form class="stack" data-form="player-password" data-id="${id}">
      <label>新密码<input name="newPassword" type="password" autocomplete="new-password" minlength="10" maxlength="72" required></label>
      <label>确认新密码<input name="confirmation" type="password" autocomplete="new-password" minlength="10" maxlength="72" required></label>
      <label>操作原因<textarea name="reason" rows="2" maxlength="500" required></textarea></label>
      <p class="auth-error" role="alert" hidden></p>
      <button class="danger">重置玩家密码</button>
    </form></details>`;
}

function eventEditForm(event,editVersion,open=false) {
  const toBeijingInput=value=>new Date(Date.parse(value)+8*3600000).toISOString().slice(0,16);
  const timeField=(label,name,value,readonly)=>`<label>${label}<input type="datetime-local" name="${name}"
    value="${toBeijingInput(value)}" ${readonly?"readonly":""} required></label>`;
  return `<details class="panel admin-management" id="event-edit-panel" ${open?"open":""}><summary>修改赛事</summary>
    <form class="stack" data-form="event-edit" data-id="${event.id}" data-edit-version="${escape(editVersion)}">
      <label>赛事名称<input name="title" value="${escape(event.title)}" maxlength="160" required></label>
      <label>赛事说明<textarea name="instructions" rows="5" maxlength="8000" required>${escape(event.instructions)}</textarea></label>
      <p>时间按北京时间填写。${event.instantEvent?"即时赛事的时间由系统管理。":event.status==="drawn"?"已分桌，仅可调整开赛时间。":"延后报名截止后，系统会在新截止时间分桌。"}</p>
      ${timeField("报名截止","signupClosesAt",event.signupClosesAt,event.instantEvent||event.status==="drawn")}
      ${timeField("开赛时间","startsAt",event.startsAt,event.instantEvent)}
      <label>修改原因<textarea name="reason" rows="2" maxlength="500" required></textarea></label>
      <p class="auth-error" role="alert" hidden></p>
      <button type="submit" class="primary" data-busy="正在保存…">保存赛事修改</button>
    </form></details>`;
}

function eventOperations(id,board) {
  if (!board?.desks.length && !board?.history.length) return "";
  const form = (operation,desk,seat="") => `data-form="event-${operation}" data-id="${id}"
    data-card-version="${desk.scorecardVersion||""}" data-table-number="${desk.number}" data-desk="${desk.id}" data-game="${desk.nextGame}" data-seat="${seat}"`;
  return `<section class="panel stack" aria-labelledby="event-operations-title">
    <div class="score-title"><h2 id="event-operations-title">赛事处置</h2>${action("retry","刷新成绩","quiet")}</div>
    ${board.waitingForRound?`<p>本轮尚未开赛，计划时间 ${date(board.roundStartsAt)}（北京时间）</p>`:""}
    ${board.desks.map((desk,index) => {
      const reported=desk.seats.filter(seat=>seat.rank).length;
      const ready=reported>0 && reported===desk.seats.length && new Set(desk.seats.map(seat=>seat.rank)).size===reported;
      const status=desk.complete?"已结算":desk.waitingForTables?"等待其他桌确认后换桌":desk.open?`第 ${desk.nextGame} 局 · ${reported}/${desk.seats.length} 人已报分`:"待开赛";
      return `<details class="event-draw-round" data-admin-desk="${id}:${desk.id}" ${index===0?"open":""}>
        <summary>第 ${desk.number} 桌 · ${status}</summary>
        <ul class="event-game-results">${desk.seats.map(seat=>`<li class="admin-score-seat">
          <div><strong>${escape(seat.name)}</strong> ${seat.captain?badge("队长","good"):""}</div>
          ${seat.editable?`<form class="actions" ${form("rank",desk,seat.id)} data-version="${seat.version}" data-previous-rank="${seat.rank??""}">
            <select name="rank" aria-label="${escape(seat.name)}的名次" required>
              <option value="" ${seat.rank?"":"selected"} disabled>选择名次</option>
              ${seat.rank?'<option value="clear">取消已报名次</option>':""}
              ${Array.from({length:8},(_,index)=>index+1).map(rank=>`<option value="${rank}" ${seat.rank===rank?"selected":""}
                ${seat.occupiedRanks.includes(rank)?"disabled":""}>第 ${rank} 名</option>`).join("")}
            </select><button class="quiet">保存名次</button>
            <small class="auth-error" role="alert" hidden></small></form>`:""}
          ${desk.canReplace?`<form ${form("replace",desk,seat.id)} data-name="${escape(seat.name)}">
            <button class="danger">${desk.open?"弃权并补位":"移除或补位"}</button><small class="auth-error" role="alert" hidden></small>
            </form>`:""}
          </li>`).join("")}</ul>
        ${desk.canConfirm?`<form ${form("confirm",desk)} class="stack">
          <button class="primary" ${ready?"":"disabled"}>确认第 ${desk.nextGame} 局成绩</button>
          <small class="auth-error" role="alert" hidden></small></form>`:""}
      </details>`;
    }).join("")}
    ${board.history.length?`<details class="event-draw-round"><summary>已确认成绩</summary>
      ${board.history.map(table=>`<h3 data-admin-history="${table.stage}-${table.table}" tabindex="-1">第 ${table.stage} 轮 · 第 ${table.table} 桌</h3>
        <ul class="event-game-results">${table.standings.map(row=>`<li>
          <strong>${escape(row.name)}</strong> · ${row.points} 分
          <small>${row.games.map(game=>`第 ${game.game} 局第 ${game.rank} 名`).join(" · ")}</small>
        </li>`).join("")}</ul>`).join("")}</details>`:""}
  </section>`;
}

async function adminRecord(section,id,params) {
  const record=await api(`/admin/${section}/${id}`);
  const fromCases=params.get("from")==="cases";
  const directory=new URLSearchParams();
  for(const field of ["q","status","login","page"]) {
    if(params.has(field)) directory.set(field,params.get(field));
  }
  const backPath="admin/"+section+(directory.size?"?"+directory:"");
  const kind={players:"player",cars:"car",events:"event"}[section];
  const back=nav(fromCases?"admin/cases":backPath,fromCases?"返回举报与异议":"返回列表","quiet")
    +nav("admin/audit?"+new URLSearchParams({kind,target:id}),"操作记录","quiet");
  if(section==="players") {
    const player=record;
    const restricted=player.status==="restricted";
    const label=restricted?"恢复账号":"限制账号";
    return adminShell(section,`<section class="panel">${pageHead(player.displayName,`玩家 #${player.id} · ${{active:"正常",restricted:"受限",closed:"已关闭"}[player.status]}`,back)}
      <dl class="admin-player-fields">
        <div><dt>战网 ID</dt><dd>${escape(player.gameId||"未登记")}</dd></div>
        <div><dt>网页用户名</dt><dd>${escape(player.username||"未登记")}</dd></div>
        <div><dt>登录方式</dt><dd>${playerLoginLabels(player)}</dd></div>
        <div><dt>权限</dt><dd>${player.administrator?"平台管理员":"普通玩家"}</dd></div>
        <div><dt>注册时间</dt><dd>${date(player.createdAt)}</dd></div>
      </dl></section>
      ${player.status==="active"?permissionsForm(player)+(!player.administrator?operations("merge",id):""):""}
      ${!player.administrator&&player.status!=="closed"?managementForm(section,id,label,
        restricted?"恢复后，玩家可重新登录。":"限制后，玩家会退出登录，直至解除限制。",restricted?"active":"restricted")+resetPasswordForm(id):""}`);
  }
  const {detail,history,results,scoreboard}=record;
  if(section==="cars") {
    const {car,members}=detail;
    return adminShell(section,`<section class="panel">${pageHead(car.title,`车队 #${car.id} · ${statusLabel[car.status]} · ${car.memberCount}/${car.capacity} 人`,back)}
      <p>${car.startsAt?date(car.startsAt)+" 开打":"随时开打"}</p>
      ${car.notes?`<p class="event-instructions">${escape(car.notes)}</p>`:""}
      <h3>车队成员</h3>${members.length?`<ul>${members.map(member=>`<li>${escape(member.displayName)}${member.id===car.captainId?" · 队长":""}</li>`).join("")}</ul>`:"<p>暂无当前成员。</p>"}
      <h3>已确认成绩</h3>${history.length?`<ul>${history.map(row=>`<li>${escape(row.displayName)} · 第 ${row.roundNo} 局 · 第 ${row.rank} 名 · ${row.points} 分</li>`).join("")}</ul>`:"<p>暂无已确认成绩。</p>"}</section>
      ${operations("scores","cars/"+id)}${["recruiting","locked"].includes(car.status)?managementForm(section,id,"关闭车队","关闭后停止招募，待接受的邀请失效，未确认的本局成绩作废，已确认成绩保留。"):""}`);
  }
  const {event,rounds}=detail;
  const status=eventStatus[event.status]||event.status;
  const canEdit=["registration_open","draw_pending","draw_blocked","drawn"].includes(event.status);
  const controls=back+(canEdit?action("open-event-edit","修改赛事","primary"):"");
  return adminShell(section,`<section class="panel">${pageHead(event.title,`赛事 #${event.id} · ${status}`,controls)}
    <dl class="admin-player-fields">
      <div><dt>主办方</dt><dd>${escape(event.organizer)}</dd></div>
      <div><dt>赛制</dt><dd>${escape(event.template)}</dd></div>
      <div><dt>报名截止</dt><dd>${date(event.signupClosesAt)}</dd></div>
      <div><dt>开赛</dt><dd>${date(event.startsAt)}</dd></div>
      <div><dt>正式报名</dt><dd>${event.confirmed} / ${event.capacity} 人</dd></div>
      <div><dt>候补</dt><dd>${event.waiting} 人</dd></div>
    </dl>
    <p class="event-instructions">${escape(event.instructions)}</p>
    ${detail.cancellationReason?`<p class="note">取消原因：${escape(detail.cancellationReason)}</p>`:""}
    ${reservePicker(detail,escape,true)}
    ${cutoffControls(detail,escape)}
    <h3>各轮分桌</h3>${rounds.length?[...rounds].reverse().map((round,index)=>`<details class="event-draw-round" ${index===0?"open":""}>
      <summary>第 ${round.number} 轮 · ${round.complete?"已结算":"已分桌"}</summary>
      <div class="event-draw-grid">${round.tables.map(table=>`<section class="event-draw-table"><h3>第 ${table.number} 桌</h3>
        <ol>${table.seats.map(seat=>`<li value="${seat.number}">${seat.teamName?badge(seat.teamName,"event-team-prefix"):""}<strong>${escape(seat.displayName)}</strong>${seat.captain?badge("队长","good"):""}${seat.replacement?badge("递补","dim"):""}${seat.advanced===true?badge("已晋级","good"):seat.advanced===false?badge("未晋级","dim"):""}</li>`).join("")}</ol></section>`).join("")}</div>
      </details>`).join(""):"<p>暂无已发布分桌。</p>"}
    ${results.length?`<h3>最终排名</h3><ol>${results.map(row=>`<li>${escape(row.name)} · ${row.points} 分</li>`).join("")}</ol>`:""}</section>
    ${eventConsole(detail,scoreboard)}${eventAiPanel(detail,scoreboard)}${operations("scores","events/"+id)}${eventOperations(id,scoreboard)}
    ${detail.seating?.canFill?`<section class="panel"><h2>自由选桌</h2>
      <form data-form="event-fill-seats" data-id="${id}" data-round="${detail.seating.stage}">
        <button type="submit">系统补齐未选座位</button>
        <p class="auth-error" role="alert" hidden></p>
      </form></section>`:""}
    ${canEdit?eventEditForm(event,detail.editVersion,params.get("edit")==="1"):""}
    <section class="panel stack event-schedule">${scheduleChart(detail)}
      ${detail.schedule?.length!==1 && ["registration_open","draw_pending","draw_blocked","drawn","running"].includes(event.status)?`<form class="stack" data-form="event-round-schedule" data-id="${id}">
        ${roundScheduleFields(detail.roundStartsAt,{lastRound:detail.schedule?.length||rounds.length+1,picker:false})}
        <button type="submit" class="primary">保存各轮开赛时间</button>
      </form>`:""}
    </section>
    ${["registration_open","draw_pending","draw_blocked","drawn"].includes(event.status)?managementForm(section,id,"取消赛事","此操作停止报名、分桌及报分。待确认赞助会关闭，已确认赞助仍可线下退款，取消原因公开展示。"):""}`);
}

async function cases() {
  const query=new URLSearchParams(caseFilters);
  const records=await api("/admin/cases?"+query);
  const selectors=Object.entries({status:caseStatus,kind:caseKinds}).map(([key,options])=>
    `<label>${key==="status"?"状态":"类型"}<select data-case-filter="${key}"><option value="">全部</option>
      ${Object.entries(options).map(([value,label])=>`<option value="${value}" ${caseFilters[key]===value?"selected":""}>${label}</option>`).join("")}</select></label>`).join("");
  const cards=records.map(record=>{
    const target=record.targetType==="event"?"events/":"cars/";
    const open=["pending","investigating"].includes(record.status);
    return `<article class="panel"><div class="score-title"><h2>${escape(caseKinds[record.kind])} · ${escape(record.targetTitle)}</h2>${badge(caseStatus[record.status],open?"dim":"good")}</div>
      <p class="muted">${date(record.createdAt)} · ${escape(record.reporter)}</p>
      <p class="event-instructions">${escape(record.description)}</p>
      ${record.resolution?`<p class="note event-instructions">处理结论：${escape(record.resolution)}</p>`:""}
      <div class="actions">${nav("admin/"+target+record.targetId+"?from=cases","查看原记录","quiet")}</div>
      ${open?`<form class="form-grid reward-form" data-form="case-transition" data-case-id="${record.id}">
        <label>处理状态<select name="status"><option value="investigating">标记核查中</option><option value="resolved">处理并结案</option><option value="dismissed">驳回并结案</option></select></label>
        <label>处理结论<input name="resolution" maxlength="2000" placeholder="结案时必填"></label>
        <div class="actions full"><button class="primary">保存处理结果</button></div></form>`:""}</article>`;
  }).join("");
  return `<h2>举报与异议</h2><div class="panel form-grid moderation-filters">${selectors}</div>`+
    `<div class="stack">${cards||'<section class="panel"><p>暂无符合条件的记录。</p></section>'}</div>`;
}

function passwordPage() {
  return adminShell("password", `<section class="panel admin-login"><h2>修改密码</h2>
    <p>密码至少 10 个字符。修改成功后请重新登录。</p>
    <form class="stack" data-form="password">
      <label>当前密码<input name="currentPassword" type="password" autocomplete="current-password" minlength="10" maxlength="72" required></label>
      <label>新密码<input name="newPassword" type="password" autocomplete="new-password" minlength="10" maxlength="72" required></label>
      <label>确认新密码<input name="confirmation" type="password" autocomplete="new-password" minlength="10" maxlength="72" required></label>
      <p class="auth-error" role="alert" hidden></p>
      <button class="primary">保存新密码</button>
    </form></section>`);
}

async function render() {
  const version=++renderVersion;
  try {
    if(token&&!me) me=await api("/me");
    const route=location.hash.slice(1);
    const valid=/^admin(?:\/(?:cases|audit|pool|seasons|ai|(?:players|cars|events)(?:\/\d+)?))?(?:\?.*)?$/.test(route);
    const content=me?(route==="admin/password"?passwordPage():await adminPage(valid?route:"admin")):loginForm();
    if(version===renderVersion) {
      const openDesks=new Map(Array.from(root.querySelectorAll("[data-admin-desk]"),desk=>[desk.dataset.adminDesk,desk.open]));
      const control=root.querySelector(".match-console[open]");
      shell(content);
      restoreConsole(control,root);
      for(const desk of root.querySelectorAll("[data-admin-desk]"))
        if(openDesks.has(desk.dataset.adminDesk)) desk.open=openDesks.get(desk.dataset.adminDesk);
    }
  } catch(error) {
    if(version!==renderVersion) return;
    if(!token) shell(loginForm());
    else shell(pageHead("暂时无法加载",error.message,action("retry","重试")));
  }
}

root.addEventListener("submit",async event=>{
  const form=event.target;
  if(!form.dataset.form) return;
  event.preventDefault();
  if(loading) return;
  loading=true;
  const submit=event.submitter||form.querySelector("button");
  const idleLabel=submit.textContent;
  const inlineError=form.querySelector("[role=alert]");
  if(inlineError) inlineError.hidden=true;
  submit.disabled=true;
  if(submit.dataset.busy) submit.textContent=submit.dataset.busy;
  const data=Object.fromEntries(new FormData(form));
  try {
    if(form.dataset.form==="login") {
      const session=await api("/auth/login","POST",data);
      storeSession(session.token);
      await render();
    } else if(form.dataset.form==="password") {
      if(data.newPassword!==data.confirmation) throw new Error("两次输入的新密码不一致");
      await api("/admin/me/password","PUT",{currentPassword:data.currentPassword,newPassword:data.newPassword});
      storeSession("");
      location.hash="admin";
      showNotice("密码已更新，请重新登录");
      await render();
    } else if(form.dataset.form==="pool-confirm") {
      if(!await confirmAction("请确认已在线下核对到账金额。",{title:"确认到账",confirmText:"已核对"})) return;
      await api("/admin/prize-pool/sponsors/"+form.dataset.id+"/confirm","POST");
      showNotice("已确认到账");
      await render();
    } else if(form.dataset.form==="pool-allocate") {
      const amountFen=poolAmount(data.amount);
      if(!await confirmAction("将 "+poolYuan(amountFen)+" 从公共池划拨到所选赛事？",{title:"确认划拨",confirmText:"划拨"})) return;
      form.dataset.requestKey ||= crypto.randomUUID();
      await api("/admin/prize-pool/sponsors/"+form.dataset.id+"/allocations","POST",
        {eventId:data.eventId,amountFen,requestKey:form.dataset.requestKey});
      showNotice("已划拨赛事");
      await render();
    } else if(form.dataset.form==="admin-search") {
      location.hash="admin/"+form.dataset.section+"?"+new URLSearchParams({q:data.q.trim(),status:data.status,...(data.login?{login:data.login}:{})});
    } else if(form.dataset.form==="audit-search") {
      location.hash="admin/audit?"+new URLSearchParams({kind:data.kind??form.dataset.kind,action:data.action,q:data.q.trim(),target:form.dataset.target});
    } else if(form.dataset.form==="switch-season") {
      if (!await confirmAction("后续结算将计入新赛季，历史排行保留。",{desktopOnly:true,title:"切换赛季",confirmText:"开启新赛季"})) return;
      await api("/admin/seasons","POST",{name:data.name.trim(),expectedSeasonId:form.dataset.current});
      showNotice("新赛季已开启");
      await render();
    } else if(form.dataset.form==="player-permissions") {
      const reason=data.reason.trim();
      if(!reason) throw new Error("请填写操作原因");
      await api("/admin/players/"+form.dataset.id+"/permissions","PUT",{
        administrator:form.elements.administrator.checked,
        reason
      });
      showNotice("用户权限已保存");
      await render();
    } else if(form.dataset.form==="player-password") {
      if(data.newPassword!==data.confirmation) throw new Error("两次输入的新密码不一致");
      const reason=data.reason.trim();
      if(!reason) throw new Error("请填写操作原因");
      if(!await confirmAction("确认重置该玩家密码并注销其旧会话？",{desktopOnly:true,title:"重置玩家密码",confirmText:"重置密码",danger:true})) return;
      await api("/admin/players/"+form.dataset.id+"/password","PUT",{newPassword:data.newPassword,reason});
      showNotice("玩家密码已重置");
      await render();
    } else if(["event-rank","event-confirm","event-replace"].includes(form.dataset.form)) {
      const {id,desk,game,seat,previousRank,name}=form.dataset;
      const path=`/admin/events/${id}/scores/desks/${desk}`;
      if(form.dataset.form==="event-rank") {
        const seatPath=`${path}/games/${game}/seats/${seat}`;
        if(data.rank===previousRank) return;
        const version=Number(form.dataset.version);
        try {
          if(data.rank==="clear") await api(seatPath+"?rank="+previousRank+"&version="+version,"DELETE");
          else await api(seatPath,"PUT",{rank:Number(data.rank),version});
        } catch(error) {
          const top=form.getBoundingClientRect().top;
          await render();
          const fresh=[...root.querySelectorAll('form[data-form="event-rank"]')].find(row=>
            ["id","desk","game","seat"].every(key=>row.dataset[key]===form.dataset[key]));
          if(!fresh) return showNotice(error.message);
          const alert=fresh.querySelector("[role=alert]");
          alert.textContent=error.message+"。请核对最新名次后再操作。";
          alert.hidden=false;
          fresh.querySelector("select").focus({preventScroll:true});
          window.scrollBy(0,fresh.getBoundingClientRect().top-top);
          return;
        }
        showNotice(data.rank==="clear"?"已取消名次":"已保存名次");
      } else if(form.dataset.form==="event-confirm") {
        if(!await confirmAction(`第 ${form.dataset.tableNumber} 桌 · 第 ${game} 局，计分后无法修改，可能触发换桌或晋级。`,{desktopOnly:true,title:"确认本桌成绩",confirmText:"确认并计分",cancelText:"返回核对"})) return;
        try {
          if(!form.dataset.cardVersion) throw new Error("成绩版本缺失，请刷新后核对");
          await api(`${path}/games/${game}/confirm?snapshot=${encodeURIComponent(form.dataset.cardVersion)}`,"POST");
        } catch(error) {
          await render();
          showNotice(error.message,true);
          return;
        }
        showNotice("本局成绩已确认");
      } else {
        if(!await confirmAction(`确认 ${name} 无法参赛并尝试安排递补？`,{desktopOnly:true})) return;
        const result=await api(`${path}/seats/${seat}/replace`,"POST");
        showNotice(result.replacementName?`${result.replacementName} 已递补入座`:"已移除选手");
      }
      await render();
    } else if(form.dataset.form==="event-reserve") {
      const added=await submitReserve(form,event.submitter,api,true);
      if(!added) return;
      showNotice(added+" 已加入候补名单");
      await render();
    } else if(form.dataset.form==="event-fill-seats") {
      if (!await confirmAction("为尚未选桌的选手分配座位，已选桌位保留。")) return;
      await api(`/admin/events/${form.dataset.id}/rounds/${form.dataset.round}/fill-seats`,"POST");
      showNotice("座位已补齐");
      await render();
    } else if(form.dataset.form==="event-round-schedule") {
      await api("/admin/events/"+form.dataset.id+"/round-schedule","PUT",readRoundSchedule(form,data));
      showNotice("各轮开赛时间已保存");
      await render();
    } else if(form.dataset.form==="event-edit") {
      const payload={title:data.title.trim(),instructions:data.instructions.trim(),reason:data.reason.trim(),
        expectedVersion:form.dataset.editVersion||undefined};
      if(!payload.title || !payload.instructions || !payload.reason)
        throw new Error("请填写赛事名称、说明和修改原因");
      for(const name of ["signupClosesAt","startsAt"]) {
        const input=form.elements.namedItem(name);
        if(!input.readOnly && input.value!==input.defaultValue) payload[name]=new Date(input.value+"+08:00").toISOString();
      }
      if(form.dataset.extending && !payload.signupClosesAt) throw new Error("请先选择新的报名截止时间");
      await api("/admin/events/"+form.dataset.id,"PUT",payload);
      showNotice("赛事修改已保存");
      await render();
    } else if(form.dataset.form==="management") {
      const {section,id,status}=form.dataset;
      const reason=data.reason.trim();
      if(!reason) {showNotice("请填写操作原因",true);return;}
      if(!await confirmAction("确认后立即生效。",{desktopOnly:true,title:submit.textContent,confirmText:submit.textContent,cancelText:"返回",danger:status!=="active"})) return;
      await api(`/admin/${section}/${id}/${status?"status":"cancel"}`,status?"PUT":"POST",status?{status,reason}:{reason});
      showNotice("管理操作已完成");
      await render();
    } else if(form.dataset.form==="case-transition") {
      await api("/admin/cases/"+form.dataset.caseId,"PUT",data);
      showNotice("处理结果已保存");
      await render();
    }
  } catch(error) {
    const field=form.querySelector("[role=alert]");
    if(field) {
      field.textContent=error.message;
      field.hidden=false;
    } else if(!token) {
      await render();
    } else showNotice(error.message,true);
  } finally {
    loading=false;
    submit.disabled=false;
    if(submit.dataset.busy) submit.textContent=idleLabel;
  }
});

root.addEventListener("click",async event=>{
  const command=event.target.closest("[data-action]")?.dataset.action;
  if(command==="event-confirm-reduction") {
    if(loading) return;
    const plan={...event.target.closest("[data-action]").dataset};
    loading=true;
    try {
      if(!await confirmAction(reductionMessage(plan),{title:"确认整桌分组",confirmText:"确认分组",desktopOnly:true})) return;
      await api(`/admin/events/${plan.eventId}/confirm-reduction?snapshot=${encodeURIComponent(plan.snapshot)}`,"POST");
      showNotice("已按 "+plan.tables+" 桌分组");
      await render();
    } catch(error) {
      showNotice(error.message,true);
      await render();
    } finally { loading=false; }
    return;
  }
  if(command==="open-event-edit") {
    const panel=root.querySelector("#event-edit-panel");
    if(panel) {
      panel.open=true;
      panel.scrollIntoView({block:"nearest"});
      const extending=event.target.closest("[data-extend-signup]");
      panel.querySelector("form").dataset.extending=extending?"true":"";
      if(extending) {
        panel.querySelector('[name="reason"]').value ||= "未满员，延长报名";
        panel.querySelector('[name="signupClosesAt"]')?.focus();
      } else panel.querySelector('input[name="title"]').focus({preventScroll:true});
    }
    return;
  }
  if(command==="retry") await render();
  if(command==="pool-request-approve"||command==="pool-request-reject") {
    const button=event.target.closest("[data-action]");
    const approve=command==="pool-request-approve";
    if(loading) return;
    loading=true;
    try {
      const message=approve
        ? `将从公共奖金池划拨 ${button.dataset.amount} 到「${button.dataset.title}」，确认后不可撤销。`
        : `驳回「${button.dataset.title}」的划拨申请，赛事奖金池不变。`;
      if(!await confirmAction(message,{title:approve?"确认划拨":"驳回申请",confirmText:approve?"确认划拨":"驳回",danger:!approve})) return;
      await api(`/admin/prize-pool/requests/${button.dataset.id}/${approve?"approve":"reject"}`,"POST");
      showNotice(approve?"已划拨到赛事":"已驳回申请");
      await render();
    } catch(error) {
      showNotice(error.message,true);
      await render();
    } finally {
      loading=false;
    }
    return;
  }
  if(command==="logout") {
    try {
      await api("/auth/logout","POST");
      storeSession("");
      await render();
    } catch(error) {
      if(!token) await render();
      else showNotice(error.message,true);
    }
  }
});
root.addEventListener("change",event=>{
  const key=event.target.dataset.caseFilter;
  if(key) {caseFilters[key]=event.target.value;render();}
});
window.addEventListener("hashchange",render);
render();

bindOperations(root,api,showNotice,render,true);
bindConsole(root,showNotice,async box=>{
  await render();
  const next=root.querySelector(".match-console");
  if(next?.dataset.key===box.dataset.key) next.querySelector("[data-ops-refresh]").focus({preventScroll:true});
},(box,id,state)=>{
  const desk=root.querySelector(`[data-admin-desk="${box.dataset.key}:${id}"]`);
  if(state==="done") {
    const number=box.querySelector(`[data-ops-id="${id}"]`).dataset.number;
    const history=root.querySelector(`[data-admin-history="${box.dataset.stageNo}-${number}"]`);
    if(history) {
      history.closest("details").open=true;
      history.focus({preventScroll:true});
      history.scrollIntoView({block:"start"});
      return;
    }
  }
  const target=(state==="seating" && root.querySelector('[data-form="event-fill-seats"]')) || desk;
  if(!target) return showNotice("桌次已变动，请刷新战况",true);
  if(target.matches("details")) target.open=true;
  target.querySelector("summary,button")?.focus({preventScroll:true});
  target.scrollIntoView({block:"start"});
});

root.addEventListener("click",async e=>{
  const btn=e.target.closest("[data-activate-crown]");
  if(!btn||btn.disabled) return;
  btn.disabled=true;
  try {
    if(!await confirmAction("请确认所有结算服务已经升级。启用后开始统计，无法补算先前对局。",{title:"启用本赛季王冠争夺战"})) return;
    await api("/admin/crown/"+btn.dataset.activateCrown,"POST");
    await render();
    showNotice("已启用王冠争夺战");
  } catch(error) {showNotice(error.message,true);}
  finally {btn.disabled=false;}
});
