// 玩家页和管理页共用。只根据已授权的入口发出固定用途的请求。
import { confirmAction } from "./dialog-ui.js";

const clients = new WeakMap();
const panelState = new WeakMap();
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[ch]);
const topics = {
  progress: ["赛况进度", "看各桌进度和待确认的成绩。"],
  advance: ["晋级形势", "按当前赛制说明晋级条件，最终名单以赛事结算为准。"],
  remind: ["催报通知", "整理各桌未报分情况，生成一段适合发到群里的提醒。"],
  reserve: ["递补情况", "核对候补和递补情况，选手安排仍由主办方确认。"],
  report: ["赛事战报", "回顾已结算的比赛，看看谁登上了领奖台，听听酒馆老板怎么说。"],
  analysis: ["战绩分析", "结合日常与赛事成绩，从最近最多 20 局看你的战绩风格，附上酒馆老板点评。"],
  daily: ["酒馆日报", "按北京时间盘点当日战绩，看看谁开车最多、谁吃鸡最多，还有哪两位总能同桌。"]
};
const labels = {assistant:"赛事助手",report:"赛事战报",analysis:"战绩分析",daily:"酒馆日报"};
const statuses = {success:"已生成",cached:"使用缓存",failed:"生成失败",pending:"处理中",denied:"已拦截",uncertain:"待核实"};
const modes = {local:"本地规则版",cloud:"云端 AI",unavailable:"服务未就绪"};
const fmtTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", hourCycle:"h23"
});
const beijing = value => value && Number.isFinite(Date.parse(value)) ? fmtTime.format(new Date(value)) : "—";
const yesterday = () => new Date(Date.now() + (8-24)*3600000).toISOString().slice(0,10);
const money = value => Number(value ?? 0).toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:6});
const flags = Object.keys(labels);
const feature = key => flags.includes(key) ? key : "assistant";
const mark = `<svg aria-hidden="true" class="ai-mark" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
  <path d="M19.5 34C15 30.5 9 30 4 30V11c5 0 10 1 15.5 5 4-3 9-5 15.5-5v19c-6 0-11 .5-15.5 4ZM19.5 16v18M8 18c3 0 5 1 7 2.5M8 23c3 0 5 1 7 2.5"/>
  <path d="m26 3 1.9 5.1L33 10l-5.1 1.9L26 17l-1.9-5.1L19 10l5.1-1.9Z" fill="#ffd792" stroke="#ffd792"/>
</svg>`;

function workspace() {
  return `<div class="ai-work">
    <div data-ai-controls></div>
    <div data-ai-feedback role="status"></div>
    <article data-ai-result aria-live="polite" hidden></article>
  </div>`;
}

export function eventAiPanel(detail,board) {
  const {id,status}=detail.event;
  if(!board?.organizer || ["draft","cancelled"].includes(status)) return "";
  const ended=["results_public","completed"].includes(status);
  return aiPanel({eventId:id,assistant:!ended,report:ended || detail.schedule?.some(round=>round.state==="completed")});
}

export function aiPanel({eventId,assistant,report,analysis,season,seasonName}) {
  const choices = analysis ? ["analysis"] : [
    ...(assistant ? ["progress","advance","remind","reserve"] : []), ...(report ? ["report"] : [])
  ];
  if(!choices.length) return "";
  const title = analysis ? "AI 战绩分析" : assistant ? "AI 赛事助手" : "AI 赛事战报";
  const hint = analysis ? (seasonName || "当前赛季") : assistant ? (report?"进度、晋级与上轮战报":"进度、晋级与递补") : "赛后回顾";
  return `<details class="ai-panel panel" data-ai-choices="${choices.join(",")}" ${analysis ?
    `data-ai-season="${esc(season)}"` : `data-ai-event="${esc(eventId)}"`}>
    <summary>${mark}<strong>${title}</strong><span>${esc(hint)}</span><i aria-hidden="true"></i></summary>
    ${workspace()}
  </details>`;
}

