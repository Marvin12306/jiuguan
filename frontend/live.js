import { aiPanel, eventAiPanel, bindTavernAi, refreshTavernAi, invalidateAiPanel } from "./tavern-ai.js";
import { eventConsole, restoreConsole, syncEventConsole, bindConsole } from "./event-console.js";
import {bindCrown} from "./crown.js";
import { operations, bindOperations } from "./operations.js";
import { changeRoster } from "./car-roster.js";
import { updatePreview, switchWearMode, viewBadges, previewStreak, achievementCenter, achievementTags, nameOrnaments } from "./achievements.js";
import { poolAmount, poolDetail, poolDetailLabels, poolLeaderboard, poolLedger, poolPage, poolPaging, poolStatistics, poolTotals } from "./prize-pool-ui.js";
import { bindRankPicker, focusRankPicker, updateScoreContent, renderRankPicker } from "./rank-picker.js";
import { escape, nav, action, copyablePlayerName, badge, pageHead, scoreProgress } from "./player-ui.js";

import { confirmAction } from "./dialog-ui.js";
import { confirmEventRegistration } from "./event-registration-notice.js";
import { bindReserveSearch, reservePicker, submitReserve } from "./event-reserves.js";
import { eventLiveRanking, eventBrief } from "./event-score-view.js";
import { bindRoundScheduleFields, readRoundSchedule, roundScheduleFields, scheduleChart, cutoffControls, reductionMessage } from "./event-round-schedule.js";
import { bindDateTimeFields, dateTimeField, dateTimeValue, validateDateTimeFields } from "./date-time-ui.js";

const root = document.querySelector("#app");
bindTavernAi(root,api,showNotice);
bindReserveSearch(root);
const notice = document.querySelector("#notice");
const mobileNav = document.querySelector(".mobile-nav");
const sessionKey = "jiuguan.session";
let token = localStorage.getItem(sessionKey) || sessionStorage.getItem(sessionKey) || "";
if (token) localStorage.setItem(sessionKey, token);
sessionStorage.removeItem(sessionKey);
let me = null;
let loading = false;
let renderVersion = 0;
let scoreSyncVersion = 0;
let scoreSyncRunning = false;
let noticeTimer;
let returnRoute = "";

const statusLabel = { recruiting:"招募中", locked:"已锁定", disbanded:"已解散", cancelled:"已取消" };

/**
 * 分享链接的站点地址。按公网 IP 访问时，复制出去的邀请要换成正式域名，
 * 否则群友点开的是一串裸 IP。新增入口或换域名只改这一处。
 */
const SHARE_ORIGIN = { "39.105.62.16": "https://jiuguan.astocklab.com" };
const shareOrigin = () => SHARE_ORIGIN[location.hostname] || location.origin;

const date = value => new Intl.DateTimeFormat("zh-CN", {
  timeZone:"Asia/Shanghai", month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit", hourCycle:"h23"
}).format(new Date(value));
const carTime = startsAt => startsAt ? date(startsAt) + " 开打" : "随时开打";
function storeSession(value) {
  token = value;
  if (value) localStorage.setItem(sessionKey, value);
  else { localStorage.removeItem(sessionKey); me = null; reminderUnread = 0; }
}

async function api(path, method = "GET", body) {
  const headers = new Headers();
  const requestToken = token;
  if (requestToken) headers.set("Authorization", "Bearer " + requestToken);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch("/api/v1" + path, {
    method, headers, cache:"no-store", body:body === undefined ? undefined : JSON.stringify(body)
  });
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && requestToken && requestToken === token && path !== "/auth/login") storeSession("");
    const error = new Error(result?.message || ({400:"请检查填写内容",401:"请先登录",403:"当前账号没有权限",404:"记录不存在"}[response.status] ?? "请求失败，请重试"));
    error.status=response.status;
    if(response.status===409 && /^\d+$/.test(result?.carId||"")) error.carId=result.carId;
    throw error;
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

const achievementNames = {wins:"连冠", eighths:"连八", goldenDriver:"黄金车夫", sponsor:"赞助商", belowMao:"毛之下"};

/** 保存完整的展示状态，避免主成就选择与其他开关互相覆盖。 */
async function saveAchievementDisplay(control) {
  const center = control.closest(".achievement-center");
  if (!center || center.hasAttribute("aria-busy")) return;
  const controls = [...center.querySelectorAll("[data-achievement-primary],[data-achievement-display]")];
  const checkedBefore = new Map(controls.map(input => [input, input.defaultChecked]));
  const primary = center.querySelector("[data-achievement-primary]:checked")?.value || center.dataset.primary;
  const preview=center.querySelector("[data-wear]");
  const badges=JSON.parse(preview.dataset.wear);
  const pref=control.dataset.pref;
  const replace=control.hasAttribute("data-achievement-primary") && badges.crown?.main;
  const hidden = [...center.querySelectorAll("[data-achievement-display]")]
    .filter(input => !input.checked).map(input => input.dataset.achievementDisplay);
  const changed = control.hasAttribute("data-achievement-primary")
    ? primary : control.dataset.achievementDisplay;
  center.setAttribute("aria-busy", "true");
  const enabled=[...center.querySelectorAll("input:enabled,select:enabled,button:enabled")];
  enabled.forEach(input => { input.disabled = true; });
  try {
    if(pref) {
      const value=control.type==="checkbox"?control.checked:control.value;
      await api("/me/achievements/presentation","PUT",{[pref]:value});
      if(!center.isConnected) return;
      badges.presentation[pref]=value;
      updatePreview(center,badges,primary,hidden);
      showNotice(pref==="background"?"背景偏好已保存":pref==="visible"?
        (value?"已恢复公开展示":"已隐藏全部成就"):(value?"已开启主成就展示":"已隐藏主成就"));
      if(pref==="visible" && center.querySelector(".crown-hall")) {
        await render();
        root.querySelector('.appearance-options[open] [data-pref="visible"]')?.focus({preventScroll:true});
      }
      return;
    }
    const form={primary, hidden};
    if(replace) {
      if(!center.dataset.activeCrown) throw new Error("请先在王冠殿堂卸下主成就");
      form.replaceCrownSeason=center.dataset.activeCrown;
    }
    await api("/me/achievements/display", "PUT", form);
    if(!center.isConnected) return;
    center.dataset.primary=primary;
    controls.forEach(input => { input.defaultChecked = input.checked; });
    if(replace) {
      delete badges.crown.medals[badges.crown.main];
      badges.crown.main=null;
      preview.dataset.wear=JSON.stringify(badges);
    }
    updatePreview(center,badges,primary,hidden);
    const visible=badges.presentation?.visible!==false;
    if(control.hasAttribute("data-achievement-primary")) {
      showNotice(visible && badges.presentation?.primaryVisible!==false
        ? center.querySelector("[data-achievement-state]").textContent
        : `已选择${achievementNames[primary]}，暂未公开`);
    } else {
      showNotice(visible ? `${achievementNames[changed]}已${control.checked?"开启":"隐藏"}` : "偏好已保存，暂未公开");
    }
    if(replace) {
      await render();
      root.querySelector("[data-achievement-primary]:checked")?.focus({preventScroll:true});
    }
  } catch (error) {
    if(pref) {
      if(control.type==="checkbox") control.checked=badges.presentation[pref];
      else control.value=badges.presentation[pref];
    }
    checkedBefore.forEach((checked, input) => { input.checked = checked; });
    showNotice(error.message || "成就展示设置保存失败", true);
  } finally {
    enabled.forEach(input => { input.disabled = false; });
    center.removeAttribute("aria-busy");
    if(control.isConnected) control.focus({preventScroll:true});
  }
}

let remindersLoading = false;
let reminderUnread = 0;

function updateReminderCount(unread) {
  reminderUnread = unread;
  for (const link of root.querySelectorAll('a[href="#me/messages"]')) {
    const label = unread ? `消息 (${unread})` : "消息";
    if (link.lastChild?.nodeType === Node.TEXT_NODE) link.lastChild.textContent = label;
    else link.append(label);
  }
}

function reminderText({kind,title}) {
  if(kind==="events"&&title.startsWith("【分桌变更】")) return title+"，请核对最新座位";
  return title + (kind === "cars" ? " 已满员" : " 已开赛");
}

async function checkWebReminders() {
  if (!me || !token || remindersLoading) return;
  const account = me.id;
  const requestToken = token;
  remindersLoading = true;
  try {
    const inbox = await api("/me/web-reminders?recent=true");
    if (me?.id !== account || token !== requestToken) return;
    updateReminderCount(inbox.unread);
    const key = "jiuguan.web-reminders." + account;
    const seen = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
    const messages = [];
    for (const {kind,id,title,occurrence} of [...inbox.messages].reverse()) {
      const tag = [kind,id,occurrence].join(":");
      if (seen.has(tag)) continue;
      seen.add(tag);
      const message = reminderText({kind,title});
      messages.push(message);
      if (document.hidden && globalThis.Notification?.permission === "granted") {
        try {
          const notification = new Notification(message, {tag});
          notification.onclick = () => {
            window.focus();
            location.hash = kind + "/" + id;
            notification.close();
          };
        } catch {
          // Some mobile browsers only support notifications from service workers.
        }
      }
    }
    if (messages.length) {
      localStorage.setItem(key, JSON.stringify([...seen].slice(-200)));
      showNotice(messages.join(" · "));
    }
  } catch {
    // Retry on the next poll, including after a network interruption.
  } finally {
    remindersLoading = false;
  }
}
setInterval(checkWebReminders, 8000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkWebReminders();
});

const shortcutIcons = new Map([
  ["#cars","party"], ["#events","cup"], ["#me","traveler"], ["#login","traveler"],
  ["#me/messages","mail"], ["#me/invitations","invite"], ["#me/cases","feedback"],
  ["#me/cars","party"], ["#events/new","plus"], ["#cars/new","plus"],
  ["#events/templates","scroll"], ["#events/prize-pool","vault"],
  ["#leaderboard","ranks"], ["#leaderboard/events","ranks"]
]);

function decorateNavigation() {
  for (const link of root.querySelectorAll(".live-header nav a, .profile-shortcuts a, .pass-top a, .hall-hero a, .mobile-hall-action a, .event-stage a, .mobile-event-actions a")) {
    const icon = shortcutIcons.get(link.hash);
    if (!icon) continue;
    link.insertAdjacentHTML("afterbegin", `<svg class="tavern-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="/tavern-icons.svg#${icon}"/></svg>`);
  }
}

function shell(content) {
  const page = root.dataset.page;
  const active = page === "events" || location.hash === "#leaderboard/events" ? "events" : ["me","login","register"].includes(page) ? "me" : "cars";
  // 未登录时只有登录页可看：底部导航和顶部入口都指向别的页面，留着只会让人点进去又弹回来。
  if (mobileNav) mobileNav.hidden = !me;
  if (mobileNav && mobileNav.dataset.active!==active) {
    mobileNav.dataset.active=active;
    mobileNav.querySelector("[aria-current]")?.removeAttribute("aria-current");
    mobileNav.querySelector(`[href="#${active}"]`)?.setAttribute("aria-current","true");
  }
  root.innerHTML = `<div class="live-shell player-shell"><div class="tavern-backdrop" aria-hidden="true"></div><header class="live-header">
    ${me?`<a class="brand" href="#cars">`:`<span class="brand">`}<img class="tavern-sign" src="/tavern-mark.svg" width="46" height="46" alt=""><span>来酒馆喝一杯吧<small>国服酒馆战棋</small></span>${me?"</a>":"</span>"}
    ${me?`<nav aria-label="主导航">${nav("cars","组队大厅","quiet")}${nav("events","赛事大厅","quiet")}${nav("me/messages",reminderUnread?`消息 (${reminderUnread})`:"消息","quiet")}${nav("me",escape(me.displayName),"quiet")}</nav>`:""}
    </header><main>${content}</main></div>`;
  decorateNavigation();
  const current = location.hash.startsWith("#me/messages") ? "me/messages" : active;
  root.querySelector(`.live-header nav [href="#${current}"]`)?.setAttribute("aria-current","page");
  const title = root.querySelector("main h1")?.textContent.trim();
  document.title = title ? title + " · 来酒馆喝一杯吧" : "来酒馆喝一杯吧";
  const search = root.querySelector("[data-hall-search]");
  if (search) filterHall(search);
  updateSectionLinks();
  refreshTavernAi(root);

}

function identityForm(register = false) {
  const title = register ? "创建酒馆账号" : "欢迎回到酒馆";
  return `<section class="auth-layout" aria-labelledby="auth-heading">
    <div class="auth-art"><div class="auth-art-copy"><span class="eyebrow">国服酒馆战棋</span><h2>来酒馆喝一杯吧</h2><p>找搭子，约一局，记录你的战绩。</p></div></div>
    <div class="auth-panel">
      <nav class="auth-tabs" aria-label="账号操作"><a href="#login" ${register?"":'aria-current="page"'}>登录</a><a href="#register" ${register?'aria-current="page"':""}>注册</a></nav>
      <div class="auth-heading"><h1 id="auth-heading">${title}</h1><p>${register?"战网 ID 将用作你的社群昵称。":"使用你的酒馆账号登录。"}</p></div>
      <form data-form="${register?"register":"login"}" class="auth-form">
        <label>${register?"用户名":"用户名或战网 ID"}<input name="username" autocomplete="username" placeholder="${register?"输入用户名":"用户名或昵称#数字编号"}" maxlength="${register?40:100}" ${register?'pattern="[A-Za-z0-9_]{4,40}" title="4 至 40 个字母、数字或下划线"':""} aria-describedby="${register?"username-hint":"auth-error"}" required></label>
        ${register?'<small id="username-hint">4 至 40 个字母、数字或下划线。</small><label>战网 ID<input name="gameId" autocomplete="nickname" placeholder="麦芽#2026" pattern="[^#\\s]+#[0-9]+" title="格式为昵称#数字编号，例如 麦芽#2026" aria-describedby="battletag-hint auth-error" maxlength="100" required></label><small id="battletag-hint">请输入完整的战网 ID，包含 # 后的数字编号。</small>':""}
        <div class="password-field"><label for="auth-password">密码</label><div class="password-input">
          <input id="auth-password" name="password" type="password" minlength="10" maxlength="72" placeholder="${register?"至少 10 个字符":"输入密码"}" autocomplete="${register?"new-password":"current-password"}" aria-describedby="auth-error" required>
          <button type="button" class="quiet password-toggle" data-action="password-toggle" aria-controls="auth-password" aria-pressed="false">显示密码</button>
        </div></div>
        <p class="auth-error" id="auth-error" role="alert" hidden></p>
        <button type="submit" class="primary auth-submit" data-idle="${register?"注册并登录":"登录酒馆"}">${register?"注册并登录":"登录酒馆"}</button>
      </form>
      <p class="muted auth-wechat-hint">用微信注册的玩家，请在小程序「我的 → 网页登录」设置密码，再用战网 ID 登录。</p>
    </div></section>`;
}

const caseStatus={pending:"待处理",investigating:"核查中",resolved:"已处理",dismissed:"已驳回"};
const caseKinds={result_appeal:"成绩异议",content_report:"内容举报"};

