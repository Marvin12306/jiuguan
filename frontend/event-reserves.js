import { confirmAction } from "./dialog-ui.js";

export function reservePicker(detail, escape, admin=false) {
  if (!detail.canAddReserve) return "";
  const waiting=detail.registrants.filter(row=>row.status==="waitlisted");
  return `<section class="panel stack reserve-picker" ${admin?"":'data-pane="roster"'}>
    <h2>添加赛事替补</h2>
    <p class="muted">确认后直接加入候补名单，无需选手接受。晋级轮优先按成绩顺延淘汰选手。</p>
    <form class="stack" data-form="event-reserve" data-id="${detail.event.id}">
      <div class="reserve-search">
        <input type="search" name="keyword" aria-label="搜索替补选手" placeholder="昵称或战网 ID" maxlength="100" required autocomplete="off">
        <button type="submit" class="primary" data-busy="搜索中…">搜索</button>
      </div>
      <p class="auth-error" role="alert" hidden></p>
      <div class="stack" data-reserve-results aria-live="polite"></div>
    </form>
    ${admin&&waiting.length ? `<p class="note">候补顺序　${waiting.map(row=>escape(row.displayName)).join("、")}</p>` : ""}
  </section>`;
}

export function bindReserveSearch(root) {
  root.addEventListener("input",event=>{
    if(!event.target.matches('.reserve-search input')) return;
    const form=event.target.form;
    form.querySelector("[data-reserve-results]").replaceChildren();
    form.querySelector("[role=alert]").hidden=true;
  });
}

export async function submitReserve(form,button,api,admin=false) {
  const path=(admin?"/admin":"")+"/events/"+form.dataset.id;
  const results=form.querySelector("[data-reserve-results]");
  const input=form.elements.keyword;
  const query=input.value.trim();
  if(!query) throw new Error("请输入昵称或战网 ID");
  if(button?.dataset.playerId) {
    const {playerId,gameId}=button.dataset;
    if(!await confirmAction(`将 ${gameId} 加入候补名单？无需对方接受，不会改变现有座位。`,
        {title:"确认添加替补",confirmText:"确认添加",desktopOnly:admin})) return;
    if(!button.isConnected) return;
    try {
      await api(path+"/reserves","POST",{playerId,gameId});
      return gameId;
    } catch(error) {
      results.replaceChildren();
      throw error;
    }
  }
  results.replaceChildren();
  const players=await api(path+"/reserve-candidates?q="+encodeURIComponent(query));
  if(!form.isConnected || input.value.trim()!==query) return;
  const hint=document.createElement("small");
  hint.textContent=players.length ? `找到 ${players.length} 位可添加选手${players.length===12?"，可输入完整战网 ID 精确查找":""}`
    : "未找到可添加的选手，请核对战网 ID 或查看现有名单。";
  results.append(hint);
  for(const {playerId,gameId} of players) {
    const row=document.createElement("div");
    row.className="reserve-candidate";
    const name=document.createElement("strong");
    name.textContent=gameId;
    const add=document.createElement("button");
    add.type="submit";
    add.className="quiet";
    add.textContent="加入替补";
    add.setAttribute("aria-label","将 "+gameId+" 加入替补");
    Object.assign(add.dataset,{playerId,gameId,busy:"添加中…"});
    row.append(name,add);
    results.append(row);
  }
}