export function aiAdminPage() {
  return `<div class="ai-admin">
    <section class="panel ai-admin-config" aria-label="AI 服务设置">
      <div data-ai-overview></div>
      <div data-ai-options></div>
      <div data-ai-config-feedback role="status">正在读取服务配置…</div>
    </section>
    <section class="ai-panel panel" data-ai-choices="daily">
      <div class="ai-heading"><h2>${mark}酒馆日报</h2><label>统计日期
        <input type="date" required data-ai-day min="1970-01-01" max="${yesterday()}" value="${yesterday()}">
      </label></div>${workspace()}
    </section>
    <section class="panel ai-history">
      <div class="ai-heading"><h2>调用日志</h2><button type="button" class="quiet" data-ai-refresh-logs>刷新日志</button></div>
      <p>最近 30 条记录 · 北京时间</p>
      <div data-ai-logs role="region" aria-label="AI 调用记录"></div>
    </section>
  </div>`;
}

function feedback(place,message,error=false) {
  place.textContent=message;
  place.classList.toggle("ai-error",error);
}
function retry(place,message,action) {
  feedback(place,message,true);
  const btn=document.createElement("button");
  btn.type="button";
  btn.className="quiet";
  btn.textContent="重新加载";
  btn.setAttribute(action,"");
  place.append(btn);
}
function clearOutput(panel) {
  const result=panel.querySelector("[data-ai-result]");
  result.hidden=true;
  result.replaceChildren();
  feedback(panel.querySelector("[data-ai-feedback]"),"");
}
function topicDescription(panel,choice) {
  const midEvent = panel.dataset.aiChoices.split(",").includes("progress");
  return choice==="report" && midEvent ? "回顾最近结算的一轮，看看谁表现抢眼，有多少人晋级。" : topics[choice][1];
}
function drawControls(panel,state) {
  const status=state.status;
  const controls=panel.querySelector("[data-ai-controls]");
  const choices=panel.dataset.aiChoices.split(",").filter(key=>status[feature(key)]);
  const blocked=!status.enabled ? "AI 服务已关闭" : status.mode==="unavailable" ?
    "服务暂不可用，请联系管理员检查配置" : !choices.length ? "此功能尚未启用" : "";
  if(blocked) {
    clearOutput(panel);
    controls.innerHTML=`<div class="ai-heading"><p>${blocked}</p><button class="quiet" type="button" data-ai-refresh>刷新状态</button></div>`;
    return;
  }
  if(!choices.includes(state.choice)) {
    state.choice=choices[0];
    clearOutput(panel);
  }
  const cloud=status.mode==="cloud";
  const current=state.choice;
  controls.innerHTML=`
    ${choices.length>1 ? `<div class="ai-choices" role="group" aria-label="选择助手功能">${choices.map(key=>
      `<button type="button" class="quiet" data-ai-option="${key}" aria-pressed="${key===current}">${topics[key][0]}</button>`
    ).join("")}</div>` : ""}
    <div class="ai-prompt">
      <div>
        <p data-ai-description>${topicDescription(panel,current)}</p>
        <small>${cloud ? "生成时会将去标识化的统计数据发送给 "+esc(status.model || "云端模型")+"。" : "本地规则汇总，不调用外部模型。"}
          <span data-ai-limit>今日剩余 ${esc(status.remaining)}/${esc(status.dailyLimit)} 次</span> · 命中缓存不计次
        </small>
      </div>
      <div class="ai-generate-actions">
        ${current==="daily"?`<button type="button" class="quiet" data-ai-read ${status.remaining===0?"hidden":""}>查看已有日报</button>`:""}
        <button type="button" class="primary" data-ai-generate>${buttonTitle(state)}</button>
      </div>
    </div>`;
}
function buttonTitle(state) {
  return state.status.remaining===0 ? "查看缓存" : "生成"+topics[state.choice][0];
}
async function loadPanel(panel,api) {
  const old=panelState.get(panel);
  if(old?.busy) return;
  const state={choice:old?.choice,busy:true};
  panelState.set(panel,state);
  const slot=panel.querySelector("[data-ai-feedback]");
  const controls=panel.querySelector("[data-ai-controls]");
  const date=panel.querySelector("[data-ai-day]");
  if(date) date.disabled=false;
  slot.classList.remove("ai-wait");
  clearOutput(panel);
  controls.replaceChildren();
  feedback(slot,"正在读取可用功能和额度…");
  try {
    state.status=await api("/status");
    if(!panel.isConnected || panelState.get(panel)!==state) return;
    feedback(slot,"");
    drawControls(panel,state);
  } catch(error) {
    if(panelState.get(panel)===state) retry(slot,error.message,"data-ai-refresh");
  } finally {state.busy=false;}
}