function submitCase(type,id) {
  const appeal=type==="event";
  return `<details class="panel" data-pane="${appeal?"info":"members"}"><summary>${appeal?"提交成绩异议":"举报此邀约"}</summary>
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

const inviteStatus={pending:"待回应",accepted:"已接受",added:"管理方添加",declined:"已拒绝",revoked:"已撤回",expired:"已失效"};
function inviteRows(records,received) {
  return records.length?records.map(invite=>`<div class="row"><div><strong>${escape(received?invite.carTitle:invite.invitee)}</strong><br><small>${received?escape(invite.inviter)+" 邀请你 · "+carTime(invite.startsAt):""}</small></div>
    <div class="actions">${badge(inviteStatus[invite.status],invite.status==="accepted"?"good":"dim")}
    ${received?nav("cars/"+invite.carId,"查看车队","quiet"):""}${received&&invite.status==="pending"?action("invite-accept:"+invite.id,"接受邀请","primary")+action("invite-decline:"+invite.id,"拒绝","quiet"):""}</div></div>`).join(""):"<p>暂无邀请记录。</p>";
}
async function invitationInbox() {
  if(!me) return identityForm();
  const [records,reserves]=await Promise.all([api("/cars/invitations/mine"),api("/events/reserve-invitations/mine")]);
  return pageHead("我的邀请","",nav("me","返回个人资料","quiet"))+
    `<div class="stack"><section class="panel"><h2>车队邀请</h2>${inviteRows(records,true)}</section>
    <section class="panel"><h2>赛事替补邀请</h2>${reserves.length?reserves.map(invite=>`
      <div class="row"><div><strong>${escape(invite.title)}</strong><br><small>${escape(invite.inviter)} ${invite.status==="added"?"已将你加入候补名单":"邀请你担任替补"}</small></div>
      <div class="actions">${nav("events/"+invite.eventId,"查看赛事","quiet")}
      ${invite.status==="pending"&&invite.available?`<form class="actions" data-form="reply-event-reserve" data-event-id="${invite.eventId}">
        <button class="primary" name="reply" value="accept">接受</button><button class="quiet" name="reply" value="decline">拒绝</button>
      </form>`:badge(invite.status==="pending"?"已失效":inviteStatus[invite.status],"dim")}</div></div>`).join(""):"<p>暂无赛事替补邀请。</p>"}
    </section></div>`;
}
function invitationPanel(records,canSend) {
  return `<section class="panel" data-pane="invite"><h2>定向邀请</h2>${canSend?`<form class="stack reward-form" data-form="send-invite">
    <label>受邀玩家的战网 ID<input name="gameId" placeholder="麦芽#2026" maxlength="100" required></label>
    <div class="actions"><button class="primary">发送邀请</button></div></form>`:"<p>开放招募后可以发出新邀请。</p>"}${inviteRows(records,false)}</section>`;
}

function performanceMetrics(result, gamesLabel="已确认局数") {
  return [["累计积分",result.points],["场均分",result.games?(result.points/result.games).toFixed(2):"—"],
    [gamesLabel,result.games],["第一名",result.wins],["前四次数",result.topFour]];
}

function profileStatCard(title,metrics) {
  return `<section class="panel profile-stat-card"><h2>${title}</h2>
    <dl>${metrics.map(([label,value])=>`<div><dt>${label==="累计积分"?"赛季积分":label}</dt><dd>${value}</dd></div>`).join("")}</dl>
  </section>`;
}

const recordMonth = new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",year:"numeric",month:"long"});

async function personalHistory(route) {
  const [page, query] = route.split("?");
  const cars = page === "me/history/cars";
  const type = cars ? "cars" : "events";
  const before = new URLSearchParams(query).get("before");
  const cursor = /^[1-9][0-9]*$/.test(before) ? "?before="+before : "";
  const rows = await api("/"+type+"/mine/history"+cursor);
  const title = cars ? "历史车队" : "我的赛事";
  const months=new Map();
  const statuses=new Map();
  for (const row of rows) {
    const month=row.startsAt ? recordMonth.format(new Date(row.startsAt)) : "未指定开赛时间";
    const label=(cars?statusLabel:eventStatus)[row.status] || "待分桌";
    statuses.set(row.status,label);
    if (!months.has(month)) months.set(month,[]);
    const canCheck=cars || ["results_public","completed"].includes(row.status);
    months.get(month).push(`<article data-record-status="${escape(row.status)}">
      <a href="#${type}/${row.id}"><span><strong>${escape(row.title)}</strong>
      <small>${cars ? carTime(row.startsAt) : eventStartLabel(row)}</small></span>
      ${badge(label,"dim")}<span aria-hidden="true">›</span></a>
      ${canCheck?`<button class="quiet" data-record-score="/${type}/${row.id}/${cars?"history":"scores"}">查看我的成绩</button><div role="status"></div>`:""}
      </article>`);
  }
  return pageHead(title,cars ? "仅展示已有确认成绩的车队。" : "我报名或主办的赛事，含候补和弃权记录。",nav("me","返回我的资料","quiet"))+
    '<section class="panel record-feed">'+
    (statuses.size>1?`<label>本页状态<select data-history-filter><option value="">全部状态</option>${[...statuses].map(([key,label])=>`<option value="${escape(key)}">${label}</option>`).join("")}</select></label>`:"")+
    [...months].map(([month,items])=>`<section><h2>${month}</h2>${items.join("")}</section>`).join("")+
    (!rows.length?`<p class="valley-empty">${cursor?"已到最后一页":cars?"暂无已结算的车队":"暂无参赛记录"}</p>`:"")+
    '<div class="actions">'+(cursor?nav(page,"回到最新","quiet"):"")+
    (rows.length===30?nav(page+"?before="+rows.at(-1).id,"查看更早记录","quiet"):"")+'</div></section>';
}

root.addEventListener("change",event=>{
  if(!event.target.matches("[data-history-filter]")) return;
  const status=event.target.value;
  for(const row of root.querySelectorAll("[data-record-status]"))
    row.hidden=!!status && row.dataset.recordStatus!==status;
});

root.addEventListener("toggle",event=>{
  const panel=event.target;
  if(panel.matches(".appearance-options")&&!panel.open&&panel.querySelector('[data-wear-mode="event"][aria-pressed="true"]')) {
    switchWearMode(panel.closest(".achievement-center"),"daily");
  }
},true);

root.addEventListener("click",async event=>{
  const mode=event.target.closest("[data-wear-mode]");
  if(mode) return switchWearMode(mode.closest(".achievement-center"),mode.dataset.wearMode);
  const tier=event.target.closest("[data-streak-view]");
  if(tier) return previewStreak(tier);
  const more=event.target.closest("[data-more-awards]");
  if(more) return viewBadges(more);
  const button=event.target.closest("[data-record-score]");
  if (!button || button.disabled) return;
  const result=button.nextElementSibling;
  const viewer=me?.id;
  button.disabled=true;
  result.textContent="正在读取成绩…";
  try {
    const data=await api(button.dataset.recordScore);
    const scores=(Array.isArray(data)?data:data.results).filter(item=>item.playerId===viewer);
    result.textContent=scores.map(item=>`${item.roundNo?"第 "+item.roundNo+" 局 · ":""}第 ${item.rank} 名 · ${item.points} 分`).join("　") || "暂无个人成绩";
    button.hidden=true;
  } catch(error) {
    result.textContent=error.message;
    button.disabled=false;
  }
});

function podium(rows,score,unit) {
  const groups=[1,2,3].map(rank=>rows.filter(row=>row.rank===rank)).filter(group=>group.length);
  if(!groups.length) return "";
  return `<section class="web-podium" aria-label="前三名">${groups.map(group=>{
    const first=group[0];
    const names=group.map(row=>`<strong title="${escape(row.name)}">${escape(row.name)}${row.mine?" · 我":""}</strong>`);
    return `<div data-place="${first.rank}"><small>${group.length>1?"并列":""}第 ${first.rank} 名</small>
      <b>${score(first)} ${unit}</b>${names.slice(0,2).join("")}
      ${names.length>2?`<details><summary>另 ${names.length-2} 人</summary>${names.slice(2).join("")}</details>`:""}</div>`;
  }).join("")}</section>`;
}

async function rankings(mode) {
  const hosting=mode==="hosting";
  const [standings,seasons]=await Promise.all([
    api("/leaderboards/standings?"+new URLSearchParams({mode})),
    hosting ? api("/seasons") : []
  ]);
  const season=seasons.find(item=>item.endsAt==null);
  const mine=standings.find(row=>row.mine);
  const rows=standings.slice(0,100);

  const tabs = [["casual","leaderboard","日常积分"],["competition","leaderboard/events","赛事积分"],["hosting","leaderboard/hosting","发车排行"]];
  const score = row => hosting ? row.games : row.points;
  const unit = hosting ? "次" : "分";
  return pageHead(hosting?"发车排行榜":"积分排行榜",hosting?`${season?.name || "当前赛季"} · 队长每结算一局计一次发车。`:"仅统计已确认成绩，同分并列，展示前 100 条。",nav("me/privacy","隐私设置","quiet"))+
    `<nav class="actions ranking-tabs" aria-label="排行榜类别">
      ${tabs.map(([type,path,title])=>`<a href="#${path}" class="btn ${type===mode?"primary":"quiet"}" ${type===mode?'aria-current="page"':""}>${title}</a>`).join("")}
    </nav>
    ${mine?`<div class="rank-summary"><div class="rank-personal"><span>我的排名</span><strong>第 ${mine.rank} 名</strong><span>${score(mine)} ${unit}</span><small>${mine.gap ? "距上一名差 "+mine.gap+" "+unit : "当前第一"}${mine.anonymous?" · 已匿名":""}</small>${rows.includes(mine)?'<button type="button" data-locate-rank class="quiet">定位到我 ↓</button>':""}</div>
    </div>`:""}
    ${podium(rows,score,unit)}
    <section class="panel ranking-list ${hosting?"hosting-list":""}">${rows.length?`<label class="show-leaders"><input type="checkbox" data-show-leaders ${rows.every(row=>row.rank<=3)?"checked":""}> 列表包含前三名</label>`:""}${rows.length?`<div class="rank-columns" aria-hidden="true"><span>名次</span><span>${hosting?"队长":"玩家"}</span>${hosting?"":"<span>局数</span>"}<span>${hosting?"发车次数":"积分"}</span></div><ol>${rows.map(row=>`<li data-place="${row.rank}" ${mine===row?'data-my-rank tabindex="-1"':""}>
      <span class="ranking-place" aria-label="第 ${row.rank} 名">${row.rank}</span>
      <div><strong>${String(row.name).split("#").map(escape).join("<wbr>#")}</strong>${row.anonymous?"":nameOrnaments(row.badges)}${mine===row?badge("我","good"):""}${row.anonymous?"":achievementTags(row.badges)}</div>${hosting?"":`<small>${row.games} 局</small>`}
      <strong class="ranking-points">${score(row)} ${unit}</strong>
    </li>`).join("")}</ol>`:`<p class="valley-empty">暂无已确认的${hosting?"发车":"积分"}记录。</p>`}</section>`;
}

async function reminderInbox(query) {
  if (!me) return identityForm();
  const params = new URLSearchParams(query);
  const unreadOnly = params.get("filter")==="unread";
  const requestedPage = Number(params.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage>=1 && requestedPage<=2147483647 ? requestedPage : 1;
  const pageLink = (number,unread=unreadOnly) => "me/messages?"+new URLSearchParams({
    ...(number>1 ? {page:number} : {}), ...(unread ? {filter:"unread"} : {})
  });
  const {messages,unread,hasNext} = await api("/me/web-reminders?"+new URLSearchParams({page,unreadOnly}));
  updateReminderCount(unread);
  return pageHead("站内消息", unread ? `${unread} 条未读` : "暂无未读消息",
    nav("me","返回我的","quiet")+(unread?action("read-all-reminders","全部标为已读","quiet"):""))+
    `<section class="panel stack" aria-label="车队和赛事消息">
      <nav class="actions" aria-label="消息筛选">
        <a href="#${pageLink(1,false)}" class="btn ${unreadOnly?"quiet":"primary"}" ${unreadOnly?"":'aria-current="page"'}>全部消息</a>
        <a href="#${pageLink(1,true)}" class="btn ${unreadOnly?"primary":"quiet"}" ${unreadOnly?'aria-current="page"':""}>未读</a>
      </nav>
      ${messages.length ? `<ol class="event-game-results">${messages.map(message=>`<li class="row">
          <div><strong>${escape(reminderText(message))}</strong>
          <div class="muted">${date(message.occurrence)}${message.read?"":" · 未读"}</div></div>
          ${action(`open-reminder:${message.messageId}:${message.kind}:${message.id}`,"查看","quiet")}
        </li>`).join("")}</ol>` : `<p>${unreadOnly?"本页没有未读消息。":"本页没有车队或赛事消息。"}</p>`}
      ${page>1||hasNext ? `<nav class="actions" aria-label="消息分页">
        ${page>1?nav(pageLink(page-1),"上一页","quiet"):""}<span class="muted">第 ${page} 页</span>
        ${hasNext?nav(pageLink(page+1),"下一页","quiet"):""}</nav>`:""}
    </section>`;
}

function statCards(stats) {
  return `${profileStatCard("日常车队",[["发车次数",stats.carsHosted ?? "—"],...performanceMetrics(stats.casual,"对局次数")])}
        ${profileStatCard("赛事战绩",[["参赛场次",stats.eventsPlayed],...performanceMetrics(stats.competition)])}`;
}

root.addEventListener("change", async event => {
  const picker = event.target.closest("[data-stats-season]");
  if (!picker) return;
  const layout = picker.closest(".profile-layout");
  const grid = layout.querySelector(".profile-stat-grid");
  const message = layout.querySelector(".profile-stat-status");
  const selected = picker.value;
  picker.disabled = true;
  grid.setAttribute("aria-busy","true");
  message.textContent = "正在更新战绩…";
  try {
    const stats = await api("/me/stats?" + new URLSearchParams({season:selected}));
    if (!picker.isConnected) return;
    grid.querySelectorAll(".profile-stat-card").forEach(card => card.remove());
    grid.insertAdjacentHTML("beforeend",statCards(stats));
    picker.dataset.statsSeason = selected;
    layout.querySelector("[data-profile-ai]").innerHTML=aiPanel({
      analysis:true,season:selected,seasonName:picker.selectedOptions[0].textContent.replace(/ · 当前赛季$/,"")
    });
    message.textContent = stats.casual.games || stats.competition.games ? "" : "该赛季暂无已确认的战绩。";
  } catch (error) {
    picker.value = picker.dataset.statsSeason;
    message.textContent = "切换失败，已保留原战绩。" + error.message;
  } finally {
    picker.disabled = false;
    grid.removeAttribute("aria-busy");
  }
});

async function profile() {
  const [privacy,seasons]=await Promise.all([api("/me/leaderboard-privacy"),api("/me/stats/seasons")]);
  const current = seasons.find(row=>row.current);
  const stats = await api("/me/stats" + (current ? "?" + new URLSearchParams({season:current.id}) : ""));
  // 还没登记战网 ID 的玩家从分享链接落到这里时，登记面板默认展开并提示登记后会回到原页面。
  const needsGameId = !me.gameId;
  return `<section class="player-pass">
    <div class="pass-top"><h1>我的酒馆</h1>${nav("me/messages",reminderUnread?`消息 (${reminderUnread})`:"消息","quiet")}</div>
    <div class="pass-owner">
      <span class="pass-mark" aria-hidden="true">${escape(Array.from(me.displayName || "酒")[0])}</span>
      <div><strong>${copyablePlayerName(me.displayName,me.gameId)}${nameOrnaments(stats.achievements)}</strong><small>国服战网 ID · 点击名称复制</small></div>
      <button type="button" class="quiet" data-action="edit-profile-id" aria-expanded="${needsGameId}" aria-controls="profile-edit">${needsGameId?"取消":"修改"}</button>
    </div></section>` +
    `<div class="stack profile-layout">
      ${operations("consent")}<nav class="profile-shortcuts" aria-label="个人快捷入口">
        ${nav("me/cars","进行中车队","quiet")}${nav("me/invitations","我的邀请","quiet")}${nav("me/cases","我的反馈","quiet")}
      </nav>
      <section class="profile-report"><div class="profile-season">
        <h2 id="stats-heading">战绩概览</h2>
        ${current ? `<select aria-label="战绩赛季" aria-controls="profile-stats" data-stats-season="${escape(current.id)}" ${seasons.length===1?"disabled":""}>
          ${seasons.map(season=>`<option value="${escape(season.id)}" ${season.current?"selected":""}>${escape(season.name)}${season.current?" · 当前赛季":""}</option>`).join("")}
        </select>` : `<span class="tag">暂无赛季</span>`}
      </div>
      <div class="profile-stat-grid" id="profile-stats" aria-labelledby="stats-heading">
        <fieldset class="mobile-stat-switch" aria-label="战绩类型">
          <div><label><input type="radio" name="profile-stats" value="casual" checked>日常车队</label>
          <label><input type="radio" name="profile-stats" value="events">赛事战绩</label></div>
        </fieldset>
        ${statCards(stats)}
      </div>
      <p class="profile-stat-status" role="status"></p>
      <p class="muted profile-stat-note">八人车每结算一局计一次发车。同一赛事在本赛季只计一次参赛。</p></section>
      ${current?`<div data-profile-ai>${aiPanel({analysis:true,season:current.id,seasonName:current.name})}</div>`:""}
      <nav class="profile-history" aria-label="个人记录">
        ${[["me/events","cup","我的赛事","报名与主办"],["me/history/cars","party","历史车队","已结算对局"],
          ["me/achievements","scroll","成就中心","佩戴与展示"],["leaderboard","ranks","排行榜","排名与分差"]]
          .map(([path,icon,label,desc])=>`<a class="panel" href="#${path}"><svg class="tavern-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="/tavern-icons.svg#${icon}"/></svg><div><strong>${label}</strong><small>${desc}</small></div><span aria-hidden="true">›</span></a>`).join("")}
      </nav>
      ${globalThis.Notification && isSecureContext && Notification.permission === "default"
        ? `<section class="panel"><h2>网页提醒</h2><p>网页保持打开时，可接收车队满员和赛事开赛的浏览器通知。</p>
            ${action("enable-web-reminders","开启浏览器通知","quiet")}</section>` : ""}
      <section class="panel"><h2>排行榜隐私</h2><p>开启匿名后，积分继续参与排名，榜单显示为「匿名玩家」。</p>
        <form data-form="leaderboard-privacy" class="stack">
          <label><span><input type="checkbox" name="anonymous" ${privacy.anonymous?"checked":""}> 在排行榜匿名</span></label>
          <div class="actions"><button class="primary" type="submit">保存设置</button>${nav("leaderboard","查看排行榜","quiet")}</div>
        </form>
      </section>
      <section class="panel live-form profile-edit${needsGameId?" is-editing":""}" id="profile-edit"><h2>战网 ID</h2><p>战网 ID 同时用作社群昵称。</p>
        ${needsGameId?`<p class="note">登记后才能上车和报名参赛${returnRoute?"，保存后自动回到刚才的车队或赛事":""}。</p>`:""}
        ${me.gameId?`<p class="desktop-profile-copy">${copyablePlayerName(me.displayName,me.gameId)}${nameOrnaments(stats.achievements)}</p>`:""}
        <form data-form="game-id" class="stack"><label>国服游戏 ID<input name="gameId" value="${escape(me.gameId)}" maxlength="100" placeholder="麦芽#2026" aria-describedby="game-id-error" required></label>
        <p id="game-id-error" class="auth-error" role="alert" hidden></p>
        <div class="actions"><button type="submit" class="primary" data-idle="保存" data-busy="正在保存…">保存</button></div></form>
      </section>
      ${me.platformAdmin?"":`<details class="panel profile-password">
        <summary>修改网页登录密码</summary>
        <form data-form="player-password" class="stack">
          <label>当前密码<input name="currentPassword" type="password" autocomplete="current-password" minlength="10" maxlength="72" required></label>
          <label>新密码<input name="newPassword" type="password" autocomplete="new-password" minlength="10" maxlength="72" required></label>
          <label>确认新密码<input name="confirmation" type="password" autocomplete="new-password" minlength="10" maxlength="72" required></label>
          <p class="muted">修改成功后，其他设备上的登录也会失效。</p>
          <p class="auth-error" role="alert" hidden></p>
          <div class="actions"><button type="submit" class="primary" data-idle="保存新密码" data-busy="正在保存…">保存新密码</button></div>
        </form>
      </details>`}
      <div class="mobile-profile-actions actions">${action("logout","退出登录","quiet")}</div>
    </div>`;
}

function createCarLink() {
  return me?.canCreateCar ? nav("cars/new","发起约局","primary") : "";
}

function createCar() {
  return pageHead("发起约局","锁车时按实际人数判断，满 8 人才开放报分。",nav("cars","返回大厅")) +
    `<section class="panel live-form"><form data-form="create" class="form-grid">
    <label class="full">邀约名称（选填）<input name="title" maxlength="160" placeholder="留空自动生成车号"></label>
    <div class="full">${dateTimeField("startsAt","开打时间（选填，北京时间）","留空表示随时开打。")}</div>
    <label class="full">语音偏好<select name="voicePreference"><option value="any">不限</option><option value="preferred">希望开麦</option><option value="off">无需开麦</option></select></label>
    <label class="full">邀约说明（选填）<textarea name="notes" maxlength="4000"></textarea></label>
    <p class="muted full">招募未满且连续 30 分钟无成员变动，车队会自动解散。</p>
    <div class="actions full"><button class="primary">发布邀约</button></div></form></section>`;
}

function activeCarsPanel(cars) {
  return `<section class="my-locked-cars" aria-labelledby="locked-cars-title">
    <div class="section-head"><h2 id="locked-cars-title">我的进行中车队</h2></div>
      ${cars.length?`<div class="cards live-card-list">${cars.map(car=>`<a class="card car-card locked-card" href="#cars/${car.id}">
      <div class="car-card-status">${badge(car.status==="locked"?"已锁车":car.memberCount>=car.capacity?"已满员":"招募中","good")}<small>${car.captainId===me.id?"队长":"成员"}</small></div>
      <h3>${escape(car.title)}</h3><div class="cardfoot"><small>${carTime(car.startsAt)} · ${car.memberCount} 人</small><strong>${car.status==="locked"&&car.memberCount===8?"查看并报分":"查看车队"} <span aria-hidden="true">→</span></strong></div>
    </a>`).join("")}</div>`:'<p class="hall-empty">你还没有进行中的车队。</p>'}</section>`;
}

async function myActiveCars() {
  if(!me) return identityForm();
  return pageHead("我的车队","",nav("cars","组队大厅","quiet")+createCarLink()) + activeCarsPanel(await api("/cars/mine/active"));
}

const hallState = { __proto__:null, cars:{query:""}, events:{query:"",group:""} };

function hallSearch(kind, label) {
  return `<div class="hall-search" role="search">
    <input type="search" data-hall-search="${kind}" aria-label="${label}" placeholder="${label}" value="${escape(hallState[kind].query)}" maxlength="100">
    <button type="button" class="quiet" data-clear-search hidden>清空</button>
  </div>`;
}

function filterHall(input) {
  const kind = input.dataset.hallSearch;
  hallState[kind].query = input.value;
  const term = input.value.trim().toLowerCase();
  input.nextElementSibling.hidden = !input.value;
  for (const group of root.querySelectorAll("[data-hall-group],.recruiting-cars")) {
    const cards = group.querySelectorAll("[data-search-text]");
    if (!cards.length) continue;
    let count = 0;
    for (const card of cards) {
      card.hidden = !card.dataset.searchText.toLowerCase().includes(term);
      if (!card.hidden) count++;
    }
    const key = group.dataset.hallGroup;
    if (key) {
      root.querySelector(`[data-event-hall-filter="${key}"] span`).textContent = count;
      group.querySelector(".event-group-count").textContent = count + " 场";
    }
    group.querySelector(".hall-no-match").hidden = count > 0;
  }
}

root.addEventListener("input", event => {
  if (event.target.matches("[data-hall-search]")) filterHall(event.target);
});

async function hall() {
  const [allCars,active] = await Promise.all([api("/cars"),me?api("/cars/mine/active"):[]]);
  const myCarIds = new Set(active.map(car=>car.id));
  const cars = allCars.filter(car=>!myCarIds.has(car.id));
  return `<section class="hero hall-hero"><div><span class="eyebrow">国服酒馆战棋 · 单排</span><h1>组队大厅</h1><p>找人一起开打，满八人锁车可登记战绩。</p><div class="actions">${createCarLink()}${nav("leaderboard","积分排行","quiet")}</div></div><div class="hero-art" aria-hidden="true"></div></section>
    ${active.length?activeCarsPanel(active):""}
    <section class="recruiting-cars" aria-labelledby="recruiting-title">
      <div class="section-head"><h2 id="recruiting-title">正在招募</h2><div class="mobile-hall-action actions">${nav("leaderboard","积分排行","quiet")}${createCarLink()}</div></div>
      ${cars.length?hallSearch("cars","搜索车名或邀约说明"):""}
      <p class="hall-no-match" role="status" hidden>没有匹配的车队，试试其他关键词。</p>
      ${cars.length?`<div class="cards live-card-list">${cars.map(car =>
        `<a class="card car-card recruiting-card" data-search-text="${escape([car.title,car.notes].join(" "))}" href="#cars/${car.id}">
          <div class="car-card-status">${badge(car.memberCount>=car.capacity?"已满员":"招募中",car.memberCount>=car.capacity?"dim":"good")}<small>${carTime(car.startsAt)}</small></div>
          <h3>${escape(car.title)}</h3>${car.notes?`<p>${escape(car.notes)}</p>`:""}
          <div class="car-capacity"><span>上车人数</span><strong>${car.memberCount} / ${car.capacity}</strong></div>
          <progress class="tavern-progress" value="${car.memberCount}" max="${car.capacity}" aria-label="上车人数"></progress>
          <div class="mobile-card-foot"><small>国服单排</small><span>查看详情 ›</span></div>
        </a>`).join("")}</div>`:'<p class="hall-empty">暂时没有招募中的车队。</p>'}
    </section>`;
}

const eventStatus = {registration_open:"报名中",draw_blocked:"待处理",drawn:"已分桌",running:"进行中",results_public:"成绩已公示",completed:"已结束",cancelled:"已取消"};
const eventStartLabel = event => event.instantEvent&&["registration_open","draw_blocked"].includes(event.status)
  ? "满员自动开赛" : date(event.startsAt)+" 开赛";
const eventRegistrationPending = event => event.status==="registration_open" &&
  event.signupOpensAt && Date.now()<Date.parse(event.signupOpensAt);
const eventRegistrationOpen = event => event.status==="registration_open" &&
  !eventRegistrationPending(event) && Date.now()<Date.parse(event.signupClosesAt);
function eventStatusText(event) {
  if (eventRegistrationPending(event)) return "待报名";
  if (event.status==="registration_open" && !eventRegistrationOpen(event)) return "报名截止";
  if (eventRegistrationOpen(event) && event.confirmed>=event.capacity) return "满员候补";
  return eventStatus[event.status] || event.status;
}
const eventTeamMode = {individual:"个人赛",random:"随机分队",free:"自由组队"};
const yuan = fen => "¥" + (Number(fen)/100).toLocaleString("zh-CN",{maximumFractionDigits:2});
function fen(value) {
  if (!value) return 0;
  const [whole,fraction=""] = value.split(".");
  return Number(whole)*100+Number(fraction.padEnd(2,"0"));
}

function eventChampion(event) {
  if (event.teamMode !== "individual" || !event.champion) return "";
  return `<div class="event-card-champion"><span>冠军</span>
    <div><strong>${escape(event.champion)}</strong></div></div>`;
}

async function communityPrizePool(query) {
  const page = poolPage(query);
  const route = "events/prize-pool";
  const requested = new URLSearchParams(query).get("kind");
  const kind = Object.hasOwn(poolDetailLabels, requested) ? requested : "";
  const pool = await api("/prize-pool?"+new URLSearchParams({page,kind}));
  if (kind) return poolDetail(pool, kind, page, route, Boolean(me));
  return `<div class="pool-player">
    <section class="panel pool-overview" aria-labelledby="pool-title">
      <div class="pool-overview-heading"><h1 id="pool-title">社群公共奖金池</h1>${nav("events","返回赛事大厅","quiet")}</div>
      ${poolTotals(pool.availableFen,pool.confirmedFen,route)}
    </section>
    ${poolStatistics(pool.statistics,route)}
    <div class="pool-player-grid">
      <div class="stack">
      <section class="panel pool-sponsor-card"><h2>登记赞助</h2>
        <p>指定赛事由本场主办方确认到账。公共池赞助由运营确认。</p>
        ${me ? `<form class="stack" data-form="pool-sponsor">
          <label>赞助去向<select name="eventId"><option value="">社群公共奖金池</option>
            ${pool.events.map(event => `<option value="${escape(event.id)}">${escape(event.title)} · #${escape(event.id)}</option>`).join("")}
          </select></label>
          <label>赞助金额（元）<input name="amount" inputmode="decimal" placeholder="0.00" required></label>
          <label>备注（选填）<input name="note" maxlength="500"></label>
          <label class="pool-anonymous"><input name="anonymous" type="checkbox"> 匿名展示</label>
          <button class="primary">登记赞助</button>
        </form>` : action("pool-login","登录后登记赞助","quiet")}
      </section>
      ${me ? nav(route+"?kind=registered","我的赞助登记","quiet") : ""}
      ${poolLeaderboard(pool.leaderboard)}
      </div>
      <section class="panel pool-ledger-panel pool-desktop-ledger"><h2>奖金池流水</h2>${poolLedger(pool.entries,"events")}
        ${poolPaging("events/prize-pool",page,pool.entries.length===50)}</section>
    </div>
  </div>`;
}

async function eventHall() {
  const [events, registrations] = await Promise.all([
    api("/events"), me ? api("/events/mine/registrations").catch(()=>({})) : {}
  ]);
  const priority = event => registrations[event.id]==="confirmed" ? 0 :
    registrations[event.id]==="waitlisted" ? 1 : event.organizerId===me?.id ? 2 : 3;
  const archiveStatuses = ["results_public","completed"];
  const groups = [
    {key:"active",label:"待开赛与进行中",items:events.filter(event=>!archiveStatuses.includes(event.status)).sort((a,b)=>priority(a)-priority(b)),empty:"暂无待开赛或进行中的赛事。"},
    {key:"archive",label:"已公示与已结束",items:events.filter(event=>archiveStatuses.includes(event.status)),empty:"暂无已公示或已结束的赛事。"}
  ];
  const selected = hallState.events.group || (groups[0].items.length || !groups[1].items.length ? "active" : "archive");
  const card = (event, group) => `<a class="card event-card" data-phase="${escape(event.status)}" data-art="${Number(event.id)%3}" href="#events/${event.id}" data-hall-card="${group}" data-search-text="${escape([event.title,event.template,event.organizer].join(" "))}">
    <div class="event-card-top"><span class="event-kind">${event.teamMode==="individual"?"个人赛":"团队赛"}${registrations[event.id]==="confirmed"?" · 已报名":registrations[event.id]==="waitlisted"?" · 候补中":me && event.organizerId===me.id?" · 我主办":""}</span>${badge(eventStatusText(event),eventRegistrationOpen(event)?"good":"dim")}</div>
    <div><h3>${escape(event.title)}</h3><p>${escape(event.template)}</p></div>
    <div class="card-dates"><span><small>开赛</small><strong>${eventStartLabel(event)}</strong></span><span><small>报名截止</small><strong>${date(event.signupClosesAt)}</strong></span></div>
    ${eventChampion(event)}
    <div class="cardfoot"><span class="amount"><small class="mobile-event-prize-label">奖金</small>${yuan(event.poolFen)}</span>
      <small>${event.confirmed}/${event.capacity} 人${event.waiting ? ` · 候补 ${event.waiting}` : ""}</small></div>
    ${group==="active" ? `<progress class="mobile-event-progress tavern-progress" value="${event.confirmed}" max="${event.capacity}" aria-label="报名人数"></progress>` : ""}</a>`;
  const secondary = nav("events/templates","赛制模板","quiet")+nav("events/prize-pool","公共奖金池","quiet")+nav("leaderboard/events","积分排行","quiet");
  return `<div class="event-hall">
    <section class="event-stage"><div class="event-stage-copy"><h1>赛事大厅</h1><p>查看报名、分桌和赛果</p>
      <div class="actions">${nav("events/new","创建赛事","primary")}${secondary}</div></div></section>
    <div class="mobile-event-actions">
      ${nav("events/new","创建赛事","primary")}
      <nav class="mobile-event-links" aria-label="赛事工具">${secondary}</nav>
    </div>
    ${events.length?hallSearch("events","搜索赛事、赛制或主办方"):""}
    <div class="mobile-event-switch" role="group" aria-label="赛事分类">
      ${groups.map(group=>`<button type="button" data-event-hall-filter="${group.key}" aria-pressed="${group.key===selected}" aria-controls="event-hall-${group.key}">${group.label}<span>${group.items.length}</span></button>`).join("")}
    </div>
    <div class="event-hall-groups" data-hall-view="${selected}">${groups.map(group=>`<section class="event-hall-group" id="event-hall-${group.key}" data-hall-group="${group.key}" aria-labelledby="event-hall-heading-${group.key}">
      <h2 id="event-hall-heading-${group.key}">${group.label} <span class="event-group-count">${group.items.length} 场</span></h2>
      <p class="hall-no-match" role="status" hidden>本分类没有匹配的赛事，试试其他关键词。</p>
      ${group.items.length?`<div class="cards live-card-list">${group.items.map(event=>card(event,group.key)).join("")}</div>`:`<p class="muted event-group-empty">${group.empty}</p>`}
    </section>`).join("")}</div>
  </div>`;
}

function finalRuleDescription(rule) {
  if(rule.finalKind==="check_bo5") return `${rule.checkThreshold} 分听牌，后续局拿第一夺冠；最多 5 局，无人达成则按总分排名`;
  if(rule.finalKind==="points_threshold") return `有人累计达到 ${rule.finalThreshold} 分，本局确认后结算`;
  return `打满 ${rule.finalGames} 局后按累计积分排名`;
}

function templateTeamSummary(rule) {
  return rule.teamSize?`团队赛 · ${eventTeamMode[rule.teamMode]} · 每队 ${rule.teamSize} 人${rule.teammatesTogether==null?"":rule.teammatesTogether?(rule.advanceByTeamScore||rule.singleTable?" · 队友同桌":" · 首轮队友同桌"):" · 队友可分桌"}`:"个人赛";
}

function tieBreakSummary(rule) {
  return rule.advanceByTeamScore?"团队同分逐项比较全队各局名次，全部名次相同，再从最佳名次开始逐项比较首次取得的局次，较晚者优先；仍相同再按战队编号。":"同分逐项比较各局最佳名次，再比较最后一局名次。"+(rule.advanceTotals?"仍相同按报名编号从小到大排序。":"");
}

function rotationLabel(every) {
  return every===1?"每局智能换桌":`每 ${every} 局智能换桌`;
}

function advancementSummary(rule) {
  if(rule.advanceTotals) {
    const quotas=rule.advanceTotals.split(",").map(Number);
    const mode=rule.rotationEvery?rotationLabel(rule.rotationEvery)+" · ":"";
    return mode+(rule.advanceByTeamScore
      ? `全场团队总分 · 依次晋级 ${quotas.map(n=>n/rule.teamSize).join(" → ")} 队`
      : `全场总积分 · 依次晋级 ${quotas.join(" → ")} 人`);
  }
  return rule.advanceByTeamScore?`按团队总分晋级 · 每桌折算 ${rule.advancePerTable} 个名额`:`每桌前 ${rule.advancePerTable} 名晋级`;
}

function templateStages(rule,capacity) {
  const stages=[];
  let count=capacity;
  if(Number.isInteger(count)&&count>=8&&count<=256&&!rule.singleTable) {
    if(rule.advanceTotals) {
      for(const next of rule.advanceTotals.split(",").map(Number)) {
        if((count%8 && (rule.teamSize || rule.rotationEvery)) || next>=count || next<8 || next%8) return [];
        stages.push({count,tables:Math.ceil(count/8),next});
        count=next;
      }
    } else while(count>8) {
      const tables=Math.ceil(count/8);
      if(Math.floor(count/tables)<=rule.advancePerTable || (rule.advanceByTeamScore && (count%8!==0 || tables*rule.advancePerTable%rule.teamSize!==0))) break;
      stages.push({count,tables,next:tables*rule.advancePerTable});
      count=tables*rule.advancePerTable;
    }
  }
  if(count!==8||(!(rule.singleTable||(!rule.custom&&!rule.checkThreshold))&&!stages.length)) return [];
  return [...stages,{count:8,tables:1}];
}

function validTeamCapacity(rule,capacity) {
  return !rule.teamSize||(capacity%rule.teamSize===0&&capacity/rule.teamSize>=2&&(!rule.teammatesTogether||capacity%8===0));
}

function templateDefaultCapacity(rule, preferred=16) {
  if (!rule) return preferred;
  if (rule.singleTable) return 8;
  if(validTeamCapacity(rule,preferred)&&templateStages(rule,preferred).length) return preferred;
  for(let size=9;size<=256;size++) {
    if(validTeamCapacity(rule,size)&&templateStages(rule,size).length) return size;
  }
  return preferred;
}

function eventTemplatePreview(rule,capacity) {
  if(!rule) return "";
  const stages=templateStages(rule,capacity);
  const teamReady=validTeamCapacity(rule,capacity);
  const ready=teamReady&&stages.length;

  const hint=rule.advanceTotals?`人数须大于首轮名额，团队赛与轮换赛须满桌。可选 ${templateDefaultCapacity(rule)} 人。`:rule.singleTable?"单桌赛固定 8 人。":`适合的参赛人数示例：${rule.advancePerTable===1?64:rule.advancePerTable===2?32:"16、32"} 人。`;
  return `<div class="score-title"><h2>赛制预览</h2>${badge(rule.custom?"我的模板":"内置模板",rule.custom?"good":"dim")}</div>
    <dl class="event-template-facts">
      <div><dt>赛事类型</dt><dd>${rule.singleTable?"8 人单桌赛":"多轮晋级赛"}</dd></div>
      <div><dt>参赛模式</dt><dd>${templateTeamSummary(rule)}</dd></div>
      ${!rule.singleTable?`<div><dt>常规轮</dt><dd>每桌 ${rule.regularGames} 局 · ${advancementSummary(rule)}</dd></div>`:""}
      <div><dt>${rule.singleTable?"结算规则":"决赛规则"}</dt><dd>${finalRuleDescription(rule)}</dd></div>
    </dl>
    ${!teamReady?`<p class="note">参赛人数须能按每队 ${rule.teamSize} 人整分，且至少有两队${rule.teammatesTogether?"；同队同桌时须为 8 的倍数":""}。可尝试 ${templateDefaultCapacity(rule)} 人。</p>`:ready?`<ol class="event-template-path" aria-label="满员时的赛程">${stages.map((stage,index)=>`<li>
      <strong>${stage.next?`第 ${index+1} 轮`:rule.singleTable?"单桌赛":"决赛"}</strong>
      <span>${stage.count} 人 · ${stage.tables} 桌${stage.next?(rule.advanceByTeamScore?` · ${stage.next/rule.teamSize} 队晋级`:` · ${stage.next} 人晋级`):""}</span>
      </li>`).join("")}</ol>`:`<p class="note">当前人数无法按此模板产生 8 人决赛。${hint}</p>`}
    ${checkFormatPreview(rule)}
    <p class="muted">以上按满员预估。积分依次为 9、7、6、5、4、3、2、1 分。${tieBreakSummary(rule)}</p>`;
}

function validateEventTimes(form, showErrors = false) {
  const fields=Object.fromEntries(new FormData(form));
  const opens=dateTimeValue(fields,"signupOpensAt");
  const closes=dateTimeValue(fields,"signupClosesAt");
  const starts=dateTimeValue(fields,"startsAt");
  const errors={
    signupOpensAt:opens&&closes&&opens>=closes?"报名开始必须早于报名截止。":"",
    signupClosesAt:closes&&closes<=new Date()?"报名截止必须晚于当前时间。":"",
    startsAt:starts&&closes&&starts<=closes?"开赛时间必须晚于报名截止。":""
  };
  return validateDateTimeFields(form,fields,errors,showErrors);
}

async function createEvent() {
  const [rules,pool]=await Promise.all([api("/event-rule-templates"),api("/prize-pool").catch(()=>null)]);
  const capacity=templateDefaultCapacity(rules[0]);
  return pageHead("创建赛事","报名截止后按赛制安排桌次。",nav("events","返回赛事大厅","quiet"))+
    `<form data-form="create-event" class="event-create-form">
      <section class="panel event-create-setup" aria-labelledby="event-create-setup-title">
        <div class="event-create-section-head"><h2 id="event-create-setup-title">基本信息与赛制</h2>${nav("events/templates/new","新建赛制模板","quiet")}</div>
        <div class="form-grid">
          <label class="full">赛事名称<input name="title" maxlength="160" required></label>
          <label>赛制模板<select name="templateId" required>${rules.map(rule=>`<option value="${rule.id}" data-rule="${escape(JSON.stringify(rule))}">${escape(rule.title)}</option>`).join("")}</select></label>
          <label>参赛人数<input name="capacity" type="number" min="8" max="256" value="${capacity}" ${rules[0]?.singleTable?"readonly":""} required></label>
          <fieldset class="full stack" data-team-seating ${rules[0]?.teamSize?"":"hidden"}>
            <legend>团队赛分桌</legend>
            <label>分桌方式<select name="seatingMode" ${rules[0]?.teamSize?"":"disabled"}>
              <option value="random">系统随机分桌</option><option value="free">玩家自由选桌</option>
            </select></label>
            <label>首轮每桌同队人数上限（选填）<input name="firstRoundTeamLimit" type="number" min="1" max="${rules[0]?.teamSize || 8}" ${rules[0]?.teamSize?"":"disabled"}></label>
            <p class="muted" data-seating-hint></p>
          </fieldset>
        </div>
      </section>
      <aside class="event-create-sidebar" aria-label="所选赛制">
        <section class="panel event-template-preview" data-template-preview aria-live="polite">${eventTemplatePreview(rules[0],capacity)}</section>
      </aside>
      <section class="panel event-create-schedule" aria-labelledby="event-create-schedule-title">
        <div class="event-create-section-head"><h2 id="event-create-schedule-title">报名与开赛时间</h2><span class="event-time-zone">北京时间 · 5 分钟一档</span></div>
        <div class="form-grid">
          ${dateTimeField("signupOpensAt","报名开始（可选）","留空则发布后立即开放报名。")}
          ${dateTimeField("signupClosesAt","报名截止","",true)}
          ${dateTimeField("startsAt","首轮开赛时间（可选）","留空则正式名额满员后自动分桌开赛。")}
          <details class="full"><summary>配置后续轮次开赛时间</summary>
            ${roundScheduleFields({}, {lastRound:templateStages(rules[0],capacity).length})}
          </details>
        </div>
      </section>
      <section class="panel event-create-details" aria-labelledby="event-create-details-title">
        <div class="event-create-section-head"><h2 id="event-create-details-title">比赛说明与奖金</h2></div>
        <div class="form-grid">
          <label class="full">比赛说明<textarea name="instructions" rows="5" maxlength="8000" required></textarea></label>
          <label>初始奖金（人民币，可选）<input name="initial" type="number" min="0" max="1000000" step="0.01"></label>
          ${prizeSourceChoice(pool)}
          <label data-prize-sponsor hidden>赞助商名称<input name="initialSponsor" disabled maxlength="160" placeholder="展示在赛事奖金来源里"></label>
        </div>
      </section>
      <div class="event-create-submit"><button class="primary" type="submit">发布赛事</button></div>
    </form>`;
}

/** 初始奖金来源。公共奖金池是社群资金，非运营发布时只记申请，由运营确认后划拨。 */
function prizeSourceChoice(pool) {
  const admin=me?.platformAdmin;
  const poolHint=admin
    ? `你是运营，发布后直接从公共池划拨${pool?"（当前可划拨 "+yuan(pool.availableFen)+"）":""}，余额不足时发布不会成功。`
    : `提交后由运营确认划拨，确认前不计入奖金池${pool?"（公共池当前可划拨 "+yuan(pool.availableFen)+"）":""}。`;
  const hints={organizer:"记为主办方承诺，发布即计入奖金池。",
    sponsor:"填写赞助商名称，发布即计入奖金池，并在赛事页展示赞助商。",pool:poolHint};
  const options=[["organizer","主办方承诺"],["sponsor","标注赞助商"],["pool","公共奖金池"]];
  return `<fieldset class="full rule-choice prize-source-choice" data-prize-source hidden>
    <legend>初始奖金来源</legend>
    <div>${options.map(([value,label],index)=>`<label><input type="radio" name="initialPrizeSource" value="${value}" ${index===0?"checked":""}><span>${label}</span></label>`).join("")}</div>
    <p class="muted" data-prize-hint>${hints.organizer}</p>
    <p class="muted" data-prize-hint-pool hidden>${poolHint}</p>
  </fieldset>`;
}

/** 切换来源时只换说明和赞助商输入框，不重绘整页，保留已填内容。 */
root.addEventListener("input",event=>{
  if(event.target.name==="initial" && event.target.form?.dataset.form==="create-event") updatePrizeSource(event.target.form);
});
function updatePrizeSource(form) {
  const source=form.elements.initialPrizeSource?.value||"organizer";
  const sponsor=form.querySelector("[data-prize-sponsor]");
  const input=form.elements.initialSponsor;
  const funded=form.elements.initial.valueAsNumber>0;
  form.querySelector("[data-prize-source]").hidden=!funded;
  sponsor.hidden=!funded || source!=="sponsor";
  input.required=!sponsor.hidden;
  input.disabled=sponsor.hidden;
  const hints={organizer:"记为主办方承诺，发布即计入奖金池。",sponsor:"填写赞助商名称，发布即计入奖金池，并在赛事页展示赞助商。"};
  const hint=form.querySelector("[data-prize-hint]");
  const poolHint=form.querySelector("[data-prize-hint-pool]");
  hint.textContent=hints[source]||"";
  hint.hidden=source==="pool";
  poolHint.hidden=source!=="pool";
}

function eventResultRow({name, place, points, badges, status = "", games = [], mine = false, podium = false}) {
  return `<li class="event-result-row${games.length?" has-games":""}" ${podium&&place<=3?`data-podium="${place}"`:""} ${mine?'data-mine="true"':""}>
    ${place!=null?`<span class="event-result-place" aria-label="第 ${place} 名">${place}</span>`:""}
    <div class="event-result-identity">
      <div class="event-result-name"><strong>${escape(name)}</strong>${nameOrnaments(badges)}</div>
      <div class="event-result-tags">
        ${mine?badge("我","seat-marker seat-self"):""}${status?badge(status,status==="已晋级"?"good":"dim"):""}${achievementTags(badges)}
      </div>
    </div>
    <div class="event-result-points"><strong>${points}</strong> <small>分</small></div>
    ${games.length?`<ul class="event-result-games" aria-label="逐局成绩">${games.map(game=>`<li>
      <span>第 ${game.game} 局${game.table?` · ${game.table} 桌`:""}</span><strong>第 ${game.rank} 名</strong><small>${game.points} 分</small></li>`).join("")}</ul>`:""}
  </li>`;
}

function eventResultList(rows, label, ranked = true) {
  return `<div class="event-result-list ${ranked?"":"event-result-unranked"}">
    <div class="event-result-columns" aria-hidden="true">${ranked?"<span>名次</span>":""}<span>${label}</span><span>积分</span></div>
    <ol aria-label="${label}成绩">${rows.map(eventResultRow).join("")}</ol>
  </div>`;
}

function rotationHistory(tables) {
  const groups=new Map();
  for(const table of tables) for(const row of table.standings) for(const game of row.games) {
    const key=game.game+"-"+game.table;
    if(!groups.has(key)) groups.set(key,{number:game.game,desk:game.table,rows:[]});
    groups.get(key).rows.push({name:row.name,place:game.rank,points:game.points});
  }
  const stage=tables[0].stage;
  const totals=tables.flatMap(t=>t.standings).sort((a,b)=>a.overallPlace-b.overallPlace||b.points-a.points);
  return `<details class="event-result-desk" data-event-history="rotation-${stage}">
    <summary><strong>第 ${stage} 轮 · 轮换积分明细</strong><small>${totals.length} 人</small></summary>
    ${eventResultList(totals.map(row=>({...row,place:row.overallPlace,status:row.advanced==null?"":row.advanced?"已晋级":"未晋级"})),"选手",!!totals[0]?.overallPlace)}
    </details>`+[...groups.values()].sort((a,b)=>b.number-a.number||a.desk-b.desk).map(g=>
      `<details class="event-result-desk" data-event-history="${stage}-${g.number}-${g.desk}">
        <summary><strong>第 ${stage} 轮 · 第 ${g.number} 局 · 第 ${g.desk} 桌</strong><small>已确认</small></summary>
        ${eventResultList(g.rows.sort((a,b)=>a.place-b.place),"选手")}
      </details>`).join("");
}

function eventHistory(history) {
  if (!history?.length) return "";
  const tables=[...history].sort((a,b)=>b.stage-a.stage||a.table-b.table);
  return `<section class="panel event-history" data-pane="history"><div class="event-results-heading">
    <h2>各轮战绩与积分</h2><p>展开桌次查看已确认的逐局成绩。</p></div>
    ${[...new Set(tables.map(t=>t.stage))].map(stage=>{
      const round=tables.filter(t=>t.stage===stage);
      if(round[0].standings[0]?.games[0]?.table) return rotationHistory(round);
      return round.map(table=>`<details class="event-result-desk" data-event-history="${table.stage}-${table.table}">
      <summary><strong>第 ${table.stage} 轮 · 第 ${table.table} 桌</strong><small>${table.standings.length} 人</small></summary>
      ${eventResultList(table.standings.map(row=>({...row,status:row.advanced===true?"已晋级":row.advanced===false?"未晋级":""})),"选手")}
    </details>`).join("");
    }).join("")}</section>`;
}

function eventSeatName(name, badges) {
  const icons = nameOrnaments(badges);
  const suffix = name?.lastIndexOf("#") ?? -1;
  if (!icons || suffix < 1) return escape(name) + icons;
  return escape(name.slice(0, suffix)) + `<span class="seat-id-tail">${escape(name.slice(suffix))}${icons}</span>`;
}

function eventScores(board, detail) {
  const badges=detail.achievementBadges;
  const history=eventHistory(board.history);
  if (board.results.length) {
    const teams=(detail.teamStandings||[]).filter(row=>row.advanced==null);
    const results=board.results.map(row=>({...row,mine:row.playerId===me?.id,badges:badges?.[row.playerId]}));
    if (teams.length) {
      const legacyTeams=new Map((detail.teams||[]).flatMap(team=>team.members.map(name=>[name,team.name])));
      const teamNames=new Set(teams.map(team=>team.name));
      const grouped=new Map();
      for (const row of results) {
        const name=row.teamName??legacyTeams.get(row.name);
        const key=teamNames.has(name)?name:null;
        if (!grouped.has(key)) grouped.set(key,[]);
        grouped.get(key).push(row);
      }
      const cards=teams.map((team,index)=>`<article class="event-result-team">
        <div class="event-result-team-head" data-podium="${index+1}">
          <span class="event-result-place" aria-label="第 ${index+1} 名">${index+1}</span>
          <h3>${escape(team.name)}</h3>
          <div class="event-result-points"><small>团队总分</small> <strong>${team.points}</strong> <small>分</small></div>
        </div>
        ${eventResultList(grouped.get(team.name)||[],"队员",false)}
      </article>`).join("");
      const unassigned=grouped.get(null);
      return `<section class="panel event-final-scores" data-pane="results"><h2>团队决赛成绩</h2><div class="event-result-teams">${cards}
        ${unassigned?.length?eventResultList(unassigned,"未关联战队的选手",false):""}
      </div></section>`+history;
    }
    return `<section class="panel event-final-scores" data-pane="results"><h2>最终排名</h2>
      ${eventResultList(results.map(row=>({...row,place:row.rank,podium:true})),"选手")}</section>`+history;
  }
  if (!board.desks.length) return history;
  const advanceTotal=detail.rounds.find(round=>round.number===board.stageNo)?.tables[0]?.advanceTotal;
  const desks=[...board.desks].sort((a,b)=>Number(b.myTable)-Number(a.myTable));
  return eventLiveRanking(board,detail)+`<section class="panel event-report" data-pane="report"><h2>第 ${board.stageNo} 轮 · 比赛报分</h2>
    ${board.rotationEvery?`<p class="muted">${rotationLabel(board.rotationEvery)} · 全场确认后自动换桌，积分保留。</p>`:""}
    ${board.roundStartsAt?`<p>${board.waitingForRound?"本轮尚未开赛，预计":"本轮计划开赛"} ${date(board.roundStartsAt)}（北京时间）</p>`:""}
    <details class="report-rules"><summary>报分规则</summary><p>${board.checkThreshold?`累计 ${board.checkThreshold} 分听牌，之后获单局第一夺冠，最多 5 局`:board.gameLimit?`本轮每桌 ${board.gameLimit} 局`:`本桌有人累计达到 ${board.pointsThreshold} 分后结算`}。名次自动保存，再次点击已选名次可取消。本桌队长、主办方或协办管理员确认后才能进入下一局。</p></details>
    ${desks.map((desk,index)=>{
      const registered=desk.seats.filter(seat=>seat.rank).length;
      const seats=[...desk.seats].sort((a,b)=>Number(b.mine)-Number(a.mine));
      const current=desk.complete?0:desk.nextGame;
      const qualified=desk.complete?(board.history||[]).find(table=>table.stage===board.stageNo&&table.table===desk.number)
        ?.standings.filter(row=>row.advanced===true)||[]:[];
      const games=Array.from({length:board.gameLimit??(desk.complete?desk.nextGame-1:desk.nextGame)},(_,index)=>{
        const number=index+1;
        const status=number<desk.nextGame?"已确认":number===current&&desk.open?"登记中":"待开始";
        return `<li data-state="${status}" ${number===current?'aria-current="step"':""}>第 ${number} 局 <small>${status}</small></li>`;
      }).join("");
      return `<details class="event-desk" data-card-version="${desk.scorecardVersion||""}" data-table-number="${desk.number}" data-score-desk="${desk.id}" ${desk.myTable?"data-own-desk":""} ${desk.myTable||index===0&&board.organizer?"open":""}>
        <summary><strong>第 ${desk.number} 桌</strong>${desk.myTable?badge("我的桌","seat-marker seat-table"):""}<small>${desk.waitingForTables?"等待换桌":desk.complete?"本桌已完成":`第 ${current} 局`}</small></summary>
        ${desk.waitingForTables?`<p class="note">第 ${current-1} 局已确认 · 全场 ${board.desks.filter(row=>row.complete||row.nextGame>=current).length}/${board.desks.length} 桌完成，全桌确认后自动换桌。</p>`:desk.complete?(qualified.length?`<div class="event-table-qualifiers">${badge("已晋级","good")} <span>${qualified.map(row=>escape(row.name)).join("、")}</span></div>`
          :advanceTotal||detail.event.advanceByTeamScore?`<p class="muted">晋级名单将在本轮全部桌结算后公布。</p>`:""):`<div class="event-report-body">
          ${!desk.open?"<p>开赛后可登记本局名次。</p>":desk.myTable||board.organizer?scoreProgress(`第 ${current} 局 · 已登记`,registered,seats.length,"本局登记进度"):""}
          <div class="score-entries">${seats.map(seat=>`<div data-player-name="${escape(seat.name)}" class="score-entry ${seat.mine?"event-own-seat":""}">
            <div class="event-seat-name">${seat.teamName?badge(seat.teamName,"event-team-prefix"):""}<strong>${eventSeatName(seat.name,badges?.[seat.playerId])}</strong><span class="seat-roles">${seat.mine?badge("我","seat-marker seat-self"):""}${seat.captain?badge("队长","seat-marker seat-captain"):""}${seat.onCheck?badge("已听牌","good"):""}${achievementTags(badges?.[seat.playerId])}</span></div>
            ${desk.canReplace?action("event-replace:"+desk.id+":"+seat.id,desk.open?"弃权并补位":"移除选手","danger"):""}
            ${seat.editable?renderRankPicker({ key: `${desk.id}:${current}:${seat.id}`, group: "event-ranks", displayName: seat.name, rank: seat.rank, players:seats, occupied: seat.occupiedRanks, version: seat.version }):seat.rank?`<small class="event-score-state">第 ${seat.rank} 名</small>`:desk.open&&(desk.myTable||board.organizer)?"<small class=\"event-score-state\">待登记</small>":""}
          </div>`).join("")}</div>
          ${desk.canConfirm?`<div class="actions score-actions"><button class="primary" data-action="event-confirm:${desk.id}:${current}" ${registered===seats.length?"":"disabled"}>确认第 ${current} 局成绩</button></div>`:""}
        </div>`}
        <ol class="event-game-steps" aria-label="本桌局次">${games}</ol>
      </details>`;
    }).join("")}</section>`+history;
}

const eventRewardPhase = event => ["results_public","completed","cancelled"].includes(event.status)
  ? event.status : Date.now()>=Date.parse(event.startsAt) ? "locked" : "before-start";

function eventRewards(plan) {
  const states={pending:"待发放",issued:"已发放",exception:"异常"};
  const description=item=>item.kind==="cash"?yuan(item.amountFen):escape(item.goodsName)+" × "+item.quantity;
  return `<section class="panel" data-pane="prizes"><div class="score-title"><h2>奖励分配与发放</h2>${badge(plan.locked?"方案已锁定":"方案未锁定",plan.locked?"good":"dim")}</div>
    <p>已分配奖金 ${yuan(plan.allocatedFen)}。主办方在线下发放，系统登记状态。</p>
    <p class="muted">${plan.locked?"奖励分配已锁定。":"比赛开始时自动锁定奖励分配。"}${plan.payouts.length?"":"成绩公示后才可登记发放。"}</p>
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
      ${plan.payoutEditable&&payout.status!=="issued"?`<form class="form-grid reward-form" data-form="reward-payout" data-payout="${payout.id}"><label>发放状态<select name="status">${Object.entries(states).map(([value,label])=>`<option value="${value}" ${value===payout.status?"selected":""}>${label}</option>`).join("")}</select></label><label>备注（选填）<input name="note" value="${escape(payout.note)}" maxlength="1000"></label><div class="actions full"><button>保存发放状态</button></div></form>`:""}`).join("")}`:""}
    </section>`;
}

