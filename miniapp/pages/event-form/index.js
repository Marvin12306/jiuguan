const {request,sessionKey}=require("../../api");

Page({
  data:{rules:[],newRule:false,formatIndex:0,formats:["多轮晋级赛","8 人单桌赛"],finalIndex:0,finalKinds:["固定局数","达到积分门槛","BO5 听牌制"],advanceIndex:0,advances:["4 人","2 人","1 人"],modeIndex:0,placementIndex:0,teamAdvancementIndex:0,teamAdvancementModes:["按团队总分整队晋级","按各桌个人积分晋级"],placements:["队友可分桌","同队必须同桌"],modes:["个人赛","团队赛 · 随机分队","团队赛 · 自由组队"],working:false,error:""},
  onLoad(options) {
    const newRule=options.mode==="new-rule";
    this.setData({newRule});
    wx.setNavigationBarTitle({title:newRule?"新建赛制模板":"赛制模板"});
  },
  onShow() {
    if(!this.data.newRule) this.loadRules();
  },
  async loadRules() {
    this.setData({working:true,error:""});
    try {this.setData({rules:await request("/event-rule-templates")});}
    catch(error) {this.setData({error:error.message});}
    finally {this.setData({working:false});}
  },
  selectTemplateField(event) {
    const key=event.currentTarget.dataset.field;
    if(["modeIndex","formatIndex","finalIndex","advanceIndex","placementIndex","teamAdvancementIndex"].includes(key)) this.setData({[key]:Number(event.detail.value)});
  },
  async saveRule(event) {
    if(this.data.working) return;
    if(!wx.getStorageSync(sessionKey)) {this.setData({error:"请先在「我的」登录，再创建模板"});return;}
    const data=event.detail.value;
    const title=data.title.trim();
    if(!title) {this.setData({error:"请填写模板名称"});return;}
    const singleTable=this.data.formatIndex===1;
    const teamMode=["individual","random","free"][this.data.modeIndex];
    const teamSize=teamMode==="individual"?null:Number(data.teamSize);
    if(teamMode!=="individual"&&(!Number.isInteger(teamSize)||![2,4].includes(teamSize))) {
      this.setData({error:singleTable?"8 人单桌赛只支持每队 2 人或 4 人":"每队人数须为 2 人或 4 人"});return;
    }
    const finalKind=["fixed_games","points_threshold","check_bo5"][this.data.finalIndex];
    this.setData({working:true,error:""});
    try {
      await request("/event-rule-templates","POST",{title,singleTable,teamMode,teamSize,finalKind,teammatesTogether:this.data.placementIndex===1,
        advanceByTeamScore:teamSize!=null&&!singleTable&&this.data.teamAdvancementIndex===0,
        ...(singleTable?{}:{regularGames:Number(data.regularGames),advancePerTable:[4,2,1][this.data.advanceIndex]}),
        ...(finalKind==="fixed_games"?{finalGames:Number(data.finalGames)}:
          finalKind==="points_threshold"?{finalThreshold:Number(data.finalThreshold)}:{checkThreshold:Number(data.checkThreshold)})});
      wx.navigateBack({fail:()=>wx.redirectTo({url:"/pages/event-form/index?mode=rules"})});
    } catch(error) {this.setData({error:error.message});}
    finally {this.setData({working:false});}
  },
});
