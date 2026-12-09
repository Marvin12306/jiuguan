const vendor = "/vendor/";
let vue;
const libraries = new Map();

function loadScript(file) {
  return new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src=vendor+file;
    script.onload=resolve;
    script.onerror=reject;
    document.head.append(script);
  });
}

function loadLibrary(kind) {
  if (!libraries.has(kind)) {
    const style=document.createElement("link");
    style.rel="stylesheet";
    style.href=vendor+kind+".css";
    const css=new Promise((resolve,reject)=>{style.onload=resolve;style.onerror=reject;});
    document.head.append(style);
    vue??=loadScript("vue.js").catch(error=>{vue=undefined;throw error;});
    libraries.set(kind,Promise.all([vue.then(()=>loadScript(kind+".js")),css]).catch(error=>{
      style.remove();
      libraries.delete(kind);
      throw error;
    }));
  }
  return libraries.get(kind);
}

export async function confirmAction(message, {
  desktopOnly=false, title="确认操作", confirmText="确认", cancelText="取消", danger=false
}={}) {
  const mobile=!desktopOnly&&matchMedia("(max-width: 760px)").matches;
  try {
    await loadLibrary(mobile?"vant":"element-ui");
  } catch {
    return window.confirm(message);
  }
  const focused=document.activeElement;
  try {
    if (mobile) {
      await window.vant.Dialog.confirm({
        title,message,confirmButtonText:confirmText,cancelButtonText:cancelText,
        className:`tavern-confirm-dialog${danger?" is-danger":""}`,
        confirmButtonColor:danger?"#ffc3ba":"#ffdb9d",cancelButtonColor:"#ebdbe5",
        closeOnClickOverlay:false
      });
    } else {
      await window.ELEMENT.MessageBox.confirm(message,title,{
        confirmButtonText:confirmText,cancelButtonText:cancelText,closeOnClickModal:false,
        showClose:false,autofocus:false,customClass:`tavern-confirm-dialog${danger?" is-danger":""}`
      });
    }
    return true;
  } catch {
    return false;
  } finally {
    if(focused?.isConnected) focused.focus({preventScroll:true});
  }
}

export async function chooseDateTime(current) {
  const mobile=matchMedia("(max-width: 760px)").matches;
  await loadLibrary(mobile?"vant":"element-ui");
  const initial=current?new Date(current.replace(" ","T")):null;
  if(!mobile) {
    const pad=value=>String(value).padStart(2,"0");
    const selection={day:initial,hour:current?.slice(-5,-3)??"",minute:current?.slice(-2)??"",error:false};
    const desktopPicker={
      data:()=>selection,
      render(h) {
        const select=(key,label,count,step)=>h("label",{class:"event-desktop-field"},[
          h("span",label),
          h("el-select",{
            props:{value:this[key],placeholder:label,popperClass:"event-time-element-popup"},
            attrs:{"aria-label":label},
            on:{input:value=>{this[key]=value;this.error=false;}}
          },Array.from({length:count},(_,i)=>{
            const value=pad(i*step);
            return h("el-option",{key:value,props:{label:value,value}});
          }))
        ]);
        const quickDay=(label,offset)=>h("el-button",{
          props:{size:"mini",plain:true},
          on:{click:()=>{
            const day=new Date(new Date(Date.now()+8*3600000).toISOString().slice(0,10)+"T12:00:00");
            day.setDate(day.getDate()+offset);
            this.day=day;
            this.error=false;
          }}
        },label);
        return h("div",{class:"event-desktop-picker"},[
          h("div",{class:"event-desktop-date-row"},[
            h("div",{class:"event-desktop-date-heading"},[
              h("span","日期"),
              h("div",{class:"event-desktop-quick-days"},[quickDay("今天",0),quickDay("明天",1)])
            ]),
            h("el-date-picker",{
                props:{value:this.day,type:"date",editable:false,appendToBody:false,placeholder:"选择日期",popperClass:"event-time-element-popup event-inline-calendar"},
                attrs:{"aria-label":"日期"},
                on:{input:value=>{this.day=value;this.error=false;}}
            })
          ]),
          h("div",{class:"event-desktop-time-row"},[select("hour","小时",24,1),select("minute","分钟",12,5)]),
          h("p",{class:{"event-desktop-feedback":true,"is-error":this.error},attrs:{"aria-live":"polite"}},
            this.error?"请选完整的日期、小时和分钟。":this.day&&this.hour&&this.minute?
              `${this.day.getFullYear()}-${pad(this.day.getMonth()+1)}-${pad(this.day.getDate())} ${this.hour}:${this.minute} · 北京时间`:
              "24 小时制，分钟每 5 分钟一档。")
        ]);
      }
    };
    await window.ELEMENT.MessageBox({
      title:"选择日期与时间",
      message:new window.Vue().$createElement(desktopPicker),
      customClass:"tavern-confirm-dialog event-desktop-dialog",
      showCancelButton:true,confirmButtonText:"使用此时间",cancelButtonText:"取消",closeOnClickModal:false,
      beforeClose(action,instance,done) {
        if(action==="confirm"&&(!selection.day||!selection.hour||!selection.minute)) {
          selection.error=true;
          return;
        }
        done();
      }
    });
    const day=new Date(selection.day);
    day.setHours(Number(selection.hour),Number(selection.minute),0,0);
    return day;
  }
  let picked=initial||new Date(new Date(Date.now()+8*3600000).toISOString().slice(0,16));
  const host=document.createElement("div");
  document.body.append(host);
  return new Promise(resolve=>{
    const instance=new window.Vue({
      render(h) {
        return h("van-popup",{props:{value:true,position:"bottom",round:true,closeOnClickOverlay:false}},[
          h("van-datetime-picker",{
            props:{value:picked,type:"datetime",title:"北京时间",filter:(type,options)=>type==="minute"?options.filter(value=>Number(value)%5===0):options},
            on:{input:value=>{picked=value;},confirm:finish,cancel:()=>finish(null)}
          })
        ]);
      }
    });
    function finish(value) {
      instance.$destroy();
      instance.$el.remove();
      host.remove();
      resolve(value);
    }
    instance.$mount(host);
  });
}
