import { dateTimeField, dateTimeValue } from "./date-time-ui.js";

const maxRound = 32;
const fieldPrefix = "roundStart-";
const toBeijing = value => new Date(Date.parse(value) + 8 * 3600000).toISOString().slice(0, 16);

function field(number, picker, original = "") {
  const value = original ? toBeijing(original) : "";
  const name = fieldPrefix + number;
  const label = `第 ${number} 轮开赛时间`;
  const markup = picker ? dateTimeField(name, label, "", false, value.replace("T", " "))
    : `<label>${label}<input type="datetime-local" step="300" name="${name}" value="${value}"></label>`;
  return original ? markup.replace("<input ", `<input data-round-original="${original}" `) : markup;
}

export function roundScheduleFields(times = {}, { lastRound = 2, picker = true } = {}) {
  const last = Math.min(maxRound, Math.max(2, lastRound, ...Object.keys(times).map(Number)));
  const fields = Array.from({length:last - 1}, (_, index) => {
    const number = index + 2;
    return field(number, picker, times[number]);
  }).join("");
  return `<div class="stack full"><p>首轮沿用赛事开赛时间。后续轮次均可留空，留空时分桌后即可报分。已开始报分的轮次不能改期。</p>
    <div class="stack" data-round-schedule-fields data-round-picker="${picker}">${fields}</div>
    <button type="button" class="quiet" data-add-round-time ${last === maxRound ? "hidden" : ""}>添加下一轮时间</button>
  </div>`;
}

export function readRoundSchedule(form, fields) {
  const times = {};
  for (const [name, value] of Object.entries(fields)) {
    if (!name.startsWith(fieldPrefix) || !value) continue;
    const input = form.elements.namedItem(name);
    const original = input?.value === input?.defaultValue && input?.dataset.roundOriginal;
    const time = original || dateTimeValue(fields, name)?.toISOString();
    if (!time) throw new Error("请选择有效的轮次开赛时间，分钟须为 5 的倍数");
    times[name.slice(fieldPrefix.length)] = time;
  }
  return times;
}

export function bindRoundScheduleFields(root) {
  root.addEventListener("click", event => {
    const button = event.target.closest("[data-add-round-time]");
    if (!button) return;
    const group = button.parentElement.querySelector("[data-round-schedule-fields]");
    const last = group.querySelectorAll("input").length + 1;
    if (last >= maxRound) return;
    group.insertAdjacentHTML("beforeend", field(last + 1, group.dataset.roundPicker === "true"));
    group.lastElementChild.querySelector("input").focus();
    button.hidden = last + 1 >= maxRound;
  });
}

export function roundScheduleList(times, format) {
  const entries = Object.entries(times || {});
  return entries.length ? `<dl class="event-facts">${entries.map(([round, start]) =>
    `<div><dt>第 ${Number(round)} 轮</dt><dd>${format(start)} 开赛</dd></div>`).join("")}</dl>` : "";
}

// 网页玩家端与运营后台共用同一份预览。实际名单和可用桌数由后端根据赛事规则生成。
export function cutoffControls(detail, escape) {
  const plan=detail.cutoffPlan;
  if (!plan) return detail.drawIssue ? `<p class="note">${escape(detail.drawIssue)}</p>` : "";
  const {event}=detail;
  const order=event.teamMode==="free" ? "按战队满员时间排序，未满队的选手转入候补。" : "按报名时间先后保留正式席位。";
  return `<div class="stack" data-cutoff-plan>
    <h3>报名已截止 · 已报 ${event.confirmed} / ${event.capacity} 人</h3>
    ${plan.issue ? `<p class="note">${escape(plan.issue)}</p>` : `
      <p><strong>建议开 ${plan.tables} 桌，每桌 8 人</strong> · ${plan.players} 人参赛，${plan.toWaitlist.length} 人转候补</p>
      <p class="muted">${order}确认后立即分桌，开赛时间和晋级规则不变。</p>
      ${plan.toWaitlist.length ? `<p class="note">将转为候补的选手　${plan.toWaitlist.map(escape).join("、")}</p>` : ""}`}
    <div class="actions">
      ${plan.snapshot ? `<button type="button" class="primary" data-action="event-confirm-reduction"
        data-event-id="${event.id}" data-snapshot="${escape(plan.snapshot)}" data-players="${plan.players}" data-tables="${plan.tables}"
        data-moved="${plan.toWaitlist.length}">确认按 ${plan.tables} 桌分组</button>` : ""}
      <button type="button" class="quiet" data-action="open-event-edit" data-extend-signup>延长报名</button>
    </div>
  </div>`;
}