function cancellationPanel(event, detail, organizer) {
  if(event.status==="cancelled") return `<section class="panel"><h2>赛事已取消</h2>
    <p class="event-instructions">${escape(detail.cancellationReason||"主办方已取消本场比赛。")}</p></section>`;
  if(!organizer||!["registration_open","draw_pending","draw_blocked","drawn"].includes(event.status)) return "";
  return `<details class="panel" data-pane="info"><summary>取消赛事</summary><form data-form="event-cancel" class="stack reward-form">
    <label>取消原因<textarea name="reason" maxlength="500" required placeholder="原因将在赛事页公开"></textarea></label>
    <div class="actions"><button class="danger">确认取消赛事</button></div></form></details>`;
}

function teammateTag(detail,name) {
  const index=(detail.teams||[]).findIndex(team=>team.members.includes(name));
  return index<0?"":`<span class="event-team-tag" data-tone="${index%4}">${escape(detail.teams[index].name)}</span>`;
}

function eventDraws(detail) {
  const rounds=detail.rounds;
  const myTable=table=>Boolean(me&&table.seats.some(seat=>seat.playerId===me.id));
  return `<section class="panel event-draws" data-pane="draw" data-drawn="${!!rounds.length || !!detail.drawIssue}"><h2>各轮分桌</h2>
    ${cutoffControls(detail,escape)}
    ${rounds.length?[...rounds].reverse().map((round,index)=>`<details class="event-draw-round" data-draw-round="${round.number}" ${index===0?"open":""}>
      <summary class="draw-round-summary">
        <span class="draw-round-title"><strong>第 ${round.number} 轮</strong><small>${round.tables.length} 桌 · ${round.tables.reduce((sum,table)=>sum+table.seats.length,0)} 人</small></span>
        ${round.tables.some(myTable)?'<span class="draw-own-round">有我的桌</span>':""}
        ${badge(round.complete?"已结算":"已分桌",round.complete?"good":"dim")}
        <span class="draw-chevron" aria-hidden="true"></span>
      </summary>
      <div class="event-draw-grid">${[...round.tables].sort((a,b)=>Number(myTable(b))-Number(myTable(a))).map(table=>`<section class="event-draw-table ${myTable(table)?"draw-my-table":""}" data-draw-table="${table.number}" tabindex="-1">
        <header><div class="draw-table-title"><h3>第 ${table.number} 桌</h3>${myTable(table)?badge("我的桌","seat-marker seat-table"):""}</div>
          <small>${table.seats.length} 人 · ${table.advanceTotal?(detail.event.advanceByTeamScore?`全场前 ${table.advanceTotal/detail.event.teamSize} 队晋级`:`全场总积分前 ${table.advanceTotal} 名晋级`):table.advanceCount?(detail.event.advanceByTeamScore?"按团队总分晋级":`前 ${table.advanceCount} 晋级`):"决赛"}</small></header>
        <ol>${table.seats.map((seat,seatIndex)=>`<li class="event-draw-seat${seat.teamName&&seatIndex>0&&seat.teamName!==table.seats[seatIndex-1].teamName?" draw-team-start":""}">
          <span class="seat-number" aria-label="座位 ${seat.number}">${seat.number}</span>
          <div class="event-draw-player"><strong>${seat.teamName?badge(seat.teamName,"event-team-prefix"):""}${copyablePlayerName(seat.displayName)}${nameOrnaments(detail.achievementBadges?.[seat.playerId])}</strong>
            <div class="event-draw-status">${seat.captain?badge("队长","seat-marker seat-captain"):""}
              ${seat.replacement?badge("递补","event-draw-replacement"):""}
              ${seat.advanced===true?badge("已晋级","good"):seat.advanced===false?badge("未晋级","dim"):""}
              ${achievementTags(detail.achievementBadges?.[seat.playerId])}
            </div>
          </div>
        </li>`).join("")}</ol>
      </section>`).join("")}</div>
    </details>`).join(""):detail.drawIssue?"":"<p>报名截止后自动公布抽签结果。</p>"}
  </section>`;
}

