import { escape, copyablePlayerName, scoreProgress } from "./player-ui.js";

// 只展示服务端确定的积分和次序。同分时保持原顺位，不用浏览器重新排序。
function teamBreakdown(row) {
  return `<div class="team-splits">
    ${row.members.map(member=>`<div class="team-member-score">
      <div class="split-identity">${copyablePlayerName(member.name)}${member.mine?'<span class="point-mine">我</span>':""}</div>
      <div class="split-games">${member.games.length?member.games.map(g=>`<span class="split-game">
        <small>第 ${g.game} 局${g.table?` · ${g.table} 桌`:""}</small><span>第 ${g.rank} 名</span><strong>+${g.points}</strong>
      </span>`).join(""):'<span class="point-subtle">暂无已确认成绩</span>'}</div>
      <span class="split-total">小计 <b>${member.points}</b> 分</span>
    </div>`).join("")}
  </div>`;
}

function standingRow(row, index, stage, teams) {
  const expandable=teams && row.members?.length;
  const label=`<span class="point-place">${index+1}</span>
    <span class="point-name">${teams?escape(row.name):copyablePlayerName(row.name)}${row.mine?`<span class="point-mine">${teams?"我的队":"我"}</span>`:""}</span>
    <span class="point-games">${row.games}</span><strong class="point-total">${row.points}</strong>`;
  return `<li class="point-row ${row.mine?"is-me":""}" ${row.mine?'data-my-standing':""}>
    ${expandable?`<details data-rank-team="${stage}:${escape(row.name)}">
      <summary class="point-grid">${label}<i aria-hidden="true"></i></summary>
      ${teamBreakdown(row)}
    </details>`:`<div class="point-grid">${label}</div>`}
  </li>`;
}

export function eventLiveRanking(board,detail) {
  const rows=board.leaderboard||[],cut=board.qualifyingPlaces;
  const finalTeam=!cut && detail.event.teamSize && board.desks.length===1 && !board.desks[0].complete;
  if ((!cut&&!finalTeam)||!board.desks.length) return "";
  const teams=finalTeam||detail.event.advanceByTeamScore;
  const unit=teams?"队":"人",mine=rows.findIndex(row=>row.mine);
  const waiting=board.desks.filter(d=>d.waitingForTables).length;
  const mode=board.rotationEvery?board.rotationEvery===1?"每局智能换桌":`每 ${board.rotationEvery} 局智能换桌`:"固定分桌";
  const cutRow=cut && rows[cut-1];
  const mineLabel=mine<0?"":`第 ${mine+1} 名 · ${rows[mine].points} 分`;
  const hasDetails=teams&&rows.some(row=>row.members?.length);
  const cutoffText=cutRow?`第 ${cut} 名 · ${cutRow.points} 分`:"尚未形成";
  return `<section class="panel event-live-ranking" data-pane="ranking">
    <header class="point-header">
      <div><h2>${teams?"战队":"个人"}实时积分榜</h2>
        <p>${finalTeam?"决赛":`第 ${board.stageNo} 轮`} · ${mode}${cut?` · 前 ${cut} ${unit}晋级`:""}</p>
      </div>
      <div class="point-stats">
        ${mineLabel?`<button type="button" data-show-standing><span>${teams?"我的战队":"我的排名"} <i aria-hidden="true">↓</i></span><strong>${mineLabel}</strong></button>`:""}
        ${cut?`<div><span>暂定晋级线</span><strong>${cutoffText}</strong></div>`:""}
      </div>
    </header>
    ${waiting?`<p class="rotation-wait">${waiting} / ${board.desks.length} 桌等待换桌，全部确认后自动分桌。</p>`:""}
    ${rows.length?`<p class="point-help">仅统计本轮已确认成绩${hasDetails?" · 点击战队展开队员明细":""}${cutRow&&rows[cut]?.points===cutRow.points?" · 晋级线同分，按本场同分规则排序":""}</p>
      <div class="ranking-scroll" tabindex="0" role="region" aria-label="本轮暂定排名">
        <div class="point-grid point-columns"><span>排名</span><span>${teams?"战队":"选手"}</span><span>${teams?"计分人次":"已赛局数"}</span><span>积分</span></div>
        <ol>${rows.map((row,i)=>standingRow(row,i,board.stageNo,teams)+
          (i+1===cut&&rows.length>cut?`<li class="point-cut">暂定晋级线 · 前 ${cut} ${unit}</li>`:"")).join("")}</ol>
      </div>`:'<p class="point-help">首桌成绩确认后显示本轮排名。</p>'}
  </section>`;
}

export function eventBrief(detail,viewer,date) {
  const {event,schedule=[],myRegistration}=detail;
  const signup={confirmed:"已报名",waitlisted:"候补中",removed:"已判弃权"}[myRegistration];
  const team=event.teamSize;
  const mode=team?`${team} 人战队 · ${event.teamMode==="random"?"随机分队":"自由组队"}${event.teammatesTogether?" · 同队同桌":""}`:"个人赛";
  const host=event.organizerId===viewer?.id?"我主办":viewer?.platformAdmin?"我协办":"";
  const auto=event.instantEvent && ["registration_open","draw_pending","draw_blocked"].includes(event.status);
  const round=schedule.find(r=>!["upcoming","completed","cancelled"].includes(r.state));
  const stage=round?round.finalRound?"决赛":`第 ${round.number} 轮`:"";
  const myTable=detail.rounds.find(r=>r.number===round?.number)?.tables.find(t=>t.seats.some(s=>s.playerId===viewer?.id));
  const row=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const quota=round?.advancePlayers;
  const rule=quota?(event.advanceByTeamScore?`战队总分前 ${quota/team} 队`:round.perTable?`每桌前 ${round.perTable} 名`:`全场总分前 ${quota} 名`):"";
  const current=round && round.number>1;
  return `<header class="brief-cover">
    <div class="brief-mode">${mode}${schedule.length?` · 共 ${schedule.length} 轮`:""}</div>
    <h2>${escape(event.template)}</h2>
    <div class="brief-host">主办方　${copyablePlayerName(event.organizer)}${host?`<span class="point-mine">${host}</span>`:""}</div>
  </header>
  <div class="brief-grid">
    <section><h3>参赛情况${signup?`<span class="brief-tag">${signup}</span>`:""}</h3>
      ${scoreProgress("正式报名",event.confirmed,event.capacity,"正式报名人数")}
      <dl>${row("候补选手",`${event.waiting} 人${detail.reserveSignupOpen?" · 可报名替补":""}`)}
        ${myTable?row("我的桌次",`${stage} · 第 ${myTable.number} 桌`):""}
        ${rule?row("本轮晋级",rule):""}
      </dl>
    </section>
    <section><h3>关键时间<small>北京时间</small></h3>
      <dl>${row("开放报名",event.signupOpensAt?date(event.signupOpensAt):"发布即开放")}
        ${row("报名截止",date(event.signupClosesAt))}
        ${row("首轮开赛",auto?"满员自动开赛":date(event.startsAt))}
        ${current?row(stage+"开赛",round.startsAt?date(round.startsAt):"分桌后即可开赛"):""}
      </dl>
    </section>
  </div>
  <div class="brief-description"><h3>赛事说明</h3><p class="event-instructions">${escape(event.instructions||"主办方暂未填写补充说明。")}</p></div>`;
}
