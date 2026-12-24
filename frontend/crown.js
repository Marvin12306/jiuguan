import {escape} from "./player-ui.js";

const awards=[
  ["kingSlayer","弑王者","夺走在场王者的王冠","takeovers",[1,5,15]],
  ["throne","不败王座","单次持冠期间最多卫冕","bestDefenses",[1,3,5]],
  ["comeback","绝境翻盘","第八名后下一局夺冠","comebacks",[1,5,10]],
  ["topFour","四强常客","连续进入前四","bestTopFour",[5,10,20]],
  ["runnerUp","万年老二","连续获得第二名","bestSeconds",[2,3,5]],
  ["rollerCoaster","大起大落","第一名后下一局第八","rollerCoaster",[1]],
  ["allRanks","酒馆全家福","集齐八个名次","rankMask",[8]]
];
const kingRule="王冠无主时，首个有效局的第一名登基。王者在桌时，夺得第一名即可加冕或卫冕。";
const unit=key=>["topFour","runnerUp"].includes(key)?"局":"次";
const labels=Object.fromEntries(awards.map(([id,title])=>[id,title]));
const historyLabels={CLAIM:"登基",TRANSFER:"夺冠",DEFEND:"卫冕",EXPIRE:"王冠到期"};
const roman=["","Ⅰ","Ⅱ","Ⅲ"];
function insignia(key,tier=1) {
  return `<img class="order-mark" src="/tavern-order-${key}-${tier||1}.svg" alt="" width="72" height="72">`;
}
// A single panorama is visible on a player row. Hidden identities never get a royal backdrop.
function sceneLevel(key,tier) {
  return ["king","allRanks","rollerCoaster"].includes(key)?3:tier;
}
function enamel(key,tier) {
  return `<span class="order-enamel" style="--outline:url('/tavern-order-${key}-${tier||1}.svg')">${insignia(key,tier)}</span>`;
}
function showcase(key,tier,name) {
  return `<button type="button" class="order-showcase" data-order="${key}" data-tier="${tier}" data-level="${sceneLevel(key,tier)}" aria-haspopup="dialog" aria-label="查看${name}徽章">
    ${enamel(key,tier)}<svg aria-hidden="true" viewBox="0 0 20 20"><circle cx="8" cy="8" r="5.5"/><path d="M12 12l5 5M5 8h6M8 5v6"/></svg></button>`;
}

// Browsing tiers is local to the viewer. It never changes the active or earned tier.
function viewOrder(button) {
  const {order:key,tier:level}=button.dataset;
  const [ ,name,rule, ,goals]=key==="king"?[key,"酒馆之王",kingRule]:awards.find(a=>a[0]===key);
  const earned=Number(level);
  const dialog=document.createElement("dialog");
  dialog.className="order-dialog";
  dialog.dataset.order=key;
  dialog.setAttribute("aria-label",name+"徽章预览");
  dialog.innerHTML=`<form method="dialog"><button aria-label="关闭预览" autofocus>×</button></form>
    <small>王冠殿堂 · 徽章预览</small><h2>${name}</h2>
    <div class="order-portrait"></div><div aria-hidden="true" class="order-landscape"></div><p>${rule}</p><strong aria-live="polite"></strong>
    ${goals?.length===3?`<div class="order-levels">${goals.map((goal,i)=>`<button type="button" aria-label="${roman[i+1]} 阶，${goal} ${unit(key)}" data-preview="${i+1}">${insignia(key,i+1)}${roman[i+1]} 阶</button>`).join("")}</div>`:""}`;
  function show(tier) {
    dialog.dataset.level=sceneLevel(key,tier);
    dialog.querySelector(".order-portrait").innerHTML='<img class="order-gilt" src="/tavern-gilt.svg" alt="">'+enamel(key,tier);
    dialog.querySelector("strong").textContent=!goals?"赛季王冠":(goals.length===3?goals[tier-1]+" "+unit(key)+" · ":"")+(earned>=tier?"已解锁":"未解锁");
    dialog.querySelectorAll("[data-preview]").forEach(btn=>btn.setAttribute("aria-pressed",String(Number(btn.dataset.preview)===tier)));
  }
  dialog.addEventListener("click",e=>{
    const choice=e.target.closest("[data-preview]");
    if(choice) show(Number(choice.dataset.preview));
    if(e.target===dialog) {
      const {left,right,top,bottom}=dialog.getBoundingClientRect();
      if(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom) dialog.close();
    }
  });
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  button.closest(".crown-hall").append(dialog);
  show(earned||1);
  dialog.showModal();
}