function filterRoster(input) {
  const roster=input.closest(".event-registration-roster");
  const query=input.value.trim().toLowerCase();
  let count=0;
  for (const group of roster.querySelectorAll(".registration-group")) {
    let matches=0;
    for (const row of group.querySelectorAll("[data-registrant]")) {
      row.hidden=!row.dataset.registrant.toLowerCase().includes(query);
      if (!row.hidden) matches++;
    }
    group.hidden=!!query && !matches;
    count+=matches;
  }
  roster.querySelector("[data-search-count]").textContent=query?(count?"匹配 "+count+" 人":"未找到匹配的选手"):"";
}
root.addEventListener("input",event=>{
  if(event.target.matches("[data-roster-search]")) filterRoster(event.target);
});

function eventRegistrationRoster(detail) {
  const {event,registrants,achievementBadges}=detail;
  const groups=[["confirmed","正式报名"],["waitlisted","候补顺序"],["removed","弃权"]];
  return `<details class="panel event-registration-roster" data-pane="roster" open>
    <summary class="registration-summary">
      <span class="registration-title">报名名单</span>
      <span class="registration-count"><strong>${event.confirmed} / ${event.capacity}</strong> 人</span>
      <span class="registration-wait">候补 ${event.waiting}</span>
      <span class="registration-chevron" aria-hidden="true"></span>
    </summary>
    <div class="roster-tools"><input type="search" data-roster-search placeholder="搜索昵称或战网 ID" aria-label="搜索报名名单">
      ${me&&registrants.some(person=>person.playerId===me.id)?'<button type="button" class="quiet" data-find-seat>定位到我</button>':""}
    </div><div role="status" class="muted" data-search-count></div>
    <div class="event-registration-groups">${groups.map(([status,label])=>{
      const names=registrants.filter(person=>person.status===status);
      if(status!=="confirmed"&&!names.length) return "";
      return `<section class="registration-group" data-registration-status="${status}">
        <div class="registration-group-head"><h3>${label}</h3>
          ${status==="confirmed"?`<progress class="tavern-progress" value="${event.confirmed}" max="${event.capacity}" aria-label="正式报名进度"></progress>`:""}
        </div>
        ${names.length?`<ol class="registration-grid" role="list">${names.map((person,index)=>`<li data-registrant="${escape(person.displayName)}" ${me&&person.playerId===me.id?'data-my-seat tabindex="-1"':""}>
          <span class="registration-number" aria-hidden="true">${index+1}</span>
          <div class="registration-name">
            <div class="registration-player">${copyablePlayerName(person.displayName)}${nameOrnaments(achievementBadges?.[person.playerId])}</div>
            <div class="registration-tags">${me&&person.playerId===me.id?badge("我","good"):""}${teammateTag(detail,person.displayName)}${achievementTags(achievementBadges?.[person.playerId])}</div>
          </div>
        </li>`).join("")}</ol>`:"<p class='muted'>暂无正式报名。</p>"}
      </section>`;
    }).join("")}</div>
  </details>`;
}

function eventTeamPanel(detail) {
  const {event,teams}=detail;
  if (!event.teamSize) return "";
  return `<section class="panel" data-pane="roster"><h2>战队名单</h2>
    <p>${eventTeamMode[event.teamMode]} · 每队 ${event.teamSize} 人。${event.teammatesTogether?(event.advanceByTeamScore?"同队必须同桌。":"首轮同队同桌，后续轮次随机分桌。"):"队友可分桌。"}${event.advanceByTeamScore?"常规轮按全场战队总分整队晋级。同分时将全队各局名次从好到差排列并逐项比较，全部名次相同，再从最佳名次开始逐项比较首次取得的局次，较晚者优先；仍相同再按战队编号。":"常规轮按各桌个人积分晋级。"}</p>
    ${(detail.teamStandings||[]).map(row=>`<div class="row"><strong>第 ${row.round} 轮 · ${escape(row.name)}</strong><small>${row.points} 分${row.advanced==null?"":row.advanced?" · 已晋级":" · 未晋级"}</small></div>`).join("")}
    ${teams.length?`<div class="event-draw-grid">${teams.map(team=>`<section class="event-draw-table">
      <header><h3>${escape(team.name)}</h3><small>${team.members.length} / ${event.teamSize} 人</small></header>
      <ol>${team.members.map(name=>`<li>${escape(name)}</li>`).join("")}</ol>
    </section>`).join("")}</div>`:`<p>${event.teamMode==="random"?"报名截止后统一随机分队。":"暂无战队。"}</p>`}
  </section>`;
}

