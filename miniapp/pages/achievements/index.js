const {decorateBadges,backgroundChoices,badgeNames}=require("../../ui/achievement-look");
const {request, requireLogin} = require("../../api");
const {apiOrigin}=require("../../config");
const realmNames={
  king:["狮心加冕"],
  kingSlayer:["寒锋出鞘","一剑碎冕","日蚀加冕"],
  throne:["月下孤城","紫晶壁垒","永恒王座"],
  comeback:["烬中火羽","赤凤掠水","浴火重生"],
  topFour:["萤光初绽","碧潭灵鹿","万木鹿冠"],
  runnerUp:["月下启航","双帆竞渡","星鲸逐光"],
  rollerCoaster:["双鲤回旋"],
  allRanks:["满堂金辉"]
};
function achievements(record) {
  if(!record) return [];
  return primaryAchievements.map(item=>{
    const streak=record[item.key];
    const {unlockedAt,current,nextGoal}=streak;
    const levels=[2,3,5].map(goal=>({
      goal,unlocked:goal<=unlockedAt,
      label:goal<=unlockedAt?"已解锁":goal===nextGoal?"下一档":"未解锁"
    }));
    return {...item,...streak,levels,
      ratio:nextGoal?Math.min(100,100*current/nextGoal):100,
      goalText:nextGoal?"距 "+nextGoal+" 连还差 "+Math.max(0,nextGoal-current)+" 局":"已满阶"
    };
  });
}

const sponsorTiers = ["烛龙巡夜","灵狐邀月","锦鲤送灯"].map((name,index)=>({place:index+1,name,
  verse:["一灯起，长街万盏明。","月落檐下，留灯待客。","一尾锦鲤，满河流光。"][index],
  art:apiOrigin?apiOrigin+"/tavern-lantern-"+(index+1)+".jpg":""}));
const primaryAchievements = [
  {key:"wins", title:"连冠", description:"连续第 1 名", kind:"wins"},
  {key:"eighths", title:"连八", description:"连续第 8 名", kind:"eighths"}
];
const displayAchievements = [
  {key:"goldenDriver", title:"黄金车夫", description:"本赛季发车次数最多，并列第一同享。仅日常展示。"},
  {key:"sponsor", title:"赞助商", description:"解锁后可佩戴专属守护灵和灯会背景。"},
  {key:"belowMao", title:"毛之下", description:"同局名次低于小毛大王"}
];

