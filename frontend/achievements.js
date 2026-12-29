import {crownPanel,crownTag,crownScene} from "./crown.js";
import { escape } from "./player-ui.js";

const sponsorThemes = {
  1:["烛龙巡夜","dragon","一灯起，长街万盏明。"],
  2:["灵狐邀月","fox","月落檐下，留灯待客。"],
  3:["锦鲤送灯","koi","一尾锦鲤，满河流光。"]
};
const treasure = id => `<span class="tavern-treasure" data-art="${id}" aria-hidden="true"></span>`;
const driverEmblem = treasure("driver");
const sponsorArt = place => treasure(sponsorThemes[place][1]);
function sponsorTiers(place) {
  const ranks=[1,2,3];
  const current=ranks.includes(place)?place:null;
  return `<div class="lantern-gallery">
    <div class="lantern-stage" aria-live="polite">${ranks.map(rank=>{
      const [name,art,verse]=sponsorThemes[rank];
      return `<div class="lantern-panel" data-prize="${art}">
        <span>赞助榜 · 第${["","一","二","三"][rank]}名</span>
        <b>${name}</b><small>${verse}</small>
      </div>`;
    }).join("")}</div>
    <ol class="sponsor-tiers" aria-label="预览赞助商外观">${ranks.map(rank=>
      `<li data-prize="${sponsorThemes[rank][1]}" ${current===rank?'aria-current="true"':""}>
        <label>
          <input type="radio" name="lantern-preview" ${rank===(current||1)?"checked":""}>
          ${sponsorArt(rank)}
          <span class="treasure-place">第 ${rank} 名${current===rank?" · 我":""}</span>
          <strong>${sponsorThemes[rank][0]}</strong>
        </label>
      </li>`
    ).join("")}</ol>
  </div>`;
}
const achievementLevels = [2,3,5];
const primaryAchievements = [
  {key:"wins",name:"连冠",description:"连续第 1 名"},
  {key:"eighths",name:"连八",description:"连续第 8 名"},
];
const displayAchievements = [
  {key:"goldenDriver",name:"黄金车夫",description:"本赛季发车次数最多，并列第一同享。仅日常展示。"},
  {key:"sponsor",name:"赞助商",description:"公共池公开赞助榜前三，守护灵和背景随名次变化。"},
  {key:"belowMao",name:"毛之下",description:"同局排名低于小毛大王"},
];
const belowMaoFeather = achievement => achievement?.belowMao
  ? '<span class="below-mao-feather" role="img" aria-label="毛之下成就" title="毛之下成就"></span>'
  : "";
export function nameOrnaments(badges) {
  if(badges?.presentation?.visible===false) return "";
  const hidden = badges?.hidden || [];
  const feather = hidden.includes("belowMao") ? "" : belowMaoFeather(badges);
  const place = badges?.sponsorPlace;
  if (hidden.includes("sponsor") || !sponsorThemes[place]) return feather;
  const label = "赞助商 · " + sponsorThemes[place][0];
  return feather + `<span class="name-sponsor" role="img" aria-label="${label}" title="${label}">${sponsorArt(place)}</span>`;
}
const solarRays = '<span class="solar-rays"></span><span class="solar-star"></span>';
function achievementEmblem(type) {
  return `<span class="achievement-emblem" aria-hidden="true">${type==="wins"?solarRays:""}</span>`;
}

function primaryAction(prefs) {
  return prefs?.visible===false||prefs?.primaryVisible===false?"选择":"佩戴";
}

