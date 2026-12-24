import {crownPanel,crownTags} from "./crown.js";
import { escape } from "./player-ui.js";

const sponsorThemes = {1:["金元宝","sycee"],2:["银锭","silver"],3:["铜板","copper"]};
const treasure = id => `<span class="tavern-treasure" data-art="${id}" aria-hidden="true"></span>`;
const driverEmblem = treasure("driver");
const sponsorArt = place => treasure(sponsorThemes[place][1]);
const sponsorTiers = place => `<ol class="sponsor-tiers" aria-label="赞助商名次对应外观">${[1,2,3].map(rank=>
  `<li ${Number(place)===rank?'aria-current="true"':""}>${sponsorArt(rank)}<span>第 ${rank} 名</span><strong>${sponsorThemes[rank][0]}</strong></li>`
).join("")}</ol>`;
const achievementLevels = [2,3,5];
const primaryAchievements = [
  {key:"wins",name:"连冠",description:"连续第 1 名",streak:"wins",type:"wins"},
  {key:"eighths",name:"连八",description:"连续第 8 名",streak:"eighths",type:"eighths"},
];
const displayAchievements = [
  {key:"goldenDriver",name:"黄金车夫",description:"累计有效发车 10 次"},
  {key:"sponsor",name:"赞助商",description:"公共池公开赞助总额前三"},
  {key:"belowMao",name:"毛之下",description:"同局排名低于小毛大王"},
];
const belowMaoFeather = achievement => achievement?.belowMao
  ? '<span class="below-mao-feather" role="img" aria-label="毛之下成就" title="毛之下成就"></span>'
  : "";
export function nameOrnaments(badges) {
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

export function achievementTags(badges) {
  return crownTags(badges?.crown,!!(badges?.wins||badges?.eighths))+[[badges?.wins,"连冠","wins"],[badges?.eighths,"连八","eighths"]]
    .filter(([level])=>achievementLevels.includes(level))
    .map(([level,label,type])=>`<span class="achievement-badge ${type}" data-level="${level}">${achievementEmblem(type)}${level}${label}</span>`).join("")
    +(badges?.goldenDriver?`<span class="achievement-badge driver">${driverEmblem}黄金车夫</span>`:"");
}

export function previewBadges(data,primary,hidden) {
  const visible = {...data, hidden};
  visible.wins = !data.crown?.main && primary==="wins" ? data.wins : 0;
  visible.eighths = !data.crown?.main && primary==="eighths" ? data.eighths : 0;
  visible.goldenDriver = data.goldenDriver && !hidden.includes("goldenDriver");
  return nameOrnaments(visible)+achievementTags(visible);
}

export function achievementCenter(achievements, playerName, hall) {
  const override=hall?.badge?.main;
  const hidden = new Set(achievements.hidden || []);
  const primary = primaryAchievements.some(item => item.key === achievements.primary) ? achievements.primary : "wins";
  const unlocked = key => ({
    goldenDriver: Boolean(achievements.goldenDriver),
    sponsor: Boolean(sponsorThemes[achievements.sponsorPlace]),
    belowMao: Boolean(achievements.belowMao),
  })[key];
  const preview={crown:hall?.badge,wins:achievements.streaks.wins.unlockedAt,eighths:achievements.streaks.eighths.unlockedAt,
    sponsorPlace:achievements.sponsorPlace,goldenDriver:achievements.goldenDriver,belowMao:achievements.belowMao};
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
      <span class="achievement-switch-state" aria-hidden="true"><span>${unlocked(key)?"已展示":"解锁后展示"}</span><span>${unlocked(key)?"已隐藏":"解锁后隐藏"}</span></span>
    </label>`;
  return `<div class="achievement-center">
    <section class="panel achievement-center-header" aria-labelledby="achievement-title">
      <a class="achievement-back" href="#me"><span aria-hidden="true">‹</span> 返回我的资料</a>
      <h1 id="achievement-title">成就中心</h1>
      <p>${escape(achievements.activeSeason || "赛季前累计")} · 佩戴预览</p>
      <div class="wear-preview"><strong>${escape(playerName)}</strong><span data-wear="${escape(JSON.stringify(preview))}">${previewBadges(preview,primary,[...hidden])}</span></div>
    </section>
    ${crownPanel(hall)}
    <details class="achievement-guide"><summary>如何解锁连冠和连八？</summary><p class="achievement-center-rule">日常与赛事对局按成绩确认时间合并统计。连续第 1 名或第 8 名达到 2、3、5 局可解锁对应档位，连续纪录中断时，已解锁的档位继续保留。</p></details>
    <section class="panel achievement-mode-panel achievement-modes achievement-combined">
      <div class="achievement-section-head"><div><h2>主成就</h2><p>任选一个展示在名字后，切换后立即生效。</p></div><span class="achievement-choice-state" data-achievement-state>${override?"卸下王冠主成就后展示":"已展示"} ${primaryAchievements.find(item=>item.key===primary).name}</span></div>
      <div class="achievement-primary-picker" role="radiogroup" aria-label="选择公开展示的主成就">
        ${primaryAchievements.map(item=>{
          const streak = achievements.streaks[item.streak];
          const checked = item.key === primary;
          return `<label class="achievement-primary-option ${item.type}" data-primary-option="${item.key}">
            <input type="radio" name="primaryAchievement" value="${item.key}" data-achievement-primary ${checked?"checked":""}>
            <span class="achievement-primary-check" aria-hidden="true">${checked?"✓":""}</span>
            <span class="achievement-tile ${item.type}">
              <span class="achievement-head"${streak.unlockedAt ? " data-earned" : ""} data-level="${streak.unlockedAt||2}">${achievementEmblem(item.type)}
                <span><strong>${item.name}</strong><small>${item.description}</small></span>
              </span>
              <span class="achievement-streak"><small>当前 <b>${streak.current}</b> 局</small><small>最长连续 <b>${streak.best}</b> 局</small></span>
              <span class="achievement-track" aria-label="${item.name}解锁档位">${achievementLevels.map(level=>`
                <span data-unlocked="${level<=streak.unlockedAt}" data-level="${level}">${achievementEmblem(item.type)}<strong>${level} 连</strong><small>${level<=streak.unlockedAt?"已解锁":level===streak.nextGoal?"下一档":"未达成"}</small></span>`).join("")}</span>
            </span>
          </label>`;
        }).join("")}
      </div>
    </section>
    <section class="panel achievement-display-panel" aria-labelledby="other-awards">
      <div class="award-heading"><h2 id="other-awards">其他成就展示</h2><span>已解锁 <b>${earnedCount}</b> / ${displayAchievements.length}</span></div>
      <p>可同时展示多个成就，隐藏后仅自己可见。</p>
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
      <details class="sponsor-guide">
        <summary>赞助商名次与外观</summary>
        ${sponsorTiers(sponsorPlace)}
      </details>
    </section>
    <section class="panel"><h2>历史赛季成就</h2>
      ${achievements.history?.length ? `<ul class="achievement-archive">${achievements.history.map(season=>`<li><strong>${escape(season.name)}</strong>${nameOrnaments(season)}${achievementTags(season)}</li>`).join("")}</ul>` : "<p>暂无已解锁成就的历史赛季。</p>"}
    </section>
  </div>`;
}
