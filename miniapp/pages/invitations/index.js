const {request,sessionKey,beijingTime,openRecruitingCar}=require("../../api");
const statuses={pending:"待回应",accepted:"已接受",declined:"已拒绝",expired:"已失效",revoked:"已撤回"};

Page({
  data:{items:[],groups:[],busy:false,error:"",actionId:""},
  onLoad() { wx.setNavigationBarTitle({title:"我的邀请"}); },
  onShow() { this.load(); },
  async load() {
    if(this.data.busy) return;
    if(!wx.getStorageSync(sessionKey)) {this.setData({items:[],groups:[],error:"请先登录再查看邀请"});return;}
    this.setData({busy:true,error:""});
    try {
      const records=await request("/cars/invitations/mine");
      const items=records.map(invite=>({...invite,label:statuses[invite.status]||invite.status,startLabel:beijingTime(invite.startsAt)}));
      const groups=[
        {title:"待回应",items:items.filter(invite=>invite.status==="pending")},
        {title:"历史邀请",items:items.filter(invite=>invite.status!=="pending")}
      ].filter(group=>group.items.length);
      this.setData({items,groups});
    } catch(error) {this.setData({error:error.message});}
    finally {this.setData({busy:false});}
  },
  async respond(event) {
    if(this.data.busy||this.data.actionId) return;
    const {id,decision}=event.currentTarget.dataset;
    const invite=this.data.items.find(item=>item.id===id&&item.status==="pending");
    if(!invite||!["accept","decline"].includes(decision)) return;
    this.setData({actionId:id,error:""});
    try {
      await request("/cars/invitations/"+id+"/"+decision,"POST");
      if(decision==="accept") {
        wx.navigateTo({url:"/pages/detail/index?type=cars&id="+invite.carId+"&suggestReminder=1"});
      } else {
        await this.load();
      }
    } catch(error) {if(!openRecruitingCar(error)) this.setData({error:error.message});}
    finally {this.setData({actionId:""});}
  }
});