function drawStory(output,text) {
  output.classList.add("ai-story");
  // 保留原始分隔符，复制时可直接读取完整的 textContent。
  for(const part of text.split(/((?:\r?\n){2,})/)) {
    if(!part.trim()) {
      output.append(part);
      continue;
    }
    const section=document.createElement("div");
    const [title]=part.split(/\r?\n/,1);
    if(/^(AI 生成|本地规则版?)\s*·/.test(title)) {
      section.className="ai-story-credit";
      section.textContent=part;
    } else {
      const heading=document.createElement(output.childElementCount?"h4":"h3");
      heading.textContent=title;
      if(/^(?:🍺 酒馆老板点评|📢 酒馆老板寄语)$/.test(title)) section.className="ai-story-comment";
      section.append(heading,part.slice(title.length));
    }
    output.append(section);
  }
}

function drawResult(panel,data,kind) {
  const result=panel.querySelector("[data-ai-result]");
  const cloud=data.mode==="cloud";
  const text=String(data.text||"");
  if(!text.trim()) throw Error("未取得有效内容，请重试");
  result.hidden=false;
  result.innerHTML=`
    <div class="ai-meta"><span>${cloud?"AI 生成":"本地规则版"}</span>
      ${data.cached?"<b>已复用 · 不计次</b>":""}
      <time>${beijing(data.generatedAt)} 生成</time>
    </div>
    <div class="ai-output" tabindex="0"></div>
    <footer>
      <small>${cloud?"AI 生成内容可能有误，":""}分享前请核对，内容不会自动发布。</small>
      <button type="button" class="quiet" data-ai-copy>核对后复制</button>
    </footer>`;
  const output=result.querySelector(".ai-output");
  if(kind==="assistant") output.textContent=text.trim();
  else drawStory(output,text);
}

export function invalidateAiPanel(root) {
  for(const panel of root.querySelectorAll(".ai-panel[data-ai-event]")) {
    const state=panelState.get(panel);
    if(!state) continue;
    if(state.busy) state.stale=true;
    if(panel.querySelector("[data-ai-result]").hidden) continue;
    clearOutput(panel);
    feedback(panel.querySelector("[data-ai-feedback]"),"赛况有变化，请重新生成。");
  }
}

async function generate(panel,api,readOnly) {
  const state=panelState.get(panel);
  if(!state?.choice || state.busy) return;
  const date=panel.querySelector("[data-ai-day]");
  if(date) {
    date.max=yesterday();
    if(!date.reportValidity()) return;
  }
  const key=state.choice;
  const body={feature:feature(key),cacheOnly:readOnly || state.status.remaining===0,expectedMode:state.status.mode};
  if(body.feature==="assistant") body.topic=key;
  if(panel.dataset.aiEvent) body.eventId=panel.dataset.aiEvent;
  if(panel.dataset.aiSeason) body.season=panel.dataset.aiSeason;
  if(date) body.day=date.value;
  clearOutput(panel);
  const slot=panel.querySelector("[data-ai-feedback]");
  const button=panel.querySelector("[data-ai-generate]");
  state.busy=true;
  state.stale=false;
  const controls=panel.querySelectorAll("[data-ai-controls] button,[data-ai-day]");
  controls.forEach(el=>el.disabled=true);
  slot.classList.add("ai-wait");
  feedback(slot,(body.cacheOnly?"正在查找已有":"正在整理")+topics[key][0]+"，请稍候…");
  try {
    const data=await api("/generate","POST",body);
    if(!panel.isConnected || panelState.get(panel)!==state) return;
    state.status.remaining=data.remaining;
    panel.querySelector("[data-ai-limit]").textContent=`今日剩余 ${data.remaining}/${state.status.dailyLimit} 次`;
    if(state.stale) return feedback(slot,"赛况有变化，请重新生成。");
    drawResult(panel,data,body.feature);
    feedback(slot,"");
  } catch(error) {
    if(panelState.get(panel)===state) retry(slot,error.message||"生成失败，请重试","data-ai-refresh");
  } finally {
    state.busy=false;
    if(panelState.get(panel)===state) {
      controls.forEach(el=>el.disabled=false);
      const existing=panel.querySelector("[data-ai-read]");
      if(existing) existing.hidden=state.status.remaining===0;
      button.textContent=buttonTitle(state);
      slot.classList.remove("ai-wait");
    }
  }
}

