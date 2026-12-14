// 选择人数和常规轮数后，每次只给出仍能产生 8 人决赛的晋级名额。
const range=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
const capacities=range(31,i=>16+8*i);
const gameCounts=range(20,i=>i+1);
function plan(data, reset=false) {
  const capacity=capacities[data.capacityIndex];
  const rounds=Math.min(data.roundIndex+1,capacity/8-1);
  const team=data.modeIndex>0 ? [2,4][data.sizeIndex] : 0;
  const label=n=>team?(n/team)+" 队 · "+n+" 人":n+" 人";
  const path=[capacity];
  const stages=range(rounds,i=>{
    const count=path[i], low=(rounds-i)*8, high=i===rounds-1?8:count-8;
    const previous=reset?low:data.stages?.[i]?.next||low;
    const next=Math.min(high,Math.max(low,previous));
    path.push(next);
    return {number:i+1,count,tables:count/8,next,low,index:(next-low)/8,
      options:range((high-low)/8+1,j=>label(low+j*8))};
  });
  const rotating=!data.formatIndex&&data.overall&&data.rotate;
  const games=Math.max(rotating?2:1,data.gameIndex+1);
  return {stages,capacity,roundIndex:rounds-1,
    roundLabels:range(capacity/8-1,i=>(i+1)+" 轮常规赛 + 决赛"),
    path:path.join(" → ")+" 人",totalRounds:rounds+1,
    gameIndex:games-1,rotating,
    frequencyIndex:Math.min(data.frequencyIndex,Math.max(0,games-2)),
    frequencies:range(games-1,i=>i?"每 "+(i+1)+" 局换桌":"每局换桌")};
}
function preview(rule) {
  if(!rule.advanceTotals) return rule;
  const cuts=rule.advanceTotals.split(",").map(Number);
  const path=[rule.suggestedCapacity||cuts[0]+8,...cuts];
  const frequency=rule.rotationEvery;
  return {...rule,path:path.join(" → ")+" 人",roundCount:path.length,
    teamPath:rule.advanceByTeamScore?path.map(x=>x/rule.teamSize).join(" → ")+" 队":"",
    rotation:!frequency?"固定分桌":frequency===1?"每局智能换桌":"每 "+frequency+" 局智能换桌"};
}
module.exports={plan,preview,gameCounts,capacityLabels:capacities.map(n=>n+" 人 · "+n/8+" 桌")};
