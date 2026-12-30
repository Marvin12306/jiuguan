// Controlled single select. The parent owns the value and may roll it back on save failure.
Component({
  properties:{
    label:String, range:Array, rangeKey:String, value:Number, disabled:Boolean,
    display:String, unit:String, compact:Boolean, decorated:Boolean
  },
  data:{items:[], expanded:false, anchor:""},
  observers:{
    "range,rangeKey,unit":function(range,key,unit) {
      const items=(range||[]).map((entry,index)=>{
        const name=key ? entry?.[key] : entry;
        const filename=key && entry?.icon || "";
        const icon=/^(layers|off|[\w-]+\.(png|jpg|svg))$/.test(filename) ? filename : "";
        return {index,id:entry?.id??entry?.key??index,name:String(name??"")+(unit||""),icon,disabled:!!entry?.disabled};
      });
      // Changing data may invalidate an open row (e.g. a live team selection).
      const invalidated=this.data.expanded && JSON.stringify(items)!==JSON.stringify(this.data.items);
      this.setData(invalidated ? {items,expanded:false,anchor:""} : {items});
    },
    "disabled,value":function() { if(this.data.expanded) this.close(); }
  },
  pageLifetimes:{hide(){ this.close(); }},
  methods:{
    open() {
      const {value,items,disabled,expanded}=this.data;
      if(disabled||expanded||!items.some(item=>!item.disabled)) return;
      this.setData({expanded:true,anchor:"item-"+Math.max(0,value-2)});
    },
    close() {
      if(this.data.expanded) this.setData({expanded:false,anchor:""});
    },
    choose(event) {
      const {value,items,disabled,expanded}=this.data;
      const index=Number(event.currentTarget.dataset.index);
      if(!expanded||disabled||!items[index]||items[index].disabled) return;
      this.close();
      if(index!==value) this.triggerEvent("change",{value:index});
    }
  }
});