async function copyResult(panel,notice) {
  const text=panel.querySelector(".ai-output")?.textContent;
  if(!text) return;
  try {
    await navigator.clipboard.writeText(text);
    notice("已复制，分享前请核对内容");
  } catch {
    const output=panel.querySelector(".ai-output");
    if(!output) return;
    const range=document.createRange();
    range.selectNodeContents(output);
    const selection=window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    notice("无法访问剪贴板，已选中全文，请手动复制。",true);
  }
}

function renderOverview(config) {
  const busy=Number(config.spent)+Number(config.reserved);
  const cap=Number(config.monthlyBudget);
  const local=config.mode==="local";
  return `<div class="ai-heading">
      <h2>${mark}服务状态 <span class="ai-tag" data-on="${!!config.enabled}">${config.enabled?"已开启":"已停用"}</span></h2>
      <button type="button" data-ai-power class="${config.enabled?"quiet":"primary"}">${config.enabled?"立即停用":"启用服务"}</button>
    </div>
    <div class="ai-info">
      <div>
        <h3>${esc(modes[config.mode] || "未配置")}</h3>
        <p>${local?"使用本地赛制和成绩统计，不产生模型费用。":
          esc([config.provider,config.model].filter(Boolean).join(" · ") || "未指定模型")}</p>
        <small>服务端密钥${config.keyConfigured?"已配置":"未配置"} · 模型与密钥由服务器管理</small>
      </div>
      <div>
        <h3>本月已用 ¥${money(config.spent)} <small>/ ¥${money(cap)}</small></h3>
        <progress value="${Math.min(cap,Math.max(0,busy))}" max="${cap}" aria-label="本月已用与预留金额"></progress>
        <small>已预留 ¥${money(config.reserved)} · 剩余 ¥${money(Math.max(0,cap-busy))}</small>
      </div>
    </div>`;
}
function renderOptions(config) {
  const toggle=(key,label)=>`<label class="ai-toggle">
    <span>${label}</span>
    <input type="checkbox" role="switch" name="${key}" ${config[key]?"checked":""} ${key==="autoDaily" && !config.daily?"disabled":""}>
  </label>`;
  return `<form data-ai-settings>
    <fieldset>
      <legend>功能与调用限制</legend>
      <div class="ai-flags">${flags.map(k=>toggle(k,labels[k])).join("")}</div>
      ${toggle("autoDaily","每天 09:00 生成前一天的酒馆日报草稿（北京时间）")}
      <div class="ai-limits">
        <label>每人每日生成次数<input type="number" name="dailyLimit" required min="1" max="100" step="1" value="${esc(config.dailyLimit)}"></label>
        <label>全站每月预算（元）<input type="number" name="monthlyBudget" required min="0.01" max="10000" step="0.01" value="${esc(config.monthlyBudget)}"></label>
      </div>
      <div class="ai-heading">
        <small>四项功能共用个人额度。复用不计次，定时日报仅计入全站预算。</small>
        <button type="submit" class="primary">保存设置</button>
      </div>
    </fieldset>
  </form>`;
}
function logRow(row) {
  const status=Object.hasOwn(statuses,row.status)?row.status:"";
  return `<li>
    <div><strong>${esc(labels[row.feature]||row.feature)}</strong>
      <small>${row.actorId==null?"定时任务":"用户 #"+esc(row.actorId)}</small></div>
    <div><time>${beijing(row.createdAt)}</time>
      <small>${esc(row.mode==="local"?modes.local:row.model||modes[row.mode]||"—")}</small></div>
    <div><strong>¥${money(row.cost)}</strong>
      <small>输入 ${esc(row.inputTokens??"—")} · 输出 ${esc(row.outputTokens??"—")} tokens</small></div>
    <div><span class="ai-log-state" data-state="${status}">${esc(statuses[status]||"未知状态")}</span>
      <small>${row.latencyMs==null?"—":esc(row.latencyMs)+" ms"}</small></div>
    ${row.message?`<p>${esc(row.message)}</p>`:""}
  </li>`;
}
async function loadLogs(page,api) {
  const slot=page.querySelector("[data-ai-logs]");
  const btn=page.querySelector("[data-ai-refresh-logs]");
  if(btn.disabled) return;
  btn.disabled=true;
  slot.setAttribute("aria-busy","true");
  if(!slot.childElementCount) slot.textContent="正在读取日志…";
  try {
    const list=await api("/logs?limit=30");
    slot.classList.remove("ai-error");
    slot.innerHTML=list.length?`<ol>${list.map(logRow).join("")}</ol>`:"尚无调用记录。";
  } catch(error) {
    feedback(slot,error.message,true);
  } finally {
    slot.removeAttribute("aria-busy");
    btn.disabled=false;
  }
}