export function crownTags(crown,streak=false) {
  if(!crown) return "";
  const entries=Object.entries(crown.medals||{}).filter(([id,tier])=>Object.hasOwn(labels,id)&&[1,2,3].includes(tier));
  const extra=["runnerUp","rollerCoaster","allRanks"].find(id=>crown.medals?.[id]);
  const scene=streak?null:crown.main||(crown.king?"king":extra);
  const medals=entries.map(([id,tier])=>
    `<span class="crown-medal" data-order="${id}" data-level="${sceneLevel(id,tier)}" ${id===scene?"data-realm":""}>${insignia(id,tier)}${labels[id]}${["allRanks","rollerCoaster"].includes(id)?"":" "+roman[tier]}</span>`).join("");
  return (crown.king?`<span class="crown-medal sovereign" data-order="king" data-level="3" ${scene==="king"?"data-realm":""}>${insignia("king")}酒馆之王</span>`:"")+medals;
}
export function crownPanel(data, page=1) {
  if(!data?.enabled) return "";
  const {reign,wear,progress,season,tiers}=data;
  const current=data.seasons.find(s=>s.id===season)?.active;
  const cards=awards.map(([key,name,rule,field,goals],i)=>{
    const tier=tiers[key],hidden=key==="rollerCoaster"&&!tier;
    const selected=current&&(wear.main===key||wear.extras.includes(key));
    const value=key==="allRanks"?progress.rankMask.toString(2).replaceAll("0","").length:Number(progress[field]);
    const unlocked=goals.length===1?"已解锁":roman[tier]+" 阶";
    const caption=tier?unlocked:"未解锁";
    const art=hidden?insignia("secret"):showcase(key,tier,name);
    const track=key==="allRanks"?`<div class="crown-track ranks">${Array.from({length:8},(_,j)=>{
      const on=progress.rankMask&(1<<j);
      return `<span class="${on?"collected":""}" aria-label="第 ${j+1} 名${on?"已收集":"待收集"}">${j+1}</span>`;
    }).join("")}</div><small>已集齐 ${value} / 8</small>`:goals.length===1?"":`
      <div class="crown-track">${goals.map((n,j)=>`<span class="${j<tier?"collected":""}">${insignia(key,j+1)}${n} ${unit(key)}</span>`).join("")}</div>
      <small>${tier===3?"已满阶 · "+value+" "+unit(key):"进度 "+value+" / "+goals[tier]+" "+unit(key)}</small>`;
    return `<article class="crown-entry" data-order="${hidden?"secret":key}" data-level="${tier?sceneLevel(key,tier):0}" data-lit="${!!tier}" data-worn="${selected}">
      ${tier?'<div class="order-landscape" aria-hidden="true"></div>':""}
      <div class="order-heading">${art}<div><strong>${hidden?"隐藏成就":name}</strong><small>${i<4?"主成就":"其他"} · ${caption}</small></div></div>
      <p>${hidden?"线索：从云端到谷底，只隔一局。":rule}</p>
      ${track}
      ${current&&tier?`<button type="button" class="quiet" data-crown="${key}" aria-pressed="${selected}">${selected?"卸下":i<4?"设为主成就":"佩戴"}</button>`:""}
    </article>`;
  });
  return `<section class="panel crown-hall" data-crown-state="${escape(JSON.stringify(wear))}">
    <div class="crown-bar"><h2>王冠殿堂</h2><select aria-label="查看赛季" data-crown-season>${data.seasons.map(s=>`<option value="${s.id}" ${s.id===season?"selected":""}>${escape(s.name)}${s.active?" · 当前":""}</option>`).join("")}</select></div>
    <div class="crown-throne" data-order="king" data-level="3"><div class="order-landscape" aria-hidden="true"></div>${showcase("king",1,"酒馆之王")}<div><small>${current?"现任酒馆之王":"赛季结束时"}</small>
    <h3>${escape(reign.holder||"虚位以待")}</h3>
    <p>${reign.holder?`${reign.since} 登基 · 卫冕 ${reign.defenses} 次${current?" <span style='display:inline-block'>"+reign.expires+" 到期</span>":""}`:"首位在有效对局中夺冠的玩家将获得王冠"}</p></div></div>
    <details><summary>如何争夺王冠？</summary><p>只计启用后已确认的完整八人局。王者在桌时，第一名夺冠或卫冕。其他桌不会易主。连续 168 小时未参与有效局，王冠到期。日常和赛事按确认顺序合并统计，切季重置。</p></details>
    ${current?`<label><input type="checkbox" data-crown-hide ${wear.hideCrown?"checked":""}> 隐藏我的王冠身份及交接记录中的姓名</label>`:""}
    <div class="crown-grid">${cards.slice(0,4).join("")}</div>
    <div class="crown-grid secondary">${cards.slice(4).join("")}</div>
    <details ${page>1?"open":""}><summary>王冠交接记录</summary>
    ${data.changes.map(c=>`<p>${c.stamp} · ${escape(c.name)} · ${historyLabels[c.kind]}${c.kind==="DEFEND"?" "+c.defenses+" 次":""}</p>`).join("")||"<p>暂无交接记录</p>"}
    <div class="actions">${page>1?`<button type="button" data-crown-page="${page-1}">上一页</button>`:""}${data.more?`<button type="button" data-crown-page="${page+1}">下一页</button>`:""}</div></details></section>`;
}