function needsTeamSignup(event) {
  return event.teamMode==="free" && event.confirmed<event.capacity;
}

function freeTeamSignup(detail) {
  const options=detail.teams.filter(team=>team.members.length<detail.event.teamSize);
  const canCreate=detail.teams.length<detail.event.capacity/detail.event.teamSize;
  return `<section class="panel stack" data-pane="roster" data-team-signup><h2>报名组队</h2><p>创建或加入一支战队后即完成报名。报名截止时战队须满员。</p>
    ${options.length?`<form class="form-grid" data-form="event-team-join">
      <label>加入战队<select name="teamId">${options.map(team=>`<option value="${team.id}">${escape(team.name)}（${team.members.length}/${detail.event.teamSize}）</option>`).join("")}</select></label>
      <div class="actions"><button class="primary">加入并报名</button></div></form>`:""}
    ${canCreate?`<form class="form-grid" data-form="event-team-join">
      <label>战队名称<input name="teamName" maxlength="40" required></label>
      <div class="actions"><button class="primary">创建并报名</button></div></form>`:""}
  </section>`;
}

// 选队表单在报分刷新区域之外。仅更新变化的选项，保留已选战队和正在输入的队名。
function syncFreeTeamSignup(section,detail) {
  const template=document.createElement("template");
  template.innerHTML=freeTeamSignup(detail);
  const next=template.content;
  const select=section.querySelector("[name=teamId]");
  const options=next.querySelector("[name=teamId]");
  if(!options) select?.form.remove();
  else if(!select) section.querySelector("p").after(options.form);
  else if(select.innerHTML!==options.innerHTML) {
    const selected=select.value;
    select.replaceChildren(...options.children);
    select.value=selected;
    if(select.selectedIndex<0) {
      const prompt=new Option("战队名额有变化，请重新选择","",false,true);
      prompt.disabled=true;
      select.prepend(prompt);
      select.required=true;
    }
  }
  const create=section.querySelector("[name=teamName]");
  const available=next.querySelector("[name=teamName]");
  if(!available) create?.form.remove();
  else if(!create) section.append(available.form);
}

function eventSeating(seating) {
  if (!seating) return "";
  return `<section class="panel stack event-seating" data-pane="${seating.open?"seating":"draw"}"><h2>${seating.mode==="free"?"自由选桌":"随机分桌"}</h2>
    ${seating.firstRoundTeamLimit?`<p>首轮每桌同队最多 ${seating.firstRoundTeamLimit} 人。</p>`:""}
    ${seating.tables.length?`<p>第 ${seating.stage} 轮${seating.myTable?` · 你在第 ${seating.myTable} 桌`:""}</p>
      ${seating.tables.map(table=>`<div class="row"><span>第 ${table.number} 桌 · ${table.occupied}/${table.capacity} 人</span>
        ${seating.open&&seating.myTable!==table.number&&table.occupied<table.capacity
          ?action(`event-seat:${seating.stage}:${table.number}`,"选这桌","quiet"):""}</div>`).join("")}
      ${seating.canFill?action(`event-fill-seats:${seating.stage}`,"系统补齐未选座位","quiet"):""}`:""}
    </section>`;
}

function eventScoreSections(detail,board) {
  const scores = eventScores(board,detail);
  const seats = eventSeating(detail.seating);
  const champion = eventChampion(detail.event);
  const lead = board.results.length || (board.desks.length && !detail.seating?.open)
    ? scores + (champion ? `<div data-pane="results">${champion}</div>` : "") + seats : seats + scores;
  return lead + eventRegistrationRoster(detail) + eventTeamPanel(detail) + eventDraws(detail);
}

function organizerEditForm(event,editVersion) {
  const beijingTime=value=>new Date(Date.parse(value)+8*3600000).toISOString().slice(0,16).replace("T"," ");
  return `<details class="panel event-edit" id="event-edit-panel" data-pane="info"><summary>修改赛事</summary>
    <form class="stack" data-form="event-edit" data-edit-version="${escape(editVersion)}" data-cutoff="${escape(event.signupClosesAt)}" data-start="${escape(event.startsAt)}" data-signup-open="${escape(event.signupOpensAt||"")}">
      <label>赛事名称<input name="title" value="${escape(event.title)}" maxlength="160" required></label>
      <label>赛事说明<textarea name="instructions" maxlength="8000" rows="4" required>${escape(event.instructions)}</textarea></label>
      ${!event.instantEvent&&event.status!=="drawn"?dateTimeField("signupClosesAt","报名截止","北京时间。修改截止时间后将按新时间分桌。",true,beijingTime(event.signupClosesAt)):""}
      ${!event.instantEvent?dateTimeField("startsAt","开赛时间","北京时间",true,beijingTime(event.startsAt)):""}
      <label>修改原因<textarea name="reason" maxlength="500" rows="2" required></textarea></label>
      <p class="auth-error" role="alert" hidden></p>
      <button type="submit" class="primary" data-busy="正在保存…">保存赛事修改</button>
    </form>
  </details>`;
}

function eventEditPayload(form,data) {
  const payload={title:data.title.trim(),instructions:data.instructions.trim(),reason:data.reason.trim(),
    expectedVersion:form.dataset.editVersion||undefined};
  if(!payload.title || !payload.instructions || !payload.reason)
    throw new Error("请填写赛事名称、说明和修改原因");
  for(const name of ["signupClosesAt","startsAt"]) {
    const input=form.elements.namedItem(name);
    if(!input || input.value===input.defaultValue) continue;
    const value=dateTimeValue(data,name);
    if(!value) throw new Error("请选择有效时间，分钟须为 5 的倍数");
    if(value.getTime()<=Date.now()) throw new Error(name==="signupClosesAt"?"报名截止须晚于当前时间":"开赛时间须晚于当前时间");
    payload[name]=value.toISOString();
  }
  const cutoff=Date.parse(payload.signupClosesAt||form.dataset.cutoff);
  const start=Date.parse(payload.startsAt||form.dataset.start);
  if(form.dataset.extending && !payload.signupClosesAt) throw new Error("请先选择新的报名截止时间");
  if(payload.signupClosesAt&&form.dataset.signupOpen&&cutoff<=Date.parse(form.dataset.signupOpen))
    throw new Error("报名截止须晚于报名开始");
  if(start<=cutoff) throw new Error("开赛时间须晚于报名截止");
  return payload;
}

function withdrawalControl(detail) {
  const policy=detail.withdrawal;
  const active=policy?.allowed ?? (["confirmed","waitlisted"].includes(detail.myRegistration)
    && ["registration_open","drawn","running","draw_blocked"].includes(detail.event.status));
  const label=policy?.label||(eventRegistrationOpen(detail.event)?"取消报名":"弃权");
  return active?`<div class="actions">${action("event-withdraw",label,"danger")}</div>`
    :policy?`<p class="note">${escape(policy.message)}</p>`:"";
}

async function eventDetail(id) {
  const path="/events/"+id;
  const [detail,sponsors,board,rewards,sources]=await Promise.all([
    api(path),api(path+"/sponsors"),api(path+"/scores"),api(path+"/rewards"),api(path+"/prize-sources")
  ]);
  const event=detail.event;
  const open=!detail.reserveSignupOpen && eventRegistrationOpen(event);
  const joined=["confirmed","waitlisted"].includes(detail.myRegistration);
  const eligible=!joined && detail.myRegistration!=="removed";
  const cancelled=event.status==="cancelled";
  const sponsorStatus={confirmed:"已确认",pending:"待确认",rejected:"已关闭",refunded:"已退款"};
  const refundable=sponsors.filter(item=>item.kind==="additional"&&item.status==="confirmed")
    .reduce((sum,item)=>sum+item.amountFen,0);
  const cancellation=cancellationPanel(event,detail,rewards.organizer);
  const canEdit=detail.canEdit===true;
  const canAppeal=me&&["running","results_public","completed"].includes(event.status)&&detail.myRegistration==="confirmed";
  const playing = event.status==="running";
  const compact = playing || board.results.length>0;
  return (compact ? `<header class="match-head">
    <div class="match-tools">${nav("events","‹ 赛事大厅","quiet")}
      <button type="button" class="quiet" data-action="retry" data-sync-retry>刷新</button>
    </div>
    <div><h1>${escape(event.title)}</h1>${badge(eventStatusText(event),playing?"good":"dim")}</div>
    ${canEdit?action("open-event-edit","修改赛事","quiet"):""}
  </header>` : pageHead(event.title,`${event.template} · ${eventStatusText(event)} · ${eventStartLabel(event)}`,
    (eligible&&detail.reserveSignupOpen?action("event-reserve-signup","报名替补","primary"):
      eligible&&open&&!needsTeamSignup(event)?action("event-join",event.confirmed>=event.capacity?"加入候补":"报名参赛","primary"):"")+
    (open?action("copy-invite-link","复制参赛邀请","quiet"):"")+
    (canEdit?action("open-event-edit","修改赛事","quiet"):"")+
    action("retry","刷新","quiet")+nav("events","返回大厅","quiet")))+
    `<div class="grid event-detail-grid detail-switcher" data-event="${id}" data-share-title="${escape(event.title)}" data-share-start="${escape(eventStartLabel(event))}" data-share-slots="${Math.max(0,event.capacity-event.confirmed)}" data-registration="${escape(detail.myRegistration||"")}" data-event-status="${event.status}" data-withdrawal-version="${detail.withdrawalVersion||""}" data-withdrawal="${escape(JSON.stringify(detail.withdrawal??null))}" data-stage="${board.stageNo||1}" data-signup-open="${open}" data-reward-phase="${eventRewardPhase(event)}">
      <div class="stack event-main-column">
        ${cancelled?cancellation:""}
        ${["running","drawn"].includes(event.status)?(eventConsole(detail,board)+(joined&&board.stageNo>1&&event.teamMode==="individual"?operations("reserve",id):"")):""}
        ${eventAiPanel(detail,board)}
        <nav id="match-links" class="section-links" aria-label="赛事快捷导航"></nav>
        ${open&&eligible&&needsTeamSignup(event)?freeTeamSignup(detail):""}
        ${reservePicker(detail,escape)}
        <div class="stack" data-score-sync>${eventScoreSections(detail,board)}</div>
      </div>
      <div class="stack event-support-column">
        <section class="panel event-summary" data-pane="info">
          <div data-event-brief>${eventBrief(detail,me,date)}</div>
          <div data-withdraw-control>${withdrawalControl(detail)}</div>
        </section>
        ${canAppeal?submitCase("event",id):""}
      <section class="panel stack event-schedule" data-pane="schedule">
        <div data-schedule-chart>${scheduleChart(detail,me?.id)}</div>
        ${detail.canEditRoundSchedule && detail.schedule?.length!==1?`<details><summary>设置后续轮次开赛时间</summary>
          <form class="stack" data-form="event-round-schedule">
            ${roundScheduleFields(detail.roundStartsAt,{lastRound:detail.schedule?.length||detail.rounds.length+1})}
            <button type="submit" class="primary">保存各轮开赛时间</button>
          </form>
        </details>`:""}
      </section>
      ${canEdit?organizerEditForm(event,detail.editVersion):""}
      <section class="panel event-prize-pool" data-pane="prizes"><div class="event-pool-total"><h2>${cancelled?"待登记退款":"人民币奖金池"}</h2><strong>${yuan(cancelled?refundable:sources.initialFen+sources.additionalFen+sources.communityFen)}</strong></div>
      ${cancelled?"":`<dl class="prize-source-grid">
        <div><dt>${sources.initialSponsor?"赞助商 "+escape(sources.initialSponsor):"主办方承诺"}</dt><dd>${yuan(sources.initialFen)}</dd></div>
        <div><dt>本场赞助到账</dt><dd>${yuan(sources.additionalFen)}</dd></div>
        <div><dt>公共池划拨</dt><dd>${yuan(sources.communityFen)}</dd></div>
      </dl>
      ${sources.pendingFen>0?`<p class="note">已申请从公共奖金池划拨 ${yuan(sources.pendingFen)}，运营确认后计入奖金池。</p>`:""}`}
      <details class="event-pool-details"><summary>${cancelled?"查看退款记录":"查看赞助与登记"}</summary>
      <p>${cancelled?"上方为尚未登记退款的追加赞助总额。主办方完成线下退款后登记。":"赞助只做登记，主办方确认到账后计入奖金池。"}</p>
      ${sponsors.filter(sponsor=>!cancelled||sponsor.kind==="additional").map(sponsor=>`<div class="row"><div><strong>${escape(sponsor.name)}</strong><br><small>${cancelled&&sponsor.status==="confirmed"?"待退款":sponsorStatus[sponsor.status]}</small></div><div class="actions">${yuan(sponsor.amountFen)}${sponsor.canConfirm?action("sponsor-confirm:"+sponsor.id,"确认到账","quiet"):""}${sponsor.canRefund?action("sponsor-refund:"+sponsor.id,"登记退款","quiet"):""}</div></div>`).join("")}
      ${cancelled||rewards.locked||Date.now()>=Date.parse(event.startsAt)?"<p>赞助登记已结束。</p>":me?`<form data-form="sponsor" class="stack"><label>追加赞助（人民币）<input type="number" name="amount" min="0.01" max="1000000" step="0.01" required></label><label><span><input type="checkbox" name="anonymous"> 匿名展示</span></label><label>留言（选填）<input name="note" maxlength="500"></label><button class="primary">登记赞助</button></form>`:action("pool-login","登录后登记赞助","quiet")}</details></section>
      ${eventRewards(rewards)}
      ${cancelled?"":cancellation}
      </div>
    </div>`;
}

function checkFormatPreview(rule) {
  if(rule.finalKind!=="check_bo5") return "";
  return `<ol class="event-template-path check-format-preview" aria-label="听牌决赛结算顺序">
    <li><strong>进入听牌</strong><span>一局确认后累计达到 ${rule.checkThreshold} 分</span></li>
    <li><strong>听牌后夺冠</strong><span>从下一局起，单局第一即可夺冠</span></li>
    <li><strong>第五局兜底</strong><span>无人达成夺冠条件，按累计积分和同分规则结算</span></li>
  </ol>`;
}

function templateExample(item, finalRule) {
  const size=templateDefaultCapacity(item,item.suggestedCapacity??(item.advancePerTable===1?64:32));
  const rounds=templateStages(item,size).map((stage,index)=>({title:stage.next?`第 ${index+1} 轮`:item.singleTable?"单桌赛":"决赛",
    ...stage,rule:stage.next?(item.advanceByTeamScore?`每桌 ${item.regularGames} 局 · 总分前 ${stage.next/item.teamSize} 队晋级`:`每桌 ${item.regularGames} 局 · ${item.advanceTotals?`全场总积分前 ${stage.next} 名晋级`:advancementSummary(item)}`):finalRule}));
  return `<figure class="template-example">
    <figcaption>${item.singleTable?"8 人单桌示例":`${size} 人晋级示例`}</figcaption>
    <ol class="template-flow">${rounds.map(round=>`<li>
      <h4>${round.title} <small>${round.count} 人</small></h4>
      <div class="template-tables">${Array.from({length:round.tables},(_,index)=>`<span>第 ${index+1} 桌 · ${Math.floor(round.count/round.tables)+(index<round.count%round.tables?1:0)} 人</span>`).join("")}</div>
      <p>${round.rule}</p>
    </li>`).join("")}</ol>
  </figure>`;
}

function templateChoices(name, title, options, condition, hidden=false) {
  return `<fieldset class="rule-choice" ${condition} ${hidden?"hidden":""}>
    <legend>${title}</legend><div>${options.map(([value,label],i)=>`
      <label><input type="radio" name="${name}" value="${value}" ${i===0?"checked":""} ${hidden?"disabled":""}>
      <span>${label}</span></label>`).join("")}</div>
  </fieldset>`;
}

function numberOptions(min,max,step,selected,label) {
  const options=[];
  for(let n=min;n<=max;n+=step)
    options.push(`<option value="${n}" ${n===selected?"selected":""}>${label(n)}</option>`);
  return options.join("");
}

// 每一轮给后续轮次至少留一桌的递减空间，末轮只能取 8 人。
function updateAdvancementPlan(form, changed) {
  const fields=form.elements;
  const capacity=Number(fields.suggestedCapacity.value);
  const limit=capacity/8-1;
  const rounds=Math.min(limit,Number(fields.qualifierRounds.value)||1);
  const size=fields.teamMode.value==="individual"?0:Number(fields.teamSize.value);
  const quotas=fields.advanceTotals.value.split(",").map(Number);
  if(changed.name==="suggestedCapacity" || !fields.qualifierRounds.options.length) {
    fields.qualifierRounds.innerHTML=numberOptions(1,limit,1,rounds,n=>`${n} 轮常规赛 + 决赛`);
  }
  const rows=[];
  const path=[capacity];
  let count=capacity;
  for(let i=0;i<rounds;i++) {
    const min=8*(rounds-i), max=i===rounds-1?8:count-8;
    const preferred=changed.name==="qualifierRounds"?min:quotas[i]||min;
    const next=Math.min(max,Math.max(min,preferred));
    const label=n=>size?`${n/size} 队 · ${n} 人`:`${n} 人`;
    const control=min===max?`<strong>${label(next)}</strong>`:
      `<select data-cut="${i}" aria-label="第 ${i+1} 轮晋级人数">${numberOptions(min,max,8,next,label)}</select>`;
    rows.push(`<div class="rule-stage"><b>第 ${i+1} 轮</b><span>${count} 人 · ${count/8} 桌</span><span>晋级</span>${control}</div>`);
    path.push(next);
    count=next;
  }
  fields.advanceTotals.value=path.slice(1).join(",");
  const panel=form.querySelector("[data-round-plan]");
  panel.innerHTML=rows.join("")+`<div class="rule-path" aria-live="polite"><b>共 ${rounds+1} 轮</b>
    <span>${path.join(" → ")} 人 · 决赛</span></div>`;
  if(changed.hasAttribute("data-cut")) panel.querySelector(`[data-cut="${changed.dataset.cut}"]`)?.focus({preventScroll:true});
}

function customTemplateForm() {
  return pageHead("新建自定义赛制","模板保存后可用于创建多场赛事。",nav("events/templates","返回赛制模板","quiet"))+
    `<section class="panel live-form rule-editor"><form class="form-grid" data-form="event-template">
      <h2 class="full rule-heading">基本设置</h2>
      <label class="full">模板名称<input name="title" placeholder="例如：24 人周末轮换赛" maxlength="160" required></label>
      <label>赛制类型<select name="format"><option value="multi">多轮晋级赛</option><option value="single">8 人单桌赛</option></select></label>
      <label>参赛模式<select name="teamMode"><option value="individual">个人赛</option><option value="random">团队赛 · 随机分队</option><option value="free">团队赛 · 自由组队</option></select></label>
      <label data-team-size hidden>每队人数<select name="teamSize" disabled><option value="2">2 人</option><option value="4">4 人</option></select></label>
      <label data-team-placement hidden>同队选手分桌<select name="teammatesTogether" disabled><option value="false">队友可分桌</option><option value="true">同队必须同桌</option></select></label>
      <label data-team-advancement hidden>团队赛晋级方式<select name="advanceByTeamScore" disabled><option value="true">按团队总分整队晋级</option><option value="false">按各桌个人积分晋级</option></select><small>按个人积分晋级时，若选择同队同桌，仅适用于首轮。</small></label>
      <h2 class="full rule-heading" data-template-multi>常规赛</h2>
      ${templateChoices("advanceScope","晋级方式",[["table","按每桌名额"],["overall","全场总积分"]],"data-template-multi")}
      ${templateChoices("matchMode","对战方式",[["fixed","固定分桌"],["rotate","智能轮换"]],"data-template-overall",true)}
      <label data-template-table>晋级名额（每桌）<select name="advancePerTable"><option value="4">4 人</option><option value="2">2 人</option><option value="1">1 人</option></select></label>
      <section class="full rule-planner" data-template-overall hidden aria-label="各轮晋级人数">
        <input name="advanceTotals" type="hidden" value="8" disabled>
        <div class="form-grid">
          <label>建议参赛人数<select name="suggestedCapacity" disabled>${numberOptions(16,256,8,24,n=>`${n} 人 · ${n/8} 桌`)}</select></label>
          <label>赛程轮数<select name="qualifierRounds" disabled></select></label>
        </div>
        <div data-round-plan></div>
        <small>每轮按全场总积分排名，晋级后积分清零。创建赛事时可修改参赛人数。</small>
      </section>
      <label data-template-multi>常规轮每桌局数<input name="regularGames" type="number" min="1" max="20" value="2" required></label>
      <label data-rotation hidden>换桌频率<select name="rotationEvery" disabled></select>
        <small>到换桌局时，全桌确认后自动换桌。决赛固定分桌。</small></label>
      <h2 class="full rule-heading" data-final-title>决赛</h2>
      <label>结算方式<select name="finalKind"><option value="fixed_games">固定局数</option><option value="points_threshold">达到积分门槛</option><option value="check_bo5">BO5 听牌制</option></select></label>
      <label data-template-fixed>结算局数<input name="finalGames" type="number" min="1" max="20" value="3" required></label>
      <label data-template-threshold hidden>积分门槛<input name="finalThreshold" type="number" min="1" max="100" value="20" disabled required></label>
      <label data-template-check hidden>听牌积分<input name="checkThreshold" type="number" min="1" max="100" value="16" disabled required><small>最多 5 局。达到门槛后，从下一局起拿第一可夺冠；否则第五局结束按累计积分排名。</small></label>
      <p class="auth-error full" role="alert" hidden></p>
      <div class="actions full"><button type="submit" class="primary" data-idle="保存模板" data-busy="正在保存…">保存模板</button></div>
    </form></section>`;
}

