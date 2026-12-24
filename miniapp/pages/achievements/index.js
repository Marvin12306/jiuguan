const {request, requireLogin} = require("../../api");
function achievements(record) {
  if (!record) return [];
  return [
    {title:"连冠", description:"连续第 1 名", kind:"wins", ...record.wins},
    {title:"连八", description:"连续第 8 名", kind:"eighths", ...record.eighths}
  ].map(streak=>({...streak, levels:[2,3,5].map(goal=>({
    goal, unlocked:goal<=streak.unlockedAt,
    label:goal<=streak.unlockedAt?"已解锁":goal===streak.nextGoal?"下一档":"未达成"
  }))}));
}

const sponsorTiers = ["金元宝","银锭","铜板"].map((name,index)=>({place:index+1,name}));
const primaryAchievements = [
  {key:"wins", title:"连冠", description:"连续第 1 名", kind:"wins"},
  {key:"eighths", title:"连八", description:"连续第 8 名", kind:"eighths"}
];
const displayAchievements = [
  {key:"goldenDriver", title:"黄金车夫", description:"累计带队完成 10 次有效发车"},
  {key:"sponsor", title:"赞助商", description:"公共奖金池公开赞助累计排名前三"},
  {key:"belowMao", title:"毛之下", description:"同局名次低于小毛大王"}
];

const names={kingSlayer:"弑王者",throne:"不败王座",comeback:"绝境翻盘",topFour:"四强常客",runnerUp:"万年老二",rollerCoaster:"大起大落",allRanks:"酒馆全家福"};
function crownView(d,page=1) {
  if(!d?.enabled) return null;
  const p=d.progress;
  const labels={CLAIM:"登基",DEFEND:"卫冕",TRANSFER:"夺冠",EXPIRE:"到期"};
  const index=d.seasons.findIndex(s=>s.id===d.season);
  const cards=[
    ["kingSlayer","夺走在场王者的王冠",p.takeovers,[1,5,15]],
    ["throne","单次持冠期间最多卫冕",p.bestDefenses,[1,3,5]],
    ["comeback","第八名后下一局夺冠",p.comebacks,[1,5,10]],
    ["topFour","连续进入前四",p.bestTopFour,[5,10,20]],
    ["runnerUp","连续获得第二名",p.bestSeconds,[2,3,5]],
    ["rollerCoaster","第一名后下一局第八",Number(p.rollerCoaster),[]],
    ["allRanks","集齐八个名次",p.rankMask.toString(2).split("1").length-1,[]]
  ].map(([key,rule,value,goals],i)=>{
    const tier=d.tiers[key];
    const hidden=key==="rollerCoaster"&&!tier;
    const unit=["topFour","runnerUp"].includes(key)?"局":"次";
    const levels=goals.map((n,j)=>({tier:j+1,goal:n+" "+unit,name:["Ⅰ","Ⅱ","Ⅲ"][j]+" 阶"}));
    const status=tier?(levels.length?levels[tier-1].name:"已解锁"):"未解锁";
    return {key,hidden,levels,status,tier,primary:i<4,title:hidden?"隐藏成就":names[key],
      rule:hidden?"线索：从云端到谷底，只隔一局。":rule,
      progress:key==="allRanks"?"已集齐 "+value+" / 8":!levels.length?"":tier===3?"已满阶 · "+value+" "+unit:"进度 "+value+" / "+levels[tier].goal,
      selected:d.seasons[index]?.active && (d.wear.main===key||d.wear.extras.includes(key))};
  });
  return {...d,page,index,cards,active:d.seasons[index]?.active,seasonName:d.seasons[index]?.name,
    changes:d.changes.map((c,i)=>({...c,i,label:labels[c.kind]})),
    ranks:Array.from({length:8},(_,i)=>({rank:i+1,on:!!(p.rankMask&(1<<i))}))};
}

function achievementCenter(center) {
  const hidden = new Set(center.hidden || []);
  const primary = primaryAchievements.some(item => item.key === center.primary) ? center.primary : "wins";
  const cards = achievements(center.streaks || center.casual).map(card => ({
    ...card, key:card.kind, selected:card.kind === primary
  }));
  const sponsor = sponsorTiers.find(tier=>tier.place===center.sponsorPlace);
  const displays = displayAchievements.map(item => {
    const unlocked = item.key === "goldenDriver" ? Boolean(center.goldenDriver)
      : item.key === "sponsor" ? !!sponsor : Boolean(center.belowMao);
    const visible = !hidden.has(item.key);
    const status = item.key==="sponsor" && sponsor ? `第 ${sponsor.place} 名 · ${sponsor.name}` : unlocked ? "已解锁" : "未解锁";
    return {...item, unlocked, visible, status,
      switchLabel:(unlocked ? "已" : "解锁后") + (visible ? "展示" : "隐藏")};
  });
  const preview = {
    wins:primary === "wins" ? cards[0].unlockedAt : 0,
    eighths:primary === "eighths" ? cards[1].unlockedAt : 0,
    goldenDriver:center.goldenDriver && !hidden.has("goldenDriver"),
    sponsorPlace:hidden.has("sponsor") ? null : sponsor?.place ?? null,
    belowMao:center.belowMao && !hidden.has("belowMao")
  };
  preview.crown=center.crownBadge;
  if(preview.crown?.main) {preview.wins=0;preview.eighths=0;cards.forEach(c=>c.selected=false);}
  return {...center, preview, primary, primaryName:names[preview.crown?.main]||primaryAchievements.find(item => item.key === primary).title,
    cards, displays, sponsorTiers, earnedCount:displays.filter(item=>item.unlocked).length};
}