function streakCard(item,streak,selected,prefs) {
  const {key,name,description}=item;
  const {unlockedAt,current,best,nextGoal}=streak;
  const action=unlockedAt?primaryAction(prefs):"预选";
  const goal=nextGoal?`距 ${nextGoal} 连还差 ${Math.max(0,nextGoal-current)} 局`:"已满阶";
  const ratio=nextGoal?Math.min(100,100*current/nextGoal):100;
  return `<article class="achievement-tile streak-card ${key}" data-streak="${key}" data-earned-tier="${unlockedAt}">
    <label class="achievement-primary-option achievement-head" data-primary-option="${key}" data-level="${unlockedAt||2}" ${unlockedAt?"data-earned":""}>
      <input type="radio" name="primaryAchievement" aria-label="${action}${name}" value="${key}" data-achievement-primary ${selected?"checked":""}>
      ${achievementEmblem(key)}
      <span class="streak-title"><strong>${name}</strong><small>${description}</small></span>
      <span class="streak-action" aria-hidden="true"><span class="achievement-primary-check"></span><span class="when-picked">已</span><span class="streak-verb">${action}</span></span>
    </label>
    <div class="streak-readout">
      <span>当前 <b>${current}</b> 局</span><span>最佳 <b>${best}</b> 局</span><span class="streak-goal">${goal}</span>
    </div>
    <div class="streak-meter" aria-hidden="true"><span style="width:${ratio}%"></span></div>
    <div class="achievement-track" role="group" aria-label="${name}档位预览">${achievementLevels.map(level=>{
      const earned=level<=unlockedAt;
      const status=earned?"已解锁":level===nextGoal?"下一档":"未解锁";
      return `<button type="button" data-unlocked="${earned}" data-level="${level}" data-streak-view aria-haspopup="dialog" aria-label="预览${level}${name}，${status}">
        ${achievementEmblem(key)}<span><strong>${level} 连</strong><small>${status}</small></span>
      </button>`;
    }).join("")}</div>
  </article>`;
}

// Tier browsing is local. Only the radio in the card's header can change the primary.
export function previewStreak(button) {
  const card=button.closest("[data-streak]");
  const item=primaryAchievements.find(row=>row.key===card?.dataset.streak);
  if(!item) return;
  const {key,name}=item;
  const earned=Number(card.dataset.earnedTier);
  const dialog=document.createElement("dialog");
  dialog.className=`order-dialog streak-dialog ${key}`;
  dialog.setAttribute("aria-label",name+"档位预览");
  dialog.innerHTML=`<form method="dialog"><button aria-label="关闭预览" autofocus>×</button></form>
    <small>徽章与背景预览</small><h2></h2>
    <div class="achievement-tile ${key}"><div class="achievement-head" data-earned>${achievementEmblem(key)}</div></div>
    <p aria-live="polite"></p>
    <div class="order-levels">${achievementLevels.map(level=>`<button type="button" data-level="${level}" aria-pressed="false">${achievementEmblem(key)}${level} 连</button>`).join("")}</div>`;
  function show(level) {
    if(!achievementLevels.includes(level)) return;
    dialog.querySelector("h2").textContent=level+name;
    dialog.querySelector(".achievement-head").dataset.level=level;
    dialog.querySelector("p").textContent=`连续 ${level} 局第 ${key==="wins"?1:8} 名 · ${level<=earned?"已解锁":"未解锁"}`;
    dialog.querySelectorAll(".order-levels button").forEach(b=>b.setAttribute("aria-pressed",String(Number(b.dataset.level)===level)));
  }
  dialog.addEventListener("click",e=>{
    const target=e.target.closest(".order-levels button");
    if(target) show(Number(target.dataset.level));
  });
  show(Number(button.dataset.level));
  openAwardDialog(button,dialog);
}

function openAwardDialog(button,dialog) {
  dialog.addEventListener("click",e=>{
    if(e.target!==dialog) return;
    const rect=dialog.getBoundingClientRect();
    if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom) dialog.close();
  });
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  (button.closest(".player-shell")||document.body).append(dialog);
  dialog.showModal();
}

// Only already public badges participate in the choice. A background never adds a badge.
const backgrounds=["king","runnerUp","rollerCoaster","allRanks","goldenDriver"];
const badgeNames={king:"酒馆之王",kingSlayer:"弑王者",throne:"不败王座",comeback:"绝境翻盘",topFour:"四强常客",
  runnerUp:"万年老二",rollerCoaster:"大起大落",allRanks:"酒馆全家福",goldenDriver:"黄金车夫",sponsor:"赞助商",wins:"连冠",eighths:"连八",none:"无背景"};
