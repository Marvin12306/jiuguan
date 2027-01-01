const {decorateBadges,showAwards,closeAwards}=require("../../ui/achievement-look");
const {eventForDisplay}=require("../../event-display");
const {historyGroups,liveRanking,tableLabel,carHistoryGroups}=require("./standings");

const SECTION_LABELS = {
  play:"赛况", roster:"名单", schedule:"赛程",
  score:"本局", members:"成员", past:"历史"
};

// 每个栏目的内容是否真的存在；不存在的栏目不出现在切换条里。
function availableSections(data) {
  const isCar = data.kind === "cars";
  const has = {
    play: !isCar && (data.scoreLoadError || data.history?.length || data.results.length > 0 || data.showFinalScores || data.liveRanking
      || data.desks.length > 0 || data.seating || data.roundWaiting),
    roster: !isCar && (data.record || data.registrations.length > 0 || data.teams.length > 0),
    schedule: !isCar && (Object.keys(data.roundSchedule || {}).length > 0 || data.rounds.length > 0 || !!data.drawIssue),
    score: isCar && data.carScores.length > 0,
    members: isCar && (data.members.length > 0 || data.canInvite || (!data.carScores.length && data.carActions.length > 0)),
    past: isCar && (data.carHistory.length > 0 || data.historyError)
  };
  return Object.keys(SECTION_LABELS).filter(key => has[key]);
}

// 实时刷新后栏目可能增减；保留用户选择，否则回到当前最该看的栏目。
function resolveSection(data, sections) {
  if (sections.includes(data.activeSection)) return data.activeSection;
  const preferred = data.kind === "cars"
    ? ["score","members","past"]
    : data.beforeDraw ? ["roster","schedule","play"] : ["play","roster","schedule"];
  return preferred.find(key => sections.includes(key)) || sections[0] || "";
}

// 正式名额已满时，候补不选队。转正时由服务端继承空出的战队席位。
function signupActions(record, canJoin, canReserve, isCar) {
  if (canReserve) return {teamSignup:false,button:"报名替补"};
  if (!canJoin) return {teamSignup:false,button:""};
  if (isCar) return {teamSignup:false,button:"加入约局"};
  if (record.confirmed>=record.capacity) return {teamSignup:false,button:"加入候补"};
  const teamSignup=record.teamMode==="free";
  return {teamSignup,button:teamSignup?"":"报名参赛"};
}

function openScore(data, row) {
  if (!row) return;
  if (data.canEditCar) return data.carScores.find(score => "car-"+score.playerId === row);
  for (const desk of data.desks) {
    if (!desk.open) continue;
    const seat = desk.seats.find(item => item.editable && desk.id+"-"+item.id === row);
    if (seat) return seat;
  }
}

function filteredRoster(groups, search = "") {
  const query = search.trim().toLowerCase();
  return groups.map(group => ({
    ...group, people:group.people.filter(person=>person.displayName.toLowerCase().includes(query))
  })).filter(group=>group.people.length);
}

