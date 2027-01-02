// 主办方和管理后台共用同一份报分数据。只在原桌的核对页面确认成绩。
const safe=value=>String(value??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const actions={ready:"愿意递补",declined:"放弃递补",pending:"未回应"};
const action=(op,label,style="quiet")=>`<button type="button" class="${style}" data-op="${op}">${label}</button>`;
const states={
  ready:["待确认","核对成绩"],partial:["报分中","查看报分"],empty:["待报分","查看报分"],
  waiting:["等待换桌","查看进度"],seating:["待选桌","查看座位"],scheduled:["待开赛","查看名单"],done:["已完成","查看成绩"]
};

export function consoleModel(detail,board) {
  const round=detail.schedule?.find(r=>r.number===board.stageNo);
  const sizes=new Map(round?.desks?.map(d=>[d.number,d.capacity]));
  const awaiting=round?.state==="seating" || detail.seating?.canFill;
  const desks=board.desks.map(d=>{
    const total=sizes.get(d.number)??d.seats.length;
    const filled=d.seats.filter(s=>s.rank!=null).length;
    const state=d.complete?"done":d.waitingForTables?"waiting":awaiting?"seating":!d.open?"scheduled":
      !filled?"empty":d.canConfirm && filled===total?"ready":"partial";
    const missing=d.open?d.seats.filter(s=>s.rank==null).map(s=>s.name):[];
    const pending=["ready","partial","empty"].includes(state) || (state==="seating" && d.seats.length<total);
    return {id:d.id,number:d.number,state,pending,total,filled,occupied:d.seats.length,confirmed:d.nextGame-1,
      game:d.nextGame,missing,captain:d.seats.find(s=>s.captain)?.name};
  });
  const done=desks.filter(t=>t.state==="done").length;
  const ready=desks.filter(t=>t.state==="ready").length;
  const missing=desks.reduce((sum,t)=>sum+t.missing.length,0);
  const seats=desks.reduce((sum,t)=>sum+t.occupied,0);
  const first=desks.find(t=>t.state==="ready");
  const hint=round?.state==="review"?"全桌已完成，请复核晋级名单":
    first?`第 ${first.number} 桌已报齐，请核对成绩`:awaiting?"等待选手入座":
    done===desks.length?"本轮各桌已完成":board.waitingForRound||desks.every(t=>t.state==="scheduled")?"尚未开赛":
    desks.some(t=>t.state==="waiting")?"其余桌确认后将自动换桌":`还有 ${missing} 人未报分`;
  const rule=board.qualifyingPlaces?`${detail.event.advanceByTeamScore?"战队总分":"全场总分"}前 ${board.qualifyingPlaces} ${detail.event.advanceByTeamScore?"队":"名"}晋级`
    :round?.perTable?`每桌前 ${round.perTable} 名晋级`:round?.finalRound?"决赛":"";
  return {desks,done,ready,missing,seats,hint,rule,stage:board.stageNo,limit:board.gameLimit};
}

function summary(m) {
  return `<strong>赛事控制台</strong><span>第 ${m.stage} 轮 · ${m.done}/${m.desks.length} 桌完成</span>
    <b class="${m.ready?"attention":""}">${m.ready?m.ready+" 桌待确认":m.hint}</b><i aria-hidden="true"></i>`;
}

function card(t,m) {
  const [status,link]=states[t.state];
  const seating=t.state==="seating", finished=t.state==="done"||t.state==="waiting";
  const metric=seating?"已入座":finished?"已确认":"已报分";
  const count=seating?t.occupied:finished?t.confirmed:t.filled;
  const max=finished?m.limit:t.total;
  const subtitle=finished?(t.state==="waiting"?"等待其他桌确认":"本桌成绩已确认"):seating?`还差 ${t.total-t.occupied} 人`:`第 ${t.game} 局`;
  const pending=t.missing.length?`<details class="ops-missing"><summary>未报分 ${t.missing.length} 人</summary>
    <ul>${t.missing.map(name=>`<li>${safe(name)}</li>`).join("")}</ul></details>`:"";
  return `<article class="ops-table" data-ops-id="${t.id}" data-number="${t.number}" data-state="${t.state}" ${t.pending?"data-pending":""}>
    <header><strong>第 ${t.number} 桌</strong><span>${seating&&t.total===t.occupied?'已满座':status}</span></header>
    <p>${subtitle}${m.limit&&!finished&&!seating?` / 共 ${m.limit} 局`:""}</p>
    <div class="ops-meter"><span>${metric}</span><strong>${count}${max?" / "+max:""} ${finished?"局":"人"}</strong></div>
    <progress class="tavern-progress" aria-label="第 ${t.number} 桌${metric}" value="${count}" max="${max||Math.max(count,1)}"></progress>
    <p class="ops-captain">队长　${safe(t.captain||"待确定")}</p>${pending}
    <button type="button" class="${t.state==="ready"?"primary":"quiet"}" data-ops-desk="${t.id}" aria-label="第 ${t.number} 桌，${link}">${link} <span aria-hidden="true">›</span></button>
  </article>`;
}

function overview(m) {
  return `<div class="ops-pulse">
    <div><h3>${m.hint}</h3><p>${m.seats} 人入座 · ${m.desks.length} 桌${m.rule?" · "+m.rule:""}</p></div>
    <div class="ops-numbers">
      <span><b>${m.done}</b>桌完成</span><span><b>${m.ready}</b>桌待确认</span><span><b>${m.missing}</b>人未报分</span>
    </div></div>
    <div class="ops-tools">
      <button type="button" class="quiet" data-ops-filter aria-pressed="false">只看待处理</button>
      <button type="button" class="quiet" data-ops-copy ${m.missing?"":"disabled"}>复制未报分名单</button>
      <button type="button" class="quiet" data-ops-refresh>刷新战况</button>
    </div>
    <div class="ops-tables">${m.desks.map(t=>card(t,m)).join("")}</div>
    <p hidden data-ops-empty>当前没有待处理的桌次。</p>`;
}

export function eventConsole(detail,board) {
  if(!board?.organizer||!board.desks.length||!["drawn","running"].includes(detail.event.status)) return "";
  const model=consoleModel(detail,board);
  return `<details class="panel ops match-console" data-tool="event" data-key="${detail.event.id}" data-stage-no="${board.stageNo}" data-individual="${detail.event.teamMode==="individual"}">
    <summary>${summary(model)}</summary>
    <div data-ops-live>${overview(model)}</div>
    <p role="status"></p><div class="stack" data-body></div>
  </details>`;
}

function filter(box,active) {
  const filter=box.querySelector("[data-ops-filter]");
  filter.setAttribute("aria-pressed",String(active));
  filter.textContent=active?"显示全部桌次":"只看待处理";
  let visible=0;
  box.querySelectorAll(".ops-table").forEach(card=>{
    card.hidden=active && !card.hasAttribute("data-pending");
    if(!card.hidden) visible++;
  });
  box.querySelector("[data-ops-empty]").hidden=visible!==0;
}

export function consoleDraft(box) {
  return {
    draw:box.dataset.draw,
    opened:[...box.querySelectorAll("[data-ops-part][open]")].map(el=>el.dataset.opsPart),
    reason:box.querySelector('[name="reason"]')?.value,
    quota:box.querySelector('[name="quota"]')?.value
  };
}

function restoreTables(from,to) {
  if(from.querySelector("[data-ops-filter]").getAttribute("aria-pressed")==="true") filter(to,true);
  for(const item of from.querySelectorAll(".ops-missing[open]")) {
    const id=item.closest(".ops-table").dataset.opsId;
    const next=to.querySelector(`[data-ops-id="${id}"] .ops-missing`);
    if(next) next.open=true;
  }
}

// 页面重新渲染时仅恢复同一赛事的界面状态，管理动作和预览必须基于新快照。
export function restoreConsole(previous,root) {
  if(!previous) return;
  const box=root.querySelector(".match-console");
  if(!box || previous.dataset.key!==box.dataset.key) return;
  if(previous.dataset.stageNo===box.dataset.stageNo) {
    restoreTables(previous,box);
    box.consoleDraft=consoleDraft(previous);
  }
  box.open=true;
}

export function syncEventConsole(box,detail,board) {
  const m=consoleModel(detail,board);
  const live=box.querySelector("[data-ops-live]");
  const same=box.dataset.stageNo===String(m.stage);
  const focused=live.contains(document.activeElement)?document.activeElement:null;
  const oldId=focused?.closest(".ops-table")?.dataset.opsId;
  const template=document.createElement("template");
  template.innerHTML=overview(m);
  if(same) restoreTables(live,template.content);
  if(live.innerHTML!==template.innerHTML) {
    live.replaceChildren(template.content);
    if(focused) {
      const selector=oldId?`[data-ops-id="${oldId}"] ${focused.matches("summary")?"summary":"button"}`:
        focused.hasAttribute("data-ops-refresh")?"[data-ops-refresh]":focused.hasAttribute("data-ops-copy")?"[data-ops-copy]":"[data-ops-filter]";
      live.querySelector(selector)?.focus({preventScroll:true});
    }
  }
  const heading=box.querySelector("summary");
  if(heading.innerHTML!==summary(m)) heading.innerHTML=summary(m);
  box.dataset.stageNo=String(m.stage);
  if(!same) {
    delete box.consoleDraft;
    delete box.dataset.draw;
    box.querySelector("[data-body]").replaceChildren();
    box.querySelector("[role=status]").textContent="";
  }
}

export function bindConsole(root,notice,refresh,jump) {
  root.addEventListener("click",async e=>{
    const btn=e.target.closest("button");
    const box=btn?.closest(".match-console");
    if(!box) return;
    if(btn.hasAttribute("data-ops-filter")) filter(box,btn.getAttribute("aria-pressed")!=="true");
    if(btn.hasAttribute("data-ops-refresh")) {
      if(box.dataset.refreshing) return;
      box.dataset.refreshing="true";
      try {await refresh(box);} catch(err) { notice(err.message||"刷新失败，请重试",true); }
      finally {delete box.dataset.refreshing;}
    }
    if(btn.hasAttribute("data-ops-desk")) jump(box,btn.dataset.opsDesk,btn.closest(".ops-table").dataset.state);
    if(btn.hasAttribute("data-ops-copy")) {
      const lines=Array.from(box.querySelectorAll(".ops-table")).flatMap(card=>{
        const names=Array.from(card.querySelectorAll(".ops-missing li"),item=>item.textContent);
        return names.length?[card.querySelector("strong").textContent+" · "+card.querySelector("p").textContent+"　"+names.join("、")]:[];
      });
      if(!lines.length) return notice("当前没有未报分选手");
      const message=`第 ${box.dataset.stageNo} 轮，请以下选手登记本局名次：\n${lines.join("\n")}`;
      try {await navigator.clipboard.writeText(message); notice("未报分名单已复制");}
      catch {notice("无法复制，请展开各桌未报分名单查看",true);}
    }
  });
}

export function managementTools(d) {
  const s=d.stage;
  if(!s.individual) return "";
  const picks=new Set(d.proposed);
  const line=(left,right,on=false)=>`<div class="row"><span>${safe(left)}</span><strong class="${on?"ops-pass":""}">${safe(right)}</strong></div>`;
  const advance=s.regular?`<section class="ops-group">
    <header><h3>${s.due?"待复核晋级名单":s.review?"手动确认晋级":"自动晋级"}</h3>
      ${s.due?action("publish","确认晋级并分桌","primary"):action(s.review?"automatic":"review",s.review?"切换为自动晋级":"改为手动确认")}</header>
    <details data-ops-part="picks" ${s.due?"open":""}><summary>${s.due?"拟晋级":"暂列晋级区"} ${picks.size} 人 · 已计分 ${d.board.length} 人</summary>
      <div class="ops-list">${d.board.map((r,i)=>line(`${i+1}　${r.snapshot}`,r.points+" 分"+(picks.has(r.registration)?" · 拟晋级":""),picks.has(r.registration))).join("")||"首桌成绩确认后显示"}</div>
    </details></section>`:"";
  const willing=d.reserves.filter(r=>r.decision==="ready").length;
  const reserves=s.number>1?`<section class="ops-group"><header><h3>上一轮递补顺位</h3>
    ${action(s.optIn?"default":"optIn",s.optIn?"恢复默认顺延":"仅递补已同意的选手")}</header>
    <details data-ops-part="reserves"><summary>${s.optIn?"仅已同意":"默认顺延"} · ${willing} 人愿意 / ${d.reserves.length} 人</summary>
      <div class="ops-list">${d.reserves.map((r,i)=>line(`${i+1}　${r.name}`,r.points+" 分 · "+actions[r.decision],r.decision==="ready")).join("")||"暂无递补选手"}</div>
    </details></section>`:"";
  const limits=d.quotaLimits||{min:8,max:Math.min(248,d.previous.length-1)};
  const quota=s.number>1&&!s.reported&&!s.rotating?`<details class="ops-group" data-ops-part="quota"><summary>调整上轮晋级名额</summary>
    ${limits.issue?`<p>${safe(limits.issue)}</p>`:`<p>按上轮全场总积分重新确定名单，保持原有轮数。</p>
    <div class="ops-quota"><label>晋级人数（${limits.min} 至 ${limits.max} 人）<input type="number" min="${limits.min}" max="${limits.max}" name="quota" value="${d.active.length}"></label>
    ${action("diff","预览名单变动")}</div><div data-diff></div>`}</details>`:"";
  return advance||reserves?`<label class="ops-reason">管理操作原因<input name="reason" maxlength="200" placeholder="调整晋级或递补规则前填写，记入操作记录"></label>${advance}${reserves}${quota}`:"";
}

export function quotaPreview(data,q) {
  const rows=data.previous, current=new Set(data.active);
  const {min,max,issue}=data.quotaLimits||{min:8,max:Math.min(248,rows.length-1)};
  if(issue) throw Error(issue);
  if(!Number.isInteger(q)||q<min||q>max) throw Error(`晋级人数须为 ${min} 至 ${max} 的整数`);
  const entered=rows.slice(0,q).filter(r=>!current.has(r.registration));
  const exited=rows.slice(q).filter(r=>current.has(r.registration));
  const retain=q>current.size && !exited.length && Math.ceil(q/8)===data.desks.length;
  const names=(label,list)=>list.length?`<p>${label} ${list.length} 人　${list.map(r=>safe(r.snapshot)).join("、")}</p>`:"";
  return `<div class="ops-change"><strong>${current.size} 人 → ${q} 人 · ${Math.ceil(q/8)} 桌</strong>
    ${names("新增",entered)}${names("退出",exited)}${!entered.length&&!exited.length?"<p>人员不变，重新分桌将打乱座位。</p>":""}
    <div class="actions">${retain?action("retain","保留座位并补齐"):""}${action("quota","按此名单重新随机分桌")}</div>
  </div>`;
}
