import { consoleDraft, managementTools, quotaPreview } from "./event-console.js";
import { confirmAction } from "./dialog-ui.js";

const titles={reserve:"递补意向",merge:"合并微信账号",consent:"重复账号合并授权",deliveries:"微信投递记录",scores:"已确认成绩纠错"};
const decisions={ready:"愿意递补",declined:"放弃递补",pending:"未回应"};
const safe=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const button=(key,label)=>`<button type="button" class="quiet" data-op="${key}">${label}</button>`;
export function operations(kind,id="") {
  return `<details class="panel ops" data-tool="${kind}" data-key="${id}"><summary>${titles[kind]}</summary><div class="stack" data-body></div><p role="status"></p></details>`;
}
const reason='<label>操作原因<input name="reason" maxlength="200" placeholder="填写原因，保存到操作记录"></label>';
const line=(left,right)=>`<div class="row"><span>${safe(left)}</span><strong>${safe(right)}</strong></div>`;

export function bindOperations(root,api,notice,render,admin=false) {
  const states=new WeakMap();
  const endpoint=id=>(admin?"/admin":"")+"/operations/events/"+id;
  async function run(box,key) {
    const {tool,key:id}=box.dataset;
    if(tool==="event" && box.dataset.individual!=="true") return;
    const body=box.querySelector("[data-body]");
    const status=box.querySelector('[role="status"]');
    const val=name=>body.querySelector('[name="'+name+'"]')?.value.trim()||"";
    const why=()=>{if(!val("reason")) {body.querySelector('[name="reason"]')?.focus(); throw Error("请填写操作原因");}return val("reason");};
    const data=states.get(box);
    if(box.getAttribute("aria-busy")==="true") {
      if(tool==="event" && key==="load") box.dataset.pendingLoad="true";
      return;
    }
    box.setAttribute("aria-busy","true");
    if(tool!=="event" || key!=="load" || !data) status.textContent="处理中…";
    try {
      if(key==="load") {
        if(tool==="consent") body.innerHTML=`<p>两个账号分别登录，按相同方向授权。15 分钟内由管理员核对。合并后微信可登录保留账号，旧账号停用。</p>
          <label>转出微信的战网 ID<input name="source" placeholder="昵称#数字"></label>
          <label>保留的网页战网 ID<input name="target" placeholder="昵称#数字"></label>
          <div class="actions">${button("approve","授权合并")}${button("cancel","撤销授权")}</div>`;
        if(tool==="merge") body.innerHTML=`<p>保留当前玩家 #${id} 的网页密码和战网 ID。请先核实双方身份。</p>
          <label>微信来源玩家编号<input name="source" inputmode="numeric"></label>${button("preview","检查合并冲突")}<div class="stack" data-preview></div>`;
        if(tool==="event") {
          const d=await api(endpoint(id));
          if(!box.isConnected) return;
          if(String(d.stage.number)!==box.dataset.stageNo) throw Error("轮次已更新，请刷新战况");
          if(data?.snapshot!==d.snapshot || !body.childElementCount) {
            const draft=box.consoleDraft || consoleDraft(box);
            delete box.consoleDraft;
            const focus=body.contains(document.activeElement)?document.activeElement.name:null;
            body.innerHTML=managementTools(d);
            if(draft.draw===String(d.stage.draw)) {
              for(const part of body.querySelectorAll("[data-ops-part]"))
                part.open=draft.opened.includes(part.dataset.opsPart)
                  || (part.dataset.opsPart==="picks" && d.stage.due && !data?.stage.due);
              for(const name of ["reason","quota"]) {
                const field=body.querySelector(`[name="${name}"]`);
                if(field && draft[name]!=null) field.value=draft[name];
                if(field && focus===name) field.focus({preventScroll:true});
              }
            }
            box.dataset.draw=String(d.stage.draw);
            states.set(box,d);
          }
        }
        if(tool==="reserve") {
          const r=await api(endpoint(id)+"/reserve");
          states.set(box,r);
          body.innerHTML=r.draw?`<p>当前意向 · ${decisions[r.decision]}。按上轮积分顺延，实际入座以名单为准。</p>
            <div class="actions">${button("ready","愿意递补")}${button("declined","放弃递补")}</div>`:"你当前不在可递补名单内。";
        }
        if(tool==="scores") {
          const rows=await api("/admin/corrections/"+id);
          states.set(box,rows);
          body.innerHTML=rows.length?`<p>交换同一局两位选手的名次，同步重算积分与成就。已晋级或公示的结果不可直接修改。</p>
            ${["first","second"].map((k,i)=>`<label>选手 ${i+1}<select name="${k}"><option value="">选择局次与选手</option>${rows.map((r,j)=>`<option value="${j}">${safe(r.label)} · 第${r.position}名 · ${safe(r.name)}</option>`).join("")}</select></label>`).join("")}
            ${reason}${button("swap","核对并交换名次")}`:"暂无可纠错对局。赛事仅支持当前尚未结算的资格轮。";
        }
      }
      if(tool==="deliveries") {
        const user=val("user");
        if(user&&!/^\d+$/.test(user)) throw Error("请填写玩家编号");
        const rows=await api("/admin/deliveries"+(user?"?user="+user:""));
        const labels={pending:"待发送",sent:"已提交微信",sending:"发送中",failed:"失败",expired:"已过期"};
        body.innerHTML=`<label>玩家编号<input name="user" value="${user}" inputmode="numeric"></label>${button("search","查询最近 60 条")}`+
          (rows.map(r=>line(r.kind+" #"+r.target+" · 玩家 "+r.uid,(r.uncertain?"结果未知":labels[r.state])+" · "+r.attempts+" 次 · "+r.stamp)).join("")||"暂无记录");
      }
      if(key==="preview") {
        const source=Number(val("source"));
        states.delete(box);
        const target=body.querySelector("[data-preview]");
        target.innerHTML="";
        const form={source,target:Number(id)};
        const d=await api("/admin/account-merge","POST",form);
        states.set(box,{...form,preview:d.preview});
        target.innerHTML=d.accounts.map((a,i)=>line((i?"保留 · ":"停用 · ")+a.tag,a.games+" 局 · "+a.events+" 个有效报名")).join("")+
          `<p>已授权 ${d.approved}/2。将迁移微信、成绩与有效报名，两个账号都需重新登录。</p>${d.approved===2?reason+button("merge","确认合并"):""}`;
      }
      if(tool==="event" && key!=="load" && (!data || String(data.stage.number)!==box.dataset.stageNo))
        throw Error("轮次已更新，请刷新战况");
      if(key==="diff") {
        const q=Number(val("quota"));
        const result=body.querySelector("[data-diff]");
        delete data.quota;
        result.replaceChildren();
        result.innerHTML=quotaPreview(data,q);
        data.quota=q;
      }
      if(!["load","preview","diff","search"].includes(key)) {
        let path=endpoint(id),payload,message;
        if(tool==="event") {
          const resize=["retain","quota"].includes(key);
          if(resize && data.quota!==Number(val("quota"))) throw Error("人数有变化，请重新预览");
          payload={draw:data.stage.draw,snapshot:data.snapshot,action:key,quota:resize?data.quota:0,reason:why()};
          message=`第 ${data.stage.number} 轮 · `+(key==="quota"?`将晋级人数调整为 ${data.quota} 人并重新随机分桌，现有座位会改变。`:
            key==="retain"?`保留现有座位并补齐至 ${data.quota} 人？`:
            key==="publish"?`确认 ${data.proposed.length} 人晋级并生成下一轮分桌？`:
            box.querySelector('[data-op="'+key+'"]').textContent+"？");
        } else if(tool==="reserve") {
          path+="/reserve";payload={draw:data.draw,decision:key};message=decisions[key]+"？";
        } else if(tool==="merge") {
          if(!data||data.source!==Number(val("source"))) throw Error("请重新预览");
          path="/admin/account-merge";payload={...data,reason:why()};message="停用 #"+data.source+"，将微信及战绩移入 #"+id+"？";
        } else if(tool==="consent") {
          path="/me/merge-consent";payload={source:val("source"),target:val("target"),cancel:key==="cancel"};
          message=payload.cancel?"撤销本人合并授权？":"将 "+payload.source+" 的微信与数据移入 "+payload.target+"？仅授权本人拥有的两个账号。";
        } else {
          const a=data[val("first")],b=data[val("second")];
          if(!a||!b||a.game!==b.game||a.uid===b.uid) throw Error("请选择同一局两位不同选手");
          path="/admin/corrections/"+id;
          payload={first:a,second:b,reason:why()};
          message=a.label+" · "+a.name+" 第"+a.position+"名与 "+b.name+" 第"+b.position+"名互换？";
        }
        if(await confirmAction(message,{danger:true})) {
          if(!box.isConnected) return;
          if(tool==="event" && (String(data.stage.number)!==box.dataset.stageNo ||
             (payload.quota && payload.quota!==Number(val("quota"))))) throw Error("轮次或人数已变，请重新核对");
          await api(path,"POST",payload);
          notice(key==="approve"?"已授权，15 分钟内有效":"操作已完成");
          if(tool==="event") delete box.dataset.draw;
          await render();
        }
      }
      status.textContent="";
    } catch(error) {
      status.textContent=error.message;
      if(tool==="event" && key!=="load") notice(error.message,true);
    }
    finally {
      box.removeAttribute("aria-busy");
      if(box.dataset.pendingLoad && box.isConnected && box.open) {
        delete box.dataset.pendingLoad;
        run(box,"load");
      }
    }
  }
  root.addEventListener("console-refresh",e=>{
    const box=e.target;
    if(!box.matches(".match-console[open]")) return;
    const data=states.get(box);
    if(data && String(data.stage.number)!==box.dataset.stageNo) states.delete(box);
    run(box,"load");
  });
  root.addEventListener("input",e=>{
    if(!e.target.matches('.match-console [name="quota"]')) return;
    const box=e.target.closest(".match-console");
    const data=states.get(box);
    if(data) delete data.quota;
    box.querySelector("[data-diff]").replaceChildren();
    box.querySelector("[role=status]").textContent="";
  });
  root.addEventListener("toggle",e=>{
    if(e.target.matches?.("details[data-tool]")&&e.target.open) run(e.target,"load");
  },true);
  root.addEventListener("click",e=>{
    const btn=e.target.closest("[data-op]");
    if(btn) run(btn.closest("[data-tool]"),btn.dataset.op);
  });
}
