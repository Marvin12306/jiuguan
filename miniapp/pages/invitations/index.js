const {eventTitle}=require("../../event-display");
const {request,requireLogin,beijingTime,openRecruitingCar}=require("../../api");
const statuses={pending:"待回应",accepted:"已接受",added:"管理方添加",declined:"已拒绝",expired:"已失效",revoked:"已撤回"};

Page({
  data:{items:[],groups:[],busy:false,error:"",actionId:""},
  onLoad() { if (requireLogin()) wx.setNavigationBarTitle({title:"我的邀请"}); },
  onShow() { if (requireLogin()) this.load(); },
  async load() {
    if(this.data.busy) return;
    if(!requireLogin()) return;
    this.setData({busy:true,error:""});
    try {
      const [records,reserves]=await Promise.all([
        request("/cars/invitations/mine"), request("/events/reserve-invitations/mine")
      ]);
      const items=records.map(invite=>({...invite,actionable:invite.status==="pending",label:statuses[invite.status]||invite.status,startLabel:beijingTime(invite.startsAt)}))
        .concat(reserves.map(({title,...invite})=>({...invite,id:"event-"+invite.eventId,carTitle:eventTitle(title,invite.eventId),startLabel:"赛事替补",
          actionable:invite.status==="pending" && invite.available,
          label:invite.status==="pending" && !invite.available ? "已失效" : statuses[invite.status]||invite.status})));
      const groups=[
        {title:"待回应",items:items.filter(invite=>invite.actionable)},
        {title:"历史邀请",items:items.filter(invite=>!invite.actionable)}
      ].filter(group=>group.items.length);
      this.setData({items,groups});
    } catch(error) {this.setData({error:error.message});}
    finally {this.setData({busy:false});}
  },
  async respond(event) {
    if(this.data.busy||this.data.actionId) return;
    const {id,decision}=event.currentTarget.dataset;
    const invite=this.data.items.find(item=>item.id===id&&item.actionable);
    if(!invite||!["accept","decline"].includes(decision)) return;
    this.setData({actionId:id,error:""});
    try {
      if (invite.eventId) {
        await request("/events/"+invite.eventId+"/reserve-invitations/mine","PUT",{accept:decision==="accept"});
        await this.load();
        wx.showToast({title:decision==="accept"?"已加入候补":"已拒绝邀请"});
        return;
      }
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
