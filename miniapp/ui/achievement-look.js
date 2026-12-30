// Only already public badges participate in the choice. A background never adds a badge.
const backgrounds=["king","runnerUp","rollerCoaster","allRanks","goldenDriver"];
const badgeNames={king:"酒馆之王",kingSlayer:"弑王者",throne:"不败王座",comeback:"绝境翻盘",topFour:"四强常客",
  runnerUp:"万年老二",rollerCoaster:"大起大落",allRanks:"酒馆全家福",goldenDriver:"黄金车夫",sponsor:"赞助商",wins:"连冠",eighths:"连八",none:"无背景"};
function achievementLook(badges,full=false) {
  const {wins,eighths,crown,goldenDriver,background}=badges||{};
  const medals=crown?.medals||{};
  const items=[];
  for(const key of ["kingSlayer","throne","comeback","topFour","wins","eighths",...backgrounds]) {
    const streak=key==="wins"||key==="eighths";
    const level=key==="king"?Number(crown?.king):key==="goldenDriver"?Number(goldenDriver):
      key==="wins"?wins:key==="eighths"?eighths:medals[key];
    if(!(streak?[2,3,5]:[1,2,3]).includes(level)) continue;
    const single=["king","goldenDriver","rollerCoaster","allRanks"].includes(key);
    const title=streak?level+badgeNames[key]:badgeNames[key]+(single?"":" "+["","Ⅰ","Ⅱ","Ⅲ"][level]);
    items.push({key,level,title,streak});
  }
  // A name ornament can supply a backdrop without taking a medal slot.
  const place=[1,2,3].includes(badges?.sponsorPlace) && !badges?.hidden?.includes("sponsor") ? badges.sponsorPlace : 0;
  const selected=items.find(i=>i.key===background)||items[0];
  const preferSpirit=place && (background==="sponsor"||!selected);
  const scene=background==="none"?"none":preferSpirit?"sponsor":selected?.key||"none";
  const level=scene==="sponsor"?place:items.find(i=>i.key===scene)?.level||0;
  const shown=full?items:items.slice(0,2);
  return {scene,level,shown,more:items.length-shown.length};
}
function backgroundChoices(tiers,preferred,sponsorPlace) {
  const spirit=["","dragon","fox","koi"][sponsorPlace] || "dragon";
  const icons={
    king:"tavern-order-king-1.svg", runnerUp:"crown-runnerUp-"+(tiers?.runnerUp||1)+".png",
    rollerCoaster:tiers?.rollerCoaster?"tavern-order-rollerCoaster-1.svg":"tavern-order-secret-1.svg",
    allRanks:"tavern-order-allRanks-1.svg", goldenDriver:"crown-treasure-driver.png",
    sponsor:"crown-treasure-"+spirit+".png"
  };
  const choices=[{key:"auto",name:"自动 · 主成就优先",icon:"layers"}];
  for(const key of [...backgrounds,"sponsor"]) {
    if(key==="rollerCoaster"&&!tiers?.rollerCoaster&&preferred!==key) continue;
    const name=key==="rollerCoaster"&&!tiers?.rollerCoaster?"隐藏成就":badgeNames[key];
    choices.push({key,name:name+"优先",icon:icons[key]});
  }
  choices.push({key:"none",name:"不显示背景",icon:"off"});
  return choices;
}

// Resolve once per player so every roster, score line and preview renders the same single scene.
function decorateBadges(badges,full=false) {
  if(!badges) return null;
  const look=achievementLook(badges,full);
  const {scene,level}=look;
  const theme=scene==="wins"?"achievement-gold achievement-crown achievement-crown-"+level:
    scene==="eighths"?"achievement-purple achievement-stars achievement-stars-"+level:
    scene==="goldenDriver"?"achievement-driver":scene==="none"?"":"order-theme";
  const realmLevel=["king","rollerCoaster","allRanks"].includes(scene)?3:level;
  return {...badges,...look,theme,realmLevel};
}
function showAwards(e) {
  const badges=e.currentTarget.dataset.badges;
  if(!badges?.more) return;
  const {scene,shown}=achievementLook(badges,true);
  this.setData({awardList:{scene,shown}});
}
function closeAwards() {
  this.setData({awardList:null});
}
module.exports={badgeNames,achievementLook,backgroundChoices,decorateBadges,showAwards,closeAwards};