export function reductionMessage({players,tables,moved}) {
  return `本场名额将调整为 ${players} 人，立即分为 ${tables} 桌。${Number(moved) ? `预览中的 ${moved} 名选手将转为候补。` : ""}确认后将无法再延长报名。`;
}

// 各桌汇入同一晋级池，下一轮重新抽签。连线不表示固定的桌对桌去向。
const phaseNames = {
  pending:"待报名", signup:"报名中", drawing:"待分桌", blocked:"待确认分桌", upcoming:"待晋级",
  scheduled:"待开赛", ready:"可开赛", seating:"选桌中", playing:"进行中", review:"待复核",
  completed:"已结束", cancelled:"已取消"
};
const localStart = new Intl.DateTimeFormat("zh-CN", {
  timeZone:"Asia/Shanghai", month:"long", day:"numeric", weekday:"short",
  hour:"2-digit", minute:"2-digit", hourCycle:"h23"
});

function stageTime(round,event) {
  if(round.number===1 && event.instantEvent && !round.published) return "满员自动开赛";
  if(!round.startsAt) return "分桌后即可开赛";
  const instant=new Date(round.startsAt);
  return `<time datetime="${instant.toISOString()}">${localStart.format(instant).replace("周"," 周")}</time>`;
}

function gameFormat(r) {
  if(r.checkThreshold) return `BO${r.gameLimit} · ${r.checkThreshold} 分听牌`;
  if(r.pointsThreshold) return `先达 ${r.pointsThreshold} 分`;
  return r.gameLimit ? `每桌 ${r.gameLimit} 局` : "局数待定";
}

function advanceLabel(r,teamSize) {
  if(r.finalRound) return r.checkThreshold ? "听牌后吃鸡夺冠" : r.pointsThreshold ? "达标决出冠军" : "按决赛积分排名";
  if(teamSize) return `战队总分前 ${r.advancePlayers/teamSize} 队晋级`;
  if(r.perTable) return `每桌前 ${r.perTable} 名晋级`;
  return `全场总分前 ${r.advancePlayers} 名晋级`;
}

function branch(from,to) {
  const paths=(n,reverse)=>Array.from({length:n},(_,i)=>{
    const y=(i+.5)*100/n;
    return `<path d="${reverse?`M 50 50 C 75 50 74 ${y} 100 ${y}`:`M 0 ${y} C 26 ${y} 25 50 50 50`}" vector-effect="non-scaling-stroke"/>`;
  }).join("");
  return `<svg class="cup-bridge" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    ${paths(from,false)}${paths(to,true)}</svg><i class="cup-joint" aria-hidden="true"></i>`;
}

const cupIcon = `<svg class="cup-emblem" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v5c0 5-3 8-6 8s-6-3-6-8zM6 5H2c0 5 2 7 5 7m11-7h4c0 5-2 7-5 7M12 16v4m-5 1h10"/><path fill="currentColor" stroke="none" d="m12 5 1 2.7L16 9l-3 1-1 3-1-3-3-1 3-1.3Z"/></svg>`;

