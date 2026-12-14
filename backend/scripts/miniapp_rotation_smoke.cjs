const assert=require("node:assert/strict");
const {plan,preview}=require("../../miniapp/pages/event-form/planner");
const {historyGroups,liveRanking,tableLabel}=require("../../miniapp/pages/detail/standings");
const state={modeIndex:0,formatIndex:0,gameIndex:2,frequencyIndex:1,capacityIndex:1,
  roundIndex:1,sizeIndex:0,overall:true,rotate:true};
for(let c=0;c<31;c++) for(let n=0;n<=c;n++) {
  const result=plan({...state,capacityIndex:c,roundIndex:n},true);
  assert.equal(result.stages.length,n+1);
  assert.equal(result.stages.at(-1).next,8);
  assert(result.stages.every(s=>s.next<s.count&&s.next%8===0));
}
assert.equal(plan(state).path,"24 → 16 → 8 人");
assert.equal(plan({...state,roundIndex:0}).path,"24 → 8 人");
assert.equal(plan({...state,modeIndex:1}).stages[0].options[0],"8 队 · 16 人");
assert.equal(preview({suggestedCapacity:32,advanceTotals:"16,8",rotationEvery:2}).rotation,"每 2 局智能换桌");
assert.equal(tableLabel({advanceTotal:8,advanceCount:0},{advanceByTeamScore:true,teamSize:2}),"全场前 4 队晋级");
assert.equal(tableLabel({advanceCount:0},{}),"决赛");
const sample=[{stage:1,table:2,standings:[{name:"A",overallPlace:1,points:16,games:[
  {game:1,table:1,rank:1,points:9},{game:2,table:2,rank:2,points:7}]}]}];
assert.deepEqual(historyGroups(sample).map(t=>t.key),["stage-1","1-2-2","1-1-1"]);
const board={qualifyingPlaces:8,rotationEvery:1,desks:[{waitingForTables:true},{}],
  leaderboard:[{name:"A",points:16,mine:true}]};
assert.equal(liveRanking(board).waiting,1);
assert.equal(liveRanking(board).mine.position,1);
assert.equal(liveRanking({desks:[]}),null);
console.log("PASS: 496 plans, team quotas, ranking, waiting and original table history");
