const {request}=require("../../api");

Page({
  data:{mode:"casual",rows:[],busy:false,error:""},
  onLoad(options) {
    if(options.mode==="competition") this.setData({mode:"competition"});
  },
  onShow() { this.load(); },
  select(event) {
    const mode=event.currentTarget.dataset.mode;
    if (mode!==this.data.mode) {
      this.setData({mode,rows:[]});
      this.load();
    }
  },
  async load() {
    const attempt=this.attempt=(this.attempt||0)+1;
    this.setData({busy:true,error:""});
    try {
      const rows=await request("/leaderboards?mode="+this.data.mode);
      if(attempt===this.attempt) this.setData({rows:rows.map((row,index)=>({...row,key:index}))});
    } catch(error) {
      if(attempt===this.attempt) this.setData({error:error.message});
    } finally {
      if(attempt===this.attempt) this.setData({busy:false});
    }
  }
});
