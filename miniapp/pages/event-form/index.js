const {templateTitle}=require("../../event-display");
const {plan,preview,gameCounts,capacityLabels}=require("./planner");
const {request,sessionKey,requireLogin}=require("../../api");

Page({
  data:{overall:false,rotate:false,capacityIndex:1,roundIndex:0,gameIndex:1,sizeIndex:0,
    sizes:["2 人","4 人"],frequencyIndex:0,capacityLabels,gameCounts,rules:[],newRule:false,formatIndex:0,formats:["多轮晋级赛","8 人单桌赛"],finalIndex:0,finalKinds:["固定局数","达到积分门槛","BO5 听牌制"],advanceIndex:0,advances:["4 人","2 人","1 人"],modeIndex:0,placementIndex:0,teamAdvancementIndex:0,teamAdvancementModes:["按团队总分整队晋级","按各桌个人积分晋级"],placements:["队友可分桌","同队必须同桌"],modes:["个人赛","团队赛 · 随机分队","团队赛 · 自由组队"],working:false,error:""},
  onLoad(options) {
    if (!requireLogin()) return;
    const newRule=options.mode==="new-rule";
    this.setData({newRule,...plan(this.data)});
    wx.setNavigationBarTitle({title:newRule?"新建赛制模板":"赛制模板"});
  },
  onShow() {
    if(!requireLogin()) return;
    if(!this.data.newRule) this.loadRules();
  },
  async loadRules() {
    this.setData({working:true,error:""});
    try {
      const rules=await request("/event-rule-templates");
      this.setData({rules:rules.map(rule=>preview({...rule,title:templateTitle(rule.title)}))});
    }
    catch(error) {this.setData({error:error.message});}
    finally {this.setData({working:false});}
  },
  updatePlan(change) {
    const values={...this.data,...change};
    this.setData({...change,...plan(values,"roundIndex" in change),error:""});
  },
  chooseMode(event) {
    const {field,value}=event.currentTarget.dataset;
    if(field==="overall"||field==="rotate") this.updatePlan({[field]:value==="yes"});
  },
  changeCut(event) {
    const i=Number(event.currentTarget.dataset.index);
    const stages=this.data.stages.slice();
    stages[i]={...stages[i],next:stages[i].low+8*Number(event.detail.value)};
    this.updatePlan({stages});
  },
  selectTemplateField(event) {
    const key=event.currentTarget.dataset.field;
    if(["modeIndex","formatIndex","finalIndex","advanceIndex","placementIndex","teamAdvancementIndex",
        "sizeIndex","capacityIndex","roundIndex","gameIndex","frequencyIndex"].includes(key))
      this.updatePlan({[key]:Number(event.detail.value)});
  },
  async saveRule(event) {
    if(this.data.working) return;
    if(!wx.getStorageSync(sessionKey)) {this.setData({error:"请先在「我的」登录，再创建模板"});return;}
    const data=event.detail.value;
    const title=data.title.trim();
    if(!title) {this.setData({error:"请填写模板名称"});return;}
    const singleTable=this.data.formatIndex===1;
    const teamMode=["individual","random","free"][this.data.modeIndex];
    const teamSize=teamMode==="individual"?null:[2,4][this.data.sizeIndex];
    const overall=!singleTable&&this.data.overall;
    const qualifier=overall?{advanceTotals:this.data.stages.map(s=>s.next).join(","),
      suggestedCapacity:this.data.capacity,
      ...(this.data.rotating?{rotationEvery:this.data.frequencyIndex+1}:{})}
      :{advancePerTable:[4,2,1][this.data.advanceIndex]};
    const finalKind=["fixed_games","points_threshold","check_bo5"][this.data.finalIndex];
    this.setData({working:true,error:""});
    try {
      await request("/event-rule-templates","POST",{title,singleTable,teamMode,teamSize,finalKind,teammatesTogether:!!teamSize&&!this.data.rotating&&this.data.placementIndex===1,
        advanceByTeamScore:teamSize!=null&&!singleTable&&(overall||this.data.teamAdvancementIndex===0),
        ...(singleTable?{}:{regularGames:this.data.gameIndex+1,...qualifier}),
        ...(finalKind==="fixed_games"?{finalGames:Number(data.finalGames)}:
          finalKind==="points_threshold"?{finalThreshold:Number(data.finalThreshold)}:{checkThreshold:Number(data.checkThreshold)})});
      wx.navigateBack({fail:()=>wx.redirectTo({url:"/pages/event-form/index?mode=rules"})});
    } catch(error) {this.setData({error:error.message});}
    finally {this.setData({working:false});}
  },
});