Page({
  data:{achievementCenter:null, achievementSaving:false, achievementError:"", displayName:"", openGuide:""},
  toggleGuide(event) {
    const key = event.currentTarget.dataset.key;
    this.setData({openGuide:this.data.openGuide===key ? "" : key});
  },
  onLoad() {
    if (!requireLogin()) return;
    this.revision = 1;
    request("/me").then(player => this.setData({displayName:player.displayName})).catch(()=>{});
    this.loadAchievementCenter();
  },
  onUnload() { this.revision++; },
  async loadAchievementCenter() {
    const revision = this.revision;
    try {
      const [center,info]=await Promise.all([request("/me/achievements"),request("/me/crown").catch(e=>{if(e.status!==404) throw e;return null;})]);
      center.crownBadge=info?.badge;
      if (revision !== this.revision) return;
      this.setData({achievementError:"",crown:crownView(info),achievementCenter:achievementCenter(center)});
    } catch(error) {
      if (revision === this.revision) this.setData({achievementError:error.message});
    }
  },
  previewOrder(e) {
    if(this.data.crownBusy) return;
    const key=e.currentTarget.dataset.key;
    const card=key==="king"?{key,title:"酒馆之王",rule:"王冠无主时，首个有效局的第一名登基。王者在桌时，夺得第一名即可加冕或卫冕。",tier:1,levels:[]}:
      this.data.crown?.cards.find(item=>item.key===key);
    if(!card||card.hidden) return;
    this.setData({orderPreview:card,orderTier:card.tier||1});
  },
  previewTier(e) {
    this.setData({orderTier:Number(e.currentTarget.dataset.tier)});
  },
  closeOrder() {this.setData({orderPreview:null});},
  async browseCrown(e) {
    const current=this.data.crown;
    if(!current||this.data.crownBusy) return;
    const page=Number(e.currentTarget.dataset.page||1);
    const season=e.detail.value!=null?current.seasons[Number(e.detail.value)].id:current.season;
    this.setData({crownBusy:true});
    try {
      const next=await request("/me/crown?season="+season+"&page="+page);
      this.setData({crown:crownView(next,page)});
    } catch(err){ wx.showToast({icon:"none",title:err.message}); }
    finally {this.setData({crownBusy:false});}
  },
  async wearCrown(e) {
    const d=this.data.crown;
    if(!d?.active||this.data.crownBusy||this.data.achievementSaving) return;
    const form={...d.wear,main:d.wear.main||null};
    const key=e.currentTarget.dataset.key;
    const card=d.cards.find(x=>x.key===key);
    if(!key) form.hideCrown=e.detail.value;
    else if(card.primary) form.main=card.selected?null:key;
    else form.extras=card.selected?form.extras.filter(k=>k!==key):[...form.extras,key];
    this.setData({crownBusy:true});
    try {
      await request("/me/crown/display","PUT",form);
      await this.loadAchievementCenter();
    } catch(err){ this.setData({crown:d});wx.showToast({icon:"none",title:err.message}); }
    finally {this.setData({crownBusy:false});}
  },
  async saveAchievementDisplay(change) {
    if (this.data.achievementSaving || !this.data.achievementCenter) return;
    const revision = this.revision;
    const center = this.data.achievementCenter;
    const primary = change.primary || center.primary;
    const hidden = center.displays
      .filter(item => item.key === change.key ? !change.visible : !item.visible)
      .map(item => item.key);
    const previous = center;
    const optimistic = achievementCenter({...center, primary, hidden});
    this.setData({achievementSaving:true,achievementCenter:optimistic});
    try {
      await request("/me/achievements/display", "PUT", {primary, hidden});
      if (revision !== this.revision) return;
      const changed = optimistic.displays.find(item=>item.key===change.key);
      wx.showToast({title:change.primary ? `已选择${optimistic.primaryName}` : `${changed.title}${changed.switchLabel}`});
      await this.loadAchievementCenter();
    } catch(error) {
      if (revision === this.revision) this.setData({achievementCenter:previous});
      wx.showToast({title:error.message,icon:"none"});
    } finally {
      // 页面在请求期间刷新时也要释放本轮保存锁，否则重新进入后控件会一直禁用。
      this.setData({achievementSaving:false});
    }
  },
  selectPrimaryAchievement(event) {
    if(this.data.achievementCenter?.crownBadge?.main) return wx.showToast({title:"请先卸下王冠主成就",icon:"none"});
    const primary = event.currentTarget.dataset.key;
    if (primary === this.data.achievementCenter?.primary) return;
    return this.saveAchievementDisplay({primary});
  },
  toggleAchievementDisplay(event) {
    return this.saveAchievementDisplay({key:event.currentTarget.dataset.key, visible:event.detail.value});
  }
});