async function templates() {
  const values = await api("/event-rule-templates");
  return pageHead("赛事赛制模板","选择模板，查看分桌、晋级和决赛结算方式。",nav("events/templates/new","新建自定义模板","primary")+nav("events","返回赛事大厅","quiet")) +
    `<div class="stack template-list">${values.map(item=>{
      const finalRule=finalRuleDescription(item);
      const qualifier=item.singleTable?"8 人一桌，直接排名":`常规轮每桌 ${item.regularGames} 局 · ${advancementSummary(item)}`;
      return `<article class="panel"><div class="score-title"><h2>${escape(item.title)}</h2>${item.custom?badge("我的模板","good"):""}</div><p>${qualifier} · ${templateTeamSummary(item)}</p>
        <details class="template-details"><summary>查看赛制与晋级示例</summary>
          ${templateExample(item,finalRule)}
          ${checkFormatPreview(item)}
          <h3>赛制介绍</h3>
          <ul>
            ${item.rotationEvery?"<li>换桌时等待所有桌确认，优先安排未交手的对手。决赛固定分桌。</li>":""}
            <li>${item.singleTable?"报名截止后，8 位选手进入同一桌。":item.advanceTotals?"本轮所有桌确认后按全场总积分统一排名，下一轮重新计分。"+(item.advanceByTeamScore?"整队晋级。":""):item.advanceByTeamScore?"各桌结束后，汇总全场战队总分，按配额整队晋级。":`报名截止后系统随机分桌，常规轮每桌打 ${item.regularGames} 局，积分排名前 ${item.advancePerTable} 的选手进入下一轮，晋级选手重新随机分桌，直至剩下 8 人决赛。`}</li>
            <li>${item.singleTable?"结算":"决赛"}规则：${finalRule}。</li>
            <li>第 1 至第 8 名依次得 9、7、6、5、4、3、2、1 分。${tieBreakSummary(item)}</li>
          </ul>
        </details>
      </article>`;
    }).join("")}</div>`;
}

async function carDetail(id, scoreOnly=false) {
  const [detail, history] = await Promise.all([api("/cars/" + id), api("/cars/" + id + "/history")]);
  const { car, members, currentRound, scores, scoringEnabled, achievementBadges, automaticallyDisbanded, autoConfirmAt, autoConfirmedAndDisbanded } = detail;
  const captain = me?.id === car.captainId;
  const myMembership = members.find(person => person.id === me?.id);
  const member = !!myMembership;
  const captainOnBoard = captain && member;
  const invitations = captainOnBoard && !scoreOnly ? await api("/cars/"+id+"/invitations") : [];
  const captainName = members.find(person => person.id === car.captainId)?.displayName;
  const active = car.status === "recruiting" || car.status === "locked";
  const canShare = car.status === "recruiting" && car.memberCount < car.capacity;
  const confirmed = currentRound.status === "confirmed";
  const deferLeave = member && scoringEnabled && currentRound.status === "open";
  const myScore = scores.find(score=>score.playerId===me?.id);
  const hasDepartures = currentRound.status==="open" && scores.some(score=>score.leaving);
  const captainRankEnteredByAnother = captain && myScore?.rank && !myScore.selfReported;
  const leaveBlocked = deferLeave && (!myScore?.rank || captainRankEnteredByAnother);
  const leaveBlockedMessage = captainRankEnteredByAnother
    ? "当前名次由队友代填。取消后亲自选择名次，即可下车。"
    : "登记自己的本局名次后即可下车，成绩会保留。";
  const duplicates = new Set(scores.map(score=>score.rank).filter(rank=>rank && scores.filter(s=>s.rank===rank).length > 1));
  const registered = scores.filter(score=>score.rank).length;
  const canConfirm = scores.length === 8 && registered === scores.length && !duplicates.size;
  const canLeave = active && member && !leaveBlocked && (!captain || (deferLeave && !canConfirm));
  const actions = [
    canShare && !member ? action("join","加入约局","primary") : "",
    canShare ? action("copy-invite-link","复制上车邀请","quiet") : "",
    canLeave ? action("leave",deferLeave?"下车":"退出约局") : "",
    active && captainOnBoard && !scoringEnabled ? action("disband","解散车队","danger") : "",
    active && captainOnBoard && !hasDepartures && !detail.reportingStarted ? action(car.status==="locked"?"reopen":"lock",car.status==="locked"?"开放招募":"锁车") : "",
  ].join("");
  return pageHead(car.title,`${carTime(car.startsAt)} · ${statusLabel[car.status]} · ${car.memberCount}/${car.capacity} 人`,actions+action("retry","刷新成绩","quiet")+nav("cars","返回大厅","quiet")) +
    `<div class="score-layout detail-switcher" data-card-version="${detail.scorecardVersion||""}" data-round-number="${currentRound.number}" data-car="${id}" data-captain="${car.captainId}" data-share-title="${escape(car.title)}" data-share-start="${escape(carTime(car.startsAt))}" data-share-slots="${Math.max(0,car.capacity-car.memberCount)}" data-round="${currentRound.id}" data-car-status="${car.status}" data-member-count="${car.memberCount}" data-car-version="${detail.carVersion}" data-reporting="${detail.reportingStarted}" data-my-membership="${myMembership?.membershipId??""}" data-roster="${members.map(person=>person.id+":"+person.membershipId).join(",")}" data-has-departures="${hasDepartures}" data-leave-blocked="${leaveBlocked}" data-can-leave="${canLeave}" ${automaticallyDisbanded?'data-auto-disbanded':""}>
      <div class="stack"><nav class="section-links" aria-label="车队快捷导航"></nav><div class="stack" data-score-sync>${leaveBlocked?`<p class="note" data-pane="score">${leaveBlockedMessage}</p>`:""}${scoringEnabled&&active?`<section class="panel current-score" data-pane="score"><div class="score-title"><h2>第 ${currentRound.number} 局</h2>${badge(confirmed?"已确认":"登记中",confirmed?"good":"dim")}</div>
      <p>${confirmed?"本局成绩已结算。":member?"选择名次后自动保存，再次点击已选名次可取消，同车成员可同步查看。":"开放局的成绩由车队成员共同登记。"}</p>
      ${active&&captainOnBoard&&deferLeave&&detail.reportingStarted&&!hasDepartures?'<p class="note">本局已开始报分，名单已锁定。确认成绩后可调整成员。</p>':""}
      ${active&&captainOnBoard&&deferLeave&&!leaveBlocked&&!canConfirm?'<p class="note">下车后，由仍在车上、符合接任条件且最早上车的成员接任队长并确认本局。</p>':""}
      ${detail.leftThisRound?`<p class="note">你已下车，本局成绩保留。当前队长为 ${escape(captainName || "待交接")}。</p>`:""}
      ${captainOnBoard&&hasDepartures?'<p class="note">你是当前队长。填齐并确认本局后，可在车队成员中移出成员、招募补位。</p>':""}
      ${autoConfirmAt?`<p class="note">名次已填齐。队长未确认时，系统将在 ${date(autoConfirmAt)}（北京时间）自动确认并解散车队。</p>`:""}
      ${!confirmed&&scores.length?scoreProgress("名次登记进度",registered,scores.length):""}
      <div class="score-entries">${[...scores].sort((a,b)=>Number(b.playerId===me?.id)-Number(a.playerId===me?.id)).map(score=>`<div class="score-entry"><div class="score-player"><span class="rank-medal" data-rank="${score.rank??""}" aria-label="${score.rank?`第 ${score.rank} 名`:"待登记"}">${score.rank??"–"}</span><div><strong>${escape(score.displayName)}${nameOrnaments(achievementBadges?.[score.playerId])}${achievementTags(achievementBadges?.[score.playerId])}</strong><small>${confirmed?`+${score.points} 分`:score.leaving?"已下车":duplicates.has(score.rank)?"名次重复":score.rank?"已登记":"待登记"}</small></div></div>${active&&member&&!confirmed?renderRankPicker({ ...score, key: `${currentRound.id}:${score.playerId}`, group: "car-ranks", players:scores, occupied: scores.filter(other=>other.playerId!==score.playerId&&other.rank).map(other=>other.rank) }):""}</div>`).join("")}</div>
      ${active&&captainOnBoard?`<div class="actions score-actions">${confirmed?action("next",`开始第 ${Number(currentRound.number)+1} 局`,"primary")+action("disband","解散车队","danger"):`<button data-action="confirm" class="primary" ${canConfirm?"":"disabled"}>确认本局成绩</button> ${canConfirm?action("confirm-disband","确认并解散","danger"):""}`}</div>`:""}</section>`:`<section class="panel" data-pane="members"><h2>${car.status==="locked"?"日常约车":"成绩登记"}</h2><p>${!active?(autoConfirmedAndDisbanded?"系统已自动确认成绩并解散车队。":automaticallyDisbanded?"招募未满且连续 30 分钟无成员变动，车队已自动解散。":"车队已结束。"):car.status==="locked"?"锁车时未满 8 人，无需登记成绩。":"满 8 人并锁车后才开放成绩登记。"}</p></section>`}
      ${scoringEnabled||history.length?`<section class="panel car-history" data-pane="past"><h2>历史积分</h2>${history.length?history.map(score=>`<div class="row"><strong>${escape(score.displayName)}</strong><small>第 ${score.roundNo} 局 · 第 ${score.rank} 名 · +${score.points} 分</small></div>`).join(""):"<p>暂无已确认战绩。</p>"}</section>`:""}</div></div>
      <div class="stack"><aside class="panel live-roster" data-pane="members"><header class="car-roster-heading"><h2>本车阵容</h2><span>${members.length} / ${car.capacity} 人</span></header>
      <div class="car-roster-list">${members.map(person=>carRosterMember(person,car.captainId,
        achievementBadges?.[person.id],active&&captainOnBoard&&!hasDepartures&&!detail.reportingStarted&&person.id!==me.id)).join("")}</div></aside>${captainOnBoard?invitationPanel(invitations,car.status==="recruiting"):""}${me?submitCase("car",id):""}</div>
    </div>`;
}

function carRosterMember(person,captainId,badges,canRemove) {
  return `<div class="row car-roster-member" data-name="${escape(person.displayName)}">
        <div class="car-roster-identity"><strong>${copyablePlayerName(person.displayName)}${nameOrnaments(badges)}</strong><div class="car-roster-meta">
          <small>${person.id===captainId?"队长":"成员"}</small>
          <span class="car-roster-achievements" data-member-achievements="${person.id}">${achievementTags(badges)}</span>
        </div></div>
        ${canRemove?`<div class="actions car-roster-actions">${action("remove:"+person.id+":"+(person.membershipId??""),"移出","danger")}</div>`:""}
      </div>`;
}

const demoRanks=[1,null,3,null,5,null,7,null];
const demoRankNames=["橡木马车#12001","炉火领航#12002","夜路灯匠#12003","金辔旅人#12004",
  "星河旅客#12005","晨曦棋手#12006","麦芽掌柜#12007","风铃客#12008"];

function rankDemo(openPlayer=2) {
  return `<section class="panel current-score" data-rank-demo>
    <div class="score-title"><h2>名次登记演示</h2>${badge("本地样例","dim")}</div>
    ${scoreProgress("名次登记进度",demoRanks.filter(Boolean).length,demoRanks.length)}
    <div class="score-entries">${demoRankNames.map((displayName,playerId)=>{
      const rank=demoRanks[playerId];
      const occupied=demoRanks.filter((other,index)=>index!==playerId&&other!==null);
      const picker=renderRankPicker({ key: playerId, group: "demo-ranks", displayName, rank, occupied, open: playerId === openPlayer });
      return `<div class="score-entry"><div class="score-player">
        <span class="rank-medal" data-rank="${rank??""}" aria-hidden="true">${rank??"–"}</span>
        <div><strong>${escape(displayName)}</strong><small>${rank?"已登记":"待登记"}</small></div>
      </div>${picker}</div>`;
    }).join("")}</div></section>`;
}

