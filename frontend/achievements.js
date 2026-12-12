import { escape } from "./player-ui.js";

const sponsorThemes = {1:["金元宝","🥇"],2:["银锭","🥈"],3:["铜板","🪙"]};
const sponsorBadge = place => sponsorThemes[place]
  ? `<span class="achievement-badge sponsor" data-place="${place}"><span aria-hidden="true">${sponsorThemes[place][1]}</span>赞助商 · ${sponsorThemes[place][0]}</span>`
  : "";
const sponsorArt = place => sponsorThemes[place]
  ? `<span class="achievement-sponsor-art" data-place="${place}" aria-hidden="true">${sponsorThemes[place][1]}</span>`
  : '<span class="achievement-locked-mark" aria-hidden="true">?</span>';
const achievementLevels = [2,3,5];
const primaryAchievements = [
  {key:"wins",name:"连冠",description:"连续第 1 名",streak:"wins",type:"wins"},
  {key:"eighths",name:"连八",description:"连续第 8 名",streak:"eighths",type:"eighths"},
];
const displayAchievements = [
  {key:"goldenDriver",name:"黄金车夫",description:"累计带队完成 10 次有效发车"},
  {key:"sponsor",name:"赞助商",description:"公共奖金池公开赞助累计排名前三"},
  {key:"belowMao",name:"毛之下",description:"同局名次低于小毛大王"},
];
export const belowMaoFeather = achievement => achievement?.belowMao
  ? '<span class="below-mao-feather" role="img" aria-label="毛之下成就" title="毛之下成就"></span>'
  : "";
const solarRays = '<span class="solar-rays"></span>';
const driverEmblem = '<span class="achievement-emblem" aria-hidden="true"><span class="driver-wheel"></span></span>';

function achievementEmblem(type) {
  return `<span class="achievement-emblem" aria-hidden="true">${type==="wins"?solarRays:""}</span>`;
}

export function achievementTags(badges) {
  return [[badges?.wins,"连冠","wins"],[badges?.eighths,"连八","eighths"]]
    .filter(([level])=>achievementLevels.includes(level))
    .map(([level,label,type])=>`<span class="achievement-badge ${type}" data-level="${level}">${achievementEmblem(type)}${level}${label}</span>`).join("")
    +sponsorBadge(badges?.sponsorPlace)+(badges?.goldenDriver?`<span class="achievement-badge driver">${driverEmblem}黄金车夫</span>`:"");
}

export function achievementCenter(achievements, playerName) {
  const hidden = new Set(achievements.hidden || []);
  const primary = primaryAchievements.some(item => item.key === achievements.primary) ? achievements.primary : "wins";
  const unlocked = key => ({
    goldenDriver: Boolean(achievements.goldenDriver),
    sponsor: achievements.sponsorPlace != null,
    belowMao: Boolean(achievements.belowMao),
  })[key];
  const displaySwitch = ({key,name}) => `<label class="achievement-switch">
      <input type="checkbox" role="switch" data-achievement-display="${key}" aria-label="展示${name}" ${hidden.has(key)?"":"checked"}>
      <span class="achievement-switch-track" aria-hidden="true"><span></span></span>
      <span class="achievement-switch-state" aria-hidden="true"><span>展示</span><span>隐藏</span></span>
    </label>`;
  return `<div class="achievement-center">
    <section class="panel achievement-center-header" aria-labelledby="achievement-title">
      <a class="achievement-back" href="#me"><span aria-hidden="true">‹</span> 返回我的资料</a>
      <h1 id="achievement-title">成就中心</h1>
      <p><strong>${escape(playerName)}</strong> · ${escape(achievements.activeSeason || "赛季前累计")}</p>
    </section>
    <p class="achievement-center-rule">日常与赛事对局按成绩确认时间合并统计。连续第 1 名或第 8 名达到 2、3、5 局可解锁对应档位，连续纪录中断时，已解锁的档位继续保留。</p>
    <section class="panel achievement-mode-panel achievement-modes achievement-combined">
      <div class="achievement-section-head"><div><h2>主成就</h2><p>任选一个展示在名字后，切换后立即生效。</p></div><span class="achievement-choice-state" data-achievement-state>已展示 ${primaryAchievements.find(item=>item.key===primary).name}</span></div>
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
    <section class="panel achievement-display-panel">
      <div class="achievement-section-head"><div><h2>其他成就展示</h2><p>关闭后其他玩家不再看到该成就，你仍可在这里查看解锁状态。</p></div></div>
      <div class="achievement-display-list">
        ${displayAchievements.map(item=>`<div class="achievement-display-item ${unlocked(item.key)?"is-unlocked":""}">
          <div class="achievement-display-art">${item.key==="goldenDriver"?(unlocked(item.key)?driverEmblem:'<span class="achievement-locked-mark" aria-hidden="true">?</span>'):item.key==="sponsor"?sponsorArt(achievements.sponsorPlace):belowMaoFeather(achievements)||'<span class="achievement-locked-mark" aria-hidden="true">?</span>'}</div>
          <div class="achievement-display-copy">
            <strong>${item.name}</strong>
            <small>${item.description}</small>
            <span class="achievement-display-status">${unlocked(item.key)?"已解锁":"未解锁"}</span>
          </div>
          ${displaySwitch(item)}
        </div>`).join("")}
      </div>
    </section>
    <section class="panel"><h2>历史赛季成就</h2>
      ${achievements.history?.length ? `<ul class="achievement-archive">${achievements.history.map(season=>`<li><strong>${escape(season.name)}</strong>${achievementTags(season)}</li>`).join("")}</ul>` : "<p>暂无已解锁成就的历史赛季。</p>"}
    </section>
  </div>`;
}