function badgeItem(key,level) {
  const streak=key==="wins"||key==="eighths";
  if(!Object.hasOwn(badgeNames,key)||key==="none"||!(streak?[2,3,5]:[1,2,3]).includes(level)) return null;
  const single=["king","goldenDriver","rollerCoaster","allRanks"].includes(key);
  const title=streak?level+badgeNames[key]:badgeNames[key]+(single?"":" "+["","Ⅰ","Ⅱ","Ⅲ"][level]);
  return {key,level,title,streak};
}
function achievementLook(badges,full=false) {
  const {wins,eighths,crown,goldenDriver,background}=badges||{};
  const medals=crown?.medals||{};
  const items=[];
  for(const key of ["kingSlayer","throne","comeback","topFour","wins","eighths",...backgrounds]) {
    const level=key==="king"?Number(crown?.king):key==="goldenDriver"?Number(goldenDriver):
      key==="wins"?wins:key==="eighths"?eighths:medals[key];
    const item=badgeItem(key,level);
    if(item) items.push(item);
  }
  // A name ornament can supply a backdrop without taking a medal slot.
  const place=[1,2,3].includes(badges?.sponsorPlace) && !badges?.hidden?.includes("sponsor") ? badges.sponsorPlace : 0;
  const selected=items.find(i=>i.key===background)||items[0];
  const preferSpirit=place && (background==="sponsor"||!selected);
  const scene=background==="none"?"none":preferSpirit?"sponsor":selected?.key||"none";
  const level=scene==="sponsor"?place:items.find(i=>i.key===scene)?.level||0;
  const shown=full?items:items.slice(0,2);
  return {scene,level,shown,more:items.length-shown.length,items};
}
function backgroundChoices(tiers,preferred) {
  const choices=[{key:"auto",name:"自动 · 主成就优先"}];
  for(const key of [...backgrounds,"sponsor"]) {
    if(key==="rollerCoaster"&&!tiers?.rollerCoaster&&preferred!==key) continue;
    const name=key==="rollerCoaster"&&!tiers?.rollerCoaster?"隐藏成就":badgeNames[key];
    choices.push({key,name:name+"优先"});
  }
  choices.push({key:"none",name:"不显示背景"});
  return choices;
}

function badgeMarkup({key,level,title,streak}) {
  if(streak) return `<span class="achievement-badge worn-badge ${key}" data-level="${level}">${achievementEmblem(key)}<span>${title}</span></span>`;
  if(key==="goldenDriver") return `<span class="achievement-badge worn-badge driver">${driverEmblem}<span>黄金车夫</span></span>`;
  return crownTag(key,level,title);
}

export function achievementTags(badges,full=false) {
  if(!badges) return "";
  const {scene,level,shown,more,items}=achievementLook(badges,full);
  let background="";
  if(scene==="wins"||scene==="eighths"||scene==="goldenDriver") {
    background=`<span hidden class="achievement-scene ${scene==="goldenDriver"?"driver":scene}" data-level="${level}"></span>`;
  } else if(scene!=="none") background=crownScene(scene,level);
  const chips=shown.map(badgeMarkup).join("");
  if(!more) return background+chips;
  const awards=items.map(({key,level})=>[key,level]);
  return background+chips+`<button type="button" class="badge-overflow worn-badge" aria-haspopup="dialog" data-more-awards="${escape(JSON.stringify(awards))}" data-scene="${scene}" aria-label="另有 ${more} 枚徽章，查看全部">+${more}</button>`;
}

export function viewBadges(button) {
  const dialog=document.createElement("dialog");
  dialog.className="badge-list-dialog";
  dialog.setAttribute("aria-label","公开展示的成就");
  const awards=JSON.parse(button.dataset.moreAwards).map(([key,level])=>badgeItem(key,level)).filter(Boolean);
  dialog.innerHTML=`<header><h2>公开展示的成就 <small>${awards.length} 枚</small></h2><form method="dialog"><button autofocus aria-label="关闭">×</button></form></header>
    <ul>${awards.map(item=>`<li>${badgeMarkup(item)}${item.key===button.dataset.scene?"<small>当前背景</small>":""}</li>`).join("")}</ul>`;
  openAwardDialog(button,dialog);
}