const savedSettings=new WeakMap();
function configBusy(page,busy) {
  page.setAttribute("aria-busy",String(busy));
  const btn=page.querySelector("[data-ai-power]");
  const fields=page.querySelector("fieldset");
  if(btn) btn.disabled=busy;
  if(fields) fields.disabled=busy;
}
function paintConfig(page,config,preserveForm=false) {
  page.querySelector("[data-ai-overview]").innerHTML=renderOverview(config);
  if(!preserveForm) page.querySelector("[data-ai-options]").innerHTML=renderOptions(config);
  savedSettings.set(page,config);
}
async function loadConfig(page,api,balanceOnly=false) {
  if(page.getAttribute("aria-busy")==="true") return;
  const slot=page.querySelector("[data-ai-config-feedback]");
  const old=savedSettings.get(page);
  if(!balanceOnly) {
    configBusy(page,true);
    feedback(slot,"正在读取服务配置…");
  }
  try {
    const config=await api("/settings");
    if(!page.isConnected) return;
    if(balanceOnly) {
      if(old && old===savedSettings.get(page) && old.revision===config.revision && page.getAttribute("aria-busy")!=="true")
        paintConfig(page,config,true);
      return;
    }
    paintConfig(page,config);
    feedback(slot,"");
  } catch(error) {
    if(!balanceOnly) retry(slot,error.message,"data-ai-refresh-config");
  } finally {
    if(!balanceOnly) configBusy(page,false);
  }
}
async function saveConfig(page,api,power) {
  const saved=savedSettings.get(page);
  if(!saved || page.getAttribute("aria-busy")==="true") return;
  const form=page.querySelector("[data-ai-settings]");
  const feedbackBox=page.querySelector("[data-ai-config-feedback]");
  const value=key=>power?saved[key]:form.elements.namedItem(key).checked;
  const body={
    revision:saved.revision,enabled:power?!saved.enabled:saved.enabled,
    dailyLimit:power?saved.dailyLimit:form.elements.dailyLimit.valueAsNumber,
    monthlyBudget:power?saved.monthlyBudget:form.elements.monthlyBudget.valueAsNumber,
    autoDaily:value("daily") && value("autoDaily")
  };
  for(const flag of flags) body[flag]=value(flag);
  configBusy(page,true);
  try {
    const schedule=!power && body.autoDaily && !saved.autoDaily;
    if(((power && body.enabled) || schedule) && saved.mode==="cloud") {
      const ok=await confirmAction(schedule?
        "服务启用时，系统每天会将前一天的去标识化统计数据发送至云端模型，费用计入全站预算。生成的草稿只在后台查看。":
        "启用后将使用已保存的设置，发送去标识化统计数据至云端模型，可能产生费用。"+(body.autoDaily?"已开启自动生成日报。":""),
        {title:schedule?"确认定时生成日报":"确认启用云端 AI",confirmText:schedule?"保存设置":"启用服务",desktopOnly:true});
      if(!ok || !page.isConnected) return;
    }
    feedback(feedbackBox,"正在保存…");
    const config=await api("/settings","PUT",body);
    if(!page.isConnected) return;
    paintConfig(page,config,power);
    feedback(feedbackBox,power?(config.enabled?"服务已启用，按已保存的设置运行。":"服务已停用。"):"设置已保存。");
    const daily=page.querySelector(".ai-panel");
    panelState.delete(daily);
    loadPanel(daily,api);
  } catch(error) {
    retry(feedbackBox,error.message,"data-ai-refresh-config");
  } finally { configBusy(page,false); }
}

