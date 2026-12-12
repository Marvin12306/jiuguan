const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);

export const poolYuan = fen => "¥" + (fen/100).toLocaleString("zh-CN",{maximumFractionDigits:2});

export function poolAmount(value) {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error("请输入最多两位小数的人民币金额");
  const [whole, fraction=""] = value.split(".");
  const amount = Number(whole)*100+Number(fraction.padEnd(2,"0"));
  if (amount<1 || amount>100000000) throw new Error("金额须在 0.01 至 1,000,000 元之间");
  return amount;
}

export function poolPage(query) {
  const value = Number(new URLSearchParams(query).get("page") || 1);
  return Number.isInteger(value) && value > 0 && value <= 100000 ? value : 1;
}

export function poolPaging(route, page, hasMore, kind = "") {
  if (page === 1 && !hasMore) return "";
  const href = number => "#" + route + "?page=" + number + (kind ? "&amp;kind=" + encodeURIComponent(kind) : "");
  return `<nav class="actions" aria-label="奖金池分页">
    ${page > 1 ? `<a class="btn quiet" href="${href(page-1)}">上一页</a>` : ""}
    <span>第 ${page} 页</span>
    ${hasMore && page < 100000 ? `<a class="btn quiet" href="${href(page+1)}">下一页</a>` : ""}
  </nav>`;
}

const labels = {registered:"赞助登记",confirmed:"确认到账",allocated:"划拨赛事",supported:"获支持赛事",returned:"取消退回"};
export const poolDetailLabels = {
  registered:"我的赞助登记", confirmed:"已到账赞助", allocated:"当前赛事划拨",
  supported:"获支持赛事", returned:"累计取消退回", available:"可划拨余额"
};
const day = new Intl.DateTimeFormat("zh-CN",{
  timeZone:"Asia/Shanghai",year:"numeric",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
});

export function poolTotals(availableFen, confirmedFen, route) {
  return `<dl class="pool-totals">${[
    ["available","可划拨余额",availableFen],
    ["confirmed","累计确认到账",confirmedFen]
  ].map(([kind,label,amount])=>`<div><dt>${route
    ? `<a class="pool-stat-link" href="#${route}?kind=${kind}">${label}<span aria-hidden="true">›</span></a>`
    : label}</dt><dd>${poolYuan(amount)}</dd></div>`).join("")}</dl>`;
}

export function poolStatistics(statistics, route) {
  const count = value => Number(value).toLocaleString("zh-CN");
  const pending = statistics.pending;
  const cards = [
    ["confirmed", count(statistics.confirmedCount)+" 笔"],
    ["allocated", poolYuan(statistics.allocatedFen)],
    ["supported", count(statistics.supportedEvents)+" 场"],
    ["returned", poolYuan(statistics.returnedFen)]
  ];
  if (pending) cards.push(["pending", poolYuan(pending.amountFen)+" · "+count(pending.count)+" 笔"]);
  return `<section class="panel pool-statistics"><h2>赞助统计</h2>
    <dl>${cards.map(([kind,value])=>{
      const label = poolDetailLabels[kind] || "待确认到账";
      return `<div><dt>${route ? `<a class="pool-stat-link" href="#${route}?kind=${kind}">${label}<span aria-hidden="true">›</span></a>` : label}</dt><dd>${value}</dd></div>`;
    }).join("")}</dl>
  </section>`;
}

export function poolLeaderboard(rows) {
  return `<section class="panel pool-leaderboard">
    <h2>赞助排行</h2>
    <p>按公共池已到账的公开赞助金额排名，展示前 10 位。</p>
    ${rows.length ? `<ol class="pool-leaderboard-list">${rows.map(row=>`<li value="${row.place}">
      <span class="pool-leaderboard-place" aria-label="第 ${row.place} 名">${row.place}</span>
      <div><strong>${escape(row.name)}</strong><div class="pool-entry-meta">${row.donationCount} 笔赞助</div></div>
      <strong class="pool-entry-amount">${poolYuan(row.amountFen)}</strong>
    </li>`).join("")}</ol>` : "<p class='pool-empty'>暂无已到账的公开赞助。</p>"}
  </section>`;
}

