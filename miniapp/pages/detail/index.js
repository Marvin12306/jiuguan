const Dialog = require("../../vendor/vant/dialog/dialog").default;
const { copyGameId, request, sessionKey, carStatus, eventStatus, beijingTime, openRecruitingCar } = require("../../api");
const ranks=[1,2,3,4,5,6,7,8];
const rankButtons=(selected,occupied)=>ranks.map(rank=>({rank,selected:selected===rank,blocked:occupied.includes(rank)}));
function confirmAction({title,content}) {
  return Dialog.confirm({title,message:content}).then(()=>true,()=>false);
}
Page({
  copyBattleTag(event) { copyGameId(event.currentTarget.dataset.gameId); },
  data:{ busy:false,error:"",record:null,desks:[],results:[],rounds:[],members:[],kind:"",button:"",carScores:[],carActions:[],selectedRow:"",history:[],openHistory:"",showRoster:false,registrations:[],reminder:null,reminderBusy:false,showInvite:false,inviteBusy:false },
  onLoad(options) {
    if (!["cars","events"].includes(options.type) || !/^\d+$/.test(options.id || "")) {
      this.setData({ error:"记录地址无效" }); return;
    }
    this.path = "/" + options.type + "/" + options.id;
    this.setData({ kind:options.type });
  },
  onShow() { if(this.path) this.load(); },
  onShareAppMessage() {
    if(!this.data.record || !this.data.shareable) return {title:"酒馆战棋社群",path:"/pages/home/index"};
    const {kind,record}=this.data;
    const prefix=this.data.canShare?(kind==="events"?"参赛邀请":"上车邀请"):(kind==="events"?"赛事详情":"约局详情");
    return {title:prefix+" · "+record.title,
      path:"/pages/detail/index?type="+kind+"&id="+record.id};
  },
  async load() {
    if(!this.path) return;
    this.setData({ busy:true,error:"" });
    try {
      const isCar = this.data.kind === "cars";
      const detail = await request(this.path);
      const record = isCar ? detail.car : detail.event;
      const signedIn = Boolean(wx.getStorageSync(sessionKey));
      const [board,me]=await Promise.all([
        isCar?null:request(this.path+"/scores"),
        signedIn?request("/me"):null
      ]);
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
      const reminder=(isCar&&joined&&activeCar || !isCar&&detail.myRegistration==="confirmed")?
        await request(this.path+"/wechat-reminder").catch(()=>null):null;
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
      this.setData({
        achievementBadges, achievementThemes, reminder,carScores,carActions,round,carScoring:detail.scoringEnabled,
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
        teamStandings:(detail.teamStandings||[]).map(row=>({...row,key:row.round+"-"+row.name})), teams:detail.teams||[], joinableTeams:(detail.teams||[]).filter(team=>team.members.length<record.teamSize),
        createTeam:canJoin && record.teamMode==="free" && (detail.teams||[]).length<record.capacity/record.teamSize,
        teamSignup:canJoin && record.teamMode==="free",teamIndex:0,
        signupOpenLabel:isCar?"":record.signupOpensAt?beijingTime(record.signupOpensAt).replace(" 开打",""):"发布即开放",
        startsLabel:record.instantEvent&&["registration_open","draw_blocked"].includes(record.status)?"满员自动开赛":beijingTime(record.startsAt),
        registrations:isCar?[]:[
          {title:"正式报名",people:(detail.registrants||[]).filter(person=>person.status==="confirmed")},
          {title:"候补",people:(detail.registrants||[]).filter(person=>person.status==="waitlisted")},
          {title:"弃权",people:(detail.registrants||[]).filter(person=>person.status==="removed")}
        ],
        signupLabel:isCar?"":beijingTime(record.signupClosesAt).replace(" 开打",""),
        history:(board?.history||[]).map(table=>({...table,key:table.stage+"-"+table.table})),
        members:(detail.members || []).map(member=>({...member,captain:member.id===record.captainId,
          removable:activeCar&&captain&&!hasDepartures&&member.id!==me.id})), rounds:[...(detail.rounds || [])].reverse().map(round=>({...round,
          tables:round.tables.map(table=>({...table,mine:!!me&&table.seats.some(seat=>seat.playerId===me.id)}))
            .sort((a,b)=>Number(b.mine)-Number(a.mine))
        })), drawIssue:detail.drawIssue || "", results:board?.results || [],
        desks:(board?.desks || []).filter(desk => desk.myTable || desk.canReplace || desk.seats.some(seat => seat.editable))
          .map(desk => ({ ...desk, reported:desk.seats.filter(seat=>seat.rank).length, ready:desk.open && desk.seats.length>0 && desk.seats.every(seat=>seat.rank), seats:desk.seats.map(seat => ({ ...seat, options:rankButtons(seat.rank,seat.occupiedRanks)
          })) })),
        button:canJoin && record.teamMode!=="free" ? (isCar ? "加入约局" : record.confirmed >= record.capacity ? "加入候补" : "报名参赛") : "",
        joined:joined ? (isCar ? "已上车" : detail.myRegistration === "waitlisted" ? "候补中" : "已报名") : detail.myRegistration==="removed"?"已判弃权":""
      });
    } catch (error) { this.setData({ error:error.message }); }
    finally { this.setData({ busy:false }); }
  },
  selectTeam(event) { this.setData({teamIndex:Number(event.detail.value)}); },
  async join(event) {
    if (this.data.busy) return;
    if (!wx.getStorageSync(sessionKey)) {
      wx.navigateTo({url:"/pages/home/index?tab=me"}); return;
    }
    const choice=event.currentTarget.dataset.teamAction;
    const team=choice==="join"?{teamId:this.data.joinableTeams[this.data.teamIndex]?.id}
      :choice==="create"?{teamName:event.detail.value.teamName.trim()}:undefined;
    this.setData({ busy:true,error:"" });
    try {
      await request(this.path + (this.data.kind === "cars" ? "/join" : "/registration"),"POST",team);
      await this.load();
    } catch (error) { this.setData({ busy:false,error:openRecruitingCar(error)?"":error.message }); }
  },
  toggleRoster() { this.setData({showRoster:!this.data.showRoster}); },
  toggleHistory(event) {
    const {key}=event.currentTarget.dataset;
    this.setData({openHistory:this.data.openHistory===key?"":key});
  },
  toggleRank(event) {
    const {row}=event.currentTarget.dataset;
    this.setData({selectedRow:this.data.selectedRow===row?"":row});
  },
  async chooseRank(event) {
    if(this.data.busy) return;
    const {desk,player,rank}=event.currentTarget.dataset;
    const table=this.data.desks.find(item=>item.id===desk);
    const path=table?this.path+"/scores/desks/"+desk+"/games/"+table.nextGame+"/seats/"+player:
      this.path+"/rounds/"+this.data.round.id+"/players/"+player;
    await this.mutate(path,"PUT",{rank:Number(rank)});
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
      const approved=await confirmAction({title:"解散车队",content:"已确认的战绩会保留。"});
      if(!approved) return;
    }
    await this.mutate(this.path+"/rounds/"+this.data.round.id+"/"+key,"POST");
  },
  async subscribeReminder() {
    const templateId=this.data.reminder?.templateId;
    if(!templateId||this.data.reminderBusy) return;
    this.setData({reminderBusy:true,error:""});
    try {
      const choices=await wx.requestSubscribeMessage({tmplIds:[templateId]});
      if(choices[templateId]!=="accept") {
        wx.showToast({title:"未开启本次提醒",icon:"none"});
        return;
      }
      await request(this.path+"/wechat-reminder","POST");
      const kind=this.data.reminder.kind;
      this.setData({reminder:{subscribed:true,kind}});
      wx.showToast({title:kind==="full"?"已订阅满员提醒":kind==="event"?"已订阅开赛提醒":"已订阅开打提醒"});
    } catch(error) {this.setData({error:error.message||error.errMsg||"提醒订阅失败，请重试"});}
    finally {this.setData({reminderBusy:false});}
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
    return confirmAction({title:"确认弃权",content:"晋级轮将按上一轮同桌名次递补。"})
      .then(approved=>{if(approved) return this.mutate(this.path+"/registration","DELETE");});
  },
  async replaceEventSeat(event) {
    if(this.data.busy) return;
    const {desk,seat}=event.currentTarget.dataset;
    const approved=await confirmAction({title:"确认选手无法参赛",content:"首轮优先使用报名候补，晋级轮按上一轮同桌名次递补。"});
    if(approved) await this.mutate(this.path+"/scores/desks/"+desk+"/seats/"+seat+"/replace","POST");
  },
  confirmEvent(event) {
    const { desk,game }=event.currentTarget.dataset;
    return this.mutate(this.path+"/scores/desks/"+desk+"/games/"+game+"/confirm","POST");
  },
  async mutate(path,method,data) {
    if(this.data.busy) return;
    this.setData({busy:true,error:""});
    try {
      const result=await request(path,method,data);
      if(result?.replacementName&&path.endsWith("/replace")) wx.showToast({title:"候补已入座"});
      this.setData({selectedRow:""});
      await this.load();
    } catch(error) {this.setData({busy:false,error:error.message});}
  }
});
