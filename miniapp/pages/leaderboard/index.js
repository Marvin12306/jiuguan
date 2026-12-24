const {request, requireLogin}=require("../../api");

Page({
  data:{mode:"casual",rows:[],busy:false,error:"",seasonName:""},
  onLoad(options) {
    if (!requireLogin()) return;
    if(["competition","hosting"].includes(options.mode)) this.setData({mode:options.mode});
  },
  onShow() { if (requireLogin()) this.load(); },
  select(event) {
    const mode=event.currentTarget.dataset.mode;
    if (mode!==this.data.mode) {
      this.setData({mode,rows:[],mine:null,podium:[],seasonName:""});
      this.load();
    }
  },
  async load() {
    const attempt=this.attempt=(this.attempt||0)+1;
    this.setData({busy:true,error:""});
    try {
      const {mode}=this.data;
      const hosting=mode==="hosting";
      const [rows,seasons]=await Promise.all([
        request("/leaderboards/standings?mode="+mode),
        hosting?request("/seasons"):[]
      ]);
      const active=seasons.find(item=>item.endsAt==null);
      const seasonName = active?.name || "S1";
      if (attempt !== this.attempt) return;
      const standings = rows.map((row,key) => {
        const badges = row.anonymous ? null : row.badges;
        const theme = badges?.wins ? "achievement-gold achievement-crown"
          : badges?.eighths ? "achievement-purple achievement-stars"
          : badges?.crown ? "order-theme"
          : badges?.goldenDriver ? "achievement-driver" : "";
        return {...row,key,badges,theme,value:hosting ? row.games : row.points};
      });
      const visible = standings.slice(0,100);
      this.setData({rows:visible, seasonName, unit:hosting ? "次" : "分",
        mine:standings.find(row=>row.mine) || null,
        podium:visible.slice(0,3).filter(row=>row.rank<=3)});

    } catch(error) {
      if(attempt===this.attempt) this.setData({error:error.message,rows:[],mine:null,podium:[],seasonName:""});
    } finally {
      if(attempt===this.attempt) this.setData({busy:false});
    }
  }
});
