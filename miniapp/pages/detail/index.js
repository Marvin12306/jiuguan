const {historyGroups,liveRanking,tableLabel}=require("./standings");
const registrationNotice = {
  "intro": "请在报名之前阅读以下须知，确认能按赛程参赛后再报名。",
  "sections": [
    {"title": "正式报名与候补", "paragraphs": ["提交报名后，请查看页面显示的是「已报名」还是「候补中」。候补选手请留意赛事页面和群内通知，确认补位后再按通知入桌。"]},
    {"title": "赛程与分桌", "paragraphs": ["报名截止时间、开赛时间和赛制以赛事详情页为准。分桌公布后，请查看自己的轮次和桌号，提前上线联系同桌。对局局数、积分、晋级人数及同分判定按本场赛制执行。"]},
    {"title": "弃权与比赛纪律", "paragraphs": [
      "<strong>如临时无法参赛，请尽早在赛事页提交弃权，或联系主办方。已分桌后需要换人，由主办方安排补位，请勿私下换人。</strong>",
      "<strong>任一轮比赛进行期间，严禁无故中途退赛。</strong> 如遇断线、身体不适或其他突发情况，请尽快联系本桌队长或主办方说明。<strong>经主办方核实为无故中途退赛的，将封禁其平台账号，并移出赛事群聊。</strong>"
    ]},
    {"title": "成绩登记与确认", "paragraphs": ["每局结束后，请在赛事页登记实际名次。选手可填写自己的名次，本桌队长可协助本桌选手填写、更正或取消名次。全桌名次填齐后，由队长或赛事管理人员确认。如有争议，请在确认前提出。"]},
    {"title": "奖金与奖品", "paragraphs": ["如赛事设有奖金或奖品，以赛事页公示的奖励方案为准。主办方按公示方案线下发放，平台登记奖励分配和发放状态。"]}
  ]
};
const {shareDetail, shareLobby} = require("../../share-card");
const {watchScores, versionedRefresh} = require("../../score-sync");
const Dialog = require("../../vendor/vant/dialog/dialog").default;
const { copyGameId, request, sessionKey, carStatus, eventStatus, beijingTime, openRecruitingCar } = require("../../api");
const ranks=[1,2,3,4,5,6,7,8];
const rankButtons=(selected,occupied)=>ranks.map(rank=>({rank,selected:selected===rank,blocked:occupied.includes(rank)}));
function confirmAction({title,content,confirmText="确认",cancelText="取消",danger=false}) {
  return Dialog.confirm({
    title,message:content,confirmButtonText:confirmText,cancelButtonText:cancelText,
    confirmButtonColor:danger?"#ffc3ba":"#ffdb9d",cancelButtonColor:"#ebdbe5",
    messageAlign:"left",closeOnClickOverlay:false,
    customStyle:"color:#fff1df;--dialog-border-radius:18px;--dialog-background-color:#292031;"
      +"--dialog-has-title-message-text-color:#e4d3df;--button-default-background-color:#302436;"
      +"--button-default-height:46px;--button-default-border-color:#61485c;"
  }).then(()=>true,()=>false);
}
Page({
  copyBattleTag(event) { copyGameId(event.currentTarget.dataset.gameId); },
  data:{ registrationNotice, showRegistrationNotice:false, busy:false,error:"",record:null,desks:[],results:[],rounds:[],members:[],kind:"",button:"",carScores:[],carActions:[],selectedRow:"",rankError:"",history:[],scoreLoadError:"",showFinalScores:false,openHistory:"",showRoster:false,registrations:[],reminder:null,reminderBusy:false,reminderError:"",reminderAuthorized:false,reminderHint:"",showInvite:false,inviteBusy:false },
  onLoad(options) {
    if (!["cars","events"].includes(options.type) || !/^\d+$/.test(options.id || "")) {
      this.setData({ error:"记录地址无效" }); return;
    }
    this.path = "/" + options.type + "/" + options.id;
    this.suggestReminderOnShow = options.type === "cars" && options.suggestReminder === "1";
    this.setData({ kind:options.type });
  },
  async onShow() {
    if (!this.path) return;
    const generation = this.visibilityGeneration = (this.visibilityGeneration || 0)+1;
    this.stopScoreWatch?.();
    const suggestReminder = this.suggestReminderOnShow;
    this.suggestReminderOnShow = false;
    this.pendingReminderSuggestion = Boolean(suggestReminder);
    const available = () => generation===this.visibilityGeneration && !this.pendingReminderSuggestion && !this.data.busy
      && !this.detailLoading && !this.data.reminderBusy && !this.data.inviteBusy;
    const refresh = () => available() ? this.load(true) : false;
    const sync = versionedRefresh(() => request(this.path+"/refresh-version"),refresh);
    this.stopScoreWatch = watchScores(this.path, pushed => available() ? sync(pushed) : false);
    await this.load();
    // 带参进来（建车后跳转）时必定建议；其余情况对未订阅且可订阅的用户主动建议一次，
    // 同一个车队/赛事只弹一次。join/registration 成功后自己会调用 suggestReminder(true)，不经过这里。
    await this.reminderLoad;
    if (generation===this.visibilityGeneration) {
      if (suggestReminder) this.pendingReminderSuggestion = false;
      this.suggestReminder(Boolean(suggestReminder));
    }
  },
  onHide() {
    this.visibilityGeneration++;
    this.stopScoreWatch?.();
    this.stopScoreWatch = null;
  },
  onUnload() { this.onHide(); },
  onShareAppMessage() {
    const {kind,record,shareable,canShare}=this.data;
    return record && shareable ? shareDetail(kind,record,canShare) : shareLobby(kind);
  },
  async load(background=false) {
    if(!this.path) return;
    background=background===true;
    const revision=this.detailRevision=(this.detailRevision||0)+1;
    this.detailLoading=true;
    if(!background) this.setData({ busy:true,error:"" });
    const signedIn = Boolean(wx.getStorageSync(sessionKey));
    try {
      const isCar = this.data.kind === "cars";
      const [detail,scores,me] = await Promise.all([
        request(this.path),
        isCar ? null : request(this.path+"/scores").then(board=>({board}),error=>({error})),
        signedIn ? request("/me") : null
      ]);
      const board = scores?.board;
      const scoreLoadError = scores?.error?.message || "";
      const record = isCar ? detail.car : detail.event;
      const showFinalScores = !isCar && ["results_public","completed"].includes(record.status);
      const joined = isCar ? detail.members.some(member => member.id === me?.id) :
        ["confirmed","waitlisted"].includes(detail.myRegistration);
      const pending = !isCar && record.status==="registration_open" && record.signupOpensAt && Date.now()<Date.parse(record.signupOpensAt);
      const eventOpen=!isCar && record.status==="registration_open" && !pending && Date.now()<Date.parse(record.signupClosesAt);
      const canJoin = isCar ? record.status === "recruiting" && !joined && record.memberCount < record.capacity :
        eventOpen && !joined;
      const captain=isCar && record.captainId===me?.id;
      const round=detail.currentRound;
      const carScores=(detail.scores || []).map(score=>({...score,
        options:rankButtons(score.rank,detail.scores.filter(other=>other.playerId!==score.playerId).map(other=>other.rank))}));
      const activeCar=isCar && ["recruiting","locked"].includes(record.status);
      const deferLeave=!!(isCar&&joined&&!captain&&detail.scoringEnabled&&round?.status==="open");
      const myScore=carScores.find(score=>score.playerId===me?.id);
      const leaveBlocked=deferLeave&&!myScore?.rank;
      const hasDepartures=round?.status==="open"&&carScores.some(score=>score.leaving);
      const carActions=[];
      if(activeCar && captain) {
        if(!hasDepartures) carActions.push({key:"lock",label:record.status==="locked"?"重新招募":"锁车"});
        if(detail.scoringEnabled && round.status==="confirmed") carActions.push({key:"next",label:"开始下一局"});
        if(detail.scoringEnabled && round.status==="open") carActions.push({key:"confirm",label:"确认本局",disabled:carScores.length!==8||carScores.some(score=>!score.rank)});
        if(!detail.scoringEnabled || round.status==="confirmed") carActions.push({key:"disband",label:"解散车队"});
      } else if(activeCar && joined && !leaveBlocked) carActions.push({key:"leave",label:deferLeave?"下车":"退出约局"});
      const results=(board?.results || []).map(row=>({...row,mine:row.playerId===me?.id}));
      const finalTeams=(detail.teamStandings || []).filter(row=>row.advanced==null);
      const legacyTeams=new Map((detail.teams || []).flatMap(team=>team.members.map(name=>[name,team.name])));
      const teamsByName=new Map(finalTeams.map((team,index)=>[team.name,{...team,place:index+1,members:[]}]));
      const unassigned=[];
      for (const row of results) {
        const team=teamsByName.get(row.teamName ?? legacyTeams.get(row.name));
        (team?.members ?? unassigned).push(row);
      }
      const achievementBadges = detail.achievementBadges || {};
      const achievementThemes = Object.fromEntries(Object.entries(achievementBadges).map(([id, badges]) => {
        const trim = badges.goldenDriver ? " achievement-driver-trim" : "";
        if (badges.eighths) {
          const theme = badges.wins || badges.goldenDriver ? "achievement-dual" : "achievement-purple";
          return [id,`${theme} achievement-stars achievement-stars-${badges.eighths}${trim}`];
        }
        if (badges.wins) return [id,`achievement-gold achievement-crown achievement-crown-${badges.wins}${trim}`];
        return [id,badges.goldenDriver ? "achievement-driver" : ""];
      }));
      if(revision!==this.detailRevision || (background&&this.data.busy)) return false;
      if(!scoreLoadError) this.scoreHistory=historyGroups(board?.history);
      const nextStage=board?.stageNo||0;
      const tableChanged=!isCar&&!!board&&this.data.desks.some(old=>{
        const current=board.desks.find(d=>d.id===old.id);
        return !current||current.nextGame!==old.nextGame||current.myTable!==old.myTable;
      });
      this.setData({
        ...(tableChanged?{selectedRow:"",rankError:""}:{}),
        achievementBadges, achievementThemes, carScores,carActions,round,carScoring:detail.scoringEnabled,
        automaticallyDisbanded:detail.automaticallyDisbanded,leaveBlocked,
        autoConfirmLabel:detail.autoConfirmAt?beijingTime(detail.autoConfirmAt).replace(" 开打",""):"",
        autoConfirmedAndDisbanded:detail.autoConfirmedAndDisbanded,
        carReported:carScores.filter(score=>score.rank).length,
        canInvite:captain && record.status==="recruiting" && record.memberCount<record.capacity,
        shareable:!["cancelled","disbanded"].includes(record.status),
        canShare:isCar ? record.status==="recruiting" && record.memberCount<record.capacity :
          eventOpen,
        canEditCar:!!(activeCar && joined && detail.scoringEnabled && round.status==="open"),
        canWithdraw:!isCar&&joined&&["registration_open","drawn","running","draw_blocked"].includes(record.status),
        withdrawLabel:eventOpen?"取消报名":"弃权",
        organizer:board?.organizer || false,checkThreshold:board?.checkThreshold||null,
        record,registrationPending:!!pending,label:pending?"待报名":(isCar ? carStatus : eventStatus)[record.status] || record.status,
        teamLabels:Object.fromEntries((detail.teams||[]).flatMap((team,i)=>team.members.map(name=>[name,{name:team.name,tone:i%4}]))),
        teamStandings:(detail.teamStandings||[]).filter(row=>row.advanced != null)
          .map(row=>({...row,key:row.round+"-"+row.name})), teams:detail.teams||[], joinableTeams:(detail.teams||[]).filter(team=>team.members.length<record.teamSize),
        createTeam:canJoin && record.teamMode==="free" && (detail.teams||[]).length<record.capacity/record.teamSize,
        teamSignup:canJoin && record.teamMode==="free",
        teamIndex:background ? Math.min(this.data.teamIndex||0,Math.max(0,(detail.teams||[]).filter(team=>team.members.length<record.teamSize).length-1)) : 0,
        signupOpenLabel:isCar?"":record.signupOpensAt?beijingTime(record.signupOpensAt).replace(" 开打",""):"发布即开放",
        startsLabel:record.instantEvent&&["registration_open","draw_blocked"].includes(record.status)?"满员自动开赛":beijingTime(record.startsAt),
        registrations:isCar?[]:[
          {title:"正式报名",people:(detail.registrants||[]).filter(person=>person.status==="confirmed")},
          {title:"候补",people:(detail.registrants||[]).filter(person=>person.status==="waitlisted")},
          {title:"弃权",people:(detail.registrants||[]).filter(person=>person.status==="removed")}
        ],
        signupLabel:isCar?"":beijingTime(record.signupClosesAt).replace(" 开打",""),
        openDrawRound:nextStage&&nextStage!==this.data.scoreStage?nextStage:
          (this.data.openDrawRound ?? detail.rounds?.[detail.rounds.length-1]?.number ?? null),
        liveRanking:liveRanking(board),
        scoreLoadError, showFinalScores,
        ...(scoreLoadError ? {} : {
          results,
          finalTeamStandings:[...teamsByName.values()],
          unassignedResults:unassigned,
          scoreStage:nextStage,
          history:this.scoreHistory.map(({key,title,ranked,standings})=>({key,title,ranked,count:standings.length})),
          activeScores:this.scoreHistory.find(t=>t.key===this.data.openHistory)?.standings||[]
        }),
        members:(detail.members || []).map(member=>({...member,captain:member.id===record.captainId,
          removable:activeCar&&captain&&!hasDepartures&&member.id!==me.id})), rounds:[...(detail.rounds || [])].reverse().map(round=>({...round,
          playerCount:round.tables.reduce((total,table)=>total+table.seats.length,0),
          tables:round.tables.map(table=>({...table,advanceLabel:tableLabel(table,record),mine:!!me&&table.seats.some(seat=>seat.playerId===me.id),
            seats:table.seats.map((seat,index)=>({...seat,teamStart:!!seat.teamName&&index>0&&seat.teamName!==table.seats[index-1].teamName}))}))
            .sort((a,b)=>Number(b.mine)-Number(a.mine))
        })), drawIssue:detail.drawIssue || "",
        seating:detail.seating || null,
        canInviteReserve:!isCar && !!detail.reserveInvitationsOpen && !!board?.organizer,
        roundSchedule:Object.entries(detail.roundStartsAt || {}).map(([number, time]) => ({number, time:beijingTime(time)})),
        roundWaiting:!!board?.waitingForRound,
        currentRoundStart:board?.roundStartsAt ? beijingTime(board.roundStartsAt) : "",
        desks:(board?.desks || []).filter(desk => desk.myTable || desk.canReplace || desk.seats.some(seat => seat.editable) ||
            (board.organizer && desk.waitingForTables))
          .sort((a,b)=>Number(b.myTable)-Number(a.myTable)||Number(b.open)-Number(a.open))
          .map(desk => ({ ...desk, reported:desk.seats.filter(seat=>seat.rank).length, ready:desk.open && desk.seats.length>0 && desk.seats.every(seat=>seat.rank), seats:desk.seats.map(seat => ({ ...seat, options:seat.editable?rankButtons(seat.rank,seat.occupiedRanks||[]):[]
          })) })),
        button:canJoin && record.teamMode!=="free" ? (isCar ? "加入约局" : record.confirmed >= record.capacity ? "加入候补" : "报名参赛") : "",
        joined:joined ? (isCar ? "已上车" : detail.myRegistration === "waitlisted" ? "候补中" : "已报名") : detail.myRegistration==="removed"?"已判弃权":""
      });
      // 提醒状态每次都读：未订阅的用户也要能拿到「为什么还不能订阅」的提示，
      // 后端用 reason 区分（没上车 / 没绑微信 / 已满员 / 已结束），前端据此给文案。
      if (!background) {
        this.setData({reminder:null,reminderError:"",reminderAuthorized:false,reminderHint:""});
      }
      this.reminderLoad = this.loadReminder(revision);
      return !scoreLoadError;
    } catch (error) {
      if (signedIn && error.status===401 && !wx.getStorageSync(sessionKey) && revision===this.detailRevision) {
        if (background && this.data.busy) return false;
        return this.load(background);
      }
      if(!background&&revision===this.detailRevision) this.setData({error:error.message});
      return false;
    } finally {
      if(revision===this.detailRevision) {
        this.detailLoading=false;
        if(!background) this.setData({busy:false});
      }
    }
  },
  // 不可订阅时给未订阅用户的提示。closed 和 unconfigured 不提示：
  // 车队已发车/解散、赛事已结束没必要再提醒订阅；模板没配是运维问题，不该暴露给用户。
  reminderBlockedHint(reason) {
    const isCar = this.data.kind === "cars";
    if (reason === "not_member") return isCar ? "加入约局后可以订阅微信提醒。" : "报名成功后可以订阅开赛提醒。";
    if (reason === "no_wechat") return "绑定微信后可以订阅提醒。";
    if (reason === "full") return "车队已满员，下次记得提前订阅。";
    return "";
  },
  async loadReminder(revision) {
    const generation = this.visibilityGeneration;
    const writeRevision = this.reminderWriteRevision;
    const current = () => revision===this.detailRevision && generation===this.visibilityGeneration
      && writeRevision===this.reminderWriteRevision && !this.data.reminderBusy;
    // 未登录不请求接口（会 401），直接在本地给出提示。
    if (!wx.getStorageSync(sessionKey)) {
      if (current()) this.setData({reminder:null,reminderError:"",reminderAuthorized:false,
        reminderHint:"登录后可以订阅微信提醒。"});
      return;
    }
    try {
      const reminder = await request(this.path+"/wechat-reminder");
      if (!current()) return;
      const reminderAuthorized = Boolean(reminder?.templateId && this.authorizedReminderTemplate===reminder.templateId);
      this.setData({reminder,reminderError:"",reminderAuthorized,
        reminderHint:this.reminderBlockedHint(reminder?.reason)});
    } catch {
      if (current()) this.setData({reminderError:"暂时无法读取提醒状态",reminderHint:""});
    }
  },
  selectTeam(event) { this.setData({teamIndex:Number(event.detail.value)}); },
  openJoinLogin() {
    wx.navigateTo({url:"/pages/home/index?tab=me"});
  },
  async join(event) {
    if (this.data.busy || this.pendingRegistration) return;
    if (!wx.getStorageSync(sessionKey)) return this.openJoinLogin();
    const choice=event.currentTarget.dataset.teamAction;
    const team=choice==="join"?{teamId:this.data.joinableTeams[this.data.teamIndex]?.id}
      :choice==="create"?{teamName:event.detail.value.teamName.trim()}:undefined;
    if (this.data.kind === "events") {
      this.pendingRegistration = {choice, team};
      this.setData({showRegistrationNotice:true});
      return;
    }
    return this.submitJoin(choice, team);
  },
  cancelRegistrationNotice() {
    this.pendingRegistration = null;
    this.setData({showRegistrationNotice:false});
  },
  async confirmRegistrationNotice() {
    const pending = this.pendingRegistration;
    this.cancelRegistrationNotice();
    if (!pending) return;
    if (!wx.getStorageSync(sessionKey)) return this.openJoinLogin();
    return this.submitJoin(pending.choice, pending.team);
  },
  async submitJoin(choice, team) {
    this.setData({ busy:true,error:"",pendingJoin:choice||"direct" });
    try {
      await request(this.path + (this.data.kind === "cars" ? "/join" : "/registration"),"POST",team);
      const generation = this.visibilityGeneration;
      // 车队和赛事加入成功后都建议订阅：报名后立刻能订阅开赛提醒是顺理成章的。
      this.pendingReminderSuggestion = true;
      await this.load();
      await this.reminderLoad;
      if (generation===this.visibilityGeneration) {
        this.pendingReminderSuggestion = false;
        this.suggestReminder(true);
      }
    } catch (error) {
      if (error.status===401 && !wx.getStorageSync(sessionKey)) {
        this.setData({busy:false});
        this.openJoinLogin();
      } else {
        this.setData({busy:false,error:openRecruitingCar(error)?"":error.message});
      }
    } finally { this.setData({pendingJoin:""}); }
  },
  chooseEventTable(event) {
    const {stage, table}=event.currentTarget.dataset;
    return this.mutate(this.path+`/rounds/${stage}/table/${table}`,"PUT");
  },
  async fillEventTables(event) {
    const {stage}=event.currentTarget.dataset;
    if (await confirmAction({title:"补齐座位",content:"系统将为未选桌选手分配座位，已选桌位保留。"}))
      return this.mutate(this.path+`/rounds/${stage}/fill-seats`,"POST");
  },
  toggleRoster() { this.setData({showRoster:!this.data.showRoster}); },
  toggleDrawRound(event) {
    const round=Number(event.currentTarget.dataset.round);
    this.setData({openDrawRound:this.data.openDrawRound===round?0:round});
  },
  toggleHistory(event) {
    const {key}=event.currentTarget.dataset;
    const openHistory=this.data.openHistory===key?"":key;
    this.setData({openHistory,activeScores:this.scoreHistory?.find(t=>t.key===openHistory)?.standings||[]});
  },
  toggleRank(event) {
    const {row}=event.currentTarget.dataset;
    this.setData({selectedRow:this.data.selectedRow===row?"":row,rankError:""});
  },
  async chooseRank(event) {
    if(this.data.busy) return;
    const {desk,game,round,player,rank,clear,version} = event.currentTarget.dataset;
    const table = this.data.desks.find(item => String(item.id)===String(desk));
    const isEvent = this.data.kind==="events";
    const current = isEvent ? table?.open && String(table.nextGame)===String(game) && table.seats.some(s=>s.editable&&String(s.id)===String(player))
      : this.data.canEditCar && String(this.data.round?.id)===String(round);
    if (!current) {
      await this.load();
      wx.showToast({title:"局次已更新，请重新选择",icon:"none"});
      return;
    }

    const path = isEvent ? `${this.path}/scores/desks/${desk}/games/${game}/seats/${player}`
      : `${this.path}/rounds/${round}/players/${player}`;
    this.setData({busy:true,rankError:""});
    try {
      const payload = {rank:Number(rank)};
      if (!isEvent && version != null && version !== "") payload.version = Number(version);
      const query = "?" + Object.entries(payload).map(([key,value]) => key+"="+value).join("&");
      if (clear==="yes") await request(path+query,"DELETE");
      else await request(path,"PUT",payload);
      this.setData({selectedRow:""});
      await this.load();
    } catch (error) {
      if (error.status===409) {
        await this.load();
        if (!isEvent) wx.showToast({title:"成绩已变动，请重新选择",icon:"none"});
      }
      this.setData({rankError:error.message});
    } finally {
      this.setData({busy:false});
    }
  },
  async carAction(event) {
    const key=event.currentTarget.dataset.key;
    if(key==="lock") return this.mutate(this.path+"/recruitment","PUT",{locked:this.data.record.status!=="locked"});
    if(key==="leave") {
      const me=await request("/me").catch(error=>{this.setData({error:error.message});});
      if(me) await this.mutate(this.path+"/members/"+me.id,"DELETE");
      return;
    }
    if(key==="disband") {
      const approved=await confirmAction({title:"解散车队",content:"已确认的战绩会保留。",confirmText:"解散车队",danger:true});
      if(!approved) return;
    }
    await this.mutate(this.path+"/rounds/"+this.data.round.id+"/"+key,"POST");
  },
  // force=true：建车后或刚加入成功，用户刚做完动作，此刻建议是顺理成章的。
  // force=false：普通进入页面，主动建议一次；同一个车队/赛事只提示一次，
  // 用户拒绝或已订阅后不再打扰。
  async suggestReminder(force) {
    const {reminder, error, reminderBusy} = this.data;
    if (error || reminderBusy || this.reminderDialogOpen || !reminder?.templateId || reminder.subscribed) return;
    const key = `jiuguan-reminder-suggested-${this.data.kind}-${this.path.split("/").pop()}`;
    if (!force && wx.getStorageSync(key)) return;
    this.reminderDialogOpen = true;
    try {
      const approved = await confirmAction({
        title:"订阅微信提醒",
        content:reminder.kind === "full" ? "车队人满时，微信会通知你。"
          : reminder.kind === "event" ? "赛事开赛时，微信会通知你。" : "约局开打前，微信会提醒你。",
        confirmText:"去订阅",cancelText:"暂不"
      });
      // 无论选哪个都记下来：拒绝过就不再反复弹窗。
      wx.setStorageSync(key, true);
      if (approved) await this.subscribeReminder();
    } finally {
      this.reminderDialogOpen = false;
    }
  },
  async subscribeReminder() {
    const {reminder,busy,reminderBusy}=this.data;
    const templateId=reminder?.templateId;
    if(!templateId||busy||reminderBusy) return;
    this.reminderWriteRevision = (this.reminderWriteRevision || 0)+1;
    this.setData({reminderBusy:true,reminderError:""});
    try {
      if(this.authorizedReminderTemplate!==templateId) {
        const choices=await wx.requestSubscribeMessage({tmplIds:[templateId]});
        if(choices[templateId]!=="accept") {
          this.setData({reminderError:choices[templateId]==="ban"?"微信已关闭这类提醒，请检查小程序的订阅消息设置。":"未授权本次提醒，可重新订阅。"});
          return;
        }
        this.authorizedReminderTemplate=templateId;
        this.setData({reminderAuthorized:true});
      }
      await request(this.path+"/wechat-reminder","POST");
      this.authorizedReminderTemplate=null;
      this.setData({reminder:{subscribed:true,kind:reminder.kind},reminderAuthorized:false,reminderHint:""});
      wx.showToast({title:"提醒已订阅"});
    } catch(error) {
      const approved=this.authorizedReminderTemplate===templateId;
      this.setData({reminderError:approved
        ? "微信已授权，提醒尚未登记。"+(error.message||"请重试登记。")
        : "未能完成微信授权，请稍后重试。"});
    } finally {this.setData({reminderBusy:false});}
  },
  toggleInvite() { this.setData({showInvite:!this.data.showInvite,error:""}); },
  async sendInvite(event) {
    if(this.data.inviteBusy||!this.data.canInvite) return;
    const gameId=event.detail.value.gameId.trim();
    if(!gameId) {this.setData({error:"请填写受邀玩家的完整战网 ID"});return;}
    this.setData({inviteBusy:true,error:""});
    try {
      await request(this.path+"/invitations","POST",{gameId});
      this.setData({showInvite:false});
      wx.showToast({title:"邀请已发送"});
    } catch(error) {this.setData({error:error.message});}
    finally {this.setData({inviteBusy:false});}
  },
  async removeMember(event) {
    if(this.data.busy) return;
    const {id}=event.currentTarget.dataset;
    const member=this.data.members.find(item=>item.id===id&&item.removable);
    if(!member) return;
    const approved=await confirmAction({title:"移出成员",content:"将 "+member.displayName+" 移出？如果剩余成员都未加入其他招募车队，本车队将重新招募。"});
    if(approved) await this.mutate(this.path+"/members/"+id,"DELETE");
  },
  withdraw() {
    if(this.data.withdrawLabel==="取消报名") return this.mutate(this.path+"/registration","DELETE");
    return confirmAction({title:"确认弃权",content:"晋级轮将按上一轮各桌淘汰选手的总积分顺延递补。"})
      .then(approved=>{if(approved) return this.mutate(this.path+"/registration","DELETE");});
  },
  async sendReserveInvitation(event) {
    if (this.data.busy || this.data.reserveSending || !this.data.canInviteReserve) return;
    const gameId = event.detail.value.gameId.trim();
    if (!gameId) { this.setData({reserveError:"请填写受邀玩家的战网 ID"}); return; }
    this.setData({reserveSending:true,reserveError:""});
    try {
      await request(this.path+"/reserve-invitations","POST",{gameId});
      this.setData({reserveGameId:""});
      wx.showToast({title:"替补邀请已发送"});
    } catch(error) {
      this.setData({reserveError:error.message});
    } finally {
      this.setData({reserveSending:false});
    }
  },
  reserveIdChanged(event) { this.setData({reserveGameId:event.detail.value}); },
  async replaceEventSeat(event) {
    if(this.data.busy) return;
    const {desk,seat}=event.currentTarget.dataset;
    const approved=await confirmAction({title:"确认选手无法参赛",confirmText:"确认补位",danger:true,content:"首轮优先使用报名候补，晋级轮按上一轮各桌淘汰选手的总积分顺延递补。"});
    if(approved) await this.mutate(this.path+"/scores/desks/"+desk+"/seats/"+seat+"/replace","POST");
  },
  confirmEvent(event) {
    const { desk,game }=event.currentTarget.dataset;
    return this.mutate(this.path+"/scores/desks/"+desk+"/games/"+game+"/confirm","POST",undefined,desk);
  },
  async mutate(path,method,data,pendingDesk="") {
    if(this.data.busy) return;
    this.setData({busy:true,error:"",pendingDesk});
    try {
      const result=await request(path,method,data);
      if(result?.replacementName&&path.endsWith("/replace")) wx.showToast({title:"候补已入座"});
      this.setData({selectedRow:""});
      await this.load();
    } catch(error) {this.setData({busy:false,error:error.message});}
    finally { this.setData({pendingDesk:""}); }
  }
});