function visibleBadges(data,primary,hidden,competition=false) {
  const prefs=data.presentation;
  if(prefs?.visible===false) return {};
  const visible={...data,hidden,background:prefs?.background};
  const showStreak=prefs?.primaryVisible!==false && !data.crown?.main;
  visible.wins=showStreak && primary==="wins" ? data.wins : 0;
  visible.eighths=showStreak && primary==="eighths" ? data.eighths : 0;
  if(prefs?.primaryVisible===false && data.crown?.main) {
    const medals={...data.crown.medals};
    delete medals[data.crown.main];
    visible.crown={...data.crown,medals,main:null};
  }
  if(hidden.includes("sponsor")) visible.sponsorPlace=null;
  visible.goldenDriver=!competition && data.goldenDriver && !hidden.includes("goldenDriver");
  return visible;
}

function primaryCaption(preview,primary) {
  if(preview.presentation?.visible===false) return "全部已隐藏";
  const key=preview.crown?.main||primary;
  const name=badgeNames[key];
  if(preview.presentation?.primaryVisible===false) return name+"已隐藏";
  return (preview.crown?.main||preview[primary]?"已佩戴 ":"已预选 ")+name;
}

function sceneCaption(preview,primary,hidden) {
  if(preview.presentation?.visible===false) return "对外仅显示名字，王冠记录匿名";
  const daily=achievementLook(visibleBadges(preview,primary,hidden)).scene;
  const event=achievementLook(visibleBadges(preview,primary,hidden,true)).scene;
  if(daily===event) return daily==="none"?"无成就背景":"当前背景 · "+badgeNames[daily];
  return `<span>日常 · ${badgeNames[daily]}</span> <span>赛事 · ${badgeNames[event]}</span>`;
}

function renderWearRow(center,preview,primary,hidden,competition) {
  const daily=visibleBadges(preview,primary,hidden);
  const modes=center.querySelector(".wear-modes");
  const eventMode=Boolean(competition && daily.goldenDriver);
  if(modes) {
    modes.hidden=!daily.goldenDriver;
    modes.querySelectorAll("button").forEach(button=>{
      button.setAttribute("aria-pressed",String((button.dataset.wearMode==="event")===eventMode));
    });
  }
  const visible=eventMode?visibleBadges(preview,primary,hidden,true):daily;
  center.querySelector("[data-wear-ornaments]").innerHTML=nameOrnaments(visible);
  center.querySelector("[data-wear]").innerHTML=achievementTags(visible,true);
}

export function switchWearMode(center,mode) {
  const preview=JSON.parse(center.querySelector("[data-wear]").dataset.wear);
  renderWearRow(center,preview,center.dataset.primary,preview.hidden,mode==="event");
}

export function updatePreview(center,preview,primary,hidden) {
  center.querySelector("[data-wear]").dataset.wear=JSON.stringify({...preview,hidden});
  renderWearRow(center,preview,primary,hidden,center.querySelector('[data-wear-mode="event"][aria-pressed="true"]'));
  center.querySelector("[data-achievement-state]").textContent=primaryCaption(preview,primary);
  center.querySelector("[data-scene-caption]").innerHTML=sceneCaption(preview,primary,hidden);
  center.dataset.visible=String(preview.presentation?.visible!==false);
  center.dataset.showMain=String(preview.presentation?.primaryVisible!==false);
  const action=primaryAction(preview.presentation);
  center.querySelectorAll(".achievement-primary-option[data-earned]").forEach(option=>{
    option.querySelector(".streak-verb").textContent=action;
    option.querySelector("input").setAttribute("aria-label",action+badgeNames[option.dataset.primaryOption]);
  });
}