export function refreshTavernAi(root) {
  const api=clients.get(root);
  if(!api) return;
  const page=root.querySelector(".ai-admin");
  if(page && !page.dataset.aiLoaded) {
    page.dataset.aiLoaded="true";
    loadConfig(page,api);
    loadLogs(page,api);
    loadPanel(page.querySelector(".ai-panel"),api);
  }
}

export function bindTavernAi(root,api,showNotice,admin=false) {
  if(clients.has(root)) return;
  const request=(path,...args)=>api((admin?"/admin/ai":"/ai")+path,...args);
  clients.set(root,request);
  root.addEventListener("toggle",e=>{
    if(e.target.matches?.("details.ai-panel[open]")) loadPanel(e.target,request);
  },true);
  root.addEventListener("input",e=>{
    if(e.target.matches("[data-ai-day]")) clearOutput(e.target.closest(".ai-panel"));
  });
  root.addEventListener("change",e=>{
    if(e.target.matches('[data-ai-settings] input[name="daily"]')) {
      const auto=e.target.form.elements.autoDaily;
      auto.disabled=!e.target.checked;
      if(auto.disabled) auto.checked=false;
    }
  });
  root.addEventListener("submit",e=>{
    if(!e.target.matches("form[data-ai-settings]")) return;
    e.preventDefault();
    saveConfig(e.target.closest(".ai-admin"),request,false);
  });
  root.addEventListener("click",async e=>{
    const btn=e.target.closest("button");
    if(!btn || btn.disabled) return;
    const page=btn.closest(".ai-admin");
    const panel=btn.closest(".ai-panel");
    if(page) {
      if(btn.hasAttribute("data-ai-power")) return saveConfig(page,request,true);
      if(btn.hasAttribute("data-ai-refresh-config")) {
        loadConfig(page,request);
        return loadPanel(panel || page.querySelector(".ai-panel"),request);
      }
      if(btn.hasAttribute("data-ai-refresh-logs")) return loadLogs(page,request);
    }
    if(!panel) return;
    if(btn.hasAttribute("data-ai-refresh")) return loadPanel(panel,request);
    if(btn.hasAttribute("data-ai-copy")) return copyResult(panel,showNotice);
    if(btn.hasAttribute("data-ai-generate") || btn.hasAttribute("data-ai-read")) {
      await generate(panel,request,btn.hasAttribute("data-ai-read"));
      if(page?.isConnected) {
        loadLogs(page,request);
        loadConfig(page,request,true);
      }
      return;
    }
    if(btn.dataset.aiOption) {
      const state=panelState.get(panel);
      if(!state || state.busy || state.choice===btn.dataset.aiOption) return;
      state.choice=btn.dataset.aiOption;
      clearOutput(panel);
      for(const option of panel.querySelectorAll("[data-ai-option]"))
        option.setAttribute("aria-pressed",String(btn===option));
      panel.querySelector("[data-ai-description]").textContent=topicDescription(panel,state.choice);
      panel.querySelector("[data-ai-generate]").textContent=buttonTitle(state);
    }
  });
  refreshTavernAi(root);
}
