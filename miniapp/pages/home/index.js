const {eventForDisplay}=require("../../event-display");
const {shareLobby} = require("../../share-card");
const { copyGameId, request, sessionKey, saveSession, clearSession, signedIn, takePendingRoute,
  carStatus, eventStatus, beijingTime, openRecruitingCar } = require("../../api");
function metrics(record, countLabel, count, gamesLabel="已确认局数") {
  return [
    { label:"赛季积分", value:record.points },
    { label:"场均分", value:record.games ? (record.points / record.games).toFixed(2) : "—" },
    { label:countLabel, value:count }, { label:gamesLabel, value:record.games }, { label:"第一名次数", value:record.wins },
    { label:"前四次数", value:record.topFour }
  ];
}

Page({
  copyBattleTag(event) { copyGameId(event.currentTarget.dataset.gameId); },
  data:{ tab:"cars", items:[], eventGroups:[], locked:[], busy:false, error:"", profile:null, sessionRetry:false, stats:[], statsIndex:0, seasonIndex:0, seasons:[], statsBusy:false, statsError:"", leaderboardPrivacy:null,privacyBusy:false, webLogin:null,webLoginStatusError:"",webLoginOpen:false,webLoginBusy:false,webLoginError:"", editingId:false,idError:"",idBusy:false, register:false, showPassword:false, needsGameId:false, needsPassword:false, pendingGameId:"", authBusy:false, createBusy:false, canCreateCar:false },
  togglePrivacy() { this.setData({privacyOpen:!this.data.privacyOpen}); },
  // 登录成功后回到被拦下的页面；没有就留在当前页签。
  resumePendingRoute() {
    const route = takePendingRoute();
    if (!route) return false;
    wx.redirectTo({url:route});
    return true;
  },
  onLoad(options) {
    if(["me","events"].includes(options.tab)) this.setData({tab:options.tab});
    // 未登录时只有登录页可看：别的页签被点开也停在登录页。
    this.setData({authed:signedIn()});
  },
  onShareAppMessage() { return shareLobby(this.data.tab); },
  onShow() { this.load(); },
  selectTab(event) { return this.openTab(event.detail); },
  openTab(tab) {
    if (!signedIn() && tab !== "me") {
      this.setData({tab:"me", items:[], eventGroups:[], locked:[], error:"请先登录"});
      return this.load();
    }
    this.setData({ tab, items:[], eventGroups:[], locked:[], error:"" });
    return this.load();
  },
  async load() {
    const revision = this.revision = (this.revision || 0) + 1;
    const authed = signedIn();
    // 未登录时强制停在「我的」页签的登录页，大厅内容一个都不渲染。
    const tab = authed ? this.data.tab : "me";
    // 被门禁挡回登录页时保留「请先登录」的提示，load() 开头的清空会把它冲掉。
    const blocked = !authed && this.data.error === "请先登录";
    this.setData({ busy:true, error:"", sessionRetry:false, authed, tab, canCreateCar:false,
      ...(authed ? {} : {items:[], eventGroups:[], locked:[], lockedError:false}),
      ...(blocked ? {error:"请先登录"} : {}) });
    try {
      if (tab === "me") {
        if (!authed) { this.setData({ profile:null, stats:[], seasons:[], seasonIndex:0, statsBusy:false }); return; }
        const profile=await request("/me");
        if(revision!==this.revision) return;
        this.setData({profile, webLogin:null,webLoginStatusError:"",privacyError:false,leaderboardPrivacy:null, profileMark:Array.from(profile.displayName||"酒")[0], statsError:""});
        this.loadWebLoginStatus(revision);
        request("/me/leaderboard-privacy").then(privacy=>{
          if(revision===this.revision) this.setData({leaderboardPrivacy:privacy});
        }).catch(()=>{if(revision===this.revision) this.setData({privacyError:true});});
        const previous = this.data.seasons[this.data.seasonIndex];
        const selected = previous?.current ? null : previous?.id;
        await this.loadStats(selected, true);
        if (revision !== this.revision) return;
      } else {
        let lockedError=false;
        // 每次进入组队大厅重新取当前账号权限，避免切换账号时沿用上一人的发车入口。
        const [items, locked, account] = await Promise.all([
          request("/" + tab),
          tab === "cars" ? request("/cars/mine/locked").catch(() => {lockedError=true; return [];}) : [],
          tab === "cars" ? request("/me") : null
        ]);
        if (revision !== this.revision) return;
        const statuses = tab === "cars" ? carStatus : eventStatus;
        const cards=items.map(item => ({
          ...(tab==="events" ? eventForDisplay(item) : item),
          label:tab==="events" && item.status==="registration_open" && item.signupOpensAt
            && Date.now()<Date.parse(item.signupOpensAt) ? "待报名" : statuses[item.status] || item.status,
          startsLabel:item.instantEvent && ["registration_open","draw_blocked"].includes(item.status)
            ? "满员自动开赛" : beijingTime(item.startsAt),
          fill:Math.min(100,Math.round(100*(item.memberCount ?? item.confirmed)/item.capacity))
        }));
        const archived = item => ["results_public","completed"].includes(item.status);
        const eventGroups = tab === "events" ? [
          { title:"待开赛与进行中", items:cards.filter(item=>!archived(item)) },
          { title:"成绩已公示与已结束", items:cards.filter(archived) }
        ] : [];
        this.setData({ items:cards, eventGroups, locked, lockedError, canCreateCar:account?.canCreateCar === true });
      }
    } catch (error) {
      if (revision === this.revision) this.setData({ error:error.message, ...(tab === "me" ? { profile:null, sessionRetry:Boolean(wx.getStorageSync(sessionKey)) } : {}) });
    } finally {
      if (revision === this.revision) this.setData({ busy:false });
    }
  },
  async createCar() {
    if(this.data.createBusy) return;
    if(!signedIn()) return this.openTab("me");
    if(this.data.tab!=="cars" || !this.data.canCreateCar) return;
    this.setData({createBusy:true,error:""});
    try {
      const {car}=await request("/cars","POST",{});
      wx.navigateTo({url:"/pages/detail/index?type=cars&id="+car.id+"&suggestReminder=1"});
    } catch(error) {
      if (error.status===401 && !signedIn()) await this.openTab("me");
      else if (error.status===403) this.setData({canCreateCar:false,error:error.message});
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
      const seasons = refreshOptions ? (await request("/me/stats/seasons")).map(row=>({
        ...row, name:row.name+(row.current?" · 当前赛季":"")
      })) : this.data.seasons;
      if (!valid()) return;
      const selected = id || seasons.find(row=>row.current)?.id;
      if (!selected) throw new Error("暂无可用赛季");
      const stats = await request("/me/stats?season="+encodeURIComponent(selected));
      if (!valid()) return;
      const seasonIndex = seasons.findIndex(row=>row.id===selected);
      if (seasonIndex<0) throw new Error("赛季已变化，请重试");
      this.setData({seasons, seasonIndex,
        statsError:"",
        profileOrnaments:stats.achievements?.presentation?.visible===false ? {} : {
          belowMao:!!stats.achievements?.belowMao && !stats.achievements?.hidden?.includes("belowMao"),
          sponsorPlace:stats.achievements?.hidden?.includes("sponsor") ? null : stats.achievements?.sponsorPlace ?? null
        },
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
  retryStats() { return this.loadStats(this.retryStatsId, true); },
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
        if (!this.resumePendingRoute()) await this.load();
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
      if (!this.resumePendingRoute()) await this.load();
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
  async mergeConsent(e) {
    if(this.data.authBusy) return;
    const cancel=e.currentTarget.dataset.mode==="cancel";
    const source=this.data.profile.gameId;
    let target="";
    if(!cancel) {
      const result=await wx.showModal({title:"合并重复账号",editable:true,placeholderText:"要保留的完整网页战网 ID"});
      if(!result.confirm) return;
      target=(result.content||"").trim();
      if(!target||source===target) return wx.showToast({title:"请核对目标战网 ID",icon:"none"});
      const ok=await wx.showModal({title:"确认授权",content:source+" 的微信和战绩将转入 "+target+"，原账号停用。仅限本人账号，另需登录网页授权及管理员核对。"});
      if(!ok.confirm) return;
    }
    this.setData({authBusy:true});
    try {
      await request("/me/merge-consent","POST",{source,target,cancel});
      wx.showToast({title:cancel?"授权已撤销":"已授权，有效期15分钟",icon:"none"});
    } catch(err) { wx.showToast({title:err.message,icon:"none"}); }
    finally { this.setData({authBusy:false}); }
  },
  async logout() {
    try { await request("/auth/logout","POST"); }
    catch (error) { if(error.status!==401) { this.setData({ error:error.message }); return; } }
    await this.forgetSession();
  },
  async forgetSession() {
    clearSession();
    this.setData({privacyOpen:false,editingId:false,webLogin:null,webLoginOpen:false,webLoginError:"",statsIndex:0,seasonIndex:0,seasons:[],stats:[],statsBusy:false});
    this.resetWechatFlow();
    await this.load();
  }
});