function displayOptions(prefs,hall,caption,open,canCompare) {
  const scene=`<span class="scene-caption" data-scene-caption aria-live="polite">${caption}</span>`;
  if(!prefs) return scene;
  const control=(field,label)=>`<label class="appearance-toggle"><span>${label}</span>
    <input type="checkbox" role="switch" data-pref="${field}" ${prefs[field]?"checked":""}></label>`;
  return `<details class="appearance-options" ${open?"open":""}>
    <summary>${scene}<span class="appearance-action">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 6h8m5 0h3M2 14h3m5 0h8"/><circle cx="12.5" cy="6" r="2.5"/><circle cx="7.5" cy="14" r="2.5"/></svg>
      展示设置</span></summary>
    <div class="appearance-fields">
      <div class="wear-modes" ${canCompare?"":"hidden"}>
        <div>预览场景<small>黄金车夫仅在日常展示</small></div>
        <div role="group" aria-label="切换佩戴预览">
          <button type="button" data-wear-mode="daily" aria-pressed="true">日常</button>
          <button type="button" data-wear-mode="event" aria-pressed="false">赛事</button>
        </div>
      </div>
      ${control("visible","公开展示成就")}
      ${control("primaryVisible","展示主成就")}
      <label class="background-setting">背景偏好
        <select data-pref="background">${backgroundChoices(hall?.tiers,prefs.background).map(({key,name})=>
          `<option value="${key}" ${prefs.background===key?"selected":""}>${name}</option>`).join("")}</select>
      </label>
      <details><summary>展示顺序和隐私</summary>
        <p>自动顺序为主成就、酒馆之王、附加成就、黄金车夫。优先项未佩戴、已隐藏或不可用时，自动使用下一项。</p>
        <p>每行显示前两枚徽章，点「+数字」可查看全部。毛之下和赞助商跟随名字，不占徽章位。黄金车夫仅在日常展示。</p>
        <p>关闭公开展示后，王冠归属和交接记录也会匿名。已选徽章和背景偏好会保留。</p>
      </details>
      <small class="visibility-hint">公开展示已关闭，佩戴和背景偏好仍会保留。</small>
    </div>
  </details>`;
}

