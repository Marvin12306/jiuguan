// 积分按本轮累加，局次明细按当时的桌号归档。
function historyGroups(history=[]) {
  const rounds=new Map();
  for(const table of history) {
    if(!rounds.has(table.stage)) rounds.set(table.stage,[]);
    rounds.get(table.stage).push(table);
  }
  const groups=[];
  for(const stage of [...rounds.keys()].sort((a,b)=>b-a)) {
    const tables=rounds.get(stage).sort((a,b)=>a.table-b.table);
    const rows=tables.flatMap(t=>t.standings);
    if(!rows.some(r=>r.games?.some(g=>g.table))) {
      tables.forEach(t=>groups.push({key:stage+"-"+t.table,title:"第 "+stage+" 轮 · 第 "+t.table+" 桌",
        standings:t.standings,ranked:true}));
      continue;
    }
    const games=new Map();
    for(const row of rows) for(const g of row.games) {
      const key=stage+"-"+g.game+"-"+g.table;
      if(!games.has(key)) games.set(key,{key,game:g.game,desk:g.table,ranked:true,
        title:"第 "+stage+" 轮 · 第 "+g.game+" 局 · 第 "+g.table+" 桌",standings:[]});
      games.get(key).standings.push({name:row.name,place:g.rank,points:g.points,games:[]});
    }
    const ranked=!!rows[0]?.overallPlace;
    groups.push({key:"stage-"+stage,title:"第 "+stage+" 轮 · 轮换积分明细",ranked,
      standings:rows.sort((a,b)=>ranked?a.overallPlace-b.overallPlace:b.points-a.points)
        .map(row=>({...row,place:ranked?row.overallPlace:null}))});
    for(const group of [...games.values()].sort((a,b)=>b.game-a.game||a.desk-b.desk)) {
      group.standings.sort((a,b)=>a.place-b.place);
      groups.push(group);
    }
  }
  return groups;
}

function liveRanking(board) {
  if(!board?.qualifyingPlaces||!board.desks?.length) return null;
  const rows=(board.leaderboard||[]).map((r,i)=>({...r,position:i+1}));
  const every=board.rotationEvery;
  const waiting=board.desks.filter(t=>t.waitingForTables).length;
  return {rows,mine:rows.find(r=>r.mine)||null,stage:board.stageNo,cut:board.qualifyingPlaces,
    waiting,total:board.desks.length,limit:board.gameLimit,
    mode:!every?"固定分桌":every===1?"每局换桌":"每 "+every+" 局换桌"};
}

function tableLabel(table,event) {
  if(table.advanceTotal) return event.advanceByTeamScore
    ?"全场前 "+table.advanceTotal/event.teamSize+" 队晋级":"全场前 "+table.advanceTotal+" 名晋级";
  return !table.advanceCount?"决赛":event.advanceByTeamScore?"团队积分晋级":"每桌前 "+table.advanceCount+" 名晋级";
}
// 车队历史按局倒序，局内按名次正序，key 供列表渲染去重。
function carHistoryGroups(history=[]) {
  const rounds=new Map();
  for(const row of history) {
    if(!rounds.has(row.roundNo)) rounds.set(row.roundNo,[]);
    rounds.get(row.roundNo).push(row);
  }
  return [...rounds.entries()].sort((a,b)=>b[0]-a[0]).map(([roundNo,rows])=>({
    roundNo,title:"第 "+roundNo+" 局",
    rows:[...rows].sort((a,b)=>a.rank-b.rank)
      .map(row=>({...row,key:roundNo+"-"+row.playerId,pointsLabel:"+"+row.points+" 分"}))
  }));
}

// 分转元，最多两位小数，去掉无意义的尾随零。
function yuan(fen) {
  return "¥"+((Number(fen)||0)/100).toFixed(2).replace(/\.?0+$/,"");
}

module.exports={historyGroups,liveRanking,tableLabel,carHistoryGroups,yuan};