export function bindCrown(root,api,render,notice) {
  async function update(target) {
    const panel=target.closest("[data-crown-state]");
    if(!panel||panel.hasAttribute("aria-busy")) return;
    panel.setAttribute("aria-busy","true");
    const form=JSON.parse(panel.dataset.crownState);
    try {
      if(target.matches("[data-crown-season],[data-crown-page]")) {
        const season=panel.querySelector("select").value,page=Number(target.dataset.crownPage||1);
        const next=await api("/me/crown?season="+encodeURIComponent(season)+"&page="+page);
        panel.outerHTML=crownPanel(next,page);
        return;
      }
      const key=target.dataset.crown;
      if(!key) form.hideCrown=target.checked;
      else if(awards.slice(0,4).some(a=>a[0]===key)) form.main=form.main===key?null:key;
      else form.extras=form.extras.includes(key)?form.extras.filter(k=>k!==key):[...form.extras,key];
      await api("/me/crown/display","PUT",form);
      notice("王冠展示已更新");
      await render();
    } catch(error) {
      if(target.matches("[data-crown-hide]")) target.checked=!target.checked;
      if(target.matches("[data-crown-season]")) target.value=form.season;
      notice(error.message,true);
    } finally {panel.removeAttribute("aria-busy");}
  }
  root.addEventListener("click",e=>{
    const art=e.target.closest(".order-showcase");
    if(art) return viewOrder(art);
    const b=e.target.closest("[data-crown],[data-crown-page]");
    if(b) update(b);
  });
  root.addEventListener("change",e=>{if(e.target.matches("[data-crown-season],[data-crown-hide]")) update(e.target);});
}