export function achievementCenter(achievements, playerName, hall, group, settingsOpen=false) {
  const tabs=[["streaks","连冠与连八"],["extras","其他成就"]];
  if(hall?.enabled) tabs.unshift(["crown","王冠殿堂"]);
  const active=tabs.some(([id])=>id===group)?group:tabs[0][0];
  const panel=id=>`class="achievement-page" data-ach-panel="${id}" ${active===id?"":"hidden"}`;
  const override=hall?.badge?.main;
  const hidden = new Set(achievements.hidden || []);
  const primary = primaryAchievements.some(item => item.key === achievements.primary) ? achievements.primary : "wins";
  const unlocked = key => ({
    goldenDriver: Boolean(achievements.goldenDriver),
    sponsor: Boolean(sponsorThemes[achievements.sponsorPlace]),
    belowMao: Boolean(achievements.belowMao),
  })[key];
  const preview={hidden:[...hidden],presentation:achievements.presentation,crown:hall?.badge,wins:achievements.streaks.wins.unlockedAt,eighths:achievements.streaks.eighths.unlockedAt,
    sponsorPlace:achievements.sponsorPlace,goldenDriver:achievements.goldenDriver,belowMao:achievements.belowMao};
  const worn=visibleBadges(preview,primary,[...hidden]);
  const earnedCount = displayAchievements.filter(item=>unlocked(item.key)).length;
  const sponsorPlace = unlocked("sponsor") ? achievements.sponsorPlace : null;
  const artwork = {
    goldenDriver:driverEmblem,
    sponsor:sponsorArt(sponsorPlace || 1),
    belowMao:belowMaoFeather({belowMao:true})
  };
  const displaySwitch = ({key,name}) => `<label class="achievement-switch">
      <input type="checkbox" role="switch" data-achievement-display="${key}" aria-label="${unlocked(key)?"展示":"解锁后展示"}${name}" ${hidden.has(key)?"":"checked"}>
      <span class="achievement-switch-track" aria-hidden="true"><span></span></span>
      <span class="achievement-switch-state" aria-hidden="true"><span><span class="when-public">${unlocked(key)?"已开启":"解锁后展示"}</span><span class="when-private">已保留</span></span><span>${unlocked(key)?"已隐藏":"解锁后隐藏"}</span></span>
    </label>`;
  return `<div class="achievement-center" data-visible="${preview.presentation?.visible!==false}" data-show-main="${preview.presentation?.primaryVisible!==false}" data-primary="${primary}" data-active-crown="${hall?.goals?escape(hall.season):""}">
    <section class="panel achievement-center-header" aria-labelledby="achievement-title">
      <div class="wear-heading">
        <a class="achievement-back" href="#me" aria-label="返回我的资料" title="返回我的资料"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></a>
        <h1 id="achievement-title">成就中心</h1><span class="wear-season">${escape(achievements.activeSeason || "赛季前累计")}</span>
      </div>
      <div class="wear-preview" role="group" aria-label="佩戴预览">
        <div class="wear-identity"><strong>${escape(playerName)}</strong><span data-wear-ornaments>${nameOrnaments(worn)}</span></div>
        <span data-achievement-state>${primaryCaption(preview,primary)}</span>
        <span data-wear="${escape(JSON.stringify(preview))}">${achievementTags(worn,true)}</span>
      </div>
      ${displayOptions(preview.presentation,hall,sceneCaption(preview,primary,[...hidden]),settingsOpen,worn.goldenDriver)}
    </section>
    <div class="achievement-nav" role="group" aria-label="成就分类">
      ${tabs.map(([key,title])=>`<button type="button" data-ach-tab="${key}" aria-pressed="${active===key}">${title}</button>`).join("")}
    </div>
    ${hall?.enabled?`<div ${panel("crown")}>${crownPanel(hall,1,primary)}</div>`:""}
    <div ${panel("streaks")}>
    <section class="panel achievement-mode-panel achievement-modes achievement-combined" aria-labelledby="streak-title">
      <div class="achievement-section-head">
        <h2 id="streak-title">主成就</h2>
        <details class="streak-guide"><summary>解锁规则</summary>
          <p>日常和赛事按成绩确认时间合并统计。连续获得第 1 名或第 8 名达到 2、3、5 局，即可解锁对应档位。中断后保留本赛季已解锁的最高档，切季后可在历史赛季查看。</p>
        </details>
      </div>
      <p class="streak-help">${override?`选中后替换「${badgeNames[override]}」。`:"未解锁可预选。"}点档位看特效。</p>
      <div class="achievement-primary-picker" role="group" aria-label="主成就单选与档位预览">
        ${primaryAchievements.map(item=>streakCard(item,achievements.streaks[item.key],!override && primary===item.key,preview.presentation)).join("")}
      </div>
    </section>
    <section class="panel achievement-records"><h2>历史赛季 · 连冠与连八</h2>
      ${achievements.history?.length ? `<ul class="achievement-archive">${achievements.history.map(season=>`<li><strong>${escape(season.name)}</strong>${nameOrnaments(season)}${achievementTags(season)}</li>`).join("")}</ul>` : "<p>暂无已解锁成就的历史赛季。</p>"}
    </section>
    </div>
    <div ${panel("extras")}>
    <section class="panel achievement-display-panel" aria-labelledby="other-awards">
      <div class="award-heading"><h2 id="other-awards">其他成就</h2><span>已解锁 <b>${earnedCount}</b> / ${displayAchievements.length}</span></div>
      <p class="extras-privacy" aria-live="polite"><span>每项可独立开关，隐藏后仅自己可见。</span><span>公开展示已关闭，以下偏好仍保留。</span></p>
      <div class="achievement-display-list">
        ${displayAchievements.map(item=>`<div data-award="${item.key}" class="achievement-display-item ${unlocked(item.key)?"is-unlocked":""}">
          <div class="achievement-display-art" aria-hidden="true">${artwork[item.key]}</div>
          <div class="achievement-display-copy">
            <div class="award-name"><strong>${item.name}</strong>
              <span class="achievement-display-status">${item.key==="sponsor" && sponsorPlace?`第 ${sponsorPlace} 名 · ${sponsorThemes[sponsorPlace][0]}`:unlocked(item.key)?"已解锁":"未解锁"}</span>
            </div>
            <small>${item.description}</small>
          </div>
          ${displaySwitch(item)}
        </div>`).join("")}
      </div>
      <details class="sponsor-guide" open>
        <summary>酒馆灯会 · 赞助商外观预览</summary>
        <p>仅统计已确认到账的公开赞助。离开前三后，挂饰和背景自动收起。可在展示设置中选择「赞助商优先」。</p>
        ${sponsorTiers(sponsorPlace)}
      </details>
    </section>
    </div>
  </div>`;
}