const names=badgeNames;
// 连续成就按本次进度计算差距，赛季最佳只用于判定已解锁的档位。
function crownProgress(data,key,best,goals,tier,active) {
  const {progress:p,reign,mine}=data;
  const unit=key==="topFour"||key==="runnerUp"?"局":"次";
  const now=key==="throne"?(mine?reign.defenses:0):key==="topFour"?p.topFour:key==="runnerUp"?p.seconds:best;
  const continuous=["throne","topFour","runnerUp"].includes(key);
  const record=(continuous?"最佳 ":"累计 ")+best+" "+unit;
  const target=goals[tier];
  const current=Number(now)||0;
  const remaining=Math.max(0,target-current);
  const next=!active?"":!target?"已满阶":key==="throne"&&!mine?"夺冠后卫冕 "+target+" 次":
    continuous?"本次 "+current+"/"+target+"，差 "+remaining+" "+unit:"还差 "+remaining+" 次";
  return {record,next,percent:Math.round(100*Math.min(1,target?(active?current:best)/target:1))};
}
function crownView(d,page=1) {
  if(!d?.enabled) return null;
  const p=d.progress;
  const labels={CLAIM:"登基",DEFEND:"卫冕",TRANSFER:"夺冠",EXPIRE:"到期"};
  const index=d.seasons.findIndex(s=>s.id===d.season);
  const cards=[
    ["kingSlayer","夺走在场王者的王冠",p.takeovers,[1,5,15]],
    ["throne","同一次持冠内连续卫冕，夺冠当局不计",p.bestDefenses,[1,5,10]],
    ["comeback","第八名后下一局夺冠",p.comebacks,[1,5,10]],
    ["topFour","连续进入前四",p.bestTopFour,[5,10,20]],
    ["runnerUp","连续获得第二名",p.bestSeconds,[2,3,5]],
    ["rollerCoaster","第一名后下一局第八",Number(p.rollerCoaster),[]],
    ["allRanks","集齐八个名次",p.rankMask.toString(2).split("1").length-1,[]]
  ].map(([key,rule,value,defaults],i)=>{
    const goals=d.goals?.[key]??defaults;
    const tier=d.tiers[key]||0;
    const hidden=key==="rollerCoaster"&&!tier;
    const unit=["topFour","runnerUp"].includes(key)?"局":"次";
    const levels=goals.map((n,j)=>({tier:j+1,goal:n+" "+unit,name:["Ⅰ","Ⅱ","Ⅲ"][j]+" 阶"}));
    const status=tier?(levels.length?levels[tier-1].name:"已解锁"):"未解锁";
    return {key,hidden,levels,status,tier,primary:i<4,title:hidden?"隐藏成就":names[key],
      rule:hidden?"线索：从云端到谷底，只隔一局。":rule,
      progress:key==="allRanks"?"已集齐 "+value+" / 8 个名次":"",
      meter:levels.length?crownProgress(d,key,value,goals,tier,d.seasons[index]?.active):null,
      selected:d.seasons[index]?.active && (d.wear.main===key||d.wear.extras.includes(key))};
  });
  const [holderName,holderTag]=String(d.reign?.holder||"虚位以待").split(/(?=#\d+$)/);
  return {...d,page,index,cards,holderName,holderTag:holderTag||"",seasonChoices:d.seasons.map(s=>s.name+(s.active?" · 当前":"")),earnedCount:cards.filter(c=>c.tier>0).length,active:d.seasons[index]?.active,seasonName:d.seasons[index]?.name,
    changes:d.changes.map((c,i)=>({...c,i,label:labels[c.kind]})),
    ranks:Array.from({length:8},(_,i)=>({rank:i+1,on:!!(p.rankMask&(1<<i))}))};
}

function achievementCenter(center) {
  const hidden = new Set(center.hidden || []);
  const prefs=center.presentation;
  const action=prefs?.visible===false||prefs?.primaryVisible===false?"选择":"佩戴";
  const primary = primaryAchievements.some(item => item.key === center.primary) ? center.primary : "wins";
  const cards = achievements(center.streaks || center.casual).map(card => ({
    ...card, selected:card.key === primary, action:card.unlockedAt?action:"预选"
  }));
  const sponsor = sponsorTiers.find(tier=>tier.place===center.sponsorPlace);
  const displays = displayAchievements.map(item => {
    const unlocked = item.key === "goldenDriver" ? Boolean(center.goldenDriver)
      : item.key === "sponsor" ? !!sponsor : Boolean(center.belowMao);
    const visible = !hidden.has(item.key);
    const status = item.key==="sponsor" && sponsor ? sponsor.name : unlocked ? "已解锁" : "未解锁";
    return {...item, unlocked, visible, status,
      switchLabel:visible && prefs?.visible===false ? "已保留" : (unlocked ? "已" : "解锁后") + (visible ? "开启" : "隐藏")};
  });
  const preview = {
    background:prefs?.background,
    wins:primary === "wins" ? cards[0].unlockedAt : 0,
    eighths:primary === "eighths" ? cards[1].unlockedAt : 0,
    goldenDriver:center.goldenDriver && !hidden.has("goldenDriver"),
    sponsorPlace:hidden.has("sponsor") ? null : sponsor?.place ?? null,
    belowMao:center.belowMao && !hidden.has("belowMao")
  };
  const badge=center.crownBadge;
  preview.crown=badge?.king || Object.keys(badge?.medals||{}).length ? badge : null;
  if(preview.crown?.main) {preview.wins=0;preview.eighths=0;cards.forEach(c=>c.selected=false);}
  const worn=!!(preview.crown?.main||preview.wins||preview.eighths);
  const primaryName=names[preview.crown?.main||primary];
  if(prefs?.primaryVisible===false) {
    preview.wins=0;
    preview.eighths=0;
    if(badge?.main) {
      const medals={...badge.medals};
      delete medals[badge.main];
      preview.crown={...badge,main:null,medals};
    }
  }
  const shown=decorateBadges(prefs?.visible===false?{}:preview,true);
  const canCompare=!!shown.goldenDriver;
  const event=canCompare?decorateBadges({...preview,goldenDriver:false},true):shown;
  const eventScene=event.scene;
  const sampleMode=canCompare && center.sampleMode==="event"?"event":"daily";
  const sceneCaption=prefs?.visible===false?"对外仅显示名字，王冠记录匿名":
    shown.scene!==eventScene?"日常 · "+names[shown.scene]+"　赛事 · "+names[eventScene]:
    shown.scene==="none"?"无成就背景":"当前背景 · "+names[shown.scene];
  const options=backgroundChoices(center.crownTiers,prefs?.background,sponsor?.place);
  const selection=Math.max(0,options.findIndex(item=>item.key===prefs?.background));
  const primaryStatus=prefs?.visible===false?"全部已隐藏":prefs?.primaryVisible===false?
    primaryName+"已隐藏":(worn?"已佩戴 ":"已预选 ")+primaryName;
  return {...center, canCompare, sampleMode, preview:sampleMode==="event"?event:shown, primary, worn, primaryName, primaryStatus, sceneCaption, sceneParts:sceneCaption.split("　"), options,selection,
    cards, displays, sponsorTiers, spiritPlace:sponsor?.place||1, earnedCount:displays.filter(item=>item.unlocked).length};
}

Page({
  data:{section:"",appearanceOpen:false,crownBusy:false,achievementCenter:null, achievementSaving:false, achievementError:"", displayName:"", openGuide:"sponsor", spiritPreview:0},
  selectSection(event) {
    const section=event.currentTarget.dataset.section;
    if(this.data.crownBusy||this.data.achievementSaving||!["streaks","extras","crown"].includes(section)) return;
    if(section==="crown"&&!this.data.crown) return;
    this.setData({section});
  },
  toggleAppearance() {
    const appearanceOpen=!this.data.appearanceOpen;
    const center=this.data.achievementCenter;
    if(!appearanceOpen&&center?.sampleMode==="event") {
      this.setData({appearanceOpen,achievementCenter:achievementCenter({...center,sampleMode:"daily"})});
    } else this.setData({appearanceOpen});
  },
  switchWearMode(event) {
    const sampleMode=event.currentTarget.dataset.mode;
    const center=this.data.achievementCenter;
    if(!center?.canCompare||!this.data.appearanceOpen||this.data.achievementSaving||this.data.crownBusy) return;
    if(!["daily","event"].includes(sampleMode)||center.sampleMode===sampleMode) return;
    this.setData({achievementCenter:achievementCenter({...center,sampleMode})});
  },
  selectSpirit(event) {
    const place=Number(event.currentTarget.dataset.place);
    if([1,2,3].includes(place)) this.setData({spiritPreview:place});
  },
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
      center.crownTiers=info?.tiers;
      center.history=(center.history||[]).map(row=>decorateBadges(row,true));
      center.crownSeason=info?.goals?info.season:null;
      if (revision !== this.revision) return;
      const crown=crownView(info);
      let section=this.data.section||(crown?"crown":"streaks");
      if(!crown&&section==="crown") section="streaks";
      this.setData({achievementError:"",section,crown,achievementCenter:achievementCenter(center)});
    } catch(error) {
      if (revision === this.revision) this.setData({achievementError:error.message});
    }
  },
  previewStreak(e) {
    if(this.data.crownBusy||this.data.achievementSaving) return;
    const {key,tier}=e.currentTarget.dataset;
    const card=this.data.achievementCenter?.cards.find(item=>item.key===key);
    if(!card?.levels.some(level=>level.goal===Number(tier))) return;
    // The gallery uses independent state and never changes the equipped primary.
    this.setData({orderPreview:{...card,streak:true},orderTier:Number(tier)});
  },
  previewOrder(e) {
    if(this.data.crownBusy) return;
    const key=e.currentTarget.dataset.key;
    const card=key==="king"?{key,title:"酒馆之王",rule:"王冠无主时，首个有效局的第一名登基。王者在桌时，夺得第一名即可加冕或卫冕。",tier:1,levels:[]}:
      this.data.crown?.cards.find(item=>item.key===key);
    if(!card||card.hidden) return;
    // Keep the lion and its matching lights together across independent web releases.
    const panorama=apiOrigin&&key!=="king"?apiOrigin+"/tavern-realm-"+key+(["comeback","kingSlayer","throne","runnerUp","topFour"].includes(key)?"-atlas":"")+".jpg":"";
    this.setData({orderPreview:{...card,effects:realmNames[key],panorama},orderTier:card.tier||1});
  },
  previewTier(e) {
    const tier=Number(e.currentTarget.dataset.tier);
    const preview=this.data.orderPreview;
    if(!preview?.levels?.some(level=>(preview.streak?level.goal:level.tier)===tier)) return;
    this.setData({orderTier:tier});
  },
  closeOrder() {this.setData({orderPreview:null});},
  async browseCrown(e) {
    const current=this.data.crown;
    if(!current||this.data.crownBusy||this.data.achievementSaving) return;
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
    if(key&&!card?.tier) return;
    if(!key) form.hideCrown=!e.detail.value;
    else if(card.primary) form.main=card.selected?null:key;
    else form.extras=card.selected?form.extras.filter(k=>k!==key):[...form.extras,key];
    this.setData({crownBusy:true});
    try {
      await request("/me/crown/display","PUT",form);
      await this.loadAchievementCenter();
    } catch(err){ this.setData({crown:d});wx.showToast({icon:"none",title:err.message}); }
    finally {this.setData({crownBusy:false});}
  },
  async changePresentation(event) {
    const before=this.data.achievementCenter;
    if(!before?.presentation||this.data.achievementSaving||this.data.crownBusy) return;
    const revision=this.revision;
    const key=event.currentTarget.dataset.pref;
    const value=key==="background"?before.options[Number(event.detail.value)]?.key:event.detail.value;
    if(!["visible","primaryVisible","background"].includes(key)||value==null||value===before.presentation[key]) return;
    const next=achievementCenter({...before,presentation:{...before.presentation,[key]:value}});
    this.setData({achievementSaving:true,achievementCenter:next});
    try {
      await request("/me/achievements/presentation","PUT",{[key]:value});
      if(revision!==this.revision) return;
      wx.showToast({title:"展示设置已保存"});
      if(key==="visible"&&this.data.crown) await this.loadAchievementCenter();
    } catch(err) {
      if(revision!==this.revision) return;
      this.setData({achievementCenter:before});
      wx.showToast({title:err.message,icon:"none"});
    } finally {
      this.setData({achievementSaving:false});
    }
  },
  async saveAchievementDisplay(change) {
    if (this.data.achievementSaving || this.data.crownBusy || !this.data.achievementCenter) return;
    const revision = this.revision;
    const center = this.data.achievementCenter;
    const primary = change.primary || center.primary;
    const hidden = center.displays
      .filter(item => item.key === change.key ? !change.visible : !item.visible)
      .map(item => item.key);
    const previous = center;
    const form={primary,hidden};
    let crownBadge=center.crownBadge;
    if(change.primary && crownBadge?.main) {
      if(!center.crownSeason) return wx.showToast({title:"请先卸下王冠主成就",icon:"none"});
      form.replaceCrownSeason=center.crownSeason;
      const medals={...crownBadge.medals};
      delete medals[crownBadge.main];
      crownBadge={...crownBadge,medals,main:null};
    }
    const optimistic = achievementCenter({...center, primary, hidden, crownBadge});
    this.setData({achievementSaving:true,achievementCenter:optimistic});
    try {
      await request("/me/achievements/display", "PUT", form);
      if (revision !== this.revision) return;
      const changed = optimistic.displays.find(item=>item.key===change.key);
      const hiddenDisplay=optimistic.presentation?.visible===false ||
        (change.primary && optimistic.presentation?.primaryVisible===false);
      if(hiddenDisplay) wx.showToast({title:"偏好已保存，暂未公开",icon:"none"});
      else wx.showToast({title:change.primary ? optimistic.primaryStatus : `${changed.title}${changed.switchLabel}`});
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
    if (!primaryAchievements.some(item=>item.key===primary)) return;
    if (primary === this.data.achievementCenter?.primary && !this.data.achievementCenter?.crownBadge?.main) return;
    return this.saveAchievementDisplay({primary});
  },
  toggleAchievementDisplay(event) {
    return this.saveAchievementDisplay({key:event.currentTarget.dataset.key, visible:event.detail.value});
  }
});