const registrationNotice = {
  "intro": "请在报名之前阅读以下须知，确认能按赛程参赛后再报名。",
  "sections": [
    {"title": "正式报名与候补", "paragraphs": ["提交后请核对「已报名」或「候补中」。定时赛截止时未满员，主办方可延长报名或确认按每桌 8 人分组。确认缩桌时按报名顺序保留席位，自由组队按满队顺序保留完整战队，其余选手转为候补。","正式报名截止后至开赛前仍可报名替补。请留意赛事页和群内通知，确认补位后再入桌。"]},
    {"title": "赛程与分桌", "paragraphs": ["报名截止时间、开赛时间和赛制以赛事详情页为准。分桌公布后，请查看自己的轮次和桌号，提前上线联系同桌。对局局数、积分、晋级人数及同分判定按本场赛制执行。"]},
    {"title": "弃权与比赛纪律", "paragraphs": [
      "<strong>如临时无法参赛，请尽早在赛事页提交弃权，或联系主办方。已分桌后需要换人，由主办方安排补位，请勿私下换人。</strong>",
      "<strong>任一轮比赛进行期间，严禁无故中途退赛。</strong> 如遇断线、身体不适或其他突发情况，请尽快联系本桌队长或主办方说明。<strong>经主办方核实为无故中途退赛的，将封禁其平台账号，并移出赛事群聊。</strong>"
    ]},
    {"title": "成绩登记与确认", "paragraphs": ["每局结束后，请在赛事页登记实际名次。选手可填写自己的名次，本桌队长可协助本桌选手填写、更正或取消名次。全桌名次填齐后，由队长或赛事管理人员确认。如有争议，请在确认前提出。"]}
  ]
};
const {shareDetail, shareLobby} = require("../../share-card");
const {watchScores, versionedRefresh} = require("../../score-sync");
const Dialog = require("../../vendor/vant/dialog/dialog").default;
const { copyGameId, request, sessionKey, requireLogin, carStatus, eventStatus, beijingTime, openRecruitingCar } = require("../../api");
const ranks=[1,2,3,4,5,6,7,8];
function rankButtons(selected, occupied, players) {
  const options = ranks.map(rank => {
    const blocked = rank !== selected && occupied.includes(rank);
    const owner = blocked && players.find(player => player.rank === rank);
    const name = owner && (owner.name || owner.displayName);
    return {rank, selected:selected === rank, blocked, owner:name, shortName:name && name.replace(/#\d+$/, "")};
  });
  const free=options.filter(item=>!item.blocked && !item.selected);
  const rankHint = !free.length ? (selected ? "名次已满，点当前名次可取消" : "名次已满，请核对同桌成绩")
    : free.length===1 ? "仅剩第 "+free[0].rank+" 名可选"
    : selected ? "点其他名次更改，再点当前名次取消" : "还有 "+free.length+" 个名次可选";
  return {options,rankHint};
}

function scoreDesk(desk, limit) {
  const reported = desk.seats.filter(seat => seat.rank).length;
  const seats = desk.seats.map(seat => ({
    ...seat, ...(seat.editable ? rankButtons(seat.rank,seat.occupiedRanks || [],desk.seats) : {options:[]})
  })).sort((a,b) => Number(!!b.mine)-Number(!!a.mine));
  const games = Array.from({length:limit || desk.nextGame}, (_,i) => ({
    number:i+1, done:desk.complete || i+1 < desk.nextGame
  }));
  return {...desk,reported,seats,games,ready:desk.open && reported > 0 && reported === seats.length};
}
const rememberHint = "如微信弹窗提供「总是保持以上选择，不再询问」，可勾选后点「允许」。以后每次仍需点击订阅。";
async function readReminderPreference(templateId) {
  if (!templateId || !wx.getSetting) return "";
  try {
    const {subscriptionsSetting: settings}=await wx.getSetting({withSubscriptions:true});
    if (settings?.mainSwitch===false) return "off";
    const choice=settings?.itemSettings?.[templateId];
    return ["accept","reject","ban"].includes(choice) ? choice : "";
  } catch { return ""; }
}
function confirmAction({title,content,confirmText="确认",cancelText="取消",danger=false,beforeClose=null}) {
  return Dialog.confirm({
    title,message:content,beforeClose,confirmButtonText:confirmText,cancelButtonText:cancelText,
    confirmButtonColor:danger?"#ffc3ba":"#ffdb9d",cancelButtonColor:"#ebdbe5",
    messageAlign:"left",closeOnClickOverlay:false,
    customStyle:"color:#fff1df;--dialog-border-radius:18px;--dialog-background-color:#292031;"
      +"--dialog-has-title-message-text-color:#e4d3df;--button-default-background-color:#302436;"
      +"--button-default-height:46px;--button-default-border-color:#61485c;"
  }).then(()=>true,()=>false);
}
Page({
  showAwards,closeAwards,
  copyBattleTag(event) { copyGameId(event.currentTarget.dataset.gameId); },
  data:{ rememberHint,reminderPreference:"",registrationNotice, showRegistrationNotice:false, busy:false,error:"",record:null,desks:[],results:[],rounds:[],members:[],kind:"",button:"",carScores:[],carActions:[],selectedRow:"",rankError:"",history:[],carHistory:[],scoreLoadError:"",showFinalScores:false,openHistory:"",registrations:[],reminder:null,reminderBusy:false,reminderError:"",reminderAuthorized:false,reminderHint:"",showInvite:false,inviteBusy:false,
    sections:[],sectionTabs:[],activeSection:"" },
  async openOperations(e) {
    if(this.data.opsBusy) return;
    const host=e.currentTarget.dataset.mode==="manage";
    const path="/operations"+this.path+(host?"":"/reserve");
    this.setData({opsBusy:true});
    try {
      const d=await request(path);
      if(!host) {
        if(!d.draw) return wx.showToast({title:"暂无递补资格",icon:"none"});
        const choice=await wx.showActionSheet({itemList:["愿意递补","放弃递补"]});
        const decision=choice.tapIndex===0?"ready":"declined";
        if(!await confirmAction({title:"确认递补意向",content:decision==="ready"?"按积分顺延，实际入座以分桌为准。":"本轮将跳过你的递补顺位。"})) return;
        await request(path,"POST",{draw:d.draw,decision});
      } else {
        const s=d.stage;
        const actions=[];
        if(s.individual&&s.regular) actions.push(s.due?["确认晋级","publish"]:s.review?["改为自动晋级","automatic"]:["改为手动晋级","review"]);
        if(s.individual&&s.number>1) {
          actions.push(s.optIn?["恢复默认顺延","default"]:["仅递补已同意选手","optIn"]);
          if(!s.reported&&!s.rotating) actions.push(["按上轮全场积分重新分桌","quota"]);
        }
        const report=d.desks.map(t=>t.desk+"桌 · "+t.size+"人 · 已确认"+t.games+"局 · 待确认"+t.filled+"人");
        const labels={ready:"愿意",declined:"放弃",pending:"未回应"};
        for(const r of d.reserves) report.push(r.name+" · "+r.points+"分 · "+labels[r.decision]);
        if(s.due) d.board.forEach((r,i)=>report.push((i+1)+" · "+r.snapshot+" · "+r.points+"分"+(d.proposed?.includes(r.registration)?" · 拟晋级":"")));
        const review=await wx.showModal({title:"第"+s.number+"轮 · "+d.active.length+"人",content:report.join("\n"),showCancel:!!actions.length,confirmText:actions.length?"管理":"知道了"});
        if(!review.confirm||!actions.length) return;
        const pick=await wx.showActionSheet({itemList:actions.map(a=>a[0])});
        let [label,action]=actions[pick.tapIndex];
        let quota=0,info=label;
        if(action==="quota") {
          const n=await wx.showModal({title:"上轮晋级人数",editable:true,placeholderText:"当前 "+d.active.length+" 人"});
          if(!n.confirm) return;
          quota=Number(n.content);
          if(!Number.isInteger(quota)||quota<8||quota>=d.previous.length) throw Error("请核对晋级人数");
          if(quota>d.active.length && Math.ceil(quota/8)===d.desks.length) {
            const mode=await wx.showActionSheet({itemList:["保留原座位并补齐","全部随机重排"]});
            if(mode.tapIndex===0) action="retain";
          }
          info=action==="retain"?"保留原座位，补至 "+quota+" 人":info+" · "+quota+" 人，原座位将重排";
          d.previous.forEach((r,i)=>{if(d.active.includes(r.registration)!==(i<quota)) info+="\n"+(i<quota?"新增 ":"退出 ")+r.snapshot;});
        }
        if(!await confirmAction({title:"确认赛事操作",content:info})) return;
        const why=await wx.showModal({title:"操作原因",editable:true,placeholderText:"填写后提交并记录"});
        if(!why.confirm||!why.content?.trim()) return;
        await request(path,"POST",{draw:s.draw,snapshot:d.snapshot,action,quota,reason:why.content.trim()});
      }
      await this.load();
      wx.showToast({title:"已更新"});
    } catch(err) {
      if(!String(err.errMsg||"").includes("cancel")) wx.showToast({title:err.message||"请刷新重试",icon:"none"});
    } finally {this.setData({opsBusy:false});}
  },
  onLoad(options) {
    if (!requireLogin()) return;
    if (!["cars","events"].includes(options.type) || !/^\d+$/.test(options.id || "")) {
      this.setData({ error:"记录地址无效" }); return;
    }
    this.path = "/" + options.type + "/" + options.id;
    this.suggestReminderOnShow = options.type === "cars" && options.suggestReminder === "1";
    this.setData({ kind:options.type });
  },
  async onShow() {
    if (!requireLogin()) return;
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
      const [detail,scores,me,history] = await Promise.all([
        request(this.path),
        isCar ? null : request(this.path+"/scores").then(board=>({board}),error=>({error})),
        signedIn ? request("/me") : null,
        isCar ? request(this.path+"/history").catch(()=>null) : null
      ]);
      const board = scores?.board;
      const carHistory = isCar ? carHistoryGroups(history || []) : [];
      const scoreLoadError = scores?.error?.message || "";
      const record = isCar ? detail.car : eventForDisplay(detail.event);
      const showFinalScores = !isCar && ["results_public","completed"].includes(record.status);
      const myMembership = isCar ? detail.members.find(member => member.id === me?.id) || null : null;
      const joined = isCar ? !!myMembership :
        ["confirmed","waitlisted"].includes(detail.myRegistration);
      const pending = !isCar && record.status==="registration_open" && record.signupOpensAt && Date.now()<Date.parse(record.signupOpensAt);
      const reserveOpen=!isCar && detail.reserveSignupOpen===true;
      const eventOpen=!isCar && !reserveOpen && record.status==="registration_open" && !pending && Date.now()<Date.parse(record.signupClosesAt);
      const canReserve=reserveOpen && !joined && detail.myRegistration!=="removed";
      const canJoin = isCar ? record.status === "recruiting" && !joined && record.memberCount < record.capacity :
        eventOpen && !joined && detail.myRegistration!=="removed";
      const signup=signupActions(record,canJoin,canReserve,isCar);
      const joinableTeams=(detail.teams||[]).filter(team=>team.members.length<record.teamSize);
      // 其他人入队会改变下拉列表的顺序。所选战队已满时，要求重新选择。
      const previousTeam=background && this.data.teamSignup && this.data.joinableTeams?.length
        ? this.data.joinableTeams[this.data.teamIndex]?.id : undefined;
      const teamIndex=previousTeam!=null ? joinableTeams.findIndex(team=>team.id===previousTeam)
        : background && this.data.teamIndex===-1 && this.data.teamSignup ? -1 : 0;
      const captain=isCar && record.captainId===me?.id;
      const captainOnBoard=captain&&joined;
      const round=detail.currentRound;
      const carScores=(isCar && record.status==="recruiting" ? [] : detail.scores || []).map(score=>({...score,
        ...rankButtons(score.rank,detail.scores.map(other=>other.rank),detail.scores),mine:score.playerId===me?.id}))
        .sort((a,b)=>Number(b.mine)-Number(a.mine));
      const activeCar=isCar && ["recruiting","locked"].includes(record.status);
      // 本局成绩保留，队长提前下车还需本人报分。
      const deferLeave=!!(isCar&&joined&&detail.scoringEnabled&&round?.status==="open");
      const myScore=carScores.find(score=>score.playerId===me?.id);
      const captainRankEnteredByAnother=!!(captain&&myScore?.rank&&!myScore.selfReported);
      const leaveBlocked=deferLeave&&(!myScore?.rank||captainRankEnteredByAnother);
      const leaveBlockedHint=captainRankEnteredByAnother
        ? "当前名次由队友代填。取消后亲自选择名次，即可下车。"
        : "登记自己的本局名次后即可下车，成绩会保留。";
      const canConfirm=carScores.length===8&&carScores.every(score=>score.rank)
        &&new Set(carScores.map(score=>score.rank)).size===8;
      const captainLeaveHint=!!(captainOnBoard&&deferLeave&&!leaveBlocked&&!canConfirm);
      const hasDepartures=round?.status==="open"&&carScores.some(score=>score.leaving);
      const carActions=[];
      if(activeCar && captainOnBoard) {
        if(!hasDepartures && !detail.reportingStarted) carActions.push({key:"lock",label:record.status==="locked"?"重新招募":"锁车"});
        if(detail.scoringEnabled && round.status==="confirmed") carActions.push({key:"next",label:"开始第 "+(Number(round.number)+1)+" 局"});
        if(detail.scoringEnabled && round.status==="open") carActions.push({key:"confirm",label:"确认本局",disabled:!canConfirm});
        if(detail.scoringEnabled && round.status==="open" && canConfirm) carActions.push({key:"confirm-disband",label:"确认并解散"});
        if(captainLeaveHint) carActions.push({key:"leave",label:"下车"});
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
      const achievementBadges = {};
      const achievementThemes = {};
      for(const [id,raw] of Object.entries(detail.achievementBadges||{})) {
        const badges=decorateBadges(raw);
        if(badges) {
          achievementBadges[id]=badges;
          achievementThemes[id]=badges.theme;
        }
      }
      if(revision!==this.detailRevision || (background&&this.data.busy)) return false;
      if(!scoreLoadError) this.scoreHistory=historyGroups(board?.history);
      const nextStage=board?.stageNo||0;
      const tableChanged=!isCar&&!!board&&this.data.desks.some(old=>{
        const current=board.desks.find(d=>d.id===old.id);
        return !current||current.nextGame!==old.nextGame||current.myTable!==old.myTable;
      });
      // 报名阶段没有赛况可看，先给名单；分桌或开赛后再切回赛况。
      const beforeDraw = !isCar && !detail.rounds?.length && !board?.desks?.length;
      const nextData = {
        myMembership, carVersion:detail.carVersion || "",
        scorecardVersion:detail.scorecardVersion||"",withdrawalVersion:detail.withdrawalVersion||"",
        registrationStatus:detail.myRegistration||"", reserveOpen, canReserve,
        cutoffPlan:detail.cutoffPlan||null, editVersion:detail.editVersion||"",
        ...(detail.cutoffPlan && this.data.editVersion===detail.editVersion ? {} : {extending:false}),
        ...(tableChanged || (isCar && round?.id !== this.data.round?.id) ?{selectedRow:"",rankError:""}:{}),
        achievementBadges, achievementThemes, carScores,carActions:carActions.filter(a=>a.key!=="leave"),
        leaveAction:carActions.find(a=>a.key==="leave")||null,
        rosterLocked:!!(captainOnBoard&&deferLeave&&detail.reportingStarted&&!hasDepartures),
        round,carScoring:detail.scoringEnabled,
        automaticallyDisbanded:detail.automaticallyDisbanded,leaveBlocked,
        leaveBlockedHint,captainLeaveHint,
        leftThisRound:!!detail.leftThisRound,
        captainName:isCar ? detail.members.find(member=>member.id===record.captainId)?.displayName || "待交接" : "",
        awaitingConfirmation:captainOnBoard&&hasDepartures,
        autoConfirmLabel:detail.autoConfirmAt?beijingTime(detail.autoConfirmAt).replace(" 开打",""):"",
        autoConfirmedAndDisbanded:detail.autoConfirmedAndDisbanded,
        carReported:carScores.filter(score=>score.rank).length,
        canInvite:captainOnBoard && record.status==="recruiting" && record.memberCount<record.capacity,
        shareable:!["cancelled","disbanded"].includes(record.status),
        canShare:isCar ? record.status==="recruiting" && record.memberCount<record.capacity :
          eventOpen,
        canEditCar:!!(activeCar && joined && detail.scoringEnabled && round.status==="open"),
        canWithdraw:detail.withdrawal?.allowed ?? (!isCar&&joined&&["registration_open","drawn","running","draw_blocked"].includes(record.status)),
        withdrawMessage:detail.withdrawal?.message||"",
        withdrawLabel:detail.withdrawal?.label||(eventOpen?"取消报名":"弃权"),
        advancedRound:Number(board?.stageNo)>1,
        organizer:board?.organizer || false,checkThreshold:board?.checkThreshold||null,
        record,registrationPending:!!pending,label:pending?"待报名":(isCar ? carStatus : eventStatus)[record.status] || record.status,
        teamLabels:Object.fromEntries((detail.teams||[]).flatMap((team,i)=>team.members.map(name=>[name,{name:team.name,tone:i%4}]))),
        teamStandings:(detail.teamStandings||[]).filter(row=>row.advanced != null)
          .map(row=>({...row,key:row.round+"-"+row.name})), teams:detail.teams||[], joinableTeams, teamIndex,
        createTeam:signup.teamSignup && (detail.teams||[]).length<record.capacity/record.teamSize,
        ...signup,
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
          removable:activeCar&&captainOnBoard&&!hasDepartures&&!detail.reportingStarted&&member.id!==me.id})), rounds:[...(detail.rounds || [])].reverse().map(round=>({...round,
          playerCount:round.tables.reduce((total,table)=>total+table.seats.length,0),
          tables:round.tables.map(table=>({...table,advanceLabel:tableLabel(table,record),mine:!!me&&table.seats.some(seat=>seat.playerId===me.id),
            seats:table.seats.map((seat,index)=>({...seat,teamStart:!!seat.teamName&&index>0&&seat.teamName!==table.seats[index-1].teamName}))}))
            .sort((a,b)=>Number(b.mine)-Number(a.mine))
        })), drawIssue:detail.drawIssue || "",
        seating:detail.seating || null,
        canAddReserve:!isCar && !!detail.canAddReserve,
        ...(!detail.canAddReserve ? {reserveExpanded:false,reserveCandidates:[],reserveQuery:"",reserveHint:"",reserveError:""} : {}),
        roundSchedule:Object.entries(detail.roundStartsAt || {}).map(([number, time]) => ({number, time:beijingTime(time)})),
        roundWaiting:!!board?.waitingForRound,
        currentRoundStart:board?.roundStartsAt ? beijingTime(board.roundStartsAt) : "",
        desks:(board?.desks || []).filter(desk => desk.myTable || desk.canReplace || desk.seats.some(seat => seat.editable) ||
            (board.organizer && desk.waitingForTables))
          .sort((a,b)=>Number(b.myTable)-Number(a.myTable)||Number(b.open)-Number(a.open))
          .map(desk => ({...scoreDesk(desk,board.gameLimit),progress:desk.waitingForTables
            ? board.desks.filter(row=>row.complete||row.nextGame>=desk.nextGame).length+"/"+board.desks.length : ""})),
        joined:joined ? (isCar ? "已上车" : detail.myRegistration === "waitlisted" ? "候补中" : "已报名") : detail.myRegistration==="removed"?"已判弃权":"",
        signupPercent:record.capacity ? Math.round(100 * (record.confirmed || 0) / record.capacity) : 0,
        carHistory, historyError:isCar && history === null
      };
      if (!isCar) {
        const groups = nextData.registrations;
        groups.forEach((group, groupIndex) => {
          group.formal = groupIndex === 0;
          group.people = group.people.map((person,index)=>({...person,number:index+1,mine:person.playerId===me?.id}));
        });
        nextData.hasRegistration = groups.some(group=>group.people.some(person=>person.mine));
        nextData.filteredRoster = filteredRoster(groups,this.data.rosterQuery);
      }
      const row = this.data.selectedRow;
      if (row && background) {
        const previous = openScore(this.data,row);
        const refreshed = openScore(nextData,row);
        if (!refreshed || refreshed.version !== previous?.version || refreshed.rank !== previous?.rank) {
          nextData.selectedRow = "";
          nextData.rankError = "";
          wx.showToast({title:"成绩已更新，请重新选择",icon:"none"});
        }
      }
      const display = {...this.data, ...nextData, beforeDraw};
      const sections = availableSections(display);
      nextData.sections = sections;
      const justLocked = isCar && detail.scoringEnabled && this.data.record?.status==="recruiting" && record.status==="locked";
      nextData.activeSection = justLocked && sections.includes("score") ? "score" : resolveSection(display, sections);
      nextData.sectionTabs = sections.map(key => ({key,label:SECTION_LABELS[key],active:key===nextData.activeSection}));
      const inherited=captainOnBoard&&this.data.record?.id===record.id&&this.data.record.captainId!==record.captainId;
      const promoted=!isCar&&this.data.record?.id===record.id&&this.data.registrationStatus==="waitlisted"&&detail.myRegistration==="confirmed";
      const demoted=!isCar&&this.data.record?.id===record.id&&this.data.registrationStatus==="confirmed"&&detail.myRegistration==="waitlisted";
      if(!scoreLoadError) nextData.syncWarning="";
      this.setData(nextData);
      if(promoted) wx.showToast({icon:"none",title:"你已从候补转为正式选手，请留意分桌信息",duration:3500});
      if(demoted)
        wx.showToast({icon:"none",title:"主办方已确认分桌，你已转为候补",duration:3500});
      if(inherited) wx.showToast({icon:"none",title:"你已接任队长，请在全员报分后确认成绩",duration:3500});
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
      const reminderPreference=await readReminderPreference(reminder?.templateId);
      if (!current()) return;
      const reminderAuthorized = Boolean(reminder?.templateId && this.authorizedReminderTemplate===reminder.templateId);
      const sameTemplate = reminder?.templateId && reminder.templateId===this.data.reminder?.templateId;
      if(!sameTemplate) this.subscriptionError="";
      this.setData({reminder,reminderPreference,reminderError:this.subscriptionError || "",reminderAuthorized,
        reminderHint:this.reminderBlockedHint(reminder?.reason)});
    } catch {
      if (current()) this.setData({reminderError:"暂时无法读取提醒状态",reminderHint:""});
    }
  },
  async confirmReduction() {
    const plan=this.data.cutoffPlan;
    if(!plan?.snapshot || this.data.busy) return;
    const content=`将按 ${plan.tables} 桌分组，共 ${plan.players} 人参赛，${plan.toWaitlist.length} 人转候补。确认后无法再延长报名。`;
    if(await confirmAction({title:"确认整桌分组",content,confirmText:"确认分组"}))
      return this.submitSnapshot(this.path+"/confirm-reduction","POST",plan.snapshot);
  },
  toggleExtension() {
    if(this.data.extending) { this.setData({extending:false}); return; }
    const beijing=ms=>new Date(ms+28800000).toISOString().slice(0,16);
    const now=Date.now(), start=Date.parse(this.data.record.startsAt);
    const suggested=beijing(Math.min(Math.ceil((now+1800000)/300000)*300000,Math.floor((start-1)/300000)*300000));
    this.setData({extending:true,firstDay:beijing(now).slice(0,10),lastDay:beijing(start).slice(0,10),
      extendDay:suggested.slice(0,10),extendTime:suggested.slice(11)});
  },
  setExtendDay(e) { this.setData({extendDay:e.detail.value}); },
  setExtendTime(e) { this.setData({extendTime:e.detail.value}); },
  async extendSignup() {
    const {extendDay,extendTime,editVersion,record,cutoffPlan,busy}=this.data;
    if(!cutoffPlan || busy) return;
    const ms=Date.parse(extendDay+"T"+extendTime+":00+08:00");
    if(!Number.isFinite(ms) || ms<=Date.now() || ms>=Date.parse(record.startsAt))
      return wx.showToast({icon:"none",title:"请在当前时间和开赛时间之间选择"});
    if(Number(extendTime.slice(-2))%5)
      return wx.showToast({icon:"none",title:"分钟请选择 5 的倍数"});
    if(await confirmAction({title:"延长报名",content:`报名将重新开放至北京时间 ${extendDay} ${extendTime}，开赛时间不变。`}))
      return this.mutate(this.path+"/extend-signup","POST",{signupClosesAt:new Date(ms).toISOString(),expectedVersion:editVersion});
  },
  selectTeam(event) { this.setData({teamIndex:Number(event.detail.value)}); },
  openJoinLogin() {
    wx.navigateTo({url:"/pages/home/index?tab=me"});
  },
  async join(event) {
    if (this.data.busy || this.pendingRegistration) return;
    if (!wx.getStorageSync(sessionKey)) return this.openJoinLogin();
    const choice=event.currentTarget.dataset.teamAction;
    if (choice==="join" && !this.data.joinableTeams[this.data.teamIndex]) return wx.showToast({title:"请重新选择战队",icon:"none"});
    const team=choice==="join"?{teamId:this.data.joinableTeams[this.data.teamIndex]?.id}
      :choice==="create"?{teamName:event.detail.value.teamName.trim()}:undefined;
    if (this.data.kind === "events") {
      const reserve=this.data.canReserve===true;
      this.pendingRegistration = {choice, team, reserve};
      this.setData({showRegistrationNotice:true,reserveNotice:reserve});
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
    return this.submitJoin(pending.choice, pending.team, pending.reserve);
  },
  async submitJoin(choice, team, reserve=false) {
    this.setData({ busy:true,error:"",pendingJoin:choice||"direct" });
    try {
      const result=await request(this.path + (this.data.kind === "cars" ? "/join" : reserve ? "/reserve-registration" : "/registration"),"POST",team);
      const generation = this.visibilityGeneration;
      // 车队和赛事加入成功后都建议订阅：报名后立刻能订阅开赛提醒是顺理成章的。
      const waitlisted=this.data.kind==="events" && (reserve || result?.status==="waitlisted");
      this.pendingReminderSuggestion = !waitlisted;
      await this.load();
      await this.reminderLoad;
      if (generation===this.visibilityGeneration) {
        this.pendingReminderSuggestion = false;
        if(waitlisted) wx.showToast({title:"已加入候补名单",icon:"none"});
        else this.suggestReminder(true);
      }
    } catch (error) {
      if (error.status===401 && !wx.getStorageSync(sessionKey)) {
        this.setData({busy:false});
        this.openJoinLogin();
      } else {
        if(error.status===409 && this.data.kind==="events") await this.load();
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
  searchRoster(event) {
    const rosterQuery = event.detail.value;
    this.setData({rosterQuery,filteredRoster:filteredRoster(this.data.registrations,rosterQuery)});
  },
  findMySeat() {
    this.setData({rosterQuery:"",filteredRoster:filteredRoster(this.data.registrations)}, () => {
      const query = this.createSelectorQuery();
      query.selectViewport().scrollOffset();
      query.select(".detail-tabs").boundingClientRect();
      query.select(".my-registration").boundingClientRect();
      query.exec(([viewport,tabs,row]) => {
        if (row) wx.pageScrollTo({scrollTop:viewport.scrollTop+row.top-(tabs?.height || 0)-12,duration:0});
      });
    });
  },
  selectSection(event) {
    const section = event.currentTarget.dataset.section;
    if (!this.data.sections.includes(section) || section === this.data.activeSection) return;
    const previous = this.data.activeSection;
    const update = {activeSection:section,selectedRow:"",rankError:"",
      sectionTabs:this.data.sections.map(key=>({key,label:SECTION_LABELS[key],active:key===section}))};
    if (!this.createSelectorQuery) return this.setData(update);
    // 相对于内容起点记忆位置，避免头部高度变化或者吸顶栏遮挡首行。
    const query = this.createSelectorQuery();
    query.selectViewport().scrollOffset();
    query.select(".section-origin").boundingClientRect();
    query.exec(([viewport, origin]) => {
      if (this.data.activeSection !== previous || !this.data.sections.includes(section)) return;
      if (!origin) return this.setData(update);
      this.sectionOffsets = this.sectionOffsets || {};
      this.sectionOffsets[previous] = Math.max(0, -origin.top);
      const top = viewport.scrollTop + Math.min(0,origin.top) + (this.sectionOffsets[section] || 0);
      this.setData(update, () => {
        if (this.data.activeSection === section) wx.pageScrollTo({scrollTop:top,duration:0});
      });
    });
  },
  toggleDrawRound(event) {
    const round=Number(event.currentTarget.dataset.round);
    this.setData({openDrawRound:this.data.openDrawRound===round?0:round});
  },
  toggleHistory(event) {
    const {key}=event.currentTarget.dataset;
    const openHistory=this.data.openHistory===key?"":key;
    this.setData({openHistory,activeScores:this.scoreHistory?.find(t=>t.key===openHistory)?.standings||[]});
  },
  closeRank() { if (!this.data.busy) this.setData({selectedRow:"",rankError:""}); },
  toggleRank(event) {
    if(this.data.busy) return;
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
    this.setData({busy:true,rankError:"",pendingRank:Number(rank),rankPending:clear==="yes"?"正在取消名次…":"正在保存第 "+rank+" 名…"});
    try {
      const payload = {rank:Number(rank)};
      if (version != null && version !== "") payload.version = Number(version);
      const query = "?" + Object.entries(payload).map(([key,value]) => key+"="+value).join("&");
      if (clear==="yes") await request(path+query,"DELETE");
      else await request(path,"PUT",payload);
      this.setData({selectedRow:""});
      const refreshed=await this.load();
      const result=clear==="yes"?"已取消名次":"已保存第 "+rank+" 名";
      if(!refreshed) this.setData({syncWarning:result+"，但最新成绩未同步，请重新加载。"});
      wx.showToast({icon:"none",title:refreshed?result:result+"，刷新失败",duration:2500});
    } catch (error) {
      if (error.status===409) {
        const refreshed=await this.load();
        if(!refreshed) this.setData({syncWarning:"成绩已变动，刷新失败，请重新加载。"});
        wx.showToast({title:refreshed?"成绩已变动，请重新选择":"成绩已变动，请重新加载",icon:"none"});
      }
      this.setData({rankError:error.message});
    } finally {
      this.setData({busy:false,pendingRank:0,rankPending:""});
    }
  },
  async carAction(event) {
    if(this.data.busy) return;
    const {round,scorecardVersion}=this.data;
    const {key,round:shownRound,card}=event.currentTarget.dataset;
    if(key!=="leave" && (String(shownRound)!==String(round.id)||card!==scorecardVersion)) {
      wx.showToast({title:"局次或成绩已变化，请重新核对",icon:"none"});
      return;
    }
    if(key==="lock") return this.mutate(this.path+"/recruitment","PUT",{locked:this.data.record.status!=="locked",roundId:this.data.round.id,carVersion:this.data.carVersion});
    if(key==="leave") {
      if(this.data.myMembership) await this.leaveMembership(this.data.myMembership);
      return;
    }
    if(key==="confirm" || key==="confirm-disband") {
      const close=key==="confirm-disband";
      const result=close?"车队随即解散。":this.data.awaitingConfirmation?"已有成员下车，确认后将重新招募。":"";
      if(!await confirmAction({title:close?"确认并解散":"确认本局成绩",content:"第 "+round.number+" 局计分后无法修改。"+result,
        confirmText:close?"确认解散":"确认计分",cancelText:"返回核对",danger:close})) return;
    }
    if(key==="disband") {
      const approved=await confirmAction({title:"解散车队",content:"已确认的战绩会保留。",confirmText:"解散车队",danger:true});
      if(!approved) return;
    }
    const url=this.path+"/rounds/"+round.id+"/"+(key==="confirm-disband"?"disband":key);
    if(key==="next") return this.mutate(url,"POST");
    return this.submitSnapshot(url,"POST",scorecardVersion);
  },
  // force=true：建车后或刚加入成功，用户刚做完动作，此刻建议是顺理成章的。
  // force=false：普通进入页面，主动建议一次；同一个车队/赛事只提示一次，
  // 用户拒绝或已订阅后不再打扰。
  async openReminderSettings() {
    try {
      await wx.openSetting({withSubscriptions:true});
      this.subscriptionError="";
      await this.loadReminder(this.detailRevision);
    } catch {
      this.setData({reminderError:"请从右上角菜单进入设置，查看订阅消息。"});
    }
  },
  async suggestReminder(force) {
    // 已记住的偏好不是本次发送额度，只省略自定义提示，仍由用户点击申请。
    if (this.data.reminderPreference) return;
    const {reminder, error, reminderBusy} = this.data;
    if (error || reminderBusy || this.reminderDialogOpen || !reminder?.templateId || reminder.subscribed) return;
    const key = `jiuguan-reminder-suggested-${this.data.kind}-${this.path.split("/").pop()}`;
    if (!force && wx.getStorageSync(key)) return;
    this.reminderDialogOpen = true;
    let attempt;
    try {
      const approved = await confirmAction({
        title:"订阅微信提醒",
        content:this.data.reminderAuthorized ? "微信已授权，请重试登记本次提醒。" :
          (reminder.kind === "full" ? "车队人满时，微信会通知你。"
          : reminder.kind === "event" ? "赛事开赛时，微信会通知你。" : "约局开打前，微信会提醒你。")+"\n\n"+rememberHint,
        confirmText:this.data.reminderAuthorized?"重试登记":"去订阅",cancelText:"暂不",
        // Vant 的 Promise 在动画结束后才返回，微信授权必须在确认点击时发起。
        beforeClose:action=>{
          if(action==="confirm" && !attempt && this.data.reminder?.templateId===reminder.templateId) {
            attempt=this.subscribeReminder();
          }
          return true;
        }
      });
      // 只记住明确的选择，技术失败后允许下次重新提示。
      if (!approved || await attempt) wx.setStorageSync(key,true);
      else wx.removeStorageSync(key);
    } finally {
      this.reminderDialogOpen = false;
    }
  },
  async subscribeReminder() {
    const {reminder,busy,reminderBusy}=this.data;
    const templateId=reminder?.templateId;
    if(!templateId||busy||reminderBusy) return;
    this.reminderWriteRevision = (this.reminderWriteRevision || 0)+1;
    this.subscriptionError="";
    this.setData({reminderBusy:true,reminderError:""});
    try {
      if(this.authorizedReminderTemplate!==templateId) {
        const choices=await wx.requestSubscribeMessage({tmplIds:[templateId]});
        if(choices[templateId]!=="accept") {
          const result=choices[templateId];
          this.subscriptionError=result==="ban"?"微信已停用该模板，请联系管理员。":
            result==="reject"?"本次提醒未授权。如已选择不再询问，可在小程序设置中修改。":"微信未确认此次订阅，请重试。";
          const reminderPreference=await readReminderPreference(templateId);
          this.setData({reminderError:this.subscriptionError,reminderPreference});
          return result==="reject" || result==="ban";
        }
        this.authorizedReminderTemplate=templateId;
        this.setData({reminderAuthorized:true});
      }
      await request(this.path+"/wechat-reminder","POST");
      this.authorizedReminderTemplate=null;
      this.setData({reminder:{subscribed:true,kind:reminder.kind},reminderAuthorized:false,reminderHint:""});
      wx.showToast({title:"提醒已订阅"});
      return true;
    } catch(error) {
      const approved=this.authorizedReminderTemplate===templateId;
      const code=error?.errCode ?? error?.errno;
      const hint={
        20004:"请在小程序设置中开启订阅消息。",
        10003:"微信订阅请求未送达，请检查网络后重试。",
        10005:"无法显示授权窗口，请返回详情页点击订阅。"
      }[code] || "未能完成微信授权，请点击订阅按钮重试。";
      this.subscriptionError=approved
        ? "微信已授权，提醒尚未登记。"+(error?.message||"请重试登记。")
        : hint+(code==null?"":"（微信错误码 "+code+"）");
      this.setData({reminderError:this.subscriptionError,
        reminderPreference:!approved && Number(code)===20004?"off":this.data.reminderPreference});
      return false;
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
  confirmRosterAction:confirmAction,
  ...require("./car-roster"),
  withdraw(event) {
    if(this.data.busy||!this.data.canWithdraw) return;
    const version=event.currentTarget.dataset.version;
    if(version!==this.data.withdrawalVersion) {
      wx.showToast({title:"报名状态已变化，请重新核对",icon:"none"});
      return;
    }
    return confirmAction({title:this.data.withdrawLabel,confirmText:"确认退出",danger:true,
      content:this.data.withdrawMessage||"退出后将失去当前参赛或候补资格。"})
      .then(approved=>{if(approved) return this.submitSnapshot(this.path+"/registration","DELETE",version);});
  },
  toggleReserves() {
    if(this.data.canAddReserve && !this.data.reserveSending)
      this.setData({reserveExpanded:!this.data.reserveExpanded});
  },
  reserveQueryChanged(event) {
    this.setData({reserveQuery:event.detail.value,reserveCandidates:[],reserveHint:"",reserveError:""});
  },
  async searchReserves() {
    if(!this.data.canAddReserve || this.data.reserveSending || this.data.reserveSearching) return;
    const query=(this.data.reserveQuery||"").trim();
    if(!query) return this.setData({reserveError:"请输入昵称或战网 ID"});
    this.setData({reserveSearching:true,reserveCandidates:[],reserveHint:"",reserveError:""});
    try {
      const matches=await request(this.path+"/reserve-candidates?q="+encodeURIComponent(query));
      if(!this.data.canAddReserve || this.data.reserveQuery.trim()!==query) return;
      this.setData({reserveCandidates:matches,reserveHint:matches.length===12?"仅显示前 12 位，请输入完整战网 ID 精确查找。":
        matches.length?"":"未找到可添加的选手，请核对战网 ID 或查看现有名单。"});
    } catch(error) {
      if(this.data.reserveQuery.trim()===query) this.setData({reserveError:error.message});
    } finally { this.setData({reserveSearching:false}); }
  },
  async addReserve(event) {
    if(this.data.busy || this.data.reserveSending || !this.data.canAddReserve) return;
    const player=this.data.reserveCandidates?.find(row=>row.playerId===event.currentTarget.dataset.id);
    if(!player) return;
    const {playerId,gameId}=player;
    this.setData({reserveSending:playerId,reserveError:""});
    try {
      if(!await confirmAction({title:"确认添加替补",confirmText:"确认添加",
          content:"将 "+gameId+" 加入候补名单？无需对方接受，不会改变现有座位。"})) return;
      if(!this.data.canAddReserve) return;
      await request(this.path+"/reserves","POST",{playerId,gameId});
      this.setData({reserveExpanded:false,reserveCandidates:[],reserveHint:"",reserveQuery:"",rosterQuery:""});
      wx.showToast({title:"已加入候补名单",icon:"none"});
      if(!await this.load()) this.setData({syncWarning:"替补已添加，请刷新名单。"});
    } catch(error) {
      this.setData({reserveError:error.message,reserveCandidates:[]});
      if([403,409].includes(error.status)) await this.load();
    } finally { this.setData({reserveSending:""}); }
  },
  async replaceEventSeat(event) {
    if(this.data.busy) return;
    const {desk,seat,name}=event.currentTarget.dataset;
    const rule=this.data.advancedRound?"按上一轮全场淘汰选手总积分及同分规则顺延，再使用管理方添加或已接受邀请的替补。":"优先按候补顺序补位。无候补时，开赛前仅部分赛制允许减少席位。";
    const approved=await confirmAction({title:"确认选手无法参赛",confirmText:"确认移除",danger:true,content:name+" 将失去参赛资格。"+rule});
    if(approved) await this.mutate(this.path+"/scores/desks/"+desk+"/seats/"+seat+"/replace","POST");
  },
  async confirmEvent(event) {
    if(this.data.busy) return;
    const {desk,game,number,version}=event.currentTarget.dataset;
    if(!await confirmAction({title:"确认本桌成绩",content:"第 "+number+" 桌 · 第 "+game+" 局，计分后无法修改，可能触发换桌或晋级。",confirmText:"确认计分",cancelText:"返回核对"})) return;
    return this.submitSnapshot(this.path+"/scores/desks/"+desk+"/games/"+game+"/confirm","POST",version,desk);
  },
  async submitSnapshot(path,method,version,desk="") {
    if(!version) {
      await this.load();
      wx.showToast({icon:"none",title:"缺少操作版本，请刷新后重新核对"});
      return;
    }
    return this.mutate(path+"?snapshot="+encodeURIComponent(version),method,undefined,desk);
  },
  async mutate(path,method,data,pendingDesk="") {
    if(this.data.busy) return;
    this.setData({busy:true,error:"",pendingDesk});
    try {
      const result=await request(path,method,data);
      if(result?.replacementName&&path.endsWith("/replace")) wx.showToast({title:"候补已入座"});
      this.setData({selectedRow:""});
      if(!await this.load()) this.setData({syncWarning:"操作已提交，最新状态未同步，请重新加载。"});
    } catch(error) {
      if([403,409].includes(error.status) && !await this.load())
        this.setData({syncWarning:"操作未完成，最新状态加载失败，请重新加载。"});
      wx.showToast({title:error.message,icon:"none",duration:3000});
      this.setData({busy:false,error:error.message});
    }
    finally { this.setData({pendingDesk:""}); }
  }
});


// 供回归脚本直接验证栏目切换和报分逻辑，不影响小程序页面注册。
if (typeof module !== "undefined" && module.exports) {
  module.exports = {openScore, filteredRoster, scoreDesk, availableSections, resolveSection, signupActions};
}
