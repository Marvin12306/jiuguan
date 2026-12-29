import {escape} from "./player-ui.js";

const awards=[
  ["kingSlayer","弑王者","夺走在场王者的王冠","takeovers",[1,5,15]],
  ["throne","不败王座","同一次持冠内连续卫冕，夺冠当局不计","bestDefenses",[1,5,10]],
  ["comeback","绝境翻盘","第八名后下一局夺冠","comebacks",[1,5,10]],
  ["topFour","四强常客","连续进入前四","bestTopFour",[5,10,20]],
  ["runnerUp","万年老二","连续获得第二名","bestSeconds",[2,3,5]],
  ["rollerCoaster","大起大落","第一名后下一局第八","rollerCoaster",[1]],
  ["allRanks","酒馆全家福","集齐八个名次","rankMask",[8]]
];
const realmNames={
  king:["加冕之光"],
  kingSlayer:["寒锋出鞘","一剑碎冕","日蚀加冕"],
  throne:["月下孤城","紫晶壁垒","永恒王座"],
  comeback:["烬中火羽","赤凤掠水","浴火重生"],
  topFour:["萤光初绽","碧潭灵鹿","万木鹿冠"],
  runnerUp:["月下启航","双帆竞渡","星鲸逐光"],
  rollerCoaster:["双鲤回旋"],
  allRanks:["满堂金辉"]
};
const kingRule="王冠无主时，首个有效局的第一名登基。王者在桌时，夺得第一名即可加冕或卫冕。";
const unit=key=>["topFour","runnerUp"].includes(key)?"局":"次";
const crownLabels=Object.fromEntries(awards.map(([id,title])=>[id,title]));
const historyLabels={CLAIM:"登基",TRANSFER:"夺冠",DEFEND:"卫冕",EXPIRE:"王冠到期"};
const roman=["","Ⅰ","Ⅱ","Ⅲ"];
const paintedInsignia=new Set(["comeback","throne","kingSlayer","runnerUp","topFour"]);
function insigniaSource(key,tier) {
  return paintedInsignia.has(key)?`/crown-${key}-${tier||1}.png`:`/tavern-order-${key}-${tier||1}.svg`;
}
function insignia(key,tier=1) {
  return `<img class="order-mark" src="${insigniaSource(key,tier)}" alt="" width="72" height="72">`;
}
// A single panorama is visible on a player row. Hidden identities never get a royal backdrop.
function sceneLevel(key,tier) {
  if(!tier) return 0;
  return ["king","allRanks","rollerCoaster"].includes(key)?3:tier;
}
function enamel(key,tier) {
  return `<span class="order-enamel" style="--outline:url('${insigniaSource(key,tier)}')">${insignia(key,tier)}</span>`;
}
function showcase(key,tier,name,goals=[]) {
  return `<button type="button" class="order-showcase" data-goals="${goals.join(",")}" data-order="${key}" data-tier="${tier}" data-level="${sceneLevel(key,tier)}" aria-haspopup="dialog" aria-label="查看${name}徽章">
    ${enamel(key,tier)}<svg aria-hidden="true" viewBox="0 0 20 20"><circle cx="8" cy="8" r="5.5"/><path d="M12 12l5 5M5 8h6M8 5v6"/></svg></button>`;
}

