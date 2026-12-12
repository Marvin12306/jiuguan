import { escape } from "./player-ui.js";

const sponsorThemes = {1:["金元宝","🥇"],2:["银锭","🥈"],3:["铜板","🪙"]};
const sponsorBadge = place => sponsorThemes[place]
  ? `<span class="achievement-badge sponsor" data-place="${place}"><span aria-hidden="true">${sponsorThemes[place][1]}</span>赞助商 · ${sponsorThemes[place][0]}</span>`
  : "";
const achievementLevels = [2,3,5];
export const belowMaoFeather = achievement => achievement?.belowMao
  ? '<span class="below-mao-feather" role="img" aria-label="毛之下成就" title="毛之下成就"></span>'
  : "";
const solarRays = '<span class="solar-rays"></span>';
const driverEmblem = '<span class="achievement-emblem" aria-hidden="true"><span class="driver-wheel"></span></span>';

function achievementEmblem(type,level) {
  const count=level===5?9:level===3?6:3;
  const stars=type==="eighths"?Array.from({length:count},(_,i)=>`<span class="streak-star star-${i+1}"></span>`).join(""):"";
  return `<span class="achievement-emblem${type==="eighths"?` star-map-${level}`:""}" aria-hidden="true">${type==="wins"?solarRays:stars}</span>`;
}

export function achievementTags(badges) {
  return [[badges?.wins,"连冠","wins"],[badges?.eighths,"连八","eighths"]]
    .filter(([level])=>achievementLevels.includes(level))
    .map(([level,label,type])=>`<span class="achievement-badge ${type}" data-level="${level}">${achievementEmblem(type,level)}${level}${label}</span>`).join("")
    +sponsorBadge(badges?.sponsorPlace)+(badges?.goldenDriver?`<span class="achievement-badge driver">${driverEmblem}黄金车夫</span>`:"");
}

export function achievementCenter(achievements, playerName) {
  const {wins, eighths} = achievements.streaks;
  const preferences = [["wins","连冠"],["eighths","连八"],["goldenDriver","黄金车夫"],["sponsor","赞助商"],["belowMao","毛之下"]];
  return `<div class="achievement-center">
    <section class="panel achievement-center-header" aria-labelledby="achievement-title">
      <a class="achievement-back" href="#me"><span aria-hidden="true">‹</span> 返回我的资料</a>
      <h1 id="achievement-title">成就中心</h1>
      <p><strong>${escape(playerName)}</strong> · ${escape(achievements.activeSeason || "赛季前累计")}</p>
    </section>
    <p class="achievement-center-rule">日常与赛事对局按成绩确认时间合并统计。连续第 1 名或第 8 名达到 2、3、5 局可解锁对应档位，连续纪录中断时，已解锁的档位继续保留。</p>
    <section class="panel achievement-mode-panel achievement-modes achievement-combined"><h2>主成就</h2>
      <ul>${[["连冠","连续第 1 名",wins,"wins"],["连八","连续第 8 名",eighths,"eighths"]].map(([name,description,streak,type])=>`
        <li class="achievement-tile ${type}">
          <div class="achievement-head" data-level="${streak.unlockedAt||2}">${achievementEmblem(type,streak.unlockedAt||2)}
            <div><strong>${name}</strong><small>${description}</small></div>
          </div>
          <div class="achievement-streak"><small>当前 <b>${streak.current}</b> 局</small><small>最长连续 <b>${streak.best}</b> 局</small></div>
          <ul class="achievement-track" aria-label="${name}解锁档位">${achievementLevels.map(level=>`
            <li data-unlocked="${level<=streak.unlockedAt}" data-level="${level}">${achievementEmblem(type,level)}<strong>${level} 连</strong><small>${level<=streak.unlockedAt?"已解锁":level===streak.nextGoal?"下一档":"未达成"}</small></li>`).join("")}</ul>
        </li>`).join("")}</ul>
    ${achievements.goldenDriver?`<div class="achievement-tile driver profile-driver"><div class="achievement-head">
      ${driverEmblem}<div><strong>黄金车夫</strong><small>隐藏成就已解锁 · 累计带队完成 10 次有效发车</small></div>
    </div></div>`:""}
    <div class="achievement-tile"><h3>赞助商</h3>
      ${sponsorBadge(achievements.sponsorPlace) || "<p>公共奖金池已确认的公开赞助累计排名前三可获得。</p>"}
    </div></section>
    <section class="panel"><h2>娱乐成就</h2>
      ${achievements.belowMao ? `<p>毛之下 ${belowMaoFeather(achievements)} · 已解锁</p>` : "<p>毛之下 · 在同局中名次低于小毛大王时解锁。</p>"}
    </section>
    <section class="panel"><h2>展示设置</h2><p>勾选后，其他玩家看不到该成就。你仍可在成就中心查看。</p>
      <form data-form="achievement-visibility" class="achievement-visibility">
        ${preferences.map(([key,label])=>`<label><input type="checkbox" name="hidden" value="${key}" ${achievements.hidden?.includes(key)?"checked":""}> 隐藏${label}</label>`).join("")}
        <button type="submit" class="primary">保存展示设置</button>
      </form>
    </section>
    <section class="panel"><h2>历史赛季成就</h2>
      ${achievements.history?.length ? `<ul class="achievement-archive">${achievements.history.map(season=>`<li><strong>${escape(season.name)}</strong>${achievementTags(season)}</li>`).join("")}</ul>` : "<p>暂无已解锁成就的历史赛季。</p>"}
    </section>
  </div>`;
}
