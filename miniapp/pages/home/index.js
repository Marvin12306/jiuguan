const {shareLobby} = require("../../share-card");
const { copyGameId, request, sessionKey, saveSession, clearSession, carStatus, eventStatus, beijingTime, openRecruitingCar } = require("../../api");
function metrics(record, countLabel, count, gamesLabel="已确认局数") {
  return [
    { label:countLabel, value:count }, { label:"累计积分", value:record.points },
    { label:"场均分", value:record.games ? (record.points / record.games).toFixed(2) : "—" },
    { label:gamesLabel, value:record.games }, { label:"第一名次数", value:record.wins },
    { label:"前四次数", value:record.topFour }
  ];
}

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
  const displays = displayAchievements.map(item => {
    const unlocked = item.key === "goldenDriver" ? Boolean(center.goldenDriver)
      : item.key === "sponsor" ? center.sponsorPlace != null : Boolean(center.belowMao);
    return {...item, unlocked, visible:!hidden.has(item.key)};
  });
  return {...center, primary, primaryName:primaryAchievements.find(item => item.key === primary).title,
    cards, displays};
}

Page({
  copyBattleTag(event) { copyGameId(event.currentTarget.dataset.gameId); },
  data:{ tab:"cars", items:[], eventGroups:[], locked:[], busy:false, error:"", profile:null, sessionRetry:false, stats:[], statsIndex:0, seasonIndex:0, seasons:[], statsBusy:false, statsError:"", leaderboardPrivacy:null,privacyBusy:false, webLogin:null,webLoginStatusError:"",webLoginOpen:false,webLoginBusy:false,webLoginError:"", editingId:false,idError:"",idBusy:false, register:false, showPassword:false, needsGameId:false, needsPassword:false, pendingGameId:"", authBusy:false, createBusy:false },
  async toggleAchievementCenter() {
    if (this.data.achievementCenterOpen) {
      this.setData({achievementCenterOpen:false, achievementCenter:null});
      return;
    }
    this.setData({achievementCenterOpen:true, achievementError:""});
    await this.loadAchievementCenter();
  },
  async loadAchievementCenter() {
    const revision = this.revision;
    try {
      const center = await request("/me/achievements");
      if (revision !== this.revision || !this.data.achievementCenterOpen) return;
      this.setData({achievementError:"", achievementCenter:achievementCenter(center)});
    } catch(error) {
      if (revision === this.revision && this.data.achievementCenterOpen) this.setData({achievementError:error.message});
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
    this.setData({achievementSaving:true});
    try {
      await request("/me/achievements/display", "PUT", {primary, hidden});
      if (revision !== this.revision) return;
      this.setData({achievementCenter:optimistic,
        belowMao:!!optimistic.belowMao && !hidden.includes("belowMao")});
      wx.showToast({title:change.primary ? `已展示${optimistic.primaryName}` : `${displayAchievements.find(item => item.key === change.key).title}已${change.visible ? "展示" : "隐藏"}`});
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
  },
  onLoad(options) { if(["me","events"].includes(options.tab)) this.setData({tab:options.tab}); },
  onShareAppMessage() { return shareLobby(this.data.tab); },
  onShow() { this.load(); },
  selectTab(event) { return this.openTab(event.detail); },
  openTab(tab) {
    this.setData({ tab, items:[], eventGroups:[], locked:[], error:"", achievementCenterOpen:false, achievementCenter:null });
    return this.load();
  },
  async openCarLogin() {
    await this.openTab("me");
    if (this.data.tab==="me" && !wx.getStorageSync(sessionKey))
      this.setData({error:"登录后可以发起约局"});
  },
  async load() {
    const revision = this.revision = (this.revision || 0) + 1;
    const tab = this.data.tab;
    const signedIn = Boolean(wx.getStorageSync(sessionKey));
    this.setData({ busy:true, error:"", sessionRetry:false });
    try {
      if (tab === "me") {
        if (!signedIn) { this.setData({ profile:null, stats:[], seasons:[], seasonIndex:0, statsBusy:false, achievementCenterOpen:false, achievementCenter:null }); return; }
        const profile=await request("/me");
        if(revision!==this.revision) return;
        this.setData({profile, webLogin:null,webLoginStatusError:"",leaderboardPrivacy:null, profileMark:Array.from(profile.displayName||"酒")[0], statsError:""});
        this.loadWebLoginStatus(revision);
        request("/me/leaderboard-privacy").then(privacy=>{
          if(revision===this.revision) this.setData({leaderboardPrivacy:privacy});
        }).catch(()=>{});
        const selected = this.data.seasons[this.data.seasonIndex]?.id || "all";
        await this.loadStats(selected, true);
        if (revision !== this.revision) return;
        if (this.data.achievementCenterOpen) this.loadAchievementCenter();
      } else {
        const items = await request("/" + tab);
        const locked = tab === "cars" && signedIn ? await request("/cars/mine/locked").catch(() => []) : [];
        if (revision !== this.revision) return;
        const statuses = tab === "cars" ? carStatus : eventStatus;
        const cards=items.map(item => ({ ...item, label:tab==="events"&&item.status==="registration_open"&&item.signupOpensAt&&Date.now()<Date.parse(item.signupOpensAt)?"待报名":statuses[item.status] || item.status, startsLabel:item.instantEvent&&["registration_open","draw_blocked"].includes(item.status)?"满员自动开赛":beijingTime(item.startsAt), fill:Math.min(100,Math.round(100*(item.memberCount ?? item.confirmed)/item.capacity)) }));
        const archived = item => ["results_public","completed"].includes(item.status);
        const eventGroups = tab === "events" ? [
          { title:"待开赛与进行中", items:cards.filter(item=>!archived(item)) },
          { title:"成绩已公示与已结束", items:cards.filter(archived) }
        ] : [];
        this.setData({ items:cards, eventGroups, locked });
      }
    } catch (error) {
      if (revision === this.revision) this.setData({ error:error.message, ...(tab === "me" ? { profile:null, sessionRetry:Boolean(wx.getStorageSync(sessionKey)) } : {}) });
    } finally {
      if (revision === this.revision) this.setData({ busy:false });
    }
  },
  async createCar() {
    if(this.data.createBusy) return;
    if(!wx.getStorageSync(sessionKey)) return this.openCarLogin();
    this.setData({createBusy:true,error:""});
    try {
      const {car}=await request("/cars","POST",{});
      wx.navigateTo({url:"/pages/detail/index?type=cars&id="+car.id+"&suggestReminder=1"});
    } catch(error) {
      if (error.status===401 && !wx.getStorageSync(sessionKey)) await this.openCarLogin();
      else if(!openRecruitingCar(error)) this.setData({error:error.message});
    } finally {this.setData({createBusy:false});}
  },
  showPasswordForm() { this.setData({showPassword:!this.data.showPassword,register:false,error:""}); },
  async updateLeaderboardPrivacy(event) {
    if(this.data.privacyBusy || !this.data.leaderboardPrivacy) return;
    const previous=this.data.leaderboardPrivacy;
    const anonymous=event.detail.value;
    const revision=this.revision;
    this.setData({privacyBusy:true,leaderboardPrivacy:{anonymous}});
    try {
      await request("/me/leaderboard-privacy","PUT",{anonymous});
      wx.showToast({title:"设置已保存"});
    } catch(error) {
      if(revision===this.revision) this.setData({leaderboardPrivacy:previous});
      wx.showToast({title:error.message,icon:"none"});
    } finally {
      this.setData({privacyBusy:false});
    }
  },
  async loadStats(id, refreshOptions=false) {
    const revision = this.revision;
    const attempt = this.statsAttempt = (this.statsAttempt || 0) + 1;
    const valid = () => revision === this.revision && attempt === this.statsAttempt;
    this.retryStatsId = id;
    this.setData({statsBusy:true,statsError:""});
    try {
      const [stats, list] = await Promise.all([
        request("/me/stats?season="+encodeURIComponent(id)),
        refreshOptions ? request("/seasons").catch(()=>null) : null
      ]);
      if (!valid()) return;
      const seasons = list ? [{id:"all",name:"全部累计"}, ...list.map(row=>({
        id:String(row.id),name:row.endsAt==null?"当前赛季 · "+row.name:row.name
      }))] : this.data.seasons.length ? this.data.seasons : [{id:"all",name:"全部累计"}];
      const seasonIndex = seasons.findIndex(row=>row.id===id);
      if (seasonIndex<0) throw new Error("赛季已变化，请重试");
      this.setData({seasons, seasonIndex,
        statsError:refreshOptions && !list ? "赛季列表加载失败" : "",
        ...(refreshOptions ? {belowMao:!!stats.achievements?.belowMao && !stats.achievements?.hidden?.includes("belowMao")} : {}),
        stats:[
          {title:"日常车队",games:stats.casual.games,metrics:metrics(stats.casual,"发车次数",stats.carsHosted,"对局次数")},
          {title:"赛事战绩",games:stats.competition.games,metrics:metrics(stats.competition,"参赛场次",stats.eventsPlayed)}
        ]});
    } catch(error) {
      if (valid()) this.setData({statsError:error.message || "战绩加载失败"});
    } finally {
      if (valid()) this.setData({statsBusy:false});
    }
  },
  retryStats() { return this.loadStats(this.retryStatsId || "all", true); },
  selectStatsSeason(event) {
    const index = Number(event.detail.value);
    const choice = this.data.seasons[index];
    if (!choice || this.data.statsBusy || index===this.data.seasonIndex) return;
    return this.loadStats(choice.id);
  },
  selectStats(event) { this.setData({statsIndex:Number(event.currentTarget.dataset.index)}); },
  toggleEditId() { this.setData({editingId:!this.data.editingId,idError:""}); },
  resetWechatFlow() { this.setData({needsGameId:false,needsPassword:false,pendingGameId:"",error:""}); },
  async wechatLogin(event) {
    if(this.data.authBusy) return;
    const fields=event.detail?.value;
    const finishingSignup=this.data.needsGameId&&!this.data.needsPassword;
    const gameId=this.data.needsPassword?this.data.pendingGameId:fields?.gameId?.trim();
    if(this.data.needsGameId&&!gameId) {this.setData({error:"请填写完整的战网 ID"});return;}
    if(this.data.needsPassword&&!fields?.password) {this.setData({error:"请输入原账号密码"});return;}
    this.setData({authBusy:true,error:""});
    try {
      const {code}=await wx.login();
      if(!code) throw new Error("无法获取微信登录凭证");
      const response=await request("/auth/wechat","POST",{code,...(gameId?{gameId}:{}),...(fields?.password?{password:fields.password}:{})});
      if(response.needsGameId) {
        this.setData({needsGameId:true});
      } else if(response.needsPassword) {
        this.setData({needsPassword:true,pendingGameId:gameId});
      } else {
        saveSession(response.token,true);
        this.promptWebLogin=finishingSignup;
        this.setData({needsGameId:false,needsPassword:false,pendingGameId:"",showPassword:false});
        await this.load();
      }
    } catch(error) { this.setData({error:error.message||"微信登录失败"}); }
    finally { this.setData({authBusy:false}); }
  },
  changePendingGameId() { this.setData({needsPassword:false,pendingGameId:"",error:""}); },
  toggleRegistration() { this.setData({ register:!this.data.register, error:"" }); },
  async authenticate(event) {
    if (this.data.busy||this.data.authBusy) return;
    const { username, password, gameId } = event.detail.value;
    if(!username.trim()||!password||(this.data.register&&!gameId?.trim())) {
      this.setData({error:"请填写完整的账号信息"});
      return;
    }
    this.setData({authBusy:true,error:""});
    try {
      if (this.data.register) await request("/auth/register","POST",{ username,password,gameId:gameId.trim() });
      const { token } = await request("/auth/login","POST",{ username,password });
      saveSession(token);
      this.setData({showPassword:false,register:false,needsGameId:false,needsPassword:false,pendingGameId:""});
      await this.load();
    } catch (error) { this.setData({error:error.message}); }
    finally { this.setData({authBusy:false}); }
  },
  async updateGameId(event) {
    if(this.data.idBusy) return;
    this.setData({idBusy:true,idError:""});
    try {
      await request("/me/game-id","PUT",{ gameId:event.detail.value.gameId.trim() });
      this.setData({editingId:false});
      wx.showToast({title:"战网 ID 已保存"});
      await this.load();
    } catch (error) { this.setData({idError:error.message}); }
    finally { this.setData({idBusy:false}); }
  },
  async loadWebLoginStatus(revision=this.revision) {
    this.setData({webLoginStatusError:""});
    try {
      const webLogin=await request("/me/web-login");
      if(revision!==this.revision) return;
      const webLoginOpen=!webLogin.enabled&&(this.promptWebLogin||this.data.webLoginOpen);
      this.promptWebLogin=false;
      this.setData({webLogin,webLoginOpen});
    } catch(error) {
      if(revision===this.revision) this.setData({webLoginStatusError:error.message});
    }
  },
  retryWebLoginStatus() { return this.loadWebLoginStatus(); },
  toggleWebLogin() {
    if(!this.data.webLoginBusy) this.setData({webLoginOpen:!this.data.webLoginOpen,webLoginError:""});
  },
  async enableWebLogin(event) {
    if(this.data.webLoginBusy) return;
    const {password="",confirmation=""}=event.detail.value;
    if(password.length<10||password!==confirmation) {
      this.setData({webLoginError:password.length<10?"密码至少需要 10 个字符":"两次输入的密码不一致"});
      return;
    }
    this.setData({webLoginBusy:true,webLoginError:""});
    try {
      const webLogin=await request("/me/web-login","POST",{password});
      this.setData({webLogin,webLoginOpen:false});
      wx.showToast({title:"网页登录已开通"});
    } catch(error) { this.setData({webLoginError:error.message}); }
    finally { this.setData({webLoginBusy:false}); }
  },
  async logout() {
    try { await request("/auth/logout","POST"); }
    catch (error) { if(error.status!==401) { this.setData({ error:error.message }); return; } }
    await this.forgetSession();
  },
  async forgetSession() {
    clearSession();
    this.setData({editingId:false,webLogin:null,webLoginOpen:false,webLoginError:"",statsIndex:0,seasonIndex:0,seasons:[],stats:[],statsBusy:false});
    this.resetWechatFlow();
    await this.load();
  }
});
