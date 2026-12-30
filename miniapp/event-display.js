// 网页端可以在标题和说明中手填金额。只处理小程序的文案副本，不改原赛事。
const funding = /奖[金池品]|赞助|公共池|现金|人民币|[¥￥]|\d\s*(?:[万千百]?元(?!旦|宵)|RMB|CNY)/i;

function eventTitle(title, id) {
  if (!funding.test(title)) return title;
  // “10元奶茶赛”仍能按“奶茶赛”识别。无法单独去掉金额时使用稳定的赛事编号。
  const name=title.replace(/^[¥￥]?\s*\d+(?:\.\d+)?\s*(?:元(?!旦|宵)|RMB|CNY)\s*/i,"");
  return name && !funding.test(name) ? name : "赛事 #"+id;
}

function templateTitle(title) {
  return funding.test(title) ? "赛制模板" : title;
}

function eventInstructions(text) {
  if (!text || !funding.test(text)) return text;
  return (text.match(/[^，。；;！\n]+[，。；;！\n]?/g) || [])
    .filter(sentence => !funding.test(sentence)).join("").trim().replace(/[，；;]$/, "。");
}

// 只将小程序需要的字段送入页面和分享卡片，避免把网页端资金字段传给视图。
function eventForDisplay(row) {
  const {id, capacity, confirmed, waiting, signupOpensAt, signupClosesAt, startsAt, instantEvent,
    status, teamMode, teamSize, teammatesTogether, advanceByTeamScore, champion, championTeam} = row;
  return {
    id, capacity, confirmed, waiting, signupOpensAt, signupClosesAt, startsAt, instantEvent,
    status, teamMode, teamSize, teammatesTogether, advanceByTeamScore, champion, championTeam,
    title:eventTitle(row.title,id), template:templateTitle(row.template),
    instructions:eventInstructions(row.instructions)
  };
}

module.exports = {eventTitle, templateTitle, eventForDisplay};