export function poolDetail(pool, kind, page, route, signedIn) {
  const stats = pool.statistics;
  const metrics = {
    available: [["当前可划拨余额",poolYuan(pool.availableFen)],["当前赛事划拨",poolYuan(stats.allocatedFen)]],
    confirmed: [["累计到账",poolYuan(pool.confirmedFen)],["赞助笔数",stats.confirmedCount+" 笔"]],
    allocated: [["当前划拨金额",poolYuan(stats.allocatedFen)],["获支持赛事",stats.supportedEvents+" 场"]],
    supported: [["获支持赛事",stats.supportedEvents+" 场"],["公共池支持金额",poolYuan(stats.allocatedFen)]],
    returned: [["累计退回公共池",poolYuan(stats.returnedFen)]]
  }[kind];
  const signedOut = kind==="registered" && !signedIn;
  const rows = pool.entries.map(entry => {
    const title = entry.eventId
      ? `<a class="pool-detail-event" href="#events/${escape(entry.eventId)}">${escape(entry.eventTitle)}<span aria-hidden="true">›</span></a>`
      : kind==="registered" ? "公共奖金池" : escape(entry.name);
    const status = kind==="registered" && entry.registrationStatus
      ? `<span class="pool-entry-kind pool-entry-${entry.registrationStatus}">${entry.registrationStatus==="confirmed"?"已到账":"待确认到账"}</span>`
      : "";
    const dateLabel = {available:"到账",confirmed:"到账",allocated:"划拨",supported:"最近划拨",returned:"退回",registered:"登记"}[kind];
    return `<li class="pool-detail-row"><div class="pool-entry-detail">
      <div class="pool-entry-heading"><strong>${title}</strong>${status}</div>
      <div class="pool-entry-meta"><time datetime="${escape(entry.occurredAt)}Z">${dateLabel} ${day.format(new Date(entry.occurredAt+"Z"))}</time>
        ${entry.eventId && entry.name ? `<span>${escape(entry.name)}</span>` : ""}</div>
      ${kind==="available" ? `<div class="pool-entry-meta"><span>到账 ${poolYuan(entry.originalFen)}</span><span>当前已划拨 ${poolYuan(entry.originalFen-entry.amountFen)}</span></div>` : ""}
      ${entry.note ? `<div class="pool-entry-note">${escape(entry.note)}</div>` : ""}
    </div><strong class="pool-entry-amount">${poolYuan(entry.amountFen)}</strong></li>`;
  }).join("");
  return `<div class="pool-detail-page">
    <section class="panel pool-overview pool-detail-header" aria-labelledby="pool-detail-title">
      <a class="pool-detail-back" href="#${route}"><span aria-hidden="true">‹</span> 返回赞助统计</a>
      <h1 id="pool-detail-title">${poolDetailLabels[kind]}</h1>
      ${metrics ? `<dl class="pool-totals">${metrics.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>` : ""}
    </section>
    <section class="panel pool-detail-records" aria-labelledby="pool-detail-records">
      <h2 id="pool-detail-records">${kind==="supported"?"赛事明细":"记录明细"}</h2>
      ${signedOut ? '<button type="button" class="quiet" data-action="pool-login">登录后查看我的赞助</button>'
        : rows ? `<ul class="pool-detail-list">${rows}</ul>` : '<p class="pool-empty">暂无相关记录。</p>'}
      ${poolPaging(route,page,pool.entries.length===50,kind)}
    </section>
  </div>`;
}

export function poolLedger(entries, eventRoute) {
  if (!entries.length) return "<p class='pool-empty'>暂无奖金池流水。</p>";
  return `<ol class="pool-ledger">${entries.map(entry => `<li class="pool-ledger-entry">
    <div class="pool-entry-detail">
      <div class="pool-entry-heading"><span class="pool-entry-kind pool-entry-${entry.kind}">${labels[entry.kind]}</span><strong>${escape(entry.name)}</strong></div>
      <div class="pool-entry-meta"><time datetime="${escape(entry.occurredAt)}Z">${day.format(new Date(entry.occurredAt+"Z"))}</time>
        ${entry.operator ? `<span>经办人 ${escape(entry.operator)}</span>` : ""}
        ${entry.eventId ? `<a href="#${eventRoute}/${escape(entry.eventId)}">${escape(entry.eventTitle)}</a>` : ""}</div>
      ${entry.note ? `<div class="pool-entry-note">${escape(entry.note)}</div>` : ""}
    </div><strong class="pool-entry-amount">${poolYuan(entry.amountFen)}</strong>
  </li>`).join("")}</ol>`;
}