function driverDemo() {
  const samples = [
    ["橡木马车#12001",{goldenDriver:true}],
    ["炉火领航#12002",{goldenDriver:true,wins:5}],
    ["夜路灯匠#12003",{goldenDriver:true,eighths:5}],
    ["金辔旅人#12004",{goldenDriver:true,wins:3,eighths:3}],
    ["星河旅客#12005",{eighths:5}],
    ["晨曦棋手#12006",{wins:3}],
    ["麦芽掌柜#12007",{eighths:2}],
    ["风铃客#12008",{wins:2,belowMao:true}]
  ];
  return pageHead("连冠、连八与黄金车夫 · 成就演示","本地演示阵容 · 8 人",nav("cars","返回大厅","quiet"))+
    rankDemo()+
    `<section class="panel"><h2>昵称饰件预览</h2>
      <div class="row"><strong>风铃客#12008${nameOrnaments({belowMao:true})}</strong></div>
      <div class="row"><strong>晨曦棋手#12006<span class="tavern-sword" role="img" aria-label="宝剑"><i aria-hidden="true"></i></span></strong></div>
    </section>`+
    `<aside class="panel live-roster"><header class="car-roster-heading"><h2>本车阵容</h2><span>8 / 8 人</span></header>
      <div class="car-roster-list">${samples.map(([displayName,badges],index)=>
        carRosterMember({id:index+1,displayName},1,badges,false)).join("")}</div></aside>`;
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

function restorePanels(previous, next) {
  const rules = next.querySelector(".report-rules");
  if (rules) rules.open = !!previous.querySelector(".report-rules[open]");
  for (const key of ["data-event-history","data-draw-round","data-score-desk","data-rank-team"]) {
    for (const panel of previous.querySelectorAll(`details[${key}]`)) {
      const match = next.querySelector(`details[${key}="${CSS.escape(panel.getAttribute(key))}"]`);
      if (match && (key!=="data-score-desk" || panel.hasAttribute("data-own-desk")===match.hasAttribute("data-own-desk")))
        match.open = panel.open;
    }
  }
  const roster = previous.querySelector(".event-registration-roster");
  const updated = next.querySelector(".event-registration-roster");
  if (roster && updated) {
    updated.open = roster.open;
    const field=updated.querySelector("[data-roster-search]");
    field.value=roster.querySelector("[data-roster-search]").value;
    if(field.value) filterRoster(field);
  }
}

const sectionLinks = [
  ["seating","选桌"], ["report","比赛报分"], ["ranking","实时积分"], ["results","最终成绩"],
  ["history","各轮战绩"], ["draw","分桌"], ["roster","名单"], ["info","赛事信息"],
  ["schedule","赛程"], ["prizes","奖金池"], ["score","本局报分"], ["members","车队成员"],
  ["invite","定向邀请"], ["past","历史积分"]
];
let selectedSection = "";
const sectionScroll = new Map();

function showSection(container, active) {
  for (const panel of container.querySelectorAll("[data-pane]"))
    panel.hidden = panel.dataset.pane !== active;
}

function updateSectionLinks() {
  const bar = root.querySelector(".section-links");
  if (!bar) return;
  const layout = bar.closest(".detail-switcher");
  const available = new Set([...layout.querySelectorAll("[data-pane]")].map(panel => panel.dataset.pane));
  const links = sectionLinks.filter(([key]) => available.has(key));
  if (!available.has(selectedSection)) selectedSection = "";
  const preferred = ["results","seating","report","score","members",
    layout.querySelector('[data-drawn="true"]') ? "draw" : "roster"];
  const active = selectedSection || preferred.find(key => available.has(key)) || links[0]?.[0];
  const ownDesk = layout.querySelector("[data-own-desk]");
  const signature = links.map(([key]) => key).join(",") + Boolean(ownDesk);
  if (bar.dataset.links !== signature) {
    bar.innerHTML = links.map(([key,label]) =>
      `<button type="button" class="quiet" data-section="${key}">${key==="report" && ownDesk?"我的桌次":label}</button>`
    ).join("");
    bar.dataset.links = signature;
  }
  for (const button of bar.children)
    button.setAttribute("aria-pressed", String(button.dataset.section === active));
  bar.hidden = links.length < 2;
  layout.dataset.activeSection = active;
  showSection(layout, active);
}

let displayedRoute = "";
history.scrollRestoration = "manual";
async function render() {
  const version = ++renderVersion;
  const route = location.hash.slice(1) || "cars";
  root.dataset.page = route.split("/")[0];
  const changing = route !== displayedRoute;
  if (changing && hallState[displayedRoute]) hallState[displayedRoute].scroll = window.scrollY;
  if (changing) {
    selectedSection = "";
    sectionScroll.clear();
    displayedRoute = route;
    window.scrollTo(0,0);
    shell('<p class="muted page-loading" role="status">正在加载…</p>');
  }
  try {
    if (route === "cars/driver-demo" && ["localhost","127.0.0.1","[::1]"].includes(location.hostname)) {
      shell(driverDemo());
      return;
    }
    if (token && !me) {
      try { me = await api("/me"); } catch (error) { if (token) throw error; }
    }
    if (version !== renderVersion) return;
    if (!me) {
      // 未登录时任何页面都不可见：只有登录页和注册页能渲染，其余路由一律换成登录页。
      // 记住原路由，登录成功后回到用户本来要去的页面。
      if (route !== "login" && route !== "register") {
        returnRoute = route;
        showNotice("请先登录，登录后回到当前页面");
        location.hash = "login";
        return;
      }
      shell(identityForm(route === "register"));
      return;
    }
    let html;
    if (route === "login" || route === "register") html = await profile();
    else if (route === "leaderboard/hosting" || route.startsWith("leaderboard/hosting?")) html = await rankings("hosting");
    else if (route === "leaderboard" || route === "leaderboard/events") html = await rankings(route.endsWith("/events")?"competition":"casual");
    else if (route === "me" || route === "me/privacy") html = await profile();
    else if (["me/history/cars","me/events"].includes(route.split("?")[0])) html = await personalHistory(route);
    else if (route === "me/achievements") {
      const [center,hallData]=await Promise.all([api("/me/achievements"),api("/me/crown")]);
      const group=root.querySelector('[data-ach-tab][aria-pressed="true"]')?.dataset.achTab;
      html=achievementCenter(center,me.displayName,hallData,group,root.querySelector(".appearance-options")?.open);
    }
    else if (route === "me/messages" || route.startsWith("me/messages?")) html = await reminderInbox(route.split("?")[1]);
    else if (route === "me/cars") html = await myActiveCars();
    else if (route === "me/cases") html = await cases();
    else if (route === "me/invitations") html = await invitationInbox();
    else if (route === "cars/new") {
      if (!requireGameId()) return;
      if (!me.canCreateCar) {
        showNotice("当前账号没有发车权限");
        location.replace("#cars");
        return;
      }
      html = createCar();
    }
    else if (/^cars\/\d+$/.test(route)) html = await carDetail(route.split("/")[1]);
    else if (route === "events") html = await eventHall();
    else if (route === "events/prize-pool" || route.startsWith("events/prize-pool?")) html = await communityPrizePool(route.split("?")[1]);
    else if (route === "events/templates") html = await templates();
    else if (route === "events/templates/new") { if (!requireGameId()) return; html = customTemplateForm(); }
    else if (route === "events/new") { if (!requireGameId()) return; html = await createEvent(); }
    else if (/^events\/\d+$/.test(route)) html = await eventDetail(route.split("/")[1]);
    else html = await hall();
    if (version === renderVersion) {
      const scroll = changing ? hallState[route]?.scroll || 0 : window.scrollY;
      const previous = changing ? null : root.querySelector("[data-score-sync]");
      const control=changing?null:root.querySelector(".match-console[open]");
      shell(html);
      restoreConsole(control,root);
      const createForm=root.querySelector('[data-form="create-event"]');
      if(createForm) updateEventTemplatePreview(createForm);
      const current = root.querySelector("[data-score-sync]");
      if (previous && current) restorePanels(previous,current);
      window.scrollTo(0,scroll);
      if (route==="me/privacy") {
        const privacy = root.querySelector('[data-form="leaderboard-privacy"] input');
        privacy?.focus({preventScroll:true});
        privacy?.closest("section").scrollIntoView({block:"center"});
      }
      pollScores();
    }
  } catch (error) {
    if (version === renderVersion) {
      shell(pageHead("暂时无法加载", error.message, action("retry","重试")+nav("cars","返回大厅")));
    }
  }
}

async function submitSnapshot(path,method,version) {
  if(!version) {
    await render();
    throw new Error("页面数据已更新，请重新核对后操作");
  }
  try {
    return await api(path+"?snapshot="+encodeURIComponent(version),method);
  } catch(error) {
    if([403,409].includes(error.status)) await render();
    throw error;
  }
}

async function perform(work, form, submitter) {
  if (loading) return;
  loading = true;
  root.setAttribute("aria-busy", "true");
  const errorBox = form?.querySelector(".auth-error");
  const submit = submitter || form?.querySelector('button[type="submit"], button:not([type])');
  const idleLabel = submit?.textContent;
  if (errorBox) errorBox.hidden = true;
  try {
    if (submit) {
      submit.disabled = true;
      if (!submit.childElementCount) submit.textContent = submit.dataset.busy || "正在处理…";
    }
    await work();
  }
  catch (error) {
    if (error.carId) {
      showNotice(error.message+"，已返回所在车队");
      location.hash="cars/"+error.carId;
    } else if (errorBox) { errorBox.textContent = error.message; errorBox.hidden = false; }
    else showNotice(error.message, true);
  }
  finally {
    loading = false;
    root.removeAttribute("aria-busy");
    flushPendingScoreUpdate();
    if (submit) { submit.disabled = false; if (!submit.childElementCount) submit.textContent = idleLabel; }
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
      const previousHash = location.hash;
      if (me.gameId) resumeRoute();
      else location.hash = "me";
      if (previousHash === location.hash) await render();
    } else if (type === "pool-sponsor") {
      form.dataset.requestKey ||= crypto.randomUUID();
      const eventId = data.eventId;
      const path = eventId ? "/events/"+eventId+"/sponsors" : "/prize-pool/sponsors";
      await api(path,"POST",{amountFen:poolAmount(data.amount),anonymous:data.anonymous==="on",
        note:data.note,requestKey:form.dataset.requestKey});
      showNotice(eventId ? "已登记本场赞助，等待主办方确认线下到账" : "已登记，等待运营确认线下到账");
      if (eventId) location.hash = "events/"+eventId;
      else await render();
    } else if (type === "player-password") {
      if(data.newPassword!==data.confirmation) throw new Error("两次输入的新密码不一致");
      await api("/me/password","PUT",{currentPassword:data.currentPassword,newPassword:data.newPassword});
      storeSession("");
      location.hash="login";
      showNotice("密码已更新，请用新密码登录");
    } else if (type === "achievement-visibility") {
      await api("/me/achievements/visibility", "PUT", new FormData(form).getAll("hidden"));
      showNotice("成就展示设置已保存");
      await render();
    } else if (type === "leaderboard-privacy") {
      await api("/me/leaderboard-privacy","PUT",{anonymous:data.anonymous==="on"});
      showNotice("排行榜隐私设置已保存");
    } else if (type === "game-id") {
      me = await api("/me/game-id","PUT",{gameId:data.gameId.trim()});
      showNotice("游戏 ID 已保存");
      if (returnRoute) resumeRoute();
      await render();
    } else if (type === "create") {
      if (!requireGameId()) return;
      if (!validateDateTimeFields(form,data,{},true)) return;
      const result = await api("/cars","POST",{...data,startsAt:dateTimeValue(data,"startsAt")?.toISOString()??null});
      location.hash = "cars/" + result.car.id;
    } else if (type === "event-reserve") {
      const added=await submitReserve(form,event.submitter,api);
      if(!added) return;
      showNotice(added+" 已加入候补名单");
      await render();
    } else if (type === "reply-event-reserve") {
      const accept=event.submitter?.value!=="decline";
      await api(`/events/${form.dataset.eventId}/reserve-invitations/mine`,"PUT",{accept});
      showNotice(accept?"已加入赛事候补名单":"已拒绝替补邀请");
      await render();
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
      if (!await confirmAction("报名、抽签和赞助登记将停止。",{title:"取消赛事",confirmText:"取消赛事",cancelText:"返回",danger:true})) return;
      const event = form.closest("[data-event]").dataset.event;
      await api("/events/"+event+"/cancel","POST",{reason:data.reason});
      showNotice("赛事已取消");
      await render();
    } else if (type === "event-template") {
      if (!requireGameId()) return;
      const singleTable=data.format==="single";
      await api("/event-rule-templates","POST",{title:data.title,singleTable,finalKind:data.finalKind,
        teamMode:data.teamMode,teamSize:data.teamMode==="individual"?null:Number(data.teamSize),teammatesTogether:data.teammatesTogether==="true",
        ...(singleTable?{}:{regularGames:Number(data.regularGames),
          ...(data.advanceScope==="overall"
            ? {advanceTotals:data.advanceTotals,suggestedCapacity:Number(data.suggestedCapacity),rotationEvery:data.matchMode==="rotate"?Number(data.rotationEvery):undefined,advanceByTeamScore:data.teamMode!=="individual"}
            : {advancePerTable:Number(data.advancePerTable),advanceByTeamScore:data.advanceByTeamScore==="true"})}),
        ...(data.finalKind==="fixed_games"?{finalGames:Number(data.finalGames)}:data.finalKind==="check_bo5"?{checkThreshold:Number(data.checkThreshold)}:{finalThreshold:Number(data.finalThreshold)})});
      showNotice("模板已保存");
      location.hash="events/templates";
    } else if (type === "event-team-join") {
      if (!requireGameId()) return;
      const event = root.querySelector("[data-event]").dataset.event;
      if (!await confirmEventRegistration()) return;
      try {
        await api("/events/"+event+"/registration","POST",data);
      } catch(error) {
        if(error.status===409) await render();
        throw error;
      }
      await render();
    } else if (type === "create-event") {
      if (!requireGameId()) return;
      if (!validateEventTimes(form,true)) return;
      const source=data.initialPrizeSource||"organizer";
      const initialFen=fen(data.initial);
      const sponsor=(data.initialSponsor||"").trim();
      if(initialFen>0&&source==="sponsor"&&!sponsor) throw new Error("选择标注赞助商时须填写赞助商名称");
      const result = await api("/events","POST",{title:data.title,instructions:data.instructions,capacity:Number(data.capacity),
        templateId:Number(data.templateId),initialFen,
        ...(initialFen>0?{initialPrizeSource:source}:{}),
        ...(initialFen>0&&source==="sponsor"?{initialSponsor:sponsor}:{}),
        signupOpensAt:dateTimeValue(data,"signupOpensAt")?.toISOString()??null,
        startsAt:dateTimeValue(data,"startsAt")?.toISOString()??null,
        signupClosesAt:dateTimeValue(data,"signupClosesAt").toISOString(),roundStartsAt:readRoundSchedule(form,data),
        seatingMode:data.seatingMode||undefined,firstRoundTeamLimit:data.firstRoundTeamLimit?Number(data.firstRoundTeamLimit):undefined});
      location.hash = "events/" + result.event.id;
    } else if (type === "event-round-schedule") {
      const eventId=form.closest("[data-event]").dataset.event;
      await api("/events/"+eventId+"/round-schedule","PUT",readRoundSchedule(form,data));
      showNotice("各轮开赛时间已保存");
      await render();
    } else if (type === "event-edit") {
      const eventId=form.closest("[data-event]").dataset.event;
      const payload=eventEditPayload(form,data);
      await api("/events/"+eventId,"PUT",payload);
      showNotice("赛事修改已保存");
      await render();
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
        if (data.status==="issued"&&!await confirmAction("确认已在线下发放这项奖励？")) return;
        await api(path+"/payouts/"+form.dataset.payout,"PUT",data);
      }
      showNotice("奖励记录已保存");
      await render();
    }
  }, form, event.submitter);
});

root.addEventListener("click", event => {
  if(event.target.closest("[data-find-seat]")) {
    const field=root.querySelector("[data-roster-search]");
    field.value="";
    filterRoster(field);
    const row=root.querySelector("[data-my-seat]");
    row?.focus({preventScroll:true});
    row?.scrollIntoView({block:"center"});
    return;
  }
  if (event.target.closest("[data-locate-rank]")) {
    const row = root.querySelector("[data-my-rank]");
    if (row && Number(row.dataset.place)<=3) root.querySelector("[data-show-leaders]").checked=true;
    row?.focus({preventScroll:true});
    row?.scrollIntoView({block:"center"});
    return;
  }
  if (event.target.closest("[data-clear-search]")) {
    const input = root.querySelector("[data-hall-search]");
    input.value = "";
    filterHall(input);
    input.focus();
    return;
  }
  if(event.target.closest("[data-show-standing]")) {
    const mine=root.querySelector("[data-my-standing]");
    if(!mine) return;
    const team=mine.querySelector("details");
    if(team) team.open=true;
    const scroll=mine.closest(".ranking-scroll");
    const row=mine.getBoundingClientRect(), box=scroll.getBoundingClientRect();
    scroll.scrollTop+=row.top-box.top-scroll.querySelector(".point-columns").offsetHeight;
    (team?.querySelector("summary")||mine.querySelector("button")||scroll).focus({preventScroll:true});
    scroll.scrollIntoView({block:"nearest"});
    return;
  }
  const desk = event.target.closest("[data-cup-table]");
  if (desk) {
    const round = root.querySelector(`[data-draw-round="${desk.dataset.cupRound}"]`);
    const table = round?.querySelector(`[data-draw-table="${desk.dataset.cupTable}"]`);
    if (!table) return showNotice("分桌已更新，请刷新后查看");
    sectionScroll.set("schedule",window.scrollY);
    selectedSection = "draw";
    updateSectionLinks();
    round.open = true;
    table.focus({preventScroll:true});
    table.scrollIntoView({block:"center",behavior:"instant"});
    return;
  }
  const section = event.target.closest(".section-links [data-section]");
  if (section) {
    const layout=section.closest(".detail-switcher");
    const origin=layout.getBoundingClientRect().top+window.scrollY;
    sectionScroll.set(layout.dataset.activeSection,window.scrollY);
    const top=Math.min(origin,window.scrollY);
    selectedSection = section.dataset.section;
    updateSectionLinks();
    window.scrollTo({top:sectionScroll.get(selectedSection) ?? top,behavior:"instant"});
    return;
  }
  const hallFilter = event.target.closest("[data-event-hall-filter]");
  if (hallFilter) {
    const hall = hallFilter.closest(".event-hall");
    hallState.events.group = hallFilter.dataset.eventHallFilter;
    hall.querySelector("[data-hall-view]").dataset.hallView = hallFilter.dataset.eventHallFilter;
    for (const button of hall.querySelectorAll("[data-event-hall-filter]")) {
      button.setAttribute("aria-pressed", String(button === hallFilter));
    }
    return;
  }

  if (event.target.closest('[data-action="pool-login"]')) {
    returnRoute = location.hash.slice(1);
    location.hash = "login";
    return;
  }

  if (event.target.closest('[data-action="open-event-edit"]')) {
    const panel=root.querySelector("#event-edit-panel");
    if (panel) {
      selectedSection = "info";
      updateSectionLinks();
      panel.open=true;
      const extending=event.target.closest("[data-extend-signup]");
      panel.querySelector("form").dataset.extending=extending?"true":"";
      if(extending) {
        panel.querySelector('[name="reason"]').value ||= "未满员，延长报名";
        const cutoff=panel.querySelector('[name="signupClosesAt"]');
        cutoff?.closest("[data-event-time]")?.scrollIntoView({block:"center"});
        cutoff?.focus({preventScroll:true});
      } else panel.querySelector('input[name="title"]').focus({preventScroll:true});
    }
    return;
  }
  const control = event.target.closest("[data-action]");
  if (!control) return;
  if (control.dataset.action === "read-all-reminders") {
    perform(async () => {
      await api("/me/web-reminders/read","PUT");
      if (location.hash.startsWith("#me/messages?")) location.hash="me/messages";
      else await render();
    });
    return;
  }
  if (control.dataset.action.startsWith("open-reminder:")) {
    const [,message,kind,id] = control.dataset.action.split(":");
    perform(async () => {
      await api(`/me/web-reminders/${message}/read`,"PUT");
      await checkWebReminders();
      location.hash = kind + "/" + id;
    });
    return;
  }
  if (control.dataset.action === "enable-web-reminders") {
    Notification.requestPermission().then(permission => {
      if (permission === "granted") control.closest("section")?.remove();
      showNotice(permission === "granted" ? "浏览器通知已开启" : "站内提醒仍可使用");
    }).catch(() => showNotice("暂时无法开启浏览器通知",true));
    return;
  }
  if (control.dataset.action === "edit-profile-id") {
    const editing = control.getAttribute("aria-expanded") !== "true";
    control.setAttribute("aria-expanded", String(editing));
    control.textContent = editing ? "取消" : "修改";
    const panel = root.querySelector("#profile-edit");
    panel.classList.toggle("is-editing", editing);
    if (editing) panel.querySelector("input").focus();
    return;
  }
  if (control.dataset.action === "copy-game-id") {
    const id=control.dataset.gameId;
    const fallback=()=>{
      const field=document.createElement("textarea");
      field.className="clipboard-field";
      field.value=id;
      field.readOnly=true;
      document.body.append(field);
      field.select();
      let copied=false;
      try { copied=document.execCommand("copy"); } catch {}
      field.remove();
      control.focus({preventScroll:true});
      if (copied) showNotice("战网 ID 已复制");
      else window.prompt("复制战网 ID",id);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(id)
      .then(()=>showNotice("战网 ID 已复制"),fallback);
    else fallback();
    return;
  }
  if (control.dataset.action === "copy-invite-link") {
    const record=root.querySelector("[data-event], [data-car]")?.dataset;
    if(!record) return;
    const {event,car,shareTitle,shareStart,shareSlots}=record;
    const label=event?"参赛邀请":"上车邀请";
    const url=shareOrigin()+(event?"/#events/"+event:"/#cars/"+car);
    const slots=Number(shareSlots);
    const availability=slots>0 ? (event?`剩余 ${slots} 个参赛名额`:`还差 ${slots} 人`) : "可报名候补";
    const closing=event
      ? (slots>0?"想吃鸡？先把报名点了。":"正席坐满了，候补席还有戏。")
      : "鲍勃都把桌子擦好了，就等你上车。";
    const invitation=[`【${label}】${shareTitle}`,shareStart+" · "+availability,closing,url].join("\n");
    if(navigator.clipboard) {
      navigator.clipboard.writeText(invitation)
        .then(()=>showNotice(label+"已复制"))
        .catch(()=>window.prompt("复制"+label,invitation));
    } else window.prompt("复制"+label,invitation);
    return;
  }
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
      returnRoute = "";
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
        if (!await confirmAction("锁定后将停止追加赞助和修改分配。确认锁定？")) return;
        await api(path+"/lock","POST");
      } else await api(path+"/"+command.split(":")[1],"DELETE");
      await render();
      return;
    }
    if (command.startsWith("event-") || command.startsWith("sponsor-confirm:") || command.startsWith("sponsor-refund:")) {
      if (command.startsWith("event-") && !requireGameId()) return;
      const event = root.querySelector("[data-event]").dataset.event;
      if (command==="event-confirm-reduction") {
        const plan={...control.dataset};
        if(!await confirmAction(reductionMessage(plan),{title:"确认整桌分组",confirmText:"确认分组"})) return;
        await submitSnapshot("/events/"+event+"/confirm-reduction","POST",plan.snapshot);
        showNotice("已按 "+plan.tables+" 桌分组");
      } else if (command.startsWith("sponsor-refund:")) {
        if (!await confirmAction("确认这笔追加赞助已在线下全额退回？")) return;
        await api("/events/"+event+"/sponsors/"+command.split(":")[1]+"/refund","POST",{});
        showNotice("退款已登记");
      } else if (command.startsWith("sponsor-confirm:"))
        await api("/events/"+event+"/sponsors/"+command.split(":")[1]+"/confirm","POST");
      else if (command.startsWith("event-seat:") || command.startsWith("event-fill-seats:")) {
        const [,round,table]=command.split(":");
        const base=`/events/${event}/rounds/${round}`;
        if (!table && !await confirmAction("为尚未选桌的选手分配座位，已选桌位保留。")) return;
        await api(table?`${base}/table/${table}`:`${base}/fill-seats`,table?"PUT":"POST");
        await syncScores(true);
        return;
      }
      else if (command.startsWith("event-replace:")) {
        const name=control.closest("[data-player-name]").dataset.playerName;
        const rule=Number(control.closest("[data-stage]").dataset.stage)>1?"按上一轮全场淘汰选手总积分及同分规则顺延，再使用管理方添加或已接受邀请的替补。":"优先按候补顺序补位。无候补时，开赛前仅部分赛制允许减少席位。";
        if(!await confirmAction(`${name} 将失去参赛资格。${rule}`,{title:"确认选手无法参赛",confirmText:"确认移除",danger:true})) return;
        const [,desk,seat]=command.split(":");
        const replacement=await api(`/events/${event}/scores/desks/${desk}/seats/${seat}/replace`,"POST");
        showNotice(replacement.replacementName?replacement.replacementName+" 已替补入座":replacement.withdrawnName+" 已移除");
        await render();
        return;
      }
      else if (command.startsWith("event-confirm:")) {
        const [,desk,game]=command.split(":");
        const {tableNumber:table,cardVersion}=control.closest(".event-desk").dataset;
        if(!await confirmAction(`第 ${table} 桌 · 第 ${game} 局，计分后无法修改，可能触发换桌或晋级。`,{title:"确认本桌成绩",confirmText:"确认并计分",cancelText:"返回核对"})) return;
        await submitSnapshot(`/events/${event}/scores/desks/${desk}/games/${game}/confirm`,"POST",cardVersion);
        try {
          await syncScores(true);
          showNotice("本局成绩已确认");
        } catch {
          showNotice("本局已确认，最新赛况加载失败，请刷新查看，无需重复提交",true);
        }
        return;
      } else {
        const withdrawing=command==="event-withdraw";
        if(withdrawing) {
          const {withdrawal,withdrawalVersion}=control.closest("[data-event]").dataset;
          const policy=JSON.parse(withdrawal);
          if(!await confirmAction(policy?.message||"退出后将失去当前参赛或候补资格。",{title:policy?.label||"退出比赛",confirmText:"确认退出",danger:true})) return;
          await submitSnapshot("/events/"+event+"/registration","DELETE",withdrawalVersion);
        } else {
          const reserve=command==="event-reserve-signup";
          if(!await confirmEventRegistration(reserve)) return;
          try {
            const result=await api("/events/"+event+(reserve?"/reserve-registration":"/registration"),"POST");
            if(result.status==="waitlisted") showNotice("已加入候补名单，请留意补位通知");
          } catch(error) {
            if(error.status===409) await render();
            throw error;
          }
        }
      }
      await render();
      return;
    }
    if (!requireGameId()) return;
    const snapshot={...root.querySelector("[data-car]").dataset};
    const {car,round}=snapshot;
    const path = "/cars/" + car;
    if (command === "join") await api(path+"/join","POST");
    else if (["leave","lock","reopen"].includes(command) || command.startsWith("remove:")) {
      if(command.startsWith("remove:")&&!await confirmAction(`将 ${control.closest(".car-roster-member").dataset.name} 移出车队？已结算成绩保留。`,{title:"移出成员",confirmText:"确认移出",danger:true})) return;
      try {
        await changeRoster(api,command,snapshot,me.id);
      } catch(error) {
        if([403,409].includes(error.status)) await render();
        throw error;
      }
      if(command.startsWith("remove:")) showNotice("已移出车队，已结算成绩保留");
      if(command==="lock" || command==="reopen") selectedSection=command==="lock" ? "score" : "members";
    }
    else {
      if (command === "disband" && !await confirmAction("已确认的战绩会保留。",{title:"解散车队",confirmText:"解散车队",danger:true})) return;
      if(command==="confirm"&&!await confirmAction(`第 ${snapshot.roundNumber} 局计分后无法修改。${snapshot.hasDepartures==="true"?"已有成员下车，确认后将重新招募。":""}`,{title:"确认本局成绩",confirmText:"确认并计分",cancelText:"返回核对"})) return;
      if (command === "confirm-disband" && !await confirmAction("本局成绩将计入战绩且无法修改，车队随即解散。",{title:"确认并解散",confirmText:"确认并解散",danger:true})) return;
      const endpoint=path+"/rounds/"+round+"/"+(command==="confirm-disband"?"disband":command);
      if(command==="next") await api(endpoint,"POST");
      else await submitSnapshot(endpoint,"POST",snapshot.cardVersion);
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
    const path=event?"/events/"+event:"/cars/"+car.dataset.car;
    const state=await api(path+"/refresh-version");
    if(version!==scoreSyncVersion || current!==root.querySelector("[data-score-sync]") || (!force&&loading)) return;
    const snapshot=JSON.stringify(state);
    // A periodic full read also picks up changes outside the audit log.
    if(!force && current.dataset.refreshVersion===snapshot
        && Date.now()-Number(current.dataset.lastFullRefresh)<30000) return;
    let updatedEvent;
    if(event) {
      const [detail,board]=await Promise.all([api(path),api(path+"/scores")]);
      if(version!==scoreSyncVersion || current!==root.querySelector("[data-score-sync]") || (!force&&loading)) return;
      updatedEvent=detail.event;
      const panel=current.closest("[data-event]");
      const policy=JSON.stringify(detail.withdrawal??null);
      const registration=detail.myRegistration||"";
      const promoted=panel.dataset.registration==="waitlisted" && registration==="confirmed";
      // 候补转正时用户始终在报名名单内，局部更新可保留赞助表单和当前焦点。
      const changed=!promoted && panel.dataset.registration!==registration;
      const roundChanged=panel.dataset.stage!==String(board.stageNo||1);
      panel.dataset.stage=String(board.stageNo||1);
      panel.dataset.withdrawalVersion=detail.withdrawalVersion||"";
      const brief=panel.querySelector("[data-event-brief]");
      fragment.innerHTML=eventBrief(detail,me,date);
      if(brief && brief.innerHTML!==fragment.innerHTML) brief.replaceChildren(fragment.content);
      const reserveJoin=root.querySelector('[data-action="event-reserve-signup"]');
      const canReserve=!!detail.reserveSignupOpen&&!["confirmed","waitlisted","removed"].includes(registration);
      const signupOpen=!detail.reserveSignupOpen && eventRegistrationOpen(detail.event);
      const teamSignup=signupOpen && !["confirmed","waitlisted","removed"].includes(registration) && needsTeamSignup(detail.event);
      const teamForm=panel.querySelector("[data-team-signup]");
      if(!!teamForm!==teamSignup) panel.dataset.refreshRegistration="true";
      else if(teamSignup) syncFreeTeamSignup(teamForm,detail);
      if(!!reserveJoin!==canReserve) panel.dataset.refreshRegistration="true";
      if(!!panel.querySelector(".reserve-picker")!==!!detail.canAddReserve) panel.dataset.refreshRegistration="true";
      if(reserveJoin) reserveJoin.hidden=!canReserve;
      const join=root.querySelector('[data-action="event-join"]');
      if(join) {
        join.hidden=["confirmed","waitlisted","removed"].includes(registration) || !signupOpen;
        join.textContent=detail.event.confirmed>=detail.event.capacity?"加入候补":"报名参赛";
      }
      if(promoted && detail.event.status==="running") panel.dataset.refreshRegistration="true";
      if(promoted) showNotice("你已从候补转为正式选手，请留意分桌信息");
      if(panel.dataset.registration==="confirmed" && registration==="waitlisted") showNotice("主办方已确认分桌，你已转为候补");
      panel.dataset.registration=registration;
      if(changed) panel.dataset.refreshRegistration="true";
      if(panel.dataset.withdrawal!==policy) {
        panel.dataset.withdrawal=policy;
        panel.querySelector("[data-withdraw-control]").innerHTML=withdrawalControl(detail);
      }
      if(current===root.querySelector("[data-score-sync]") &&
          (panel.dataset.refreshRegistration || panel.dataset.eventStatus!==detail.event.status ||
           root.querySelector("[data-event]").dataset.signupOpen!==String(signupOpen) ||
           root.querySelector("[data-event]").dataset.rewardPhase!==eventRewardPhase(detail.event))) {
        if((force||!loading)&&!root.querySelector("#event-edit-panel[open]")) {
          await render();
          return;
        }
      }
      const ai=panel.querySelector(".ai-panel[data-ai-event]");
      if(roundChanged || !!ai!==!!board.organizer) {
        const expanded=ai?.open;
        ai?.remove();
        panel.querySelector("#match-links")?.insertAdjacentHTML("beforebegin",eventAiPanel(detail,board));
        const next=panel.querySelector(".ai-panel[data-ai-event]");
        if(expanded && next) next.open=true;
      } else if(ai && current.dataset.refreshVersion && current.dataset.refreshVersion!==snapshot) {
        invalidateAiPanel(panel);
      }
      const control=panel.querySelector(".match-console");
      if(control && board.organizer && board.desks.length) {
        const changed=control.dataset.stageNo!==String(board.stageNo) || current.dataset.refreshVersion!==snapshot;
        syncEventConsole(control,detail,board);
        if(control.open && (force || changed)) control.dispatchEvent(new Event("console-refresh",{bubbles:true}));
      } else if(control) control.remove();
      // 只更新图表，保留主办方正在编辑的开赛时间和当前桌次焦点。
      const chart=panel.querySelector("[data-schedule-chart]");
      if(chart) {
        fragment.innerHTML=scheduleChart(detail,me?.id);
        if(fragment.innerHTML!==chart.innerHTML) {
          const focus=chart.querySelector("[data-cup-table]:focus")?.dataset;
          chart.replaceChildren(fragment.content);
          if(focus) chart.querySelector(`[data-cup-round="${focus.cupRound}"][data-cup-table="${focus.cupTable}"]`)?.focus({preventScroll:true});
        }
      }
      fragment.innerHTML=eventScoreSections(detail,board);
    } else {
      fragment.innerHTML=await carDetail(car.dataset.car,true);
    }
    if(version!==scoreSyncVersion || current!==root.querySelector("[data-score-sync]") || (!force&&loading)) return;
    const replacement=event?fragment.content:fragment.content.querySelector("[data-score-sync]");
    if (!replacement) return;
    if(car && ((!car.hasAttribute("data-auto-disbanded") && fragment.content.querySelector("[data-auto-disbanded]")) ||
      ["carVersion","reporting","carStatus","captain","memberCount","roster","hasDepartures","leaveBlocked","canLeave"].some(key=>car.dataset[key]!==fragment.content.querySelector("[data-car]").dataset[key]))) {
      const updatedCar = fragment.content.querySelector("[data-car]");
      if(car.dataset.carStatus==="recruiting" && updatedCar.dataset.carStatus==="locked" &&
        updatedCar.querySelector('[data-pane="score"]')) selectedSection="score";
      const inherited=car.dataset.captain!==String(me?.id)&&updatedCar.dataset.captain===String(me?.id);
      await render();
      if(inherited) showNotice("你已接任队长，请在全员报分后确认本局成绩");
      return;
    }
    showSection(replacement, current.closest(".detail-switcher").dataset.activeSection);
    restorePanels(current,replacement);
    const nextHtml=event?Array.from(replacement.children,child=>child.outerHTML).join(""):replacement.innerHTML;
    if((event?Array.from(current.children,child=>child.outerHTML).join(""):current.innerHTML)!==nextHtml) {
      const rankingOffset=current.querySelector(".ranking-scroll")?.scrollTop;
      const focusedTeam=document.activeElement.closest("details[data-rank-team]")?.dataset.rankTeam;
      const focusedStanding=document.activeElement.matches("[data-show-standing]");
      const search=current.querySelector("[data-roster-search]");
      const selection=search && document.activeElement===search ? [search.selectionStart,search.selectionEnd] : null;
      updateScoreContent(current,replacement,showNotice);
      if(selection) {
        const field=current.querySelector("[data-roster-search]");
        field?.focus({preventScroll:true});
        field?.setSelectionRange(...selection);
      }
      updateSectionLinks();
      if(rankingOffset) current.querySelector(".ranking-scroll")?.scrollTo(0,rankingOffset);
      if(focusedTeam) current.querySelector(`[data-rank-team="${CSS.escape(focusedTeam)}"] summary`)?.focus({preventScroll:true});
      if(focusedStanding) current.querySelector("[data-show-standing]")?.focus({preventScroll:true});
    }
    if(updatedEvent) {
      const share=root.querySelector("[data-event]").dataset;
      share.shareTitle=updatedEvent.title;
      share.shareStart=eventStartLabel(updatedEvent);
      share.shareSlots=String(Math.max(0,updatedEvent.capacity-updatedEvent.confirmed));
    }
    current.dataset.refreshVersion=snapshot;
    current.dataset.lastFullRefresh=String(Date.now());
    if(car) {
      const fresh=fragment.content.querySelector("[data-car]").dataset;
      for(const key of ["round","roundNumber","cardVersion"]) car.dataset[key]=fresh[key];
      const updatedBadges=fragment.content.querySelectorAll("[data-member-achievements]");
      for (const source of updatedBadges) {
        const target=car.querySelector(`[data-member-achievements="${source.dataset.memberAchievements}"]`);
        if (target && target.innerHTML!==source.innerHTML) target.innerHTML=source.innerHTML;
      }
    }
  } catch (error) {
    if(force) throw error;
  } finally {
    if(version===scoreSyncVersion) {
      scoreSyncRunning=false;
      flushPendingScoreUpdate();
    }
  }
}

