const {request, requireLogin, carStatus, eventStatus, beijingTime} = require("../../api");

Page({
  data:{items:[], busy:false, error:"", more:false},
  onLoad({type}) {
    if (!requireLogin()) return;
    const cars = type === "cars";
    const title = cars ? "历史车队" : "我的赛事";
    wx.setNavigationBarTitle({title});
    this.setData({type:cars ? "cars" : "events", cars, title});
  },
  onShow() { if (requireLogin()) this.load(); },
  more() { return this.load(true); },
  async load(append=false) {
    if (this.data.busy) return;
    const {type, cars, items} = this.data;
    const previous = append === true ? items : [];
    const cursor = previous.length ? "?before="+previous[previous.length-1].id : "";
    this.setData({busy:true,error:""});
    try {
      const rows = await request("/"+type+"/mine/history"+cursor);
      const records = rows.map(row => ({
        id:row.id, title:row.title, status:(cars ? carStatus : eventStatus)[row.status] || row.status,
        time:row.startsAt ? beijingTime(row.startsAt) : "车号 "+row.id
      }));
      this.setData({items:previous.concat(records),more:records.length === 30});
    } catch(error) {
      this.setData({error:error.message,retryAppend:append === true});
    } finally { this.setData({busy:false}); }
  },
  retry() { return this.load(this.data.retryAppend); }
});
