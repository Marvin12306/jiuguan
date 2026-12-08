const { apiOrigin } = require("./config");
const sessionKey = "jiuguan-session";
const wechatSessionKey = "jiuguan-wechat-session";
let renewal;

function saveSession(token, wechat = false) {
  wx.setStorageSync(sessionKey, token);
  if (wechat) wx.setStorageSync(wechatSessionKey, token);
  else wx.removeStorageSync(wechatSessionKey);
}

function clearSession() {
  wx.removeStorageSync(sessionKey);
  wx.removeStorageSync(wechatSessionKey);
}

async function renewWechatSession(token) {
  const {code} = await wx.login();
  if (!code) throw new Error("暂时无法恢复微信登录，请重试");
  const result = await send("/auth/wechat", "POST", {code});
  if (wx.getStorageSync(sessionKey) !== token) return null;
  if (result.token) saveSession(result.token, true);
  else clearSession();
  return result.token;
}

async function request(path, method = "GET", data) {
  const authRequest = path.startsWith("/auth/");
  const token = wx.getStorageSync(sessionKey);
  try {
    return await send(path, method, data, authRequest && path !== "/auth/logout" ? undefined : token);
  } catch (error) {
    if (error.status !== 401 || authRequest || !token) throw error;
    if (wx.getStorageSync(wechatSessionKey) === token && wx.getStorageSync(sessionKey) === token) {
      if (renewal?.token !== token) {
        const attempt = {token};
        attempt.promise = renewWechatSession(token).finally(() => {
          if (renewal === attempt) renewal = null;
        });
        renewal = attempt;
      }
      const renewed = await renewal.promise;
      if (renewed && wx.getStorageSync(sessionKey) === renewed) return send(path, method, data, renewed);
    }
    if (wx.getStorageSync(sessionKey) === token) clearSession();
    throw error;
  }
}

function send(path, method, data, token) {
  return new Promise((resolve, reject) => {
    if (!apiOrigin) { reject(new Error("请先配置小程序接口地址")); return; }
    wx.request({
      url: apiOrigin.replace(/\/$/, "") + "/api/v1" + path,
      method, data,
      header: token ? { Authorization: "Bearer " + token } : {},
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) resolve(response.data);
        else {
          const error=new Error(response.data?.message || "操作失败，请重试");
          error.status=response.statusCode;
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
module.exports = { copyGameId, request, sessionKey, saveSession, clearSession, carStatus, eventStatus, beijingTime, openRecruitingCar };
