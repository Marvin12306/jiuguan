const { apiOrigin } = require("./config");
const sessionKey = "jiuguan-session";
function request(path, method = "GET", data) {
  return new Promise((resolve, reject) => {
    if (!apiOrigin) { reject(new Error("请先配置小程序接口地址")); return; }
    const token = wx.getStorageSync(sessionKey);
    wx.request({
      url: apiOrigin.replace(/\/$/, "") + "/api/v1" + path,
      method, data,
      header: token ? { Authorization: "Bearer " + token } : {},
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) resolve(response.data);
        else {
          if (response.statusCode === 401 && path !== "/auth/login") wx.removeStorageSync(sessionKey);
          const error=new Error(response.data?.message || "操作失败，请重试");
          if(response.statusCode===409 && /^\d+$/.test(response.data?.carId||"")) error.carId=response.data.carId;
          reject(error);
        }
      },
      fail() { reject(new Error("连接失败，请检查网络和接口配置")); }
    });
  });
}
const carStatus = { recruiting:"招募中", locked:"已锁车", disbanded:"已解散", cancelled:"已取消" };
const eventStatus = { registration_open:"报名中", draw_pending:"待分桌", draw_blocked:"待处理", drawn:"已分桌", running:"进行中", results_public:"成绩已公示", completed:"已结束", cancelled:"已取消" };
function beijingTime(instant) {
  if(!instant) return "随时可开";
  const value=new Date(Date.parse(instant)+8*60*60*1000);
  const iso=value.toISOString();
  return iso.slice(5,10).replace("-","/")+" "+iso.slice(11,16)+" 开打";
}
function openRecruitingCar(error) {
  if(!error.carId) return false;
  wx.navigateTo({url:"/pages/detail/index?type=cars&id="+error.carId,
    success:()=>wx.showToast({title:"已返回所在车队",icon:"none"})});
  return true;
}
function copyGameId(id) {
  if (!/^[^#\s]+#[0-9]+$/.test(id || "")) {
    wx.showToast({title:"暂无有效战网 ID",icon:"none"});
    return;
  }
  wx.setClipboardData({data:id,fail:()=>wx.showToast({title:"复制失败，请重试",icon:"none"})});
}
module.exports = { copyGameId, request, sessionKey, carStatus, eventStatus, beijingTime, openRecruitingCar };
