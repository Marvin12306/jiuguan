const {request}=require("../../api");

Page({
  data:{mode:"casual",rows:[],busy:false,error:"",season:"current",seasonOptions:[],seasonIndex:0},
  onLoad(options) {
    if(["competition","hosting"].includes(options.mode)) this.setData({mode:options.mode});
  },
  onShow() { this.load(); },
  select(event) {
    const mode=event.currentTarget.dataset.mode;
    if (mode!==this.data.mode) {
      this.setData({mode,rows:[]});
      this.load();
    }
  },
  selectSeason(event) {
    const option=this.data.seasonOptions[Number(event.detail.value)];
    if (option && option.id!==this.data.season) {
      this.setData({season:option.id,rows:[]});
      this.load();
    }
  },
  async load() {
    const attempt=this.attempt=(this.attempt||0)+1;
    this.setData({busy:true,error:""});
    try {
      const {mode,season}=this.data;
      const hosting=mode==="hosting";
      const [rows,seasons]=await Promise.all([
        request("/leaderboards?mode="+mode+(hosting?"&season="+encodeURIComponent(season):"")),
        hosting?request("/seasons"):[]
      ]);
      const active=seasons.find(item=>item.endsAt==null);
      const seasonOptions=[
        {id:"current",name:active?"当前赛季 · "+active.name:"当前赛季（尚未开启）"},
        {id:"all",name:"全部累计"},
        ...seasons.filter(item=>item.endsAt!=null)
      ];
      const seasonIndex=Math.max(0,seasonOptions.findIndex(option=>option.id===season));
      if(attempt===this.attempt) this.setData({rows:rows.map((row,index)=>({...row,key:index})),seasonOptions,seasonIndex});
    } catch(error) {
      if(attempt===this.attempt) this.setData({error:error.message});
    } finally {
      if(attempt===this.attempt) this.setData({busy:false});
    }
  }
});
