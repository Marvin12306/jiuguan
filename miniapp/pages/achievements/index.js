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
  return {...center, preview, primary, primaryName:primaryAchievements.find(item => item.key === primary).title,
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
      const center = await request("/me/achievements");
      if (revision !== this.revision) return;
      this.setData({achievementError:"", achievementCenter:achievementCenter(center)});
    } catch(error) {
      if (revision === this.revision) this.setData({achievementError:error.message});
    }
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
    const primary = event.currentTarget.dataset.key;
    if (primary === this.data.achievementCenter?.primary) return;
    return this.saveAchievementDisplay({primary});
  },
  toggleAchievementDisplay(event) {
    return this.saveAchievementDisplay({key:event.currentTarget.dataset.key, visible:event.detail.value});
  }
});
