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