function tableNodes(r,detail,viewer) {
  const tables=detail.rounds?.find(row=>row.number===r.number)?.tables||[];
  const event=detail.event;
  return Array.from({length:r.tableCount},(_,i)=>{
    const entry=r.desks?.[i];
    const number=entry?.number??i+1;
    const table=tables.find(t=>t.number===number);
    const own=viewer && table?.seats.some(s=>s.playerId===viewer);
    const games=entry?.confirmedGames||0;
    const ended=r.state==="completed" || (r.gameLimit && games>=r.gameLimit);
    const capacity=entry?.capacity??Math.floor(r.players/r.tableCount)+Number(i<r.players%r.tableCount);
    const fullTeam=event.teammatesTogether && (r.number===1||event.advanceByTeamScore) && event.teamSize;
    const seats=fullTeam && capacity%event.teamSize===0 ? `${capacity/event.teamSize} 队` : `${capacity} 人`;
    const hint=r.state==="cancelled"?"已取消":ended?`已结 ${games} 局`:
      r.state==="seating"?`入座 ${table?.seats.length||0}/${capacity}`:
      r.state==="playing"?r.gameLimit?`已结 ${games}/${r.gameLimit} 局`:`已结 ${games} 局`:
      entry?seats:`预计 ${seats}`;
    const label=`<strong>第 ${number} 桌</strong>${own?'<b>我</b>':""}<small>${hint}</small>`;
    return viewer && table ? `<button type="button" class="cup-desk" data-cup-table="${number}" data-cup-round="${r.number}"
      aria-label="查看第 ${r.number} 轮第 ${number} 桌名单${own?"，我的桌次":""}，${hint}">${label}<span aria-hidden="true">›</span></button>`
      : `<div class="cup-desk">${label}</div>`;
  }).map(html=>`<div class="cup-slot">${html}</div>`).join("");
}

export function scheduleChart(detail,viewer=null) {
  const {event,schedule}=detail;
  if(!schedule?.length) {
    const format=value=>localStart.format(new Date(value));
    return `<h2>开赛时间 · 北京时间</h2><p>第 1 轮 · ${event.instantEvent && event.status==="registration_open"?"满员自动开赛":format(event.startsAt)}</p>${roundScheduleList(detail.roundStartsAt,format)}`;
  }
  const size=event.advanceByTeamScore && event.teamSize;
  const teams=n=>size?`${n/size} 队`:`${n} 人`;
  const max=Math.max(...schedule.map(r=>r.tableCount));
  const narrow=max>5||schedule.length>4;
  const path=schedule.map(r=>`<span>${teams(r.players)}</span>`).join('<i aria-hidden="true">→</i>');
  const title=schedule.length===1?"单桌决赛":size?"战队晋级图":"赛事晋级图";
  return `<div class="cup-map">
    <header class="cup-cover"><div><h2>${title}</h2>
      <p>共 ${schedule.length} 轮 · 北京时间${size?` · 每队 ${size} 人`:""}</p></div>
      <div class="cup-path">${path}<i aria-hidden="true">→</i>${cupIcon} 冠军</div></header>
    <ol class="cup-route ${narrow?"cup-long":"cup-cols-"+schedule.length}" style="--rounds:${schedule.length};--desks:${max}">
      ${schedule.map((r,i)=>{
        const next=schedule[i+1],phase=phaseNames[r.state]||"待定";
        const current=phaseNames[r.state] && !["completed","upcoming","cancelled"].includes(r.state);
        return `<li class="cup-stop ${current?"is-active":r.state==="completed"?"is-past":""}" ${current?'aria-current="step"':""}>
          <div class="cup-step"><span class="cup-node" aria-hidden="true">${r.finalRound?cupIcon:r.number}</span>
            <h3>${r.finalRound?"决赛":"第 "+r.number+" 轮"}</h3><span class="cup-phase">${phase}</span></div>
          <div class="cup-when">${stageTime(r,event)}</div>
          <div class="cup-scale">${teams(r.players)} · ${r.tableCount} 桌 · ${gameFormat(r)}${r.rotationEvery?` · 每 ${r.rotationEvery} 局换桌`:""}</div>
          <div class="cup-board" style="--rows:${r.tableCount}">${tableNodes(r,detail,viewer)}${next&&!narrow?branch(r.tableCount,next.tableCount):""}</div>
          <div class="cup-out">${r.finalRound?cupIcon:'<span aria-hidden="true">↗</span>'}${advanceLabel(r,size)}</div>
        </li>`;
      }).join("")}
    </ol>
    ${event.status==="draw_blocked"?'<p class="cup-note">目前按原定名额展示，主办方确认分桌后更新。</p>':""}
  </div>`;
}