bindRankPicker(root, {
  canPick: () => !loading,
  onPick({picker, rank, clear, save}) {
    const key = picker.dataset.rankKey;
    const preview = picker.closest("[data-rank-demo]");
    if (preview) {
      const player = Number(key);
      demoRanks[player] = clear ? null : rank;
      preview.outerHTML = rankDemo(player);
      focusRankPicker(root, key, rank);
      return;
    }

    const eventId = picker.closest("[data-event]")?.dataset.event;
    const car = picker.closest("[data-car]")?.dataset;
    const [deskOrRound, gameOrPlayer, seat] = key.split(":");
    const path = eventId
      ? `/events/${eventId}/scores/desks/${deskOrRound}/games/${gameOrPlayer}/seats/${seat}`
      : `/cars/${car.car}/rounds/${deskOrRound}/players/${gameOrPlayer}`;
    const version = Number(picker.dataset.scoreVersion);
    const clearQuery = `?rank=${rank}&version=${version}`;
    perform(async () => {
      let written=false;
      try {
        await save(() => clear ? api(path + clearQuery, "DELETE") : api(path, "PUT", {rank, version}));
        written=true;
        showNotice(clear ? "已取消名次" : "名次已自动保存");
      } catch (error) {
        if (!eventId || !picker.open || !picker.isConnected) showNotice(error.message, true);
      }
      await syncScores(true).catch(() => {
        if (written) showNotice("名次已提交，最新数据未同步，请刷新核对",true);
      });
    });
  }
});
let eventConnection;
let socketChannel = "";
let retrySocketAt = 0;
let socketFailures = 0;
let scoreUpdateTimer;

function flushPendingScoreUpdate() {
  if (scoreUpdateTimer || !eventConnection?.dirty || loading || scoreSyncRunning || document.hidden) return;
  scoreUpdateTimer = setTimeout(() => {
    scoreUpdateTimer = null;
    pollScores();
  }, 120);
}

function pollScores() {
  const eventId = root.querySelector("[data-event]")?.dataset.event;
  const carId = root.querySelector("[data-car]")?.dataset.car;
  const channel = eventId ? `events/${eventId}` : carId ? `cars/${carId}` : "";
  if (socketChannel !== channel) {
    socketChannel = channel;
    const stale = eventConnection;
    eventConnection = null;
    if (stale) {
      clearTimeout(stale.handshakeTimer);
      stale.socket.close();
    }
    retrySocketAt = 0;
    socketFailures = 0;
  }
  const refresh = root.querySelector("[data-sync-retry]");
  if (refresh) refresh.hidden = !!eventConnection?.authenticated;
  if (document.hidden) return;
  if (!channel || !globalThis.WebSocket) {
    syncScores();
    return;
  }
  if (!eventConnection && Date.now() >= retrySocketAt) {
    const url = new URL(`/ws/${channel}/scores`, location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    const connection = {socket,dirty:true,lastPoll:0};
    connection.handshakeTimer=setTimeout(() => {
      if (eventConnection===connection && !connection.authenticated) disconnect();
    }, 6000);
    eventConnection = connection;
    function disconnect() {
      if (eventConnection !== connection) return;
      clearTimeout(connection.handshakeTimer);
      eventConnection = null;
      retrySocketAt = Date.now()+Math.min(30000,2000*2**Math.min(socketFailures++,4));
      if (socket.readyState < WebSocket.CLOSING) socket.close();
      pollScores();
    }
    socket.addEventListener("close", disconnect);
    socket.addEventListener("open", () => {
      if(eventConnection!==connection || !token) return disconnect();
      socket.send(token);
    });
    socket.addEventListener("message", event => {
      if (eventConnection !== connection) return;
      if (event.data==="ready") {
        clearTimeout(connection.handshakeTimer);
        connection.authenticated=true;
        pollScores();
      } else if(event.data!=="scores-changed" || !connection.authenticated) return;
      socketFailures = 0;
      connection.dirty = true;
      flushPendingScoreUpdate();
    });
  }
  const connection = eventConnection;
  if (!connection?.authenticated || connection.socket.readyState !== WebSocket.OPEN) {
    syncScores();
    return;
  }
  if (loading || scoreSyncRunning) return;
  if (!connection.dirty && Date.now()-connection.lastPoll<8000) return;
  connection.dirty = false;
  connection.lastPoll = Date.now();
  syncScores();
}
setInterval(pollScores,1800);
document.addEventListener("visibilitychange", pollScores);

function updateEventTemplatePreview(form) {
  const choice=form.elements.templateId.selectedOptions[0];
  if(!choice) return;
  const selected=JSON.parse(choice.dataset.rule);
  const rule=selected.teamSize&&!selected.teammatesTogether?{...selected,advanceByTeamScore:true}:selected;
  const capacity=form.elements.capacity;
  if(rule.singleTable&&!capacity.readOnly) {
    capacity.dataset.multiValue=capacity.value;
    capacity.value="8";
  } else if(!rule.singleTable&&capacity.readOnly) {
    capacity.value=capacity.dataset.multiValue||"16";
  }
  capacity.readOnly=rule.singleTable;
  const teamSeating=form.querySelector("[data-team-seating]");
  teamSeating.hidden=!rule.teamSize;
  for (const input of teamSeating.querySelectorAll("select,input")) {
    input.disabled=!rule.teamSize||!!rule.teammatesTogether;
    input.closest("label").hidden=input.disabled;
  }
  teamSeating.querySelector("[data-seating-hint]").textContent=rule.teammatesTogether
    ? rule.advanceByTeamScore||rule.singleTable
      ? "同队必须同桌。系统按完整战队随机分桌，队友不会被拆开。"
      : "首轮按完整战队随机分桌，后续按个人成绩晋级并重新分桌。"
    : "团队总分决定晋级和最终排名。自由选桌在分桌发布后开放，入座齐全后可报分。";
  form.elements.firstRoundTeamLimit.max=rule.teamSize||8;
  capacity.setCustomValidity(rule.advanceTotals&&!templateStages(rule,capacity.valueAsNumber).length?"人数须大于首轮晋级人数，团队赛与轮换赛须满桌":validTeamCapacity(rule,capacity.valueAsNumber)?"":rule.teammatesTogether?"参赛人数须为 8 的倍数且至少有两队":"参赛人数须按每队人数整分且至少有两队");
  form.querySelector("[data-template-preview]").innerHTML=eventTemplatePreview(rule,capacity.valueAsNumber);
}

root.addEventListener("input",event=>{
  if(event.target.name==="capacity"&&event.target.form?.dataset.form==="create-event")
    updateEventTemplatePreview(event.target.form);
});
bindRoundScheduleFields(root);
bindDateTimeFields(root,{
  onChange:form=>{
    if(form.dataset.form==="create-event") return validateEventTimes(form);
    if(form.dataset.form==="event-edit") {
      const error=form.querySelector(".auth-error");
      error.hidden=true;
      return;
    }
    return validateDateTimeFields(form,Object.fromEntries(new FormData(form)),{},false);
  },
  onError:message=>showNotice(message,true)
});

root.addEventListener("change",event=>{
  const achievementControl = event.target.closest?.("[data-achievement-primary],[data-achievement-display],[data-pref]");
  if (achievementControl) {
    saveAchievementDisplay(achievementControl);
    return;
  }
  const form=event.target.form;
  if(form?.dataset.form==="create-event"&&["initial","initialPrizeSource"].includes(event.target.name)) {
    updatePrizeSource(form);
    return;
  }
  if(form?.dataset.form==="create-event"&&event.target.name==="templateId") {
    const rule=JSON.parse(event.target.selectedOptions[0].dataset.rule);
    if (rule.suggestedCapacity) {
      const size=rule.suggestedCapacity;
      form.elements.capacity.dataset.multiValue=String(size);
      form.elements.capacity.value=size;
    }
    updateEventTemplatePreview(form);
    return;
  }
  if(form?.dataset.form!=="event-template") return;
  const multi=form.elements.format.value==="multi";
  form.querySelector("[data-final-title]").textContent=multi?"决赛":"单桌结算";
  const overall=form.elements.advanceScope.value==="overall";
  const rotate=multi&&overall&&form.elements.matchMode.value==="rotate";
  if(rotate) {
    const max=Math.min(19,Math.max(1,Number(form.elements.regularGames.value)-1));
    const every=Math.min(max,Number(form.elements.rotationEvery.value)||1);
    form.elements.rotationEvery.innerHTML=numberOptions(1,max,1,every,n=>n===1?"每局换桌":`每 ${n} 局换桌`);
  }
  form.elements.regularGames.min=rotate?2:1;
  const groups={
    "[data-rotation]":rotate,
    "[data-template-overall]":multi&&overall,
    "[data-template-table]":multi&&!overall,
    "[data-team-advancement]":!overall&&form.elements.teamMode.value!=="individual"&&form.elements.format.value==="multi",
    "[data-team-placement]":!rotate&&form.elements.teamMode.value!=="individual",
    "[data-team-size]":form.elements.teamMode.value!=="individual",
    "[data-template-multi]":form.elements.format.value==="multi",
    "[data-template-fixed]":form.elements.finalKind.value==="fixed_games",
    "[data-template-threshold]":form.elements.finalKind.value==="points_threshold",
    "[data-template-check]":form.elements.finalKind.value==="check_bo5"
  };
  for(const [selector,visible] of Object.entries(groups)) {
    for(const field of form.querySelectorAll(selector)) {
      field.hidden=!visible;
      for(const input of field.querySelectorAll("input,select")) input.disabled=!visible;
    }
  }
  if(multi&&overall) {
    if(event.target.hasAttribute("data-cut")) {
      const cuts=form.elements.advanceTotals.value.split(",");
      cuts[Number(event.target.dataset.cut)]=event.target.value;
      form.elements.advanceTotals.value=cuts.join(",");
    }
    updateAdvancementPlan(form,event.target);
  }
});
window.addEventListener("storage", event=>{
  if(event.storageArea!==localStorage || (event.key!==sessionKey && event.key!==null)) return;
  const next=localStorage.getItem(sessionKey)||"";
  if(next===token) return;
  token=next;
  me=null;
  reminderUnread=0;
  render();
});
window.addEventListener("hashchange", render);
render();

bindOperations(root,api,showNotice,render,false);
bindConsole(root,showNotice,()=>syncScores(true),(box,id,state)=>{
  const desk=root.querySelector(`[data-score-desk="${id}"]`);
  if(!desk) return showNotice("桌次已变动，请刷新战况",true);
  const history=state==="done" && (root.querySelector(`[data-event-history="${box.dataset.stageNo}-${desk.dataset.tableNumber}"]`)
    || root.querySelector(`[data-event-history="rotation-${box.dataset.stageNo}"]`));
  const target=history || (state==="seating" && root.querySelector(".event-seating")) || desk;
  selectedSection=target.closest("[data-pane]").dataset.pane;
  updateSectionLinks();
  if(target.matches("details")) target.open=true;
  const focus=target.querySelector("summary,button") || target;
  focus.focus({preventScroll:true});
  target.scrollIntoView({block:"start"});
});

bindCrown(root,api,render,showNotice);