// Browsing tiers is local to the viewer. It never changes the active or earned tier.
function viewOrder(button) {
  const {order:key,tier:level}=button.dataset;
  const goals=button.dataset.goals?button.dataset.goals.split(",").map(Number):[];
  const [ ,name,rule]=key==="king"?[key,"酒馆之王",kingRule]:awards.find(a=>a[0]===key);
  const earned=Number(level);
  const dialog=document.createElement("dialog");
  dialog.className="order-dialog";
  dialog.dataset.order=key;
  dialog.setAttribute("aria-label",name+"徽章预览");
  dialog.innerHTML=`<form method="dialog"><button aria-label="关闭预览" autofocus>×</button></form>
    <small>王冠殿堂 · 徽章预览</small><h2>${name}</h2>
    <div class="order-stage">
      <div aria-hidden="true" class="order-landscape"></div>
      <div class="order-portrait"></div>
    </div>
    <div class="realm-caption" aria-live="polite"></div>
    <p>${rule}</p><strong aria-live="polite"></strong>
    ${goals?.length===3?`<div class="order-levels">${goals.map((goal,i)=>`<button type="button" aria-label="${roman[i+1]} 阶，${goal} ${unit(key)}" data-preview="${i+1}">${insignia(key,i+1)}${roman[i+1]} 阶</button>`).join("")}</div>`:""}`;
  function show(tier) {
    dialog.dataset.level=sceneLevel(key,tier);
    dialog.querySelector(".realm-caption").textContent=realmNames[key][tier-1];
    dialog.querySelector(".order-portrait").innerHTML='<img class="order-gilt" src="/tavern-gilt.svg" alt="">'+enamel(key,tier);
    dialog.querySelector("strong").textContent=key==="king"?"赛季王冠":(goals.length===3?goals[tier-1]+" "+unit(key)+" · ":"")+(earned>=tier?"已解锁":"未解锁");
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

export function crownTag(key,level,title) {
  return `<span class="crown-medal worn-badge ${key==="king"?"sovereign":""}" data-order="${key}" data-level="${sceneLevel(key,level)}">${insignia(key,level)}<span>${title}</span></span>`;
}
export function crownScene(key,level) {
  return `<span hidden class="achievement-scene" data-realm data-order="${key}" data-level="${sceneLevel(key,level)}"></span>`;
}
// 连续成就按本次进度计算差距，赛季最佳只用于判定已解锁的档位。
function crownProgress(data,key,best,goals,tier,active) {
  const {progress:p,reign,mine}=data;
  const unit=key==="topFour"||key==="runnerUp"?"局":"次";
  const now=key==="throne"?(mine?reign.defenses:0):key==="topFour"?p.topFour:key==="runnerUp"?p.seconds:best;
  const continuous=["throne","topFour","runnerUp"].includes(key);
  const record=(continuous?"最佳 ":"累计 ")+best+" "+unit;
  const target=goals[tier];
  const current=Number(now)||0;
  const remaining=Math.max(0,target-current);
  const next=!active?"":!target?"已满阶":key==="throne"&&!mine?"夺冠后卫冕 "+target+" 次":
    continuous?"本次 "+current+"/"+target+"，差 "+remaining+" "+unit:"还差 "+remaining+" 次";
  return {record,next,percent:Math.round(100*Math.min(1,target?(active?current:best)/target:1))};
}
export function crownPanel(data, page=1, primary="wins") {
  if(!data?.enabled) return "";
  const {reign,wear,progress,season,tiers}=data;
  const current=data.seasons.find(s=>s.id===season)?.active;
  const hours=data.inactivityHours??24;
  const earned=awards.filter(([key])=>tiers[key]>0).length;
  const fallback=primary==="eighths"?"连八":"连冠";
  const cards=awards.map(([key,name,rule,field,defaults],i)=>{
    const goals=data.goals?.[key]??defaults;
    const tier=tiers[key]||0,hidden=key==="rollerCoaster"&&!tier;
    const selected=current&&(wear.main===key||wear.extras.includes(key));
    const value=key==="allRanks"?progress.rankMask.toString(2).replaceAll("0","").length:Number(progress[field]);
    const unlocked=goals.length===1?"已解锁":roman[tier]+" 阶";
    const caption=tier?unlocked:"未解锁";
    const art=hidden?insignia("secret"):showcase(key,tier,name,goals);
    const meter=crownProgress(data,key,value,goals,tier,current);
    const track=key==="allRanks"?`<div class="crown-track ranks">${Array.from({length:8},(_,j)=>{
      const on=progress.rankMask&(1<<j);
      return `<span class="${on?"collected":""}" aria-label="第 ${j+1} 名${on?"已收集":"待收集"}">${j+1}</span>`;
    }).join("")}</div><small>已集齐 ${value} / 8 个名次</small>`:goals.length===1?"":`
      <div class="crown-track">${goals.map((n,j)=>`<span class="${j<tier?"collected":""}" aria-label="${n} ${unit(key)}，${j<tier?"已解锁":"未解锁"}">${insignia(key,j+1)}${n} ${unit(key)}</span>`).join("")}</div>
      <div class="order-meter" aria-hidden="true"><span style="width:${meter.percent}%"></span></div>
      <div class="order-progress"><small>${meter.record}</small><small>${meter.next}</small></div>`;
    return `<article class="crown-entry" data-order="${hidden?"secret":key}" data-level="${tier?sceneLevel(key,tier):0}" data-lit="${!!tier}" data-worn="${selected}">
      ${tier?'<div class="order-landscape" aria-hidden="true"></div>':""}
      <div class="order-heading">
        ${art}
        <div><strong>${hidden?"隐藏成就":name}</strong><small>${caption}${selected?'<span class="order-selected">已选择</span>':""}</small></div>
        <p>${hidden?"线索：从云端到谷底，只隔一局。":rule}</p>
      </div>
      ${track}
      ${current&&tier?`<button type="button" class="quiet" data-crown="${key}" aria-pressed="${selected}">${selected?(i<4?"切回"+fallback:"隐藏"):i<4?"设为主成就":"展示"}</button>`:""}
    </article>`;
  });
  return `<section class="panel crown-hall" data-crown-state="${escape(JSON.stringify(wear))}">
    <div class="crown-bar">
      <div class="crown-unlocks"><h2>已解锁 <span>${earned} / ${cards.length}</span></h2>
        <div aria-hidden="true">${cards.map((_,index)=>`<i class="${index<earned?"lit":""}"></i>`).join("")}</div>
      </div>
      <select aria-label="查看赛季" data-crown-season>${data.seasons.map(s=>`<option value="${s.id}" ${s.id===season?"selected":""}>${escape(s.name)}${s.active?" · 当前":""}</option>`).join("")}</select></div>
    <div class="crown-throne" data-order="king" data-level="3"><div class="order-landscape" aria-hidden="true"></div>${showcase("king",1,"酒馆之王")}<div><small>${current?"现任酒馆之王":"赛季结束时"}</small>
    <h3>${escape(reign.holder||"虚位以待")}</h3>
    <p class="reign-time">${reign.holder?`<span>${reign.since} 登基</span><span>卫冕 ${reign.defenses} 次</span>${current?`<span>${reign.expires} 到期</span>`:""}`:(current?"下一场有效对局的第一名将获得王冠":"赛季结束时王冠无主")}</p></div></div>
    <div class="crown-tools">
    <details><summary>王冠规则</summary><p>只计启用后已确认的完整八人局。王者在桌时，第一名夺冠或卫冕。其他桌不续期。自王者上次有效对局确认起，连续 ${hours} 小时未参加有效对局，王冠到期。下一场有效对局的第一名重新登基。日常与赛事合并统计，切季重置。关闭王冠身份后，现任王者和交接记录中的姓名会匿名显示。</p></details>
    ${current?`<label>公开王冠身份<input type="checkbox" role="switch" aria-label="展示王冠身份和交接记录中的姓名" data-crown-visible ${wear.hideCrown?"":"checked"}></label>`:""}
    </div>
    <div class="crown-group"><h3>主成就</h3><small>${current?"与连冠、连八共选一项":"历史赛季 · 仅供回顾"}</small></div>
    <div class="crown-grid">${cards.slice(0,4).join("")}</div>
    <div class="crown-group"><h3>附加成就</h3><small>${current?"可同时佩戴":"仅供回顾"}</small></div>
    <div class="crown-grid secondary">${cards.slice(4).join("")}</div>
    <details data-crown-history ${page>1?"open":""}><summary>王冠交接记录</summary>
    ${data.changes.map(c=>`<p>${c.stamp} · ${escape(c.name)} · ${historyLabels[c.kind]}${c.kind==="DEFEND"?" "+c.defenses+" 次":""}</p>`).join("")||"<p>暂无交接记录</p>"}
    <div class="actions">${page>1?`<button type="button" data-crown-page="${page-1}">上一页</button>`:""}${data.more?`<button type="button" data-crown-page="${page+1}">下一页</button>`:""}</div></details></section>`;
}

export function bindCrown(root,api,render,notice) {
  async function update(target) {
    const panel=target.closest("[data-crown-state]");
    const center=target.closest(".achievement-center");
    if(!panel||!center||center.hasAttribute("aria-busy")) return;
    center.setAttribute("aria-busy","true");
    const controls=[...center.querySelectorAll("input:not(:disabled),select:not(:disabled),button:not(:disabled)")];
    controls.forEach(control=>{control.disabled=true;});
    const form=JSON.parse(panel.dataset.crownState);
    try {
      if(target.matches("[data-crown-season],[data-crown-page]")) {
        const season=panel.querySelector("select").value,page=Number(target.dataset.crownPage||1);
        const next=await api("/me/crown?season="+encodeURIComponent(season)+"&page="+page);
        if(!panel.isConnected) return;
        const browsing=target.hasAttribute("data-crown-page");
        const restore=panel.querySelector("[data-crown-history]")?.getBoundingClientRect().top;
        panel.outerHTML=crownPanel(next,page,center.dataset.primary);
        const history=center.querySelector("[data-crown-history]");
        if(browsing && history) {
          history.open=true;
          history.querySelector("summary").focus({preventScroll:true});
          window.scrollBy(0,history.getBoundingClientRect().top-restore);
        } else center.querySelector("[data-crown-season]")?.focus({preventScroll:true});
        return;
      }
      const key=target.dataset.crown;
      if(!key) form.hideCrown=!target.checked;
      else if(awards.slice(0,4).some(a=>a[0]===key)) form.main=form.main===key?null:key;
      else form.extras=form.extras.includes(key)?form.extras.filter(k=>k!==key):[...form.extras,key];
      await api("/me/crown/display","PUT",form);
      if(!panel.isConnected) return;
      notice(key?(form.main===key||form.extras.includes(key)?"已佩戴"+crownLabels[key]:"已卸下"+crownLabels[key]):"王冠隐私已更新");
      await render();
      const selector=key?`[data-crown="${key}"]`:"[data-crown-visible]";
      root.querySelector(selector)?.focus({preventScroll:true});
    } catch(error) {
      if(target.matches("[data-crown-visible]")) target.checked=!target.checked;
      if(target.matches("[data-crown-season]")) target.value=form.season;
      notice(error.message,true);
    } finally {
      controls.forEach(control=>{control.disabled=false;});
      center.removeAttribute("aria-busy");
    }
  }
  root.addEventListener("click",e=>{
    const tab=e.target.closest("[data-ach-tab]");
    if(tab) {
      const center=tab.closest(".achievement-center");
      center.querySelectorAll("[data-ach-tab]").forEach(btn=>btn.setAttribute("aria-pressed",String(btn===tab)));
      center.querySelectorAll("[data-ach-panel]").forEach(el=>{el.hidden=el.dataset.achPanel!==tab.dataset.achTab;});
      return;
    }
    const art=e.target.closest(".order-showcase");
    if(art) return viewOrder(art);
    const b=e.target.closest("[data-crown],[data-crown-page]");
    if(b) update(b);
  });
  root.addEventListener("change",e=>{if(e.target.matches("[data-crown-season],[data-crown-visible]")) update(e.target);});
}
