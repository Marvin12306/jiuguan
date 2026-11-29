const $ = selector => document.querySelector(selector);
const storeKey = "tavern-prototype-v1";
const templates = [
  {name:"黄金公开赛式", rounds:"晋级轮每桌 3 局 · 前 4 晋级", final:"决赛有人累计达到 20 分，本局结算后排名"},
  {name:"宿舍英雄式", rounds:"晋级轮每桌 2 局 · 前 4 晋级", final:"决赛固定 3 局，按总分排名"},
  {name:"社群单桌赛", rounds:"单桌 8 人 · 固定 3 局", final:"按 3 局累计积分排名"}
];
const players = ["青麦", "棋盘边缘", "小酒杯", "月港", "慢一回合", "金色旅人", "雾杉", "炉火"];
const seed = {
  gameId:"麦芽#2026", signed:true,
  events:[
    {id:"e1",name:"炉边周末杯",mode:"单排",template:0,cap:16,joined:12,host:"青麦",time:"2026-11-29T20:00",deadline:"2026-11-29T18:30",status:"报名中",prize:300,goods:"冠军纪念徽章 × 1",description:"国服单排，报名免费。首轮随机分桌，每桌前四名晋级。开赛前请到赛事页查看桌号。",sponsors:[{name:"棋盘边缘",amount:100,status:"已确认"}],distribution:"第 1 名 ¥220 · 第 2 名 ¥120 · 第 3 名 ¥60"},
    {id:"e2",name:"深夜棋局挑战",mode:"单排",template:1,cap:16,joined:16,host:"月港",time:"2026-11-28T21:00",deadline:"2026-11-28T18:00",status:"已分桌",prize:200,goods:"",description:"两桌开打，决赛固定三局。",sponsors:[],tables:[players,[...players].reverse().map(name=>name+"·Ⅱ")]},
    {id:"e3",name:"麦芽八人桌",mode:"单排",template:2,cap:8,joined:8,host:"小酒杯",time:"2026-11-22T20:00",deadline:"2026-11-22T18:00",status:"已结束",prize:80,goods:"",description:"单桌三局积分赛。",sponsors:[],results:[{name:"青麦",rank:1,score:23},{name:"棋盘边缘",rank:2,score:20},{name:"小酒杯",rank:3,score:17}],payout:"已发放"}
  ],
  cars:[
    {id:"c1",name:"今晚单排开麦",mode:"单排",cap:4,time:"2026-11-28T21:00",host:"麦芽",members:["麦芽","棋盘边缘","炉火"],status:"招募中",description:"一起排队，打完一局就登记名次。",reports:[]},
    {id:"c2",name:"周末酒馆练习车",mode:"单排",cap:8,time:"2026-11-29T15:00",host:"青麦",members:["青麦","小酒杯","月港"],status:"已锁定",description:"练习不同流派，结束后登记名次。",reports:[{name:"麦芽",round:1,rank:2,status:"已确认"}]},
    {id:"c3",name:"下班休闲单排",mode:"单排",cap:8,time:"2026-11-28T20:30",host:"慢一回合",members:["慢一回合","金色旅人"],status:"招募中",description:"轻松约局，欢迎新朋友。",reports:[]}
  ],
  issues:[{id:"i1",type:"成绩争议",name:"炉边周末杯",text:"参赛者请求核对第 2 局名次",status:"待处理"},{id:"i2",type:"招募举报",name:"周末酒馆练习车",text:"请核实招募说明",status:"待处理"}],
  users:["麦芽",...players].map(name=>({name,status:"正常"})), logs:[{action:"确认赞助",target:"炉边周末杯 · ¥100",time:"2026-11-28 15:20"}]
};
let db;
try{db=JSON.parse(localStorage.getItem(storeKey)) || structuredClone(seed)}catch{db=structuredClone(seed)}
db.cars=db.cars.filter(car=>car.mode!=="双打"||car.id==="c1");
db.cars=db.cars.map(car=>car.id==="c1"&&car.mode==="双打"?structuredClone(seed.cars[0]):car);
db.events=db.events.filter(event=>event.mode!=="双打");
let filter = "全部";
const save = () => localStorage.setItem(storeKey,JSON.stringify(db));
const e = value => String(value ?? "").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const money = value => "¥"+Number(value||0).toLocaleString("zh-CN",{maximumFractionDigits:2});
const time = value => value ? value.replace("T"," ").slice(5) : "待定";
const link = (path,label,style="") => `<a class="btn ${style}" href="#${path}">${label}</a>`;
const btn = (action,label,style="") => `<button class="${style}" data-act="${e(action)}">${label}</button>`;
const tag = (label,style="") => `<span class="tag ${style}">${e(label)}</span>`;
const head = (title,subtitle="",action="") => `<div class="page-head"><div><h1>${e(title)}</h1>${subtitle?`<p>${e(subtitle)}</p>`:""}</div><div class="actions">${action}</div></div>`;
const section = (title,action="") => `<div class="section-head"><h2>${e(title)}</h2>${action}</div>`;
const panel = (title,body) => `<section class="panel"><h2>${title}</h2>${body}</section>`;
const empty = text => `<div class="empty">${text}</div>`;
const row = (title,sub="",right="") => `<div class="row"><div><strong>${title}</strong>${sub?`<br><small>${sub}</small>`:""}</div>${right}</div>`;
const tabset = (items,active) => `<div class="tabs">${items.map(([url,label,key])=>`<a class="${key===active?"active":""}" href="#${url}">${label}</a>`).join("")}</div>`;
const table = (columns,rows) => rows.length ? `<div class="table-wrap"><table><thead><tr>${columns.map(c=>`<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : empty("暂无记录");
const pool = event => Math.round(((+event.prize||0)+event.sponsors.filter(s=>s.status==="已确认").reduce((sum,s)=>sum+Number(s.amount),0))*100)/100;
const playerName = () => db.gameId.split("#")[0] || "麦芽";
const name = () => e(playerName());
const rankMedal = rank => `<span class="rank-medal rank-${Number(rank)}">${e(rank)}</span>`;
const placement = (rank,type) => [type==="event"?9:8,7,6,5,4,3,2,1][rank-1];
const route = () => (location.hash.slice(1)||"home").split("/");
const params = new URLSearchParams(location.search);
const reviewMode = params.get("review")==="1";
let channel = params.get("view")==="mini" ? "mini" : "web";
const playerNav = [["home","◈","酒馆首页"],["cars","♧","组队大厅"],["events","♜","赛事大厅"],["host","▤","主办工作台"],["me","◎","我的"]];
const adminNav = [["admin","◈","后台概览"],["admin/users","◎","用户管理"],["admin/content","♧","邀约与举报"],["admin/events","♜","赛事核查"],["admin/results","▤","成绩与申诉"],["admin/funds","◇","赞助与奖励"],["admin/logs","≡","操作日志"]];
function nav(items,path){
  return items.map(([url,icon,label])=>`<a href="#${url}" class="${path===url || (url!=="admin"&&path.startsWith(url+"/"))?"active":""}"><span>${icon}</span>${label}</a>`).join("");
}
function eventCard(x,i=0){
  const progress=Math.max(0,Math.min(100,100*x.joined/x.cap));
  const label="人";
  const theme=["ember","violet","teal"][i%3];
  return `<a class="card event-card ${theme}" href="#events/${x.id}">
    <div class="event-card-top"><span class="card-emblem" aria-hidden="true">${["♜","✦","◆"][i%3]}</span><div>${tag(x.status,x.status==="报名中"?"good":"dim")}<span class="event-mode">${e(x.mode)}</span></div></div>
    <div><h3>${e(x.name)}</h3><p class="card-format">${e(templates[x.template]?.name)}</p></div>
    <div class="card-dates"><span><small>开赛</small><strong>${time(x.time)}</strong></span><span><small>报名截止</small><strong>${time(x.deadline)}</strong></span></div>
    <div class="seat-status"><span>已报名</span><strong>${x.joined} / ${x.cap} ${label}</strong></div>
    <div class="seat-progress" style="--fill:${progress}%" role="progressbar" aria-label="报名进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(progress)}"><span></span></div>
    <div class="cardfoot"><span class="amount">${money(pool(x))}<small> 奖金池</small></span><span class="card-open">${x.status==="报名中"?"查看报名":"查看赛事"} <span aria-hidden="true">›</span></span></div>
  </a>`;
}
function carCard(x){
  const maxShown=Math.min(x.cap,8);
  return `<a class="card car-card" href="#cars/${x.id}">
    <div class="actions">${tag(x.mode)}${tag(x.status,x.status==="招募中"?"good":"dim")}</div><h3>${e(x.name)}</h3><p>${e(x.description)}</p>
    <div class="car-slots" aria-hidden="true">${Array.from({length:maxShown},(_,i)=>`<span class="car-slot ${x.members[i]?"filled":""}">${x.members[i]?e(x.members[i][0]):"+"}</span>`).join("")}</div>
    <div class="cardfoot"><span>${e(x.host)}<small> 发车</small></span><small>${x.members.length}/${x.cap} 人 · ${time(x.time)}</small></div>
  </a>`;
}
function homeDock(){
  const openCars=db.cars.filter(x=>x.status==="招募中").length;
  const openEvents=db.events.filter(x=>x.status==="报名中").length;
  return `<div class="tavern-dock" aria-label="快速入口">
    <a href="#cars"><span class="dock-token token-team" aria-hidden="true">♧</span><span><strong>找搭子</strong><small>${openCars} 个邀约招募中</small></span><span class="dock-arrow" aria-hidden="true">›</span></a>
    <a href="#events"><span class="dock-token token-event" aria-hidden="true">♜</span><span><strong>参加比赛</strong><small>${openEvents} 场赛事开放报名</small></span><span class="dock-arrow" aria-hidden="true">›</span></a>
    <a href="#me/history"><span class="dock-token token-results" aria-hidden="true">✦</span><span><strong>我的战绩</strong><small>车队与比赛成绩</small></span><span class="dock-arrow" aria-hidden="true">›</span></a>
  </div>`;
}
function home(){
  return `<section class="hero"><div><span class="eyebrow">国服酒馆战棋</span><h1>来酒馆喝一杯吧</h1><p>找搭子、约一局，或者来打一场社群杯。</p><div class="actions">${link("events","浏览赛事 →","primary")}${link("cars/new","发起约局","quiet")}</div></div><div class="hero-art" aria-hidden="true"></div></section>
  ${homeDock()}
  ${section("社群赛事",link("events","全部赛事 →","quiet"))}<div class="cards">${db.events.slice(0,3).map(eventCard).join("")}</div>
  ${section("正在招募的车队",link("cars","组队大厅 →","quiet"))}<div class="cards">${db.cars.filter(x=>x.status==="招募中").slice(0,3).map(carCard).join("")}</div>`;
}
const filters = options => `<div class="filters">${options.map(item=>btn("filter:"+item,item,item===filter?"primary":"quiet")).join("")}</div>`;
function list(type){
  const cars=type==="cars";
  const options=cars?["全部","招募中","已锁定","已结束"]:["全部","报名中","已分桌","进行中","已结束"];
  const items=(cars?db.cars:db.events).filter(x=>filter==="全部"||x.status===filter);
  return `${head(cars?"组队大厅":"赛事大厅",cars?"发起邀约，找齐这局的搭子。":"发现社群玩家发起的比赛。",link(type+"/new",cars?"+ 发起约局":"+ 创建赛事","primary"))}${filters(options)}<div class="section-head"><h2>${filter==="全部"?"全部"+(cars?"邀约":"赛事"):filter}</h2></div><div class="cards">${items.length?items.map(cars?carCard:eventCard).join(""):empty("没有符合条件的记录")}</div>`;
}
const input=(label,key,opts={})=>`<label class="${opts.full?"full":""}">${label}${opts.options?`<select name="${key}">${opts.options.map((o,i)=>`<option value="${e(opts.values?.[i]??o)}">${e(o)}</option>`).join("")}</select>`:opts.area?`<textarea name="${key}" ${opts.required?"required":""} placeholder="${e(opts.placeholder)}">${e(opts.value)}</textarea>`:`<input name="${key}" type="${opts.type||"text"}" ${opts.required?"required":""} ${opts.min!==undefined?`min="${opts.min}"`:""} ${opts.step?`step="${opts.step}"`:""} value="${e(opts.value)}" placeholder="${e(opts.placeholder)}">`}</label>`;
const submit=(label,extra="")=>`<div class="actions full"><button type="submit" class="primary">${label}</button>${extra}</div>`;
function create(type){
  const cars=type==="cars";
  return head(cars?"发起约局":"创建赛事",cars?"填写本次邀约的信息。":"报名截止后，系统按已公布的赛制自动随机分桌。",link(type,"返回"))+
    `<form class="panel form-grid" data-form="${cars?"create-car":"create-event"}">
    ${input(cars?"邀约名称":"赛事名称","name",{required:true,full:true})}
    <div class="form-subtitle full">${tag("国服单排")}</div>
    ${input(cars?"本车总人数":"报名人数","cap",{type:"number",min:2,required:true,value:cars?2:16})}
    ${input("开打时间","time",{type:"datetime-local",required:true})}
    ${cars?input("语音偏好","voice",{options:["不限","希望开麦","无需开麦"]}):input("报名截止","deadline",{type:"datetime-local",required:true})}
    ${cars?"":input("赛制模板","template",{options:templates.map(t=>t.name),values:[0,1,2],full:true})}
    ${cars?"":`<div id="template-preview" class="note full">${templates[0].rounds} · ${templates[0].final}</div>`}
    ${input(cars?"邀约说明":"比赛说明及替补规则","description",{area:true,full:true,required:true})}
    ${cars?"":input("初始奖金（人民币）","prize",{type:"number",min:0,step:0.01,value:0})+input("赞助方（选填）","sponsor")+input("实物奖品与奖励名次（选填）","goods",{full:true})}
    ${submit(cars?"发布邀约":"发布比赛",link(type,"取消","quiet"))}</form>`;
}
function rankPicker(selected){
  const max=8;
  return `<fieldset class="rank-field full"><legend>本局名次 <span>必填</span></legend><div class="rank-options">${Array.from({length:max},(_,i)=>{
    const rank=i+1;
    return `<label class="rank-option"><input type="radio" name="rank" value="${rank}" required ${rank===selected?"checked":""}><span>${rankMedal(rank)}<strong>第 ${rank} 名</strong></span></label>`;
  }).join("")}</div></fieldset>`;
}
function proofField(present){
  return `<details class="proof-field full"><summary>添加结算截图 <small>选填</small></summary><label>选择图片<input type="file" name="proof" accept="image/*"></label>${present?`<small>已登记 ${e(present)}</small>`:""}</details>`;
}
function roundGroups(reports){
  const groups=new Map();
  reports.forEach((result,index)=>{
    const id=`${result.desk||1}:${result.round}`;
    if(!groups.has(id))groups.set(id,{desk:result.desk||1,round:result.round,entries:[]});
    groups.get(id).entries.push({...result,index});
  });
  return [...groups.values()].sort((a,b)=>a.desk-b.desk||a.round-b.round);
}
function resultState(entry,group){
  const conflict=group.some(r=>r.index!==entry.index&&r.rank===entry.rank);
  return conflict?tag("名次冲突","warn"):tag(entry.status,entry.status==="已确认"?"good":"dim");
}
function reportForm(kind,item,index,manage=false,compact=false){
  const current=item.reports?.[index];
  const me=playerName();
  const assignedDesk=item.tables?.findIndex(group=>group.includes(item.myEntry)||group.includes(me))??-1;
  const nextRound=1;
  const context=`<div class="report-context full"><span class="score-icon" aria-hidden="true">${kind==="car"?"♧":"♜"}</span><div><strong>${e(item.name)}</strong><small>${manage?"负责人录入":e(db.gameId||"需登记游戏 ID")} · ${e(item.mode)}</small></div></div>`;
  const desks=item.tables?.map((_,i)=>i+1)||[1];
  const entryDesk=current?.desk??Math.max(1,assignedDesk+1);
  const deskOptions=[entryDesk,...desks.filter(d=>d!==entryDesk)];
  const body=context+
    (manage?input("玩家或队伍","name",{required:true,value:current?.name,full:true}):"")+
    (kind==="event"?input("桌号","desk",{options:deskOptions.map(d=>"第 "+d+" 桌"),values:deskOptions}):"")+
    input("局次","round",{type:"number",min:1,value:current?.round??nextRound,required:true,full:kind==="car"})+
    rankPicker(current?.rank)+proofField(current?.proof);
  const key=["report",kind,item.id,index??"",manage?"host":""].join(":");
  if(!compact)return {key,body,label:current?"保存成绩":"提交名次"};
  return `<form class="panel score-form form-grid" data-form="${key}"><div class="full"><h2>${kind==="car"?"登记本局成绩":"提交比赛名次"}</h2><p>填写名次即可提交，由${kind==="car"?"发车人":"主办方"}确认后计分。</p></div>${body}${submit("提交名次")}</form>`;
}
function scoreTile(label,value){
  return `<div class="score-tile"><small>${e(label)}</small><strong>${e(value)}</strong></div>`;
}
function carCaptain(car){
  return db.signed&&!!db.gameId&&(car.owner||car.host===playerName());
}
function carParticipant(car){
  return db.signed&&!!db.gameId&&(carCaptain(car)||car.members.includes(playerName()));
}
function currentCarRound(car){
  if(car.currentRound)return car.currentRound;
  const reports=car.reports||[];
  return reports.find(result=>result.status!=="已确认")?.round||Math.max(0,...reports.map(result=>result.round))+1;
}
function carRoundState(car){
  const number=currentCarRound(car);
  const confirmed=!!car.confirmedRounds?.[number];
  const members=car.confirmedRounds?.[number]||car.members;
  const reports=(car.reports||[]).filter(r=>r.round===number&&members.includes(r.name));
  const ready=members.length>0&&members.every(member=>reports.some(r=>r.name===member))&&new Set(reports.map(r=>r.rank)).size===reports.length;
  return {number,confirmed,members,reports,ready};
}
function carResults(x){
  const active=carRoundState(x);
  const done=x.status==="已结束";
  const captain=carCaptain(x);
  const participant=carParticipant(x);
  const groups=roundGroups(x.reports||[]);
  const history=groups.filter(g=>g.round!==active.number||done);
  const myPoints=(x.reports||[]).filter(r=>r.name===playerName()&&r.status==="已确认").reduce((sum,r)=>sum+placement(r.rank,"car"),0);
  const completed=groups.filter(g=>g.entries.every(r=>r.status==="已确认")).length;
  const reported=active.reports.length;
  const roster=active.members.map(member=>{
    const entry=active.reports.find(r=>r.name===member);
    const duplicate=entry&&active.reports.some(r=>r.name!==member&&r.rank===entry.rank);
    const state=duplicate?tag("名次重复","warn"):tag(entry?(active.confirmed?"已确认":"已登记"):"待登记",active.confirmed?"good":"dim");
    const index=active.members.indexOf(member);
    return `<div class="score-entry"><div class="score-player">${entry?rankMedal(entry.rank):'<span class="rank-medal rank-empty">–</span>'}<div><strong>${e(member)}</strong><small>${entry?"第 "+entry.rank+" 名":"待登记名次"}${entry?.proof?" · 已附截图":""}</small></div></div><div class="score-entry-actions">${active.confirmed&&entry?`<strong class="score-points">+${placement(entry.rank,"car")} 分</strong>`:""}${state}${participant&&!active.confirmed&&!done?btn("car-rank:"+x.id+":"+index,entry?"修改名次":"登记名次",entry?"quiet":""):""}</div></div>`;
  }).join("");
  const controls=active.confirmed?
    (captain?btn("car-next:"+x.id,"开始下一局","primary")+btn("end-car:"+x.id,"解散车队","danger"):""):
    (captain?btn("car-confirm:"+x.id,"确认本局成绩","primary"):"");
  const hint=active.confirmed?"本局积分已结算。等队长开始下一局或解散车队。":
    (participant?"本车成员均可登记或修改任意成员的名次。全员登记后，由队长核实确认。":"加入本车后可登记或修改当前局的名次。");
  return `<div class="score-layout car-board-layout"><div class="stack">
    <section class="panel score-overview"><div class="score-title"><h2>本车战绩</h2>${tag(done?"已解散":x.status,"dim")}</div><div class="score-tiles">${scoreTile("已确认局数",completed)}${scoreTile("本局已登记",done?"已结束":reported+" / "+active.members.length)}${scoreTile("我的积分",myPoints)}</div></section>
    ${done?"":`<section class="panel score-round current-car-round"><header><div><h3>第 ${active.number} 局</h3><small>${e(hint)}</small></div>${tag(active.confirmed?"已确认":active.ready?"待队长确认":"登记中",active.confirmed?"good":"dim")}</header>
       <div class="score-entries">${roster||empty("暂无本局成员")}</div>
       ${controls?`<div class="actions score-actions">${controls}</div>`:""}</section>`}
    <section class="panel score-round"><header><h3>历史成绩</h3></header>${history.length?history.map(group=>`<details class="history-round"><summary>第 ${group.round} 局 <small>${group.entries.length} 条成绩</small></summary>${group.entries.map(r=>`<div class="score-entry"><div class="score-player">${rankMedal(r.rank)}<strong>${e(r.name)}</strong></div><div class="score-entry-actions">${r.status==="已确认"?`<strong class="score-points">+${placement(r.rank,"car")} 分</strong>`:""}${resultState(r,group.entries)}</div></div>`).join("")}</details>`).join(""):empty("本车还没有已归档的对局。")}</section>
    </div><div class="stack score-side">${panel("本车阵容",x.members.map((member,i)=>row(e(member),i===0?"队长":"车队成员")).join(""))}${panel("车队计分",`<div class="score-scale">${[8,7,6,5,4,3,2,1].map((points,i)=>`<span>${rankMedal(i+1)}<small>${points} 分</small></span>`).join("")}</div>`)}</div></div>`;
}
function eventScoreSummary(x){
  const results=x.results||[];
  const top=results.filter(r=>r.rank<=3).sort((a,b)=>a.rank-b.rank);
  return `<section class="panel score-overview"><div class="score-title"><h2>最终排名</h2>${tag(results.length?"已公示":"等待公示",results.length?"good":"dim")}</div>
    ${top.length?`<div class="podium">${top.map(r=>`<div>${rankMedal(r.rank)}<strong>${e(r.name)}</strong><small>${r.score} 分</small></div>`).join("")}</div>`:"<p>主办方确认赛事成绩后，将在这里公布排名。</p>"}${results.length?resultsTable(x):""}</section>`;
}
function eventResults(x){
  const mine=(x.reports||[]).filter(r=>r.name===playerName()||r.name===x.myEntry);
  const groups=roundGroups(x.reports||[]);
  const gate=["报名中","待处理","已取消","已结束","成绩公示"].includes(x.status);
  return `<div class="score-layout"><div class="stack">${eventScoreSummary(x)}<section class="panel"><div class="score-title"><h2>我的逐局报分</h2>${btn("issue:"+x.id,"提交成绩异议","quiet")}</div>
    ${mine.length?mine.map(r=>{
      const group=groups.find(g=>g.desk===(r.desk||1)&&g.round===r.round);
      return `<div class="score-entry"><div class="score-player">${rankMedal(r.rank)}<div><strong>第 ${r.desk||1} 桌 · 第 ${r.round} 局</strong><small>第 ${r.rank} 名${r.proof?" · 已附截图":""}</small></div></div><div class="score-entry-actions">${resultState({...r,index:(x.reports||[]).indexOf(r)},group?.entries||[])}</div></div>`;
    }).join(""):empty("你还没有提交本场比赛的名次")}</section></div><div class="stack score-side">
    ${gate?panel("比赛报分",`<p>${x.status==="报名中"?"报名结束并完成分桌后可提交名次。":"当前比赛状态不接受新报分。"}</p>${link("events/"+x.id+"/schedule","查看分桌与赛程","quiet")}`):reportForm("event",x,undefined,false,true)}
    ${panel("赛事计分",`<div class="score-scale">${[9,7,6,5,4,3,2,1].map((value,i)=>`<span>${rankMedal(i+1)}<small>${value} 分</small></span>`).join("")}</div>`)}</div></div>`;
}
const scoreSelection={};
function hostScore(x){
  const reports=x.reports||[];
  const desks=[...new Set([...(x.tables||[]).map((_,i)=>i+1),...reports.map(r=>r.desk||1),1])].sort((a,b)=>a-b);
  const selection=scoreSelection[x.id]??={desk:1,round:1};
  const rounds=[...new Set([...Array.from({length:x.template===1?2:3},(_,i)=>i+1),...reports.filter(r=>(r.desk||1)===selection.desk).map(r=>r.round)])].sort((a,b)=>a-b);
  const entries=reports.map((r,index)=>({...r,index})).filter(r=>(r.desk||1)===selection.desk&&r.round===selection.round);
  const roster=x.tables?.[selection.desk-1]||[];
  const conflicts=entries.filter(r=>entries.some(other=>other.index!==r.index&&other.rank===r.rank));
  const waiting=entries.filter(r=>r.status!=="已确认").length;
  const deskData=[...new Set([...roster,...entries.map(r=>r.name)])];
  return `<div class="stack"><section class="panel score-workbench"><div class="score-title"><div><h2>逐局成绩核对</h2><p>选定桌次和局次，核对本桌已提交的名次。</p></div>${btn("host-report:"+x.id,"+ 录入名次","primary")}</div>
    <div class="score-controls"><label>桌次<select data-score="desk" data-event="${e(x.id)}">${desks.map(d=>`<option value="${d}" ${d===selection.desk?"selected":""}>第 ${d} 桌</option>`).join("")}</select></label><label>局次<select data-score="round" data-event="${e(x.id)}">${rounds.map(r=>`<option value="${r}" ${r===selection.round?"selected":""}>第 ${r} 局</option>`).join("")}</select></label><div class="score-work-status">${tag(entries.length+" / "+(roster.length||deskData.length)+" 已报分","dim")}${waiting?tag(waiting+" 人待确认","dim"):""}${conflicts.length?tag(conflicts.length+" 条名次冲突","warn"):""}</div></div>
    ${conflicts.length?`<p class="score-alert" role="status">本桌有重复名次，请先核对并更正冲突记录。</p>`:""}
    ${deskData.length?deskData.map(member=>{
      const entry=entries.find(r=>r.name===member);
      return `<div class="score-entry"><div class="score-player">${entry?rankMedal(entry.rank):'<span class="rank-medal rank-empty">–</span>'}<div><strong>${e(member)}</strong><small>${entry?"第 "+entry.rank+" 名"+(entry.proof?" · 已附截图":""):"尚未报分"}</small></div></div><div class="score-entry-actions">${entry?resultState(entry,entries):tag("未提交","dim")}${entry?btn("confirm-event:"+x.id+":"+entry.index,entry.status==="已确认"?"更正":"核对"):btn("host-fill:"+x.id+":"+roster.indexOf(member),"代录")}</div></div>`;
    }).join(""):empty("本桌本局暂无记录。分桌后将显示应报分名单。")}
    <div class="actions score-actions">${btn("confirm-desk:"+x.id,"确认本桌已报成绩",!waiting||conflicts.length?"quiet":"primary")}</div></section>
    <section class="panel"><div class="score-title"><h2>晋级与公示</h2><div class="actions">${btn("advance:"+x.id,"计算本轮晋级")}${btn("final:"+x.id,"登记最终名次")}</div></div>
    ${x.advanced?x.advanced.map((entry,i)=>row(e(entry.name),"第 "+entry.desk+" 桌 · "+entry.score+" 分",i+1)).join(""):"<p>完成本轮成绩核对后，可生成晋级候选名单。</p>"}</section>${eventScoreSummary(x)}</div>`;
}

function carDetail(x,tab){
  const path="cars/"+x.id;
  const lineup=panel("本次阵容",x.members.map((member,i)=>row(`<span class="avatar">${e(member[0])}</span>${e(member)}`,i===0?"发车人":"已加入",i&&carCaptain(x)&&x.status!=="已结束"?btn("kick:"+x.id+":"+i,"移出","danger"):"")).join("")+
    (carCaptain(x)&&x.status!=="已结束"?`<div class="actions">${btn("invite:"+x.id,"定向邀请")}${btn("lock-car:"+x.id,x.status==="已锁定"?"重新开放":"锁定阵容")}</div>`:""));
  return head(x.name,`${x.mode} · ${time(x.time)} · ${x.members.length}/${x.cap} 人 · ${x.status}`,btn("share","复制分享链接")+(x.status==="招募中"&&!carParticipant(x)?btn("join-car:"+x.id,"加入约局","primary"):x.mine&&x.status!=="已结束"?btn("join-car:"+x.id,"退出约局"):""))+
    tabset([[path,"邀约详情","info"],[path+"/results","日常战绩","results"]],tab)+
    (tab==="results"?carResults(x):
    `<div class="grid"><div class="stack">${panel("邀约说明",`<p>${e(x.description)}</p><p>发车人 ${e(x.host)} · 语音 ${e(x.voice||"不限")}</p>`)}${lineup}</div>${panel("日常战绩",`<p>车队成员可为本局任意成员登记名次。全员登记后由队长确认。</p>${link(path+"/results","查看战绩")}`)}</div>`);
}
function rules(x){
  const t=templates[x.template];
  return panel("赛制与晋级",`<p>${e(t?.name+" · "+t?.rounds)}</p><p>${e(t?.final)}</p>${t?`<div class="note">单局计分 9、7、6、5、4、3、2、1。总分相同依次比较最好、次好及其余单局名次，仍相同则比较最后一局名次。</div>`:""}`);
}
function brackets(x){
  if(!x.tables?.length)return empty(x.drawIssue?"待处理 · "+e(x.drawIssue):"报名截止后公布随机分桌。");
  return `<div class="draw-grid">${x.tables.map((members,i)=>`<section class="panel draw-table">
    <header><div class="draw-title"><span class="table-crest" aria-hidden="true">⚔</span><div><h2>第 ${i+1} 桌</h2><small>${members.length} 名玩家</small></div></div>${tag(x.advances?.[i] ??(x.tables.length===1?"单桌排名":"前 4 晋级"),"dim")}</header>
    <ol class="board-seats">${members.map((player,j)=>`<li><span class="seat-number">${String(j+1).padStart(2,"0")}</span><strong>${e(player)}</strong></li>`).join("")}</ol>
  </section>`).join("")}</div>`;
}
function resultsTable(x){
  return table(["名次","玩家或队伍","赛事积分","说明"],(x.results||[]).map(r=>[rankMedal(r.rank),e(r.name),r.score,e(r.note||"")]));
}
function sponsorPanel(x,admin=false){
  return panel("人民币奖金池",`<div class="prize-figure metric">${money(pool(x))}</div>${row("初始奖金",e(x.sponsor||"主办方"),money(x.prize))}${x.sponsors.map((s,i)=>row(e(s.name),e(s.status),`<div class="actions">${money(s.amount)}${admin&&s.status==="待确认"?btn("sponsor-confirm:"+x.id+":"+i,"确认到账","primary"):""}${admin&&s.status==="已确认"&&x.status==="已取消"?btn("sponsor-refund:"+x.id+":"+i,"登记退款"):""}</div>`)).join("")}
  <p>${e(x.distribution||"奖金分配待公示")}</p><p>${x.goods?"实物奖品 · "+e(x.goods):"暂无实物奖品"}</p>${admin?btn("prize:"+x.id,"登记分配与发放"):btn("sponsor:"+x.id,"登记赞助","primary")}`);
}
function eventBanner(x,action){
  const template=templates[x.template]?.name;
  return `<section class="event-banner"><div class="event-banner-symbol" aria-hidden="true">♜</div>
    <div class="event-banner-content"><div class="actions">${tag(x.status,x.status==="报名中"?"good":"dim")}<span class="banner-mode">${e(x.mode)} · ${e(template)}</span></div>
    <h1>${e(x.name)}</h1><div class="event-facts"><div><small>开赛时间</small><strong>${time(x.time)}</strong></div><div><small>报名截止</small><strong>${time(x.deadline)}</strong></div><div><small>已报名</small><strong>${x.joined} / ${x.cap} 人</strong></div></div>
    <div class="actions event-banner-actions">${action}${btn("share","复制赛事链接","quiet")}</div></div></section>`;
}
function eventDetail(x,tab){
  const path="events/"+x.id;
  const action=x.status==="报名中"?btn("register:"+x.id,x.mine==="候补"?"取消候补":x.mine?"取消报名":x.joined>=x.cap?"加入候补":"报名参赛","primary"):"";
  return eventBanner(x,action)+
    tabset([[path,"赛事概览","info"],[path+"/players","报名与候补","players"],[path+"/schedule","分桌与赛程","schedule"],[path+"/results","成绩与报分","results"],[path+"/sponsors","奖金与赞助","sponsors"]],tab)+
    ({info:`<div class="grid"><div class="stack">${panel("比赛说明",`<p class="event-description">${e(x.description)}</p><p>主办方 ${e(x.host)} · 报名截止 ${time(x.deadline)}</p>`)}${rules(x)}</div>${sponsorPanel(x)}</div>`,
      players:panel("报名 "+x.joined+"/"+x.cap+" 人",eventRoster(x).map(p=>row(e(p),"已确认")).join("")+`<p>候补 ${x.waitlist?.length||0} · 我的报名 ${e(x.mine||"未报名")}</p>`),
      schedule:brackets(x),
      results:eventResults(x),
      sponsors:sponsorPanel(x)}[tab]||"");
}
function profile(tab){
  return head("我的",db.gameId||"尚未登记游戏 ID",btn("profile","编辑游戏 ID","primary")+btn("signin",db.signed?"退出登录":"登录"))+
    tabset([["me","个人资料","info"],["me/cars","我的邀约","cars"],["me/events","我的报名","events"],["me/history","车队战绩","history"],["me/results","赛事成绩","results"],["me/sponsors","我的赞助","sponsors"]],tab)+
    ({info:panel("国服游戏资料",row("游戏 ID",e(db.gameId||"待登记"))+row("参与资格",db.signed&&db.gameId?"可发车、上车和参赛":"登录并登记游戏 ID 后可参与")),
      cars:panel("我的邀约",db.cars.filter(x=>x.mine||x.owner).map(x=>row(e(x.name),e(x.status),link("cars/"+x.id,"查看"))).join("")||empty("暂无自己的邀约")),
      events:panel("我的报名",db.events.filter(x=>x.mine).map(x=>row(e(x.name),e(x.mine),link("events/"+x.id,"查看"))).join("")||empty("暂无报名记录")),
      history:panel("车队战绩",table(["邀约","局次","名次","积分"],db.cars.flatMap(x=>x.reports.filter(r=>r.status==="已确认"&&e(r.name)===name()).map(r=>[e(x.name),r.round,r.rank,placement(r.rank,"car")])))),
      results:panel("赛事成绩",table(["赛事","名次","积分"],db.events.flatMap(x=>(x.results||[]).filter(r=>e(r.name)===name()).map(r=>[e(x.name),r.rank,r.score])))),
      sponsors:panel("我的赞助",table(["赛事","金额","状态"],db.events.flatMap(x=>x.sponsors.filter(s=>s.mine).map(s=>[e(x.name),money(s.amount),e(s.status)]))))}[tab]||"");
}
function host(x,tab){
  if(!x)return head("主办工作台","管理赛事报名、分桌、成绩和发奖。",link("events/new","+ 创建赛事","primary"))+
    panel("赛事列表",db.events.map(event=>row(e(event.name),e(event.status)+" · "+time(event.time),link("host/"+event.id,"进入工作台"))).join(""));
  const path="host/"+x.id;
  const people=eventRoster(x);
  return head(x.name,"主办工作台 · "+x.status,link("events/"+x.id,"查看公开赛事")+btn("cancel-event:"+x.id,"取消赛事","danger"))+
    tabset([[path,"报名名单","info"],[path+"/draw","分桌与替补","draw"],[path+"/score","报分与晋级","score"],[path+"/funds","赞助与发放","funds"]],tab)+
    ({info:panel("有效报名与候补",table(["玩家或队伍","状态"],[...people.map(p=>[e(p),tag("已确认","good")]),...(x.waitlist||[]).map(p=>[e(p),tag("候补","dim")])])+row("规则版本",e(x.version||"v1 · 已公示"))),
      draw:panel("分桌记录",`<p>报名截止后，系统按有效参赛名单随机分桌。</p><div class="actions">${reviewMode?btn("draw:"+x.id,"模拟报名截止","primary"):""}${x.tables?btn("redraw:"+x.id,"申请重抽")+btn("sub:"+x.id,"登记替补"):""}</div><p>${e(x.drawTime||"")}</p>`)+section("首轮分桌")+brackets(x),
      score:hostScore(x),
      funds:sponsorPanel(x,true)+panel("奖励发放",row("现金与实物",e(x.payout||"待发放"),btn("payout:"+x.id,"登记发放状态")))}[tab]||"");
}
function admin(tab){
  const headers={home:"后台概览",users:"用户管理",content:"邀约与举报",events:"赛事核查",results:"成绩与申诉",funds:"赞助与奖励",logs:"操作日志"};
  const pending=db.events.flatMap(x=>x.sponsors).filter(s=>s.status==="待确认").length;
  return head(headers[tab]||headers.home,({home:"查看赛事进度、资金登记和需要处理的事项。",users:"核对玩家身份及账号状态。",content:"处理社群邀约和用户举报。",events:"查看赛事规则、抽签结果与成绩记录。",results:"核查成绩异议与公示记录。",funds:"检查赞助到账、奖金发放和退款记录。",logs:"追踪赛事和平台管理操作。"})[tab])+
  ({home:`<div class="cards">${[["社群玩家",db.users.length],["赛事记录",db.events.length],["待确认赞助",pending]].map(([label,value])=>panel(label,`<div class="metric">${value}</div>`)).join("")}</div>${section("待处理记录")}${panel("举报与申诉",db.issues.map(x=>row(e(x.name),e(x.type+" · "+x.text),tag(x.status,"dim"))).join(""))}`,
    users:panel("玩家账号",table(["游戏昵称","状态","操作"],db.users.map((x,i)=>[e(x.name),tag(x.status,"dim"),btn("user:"+i,x.status==="正常"?"限制账号":"恢复账号")]))),
    content:panel("邀约内容",table(["邀约","发起人","状态","操作"],db.cars.map(x=>[e(x.name),e(x.host),tag(x.status,"dim"),btn("moderate:"+x.id,x.status==="已下架"?"恢复":"下架")]))+section("内容举报")+issues("招募举报")),
    events:`<div class="cards admin-metrics">${[["赛事总数",db.events.length],["开放报名",db.events.filter(x=>x.status==="报名中").length],["已完成",db.events.filter(x=>x.status==="已结束").length]].map(([label,value])=>panel(label,`<div class="metric">${value}</div>`)).join("")}</div>`+
      panel("赛事档案",`<div class="admin-filter"><label>搜索赛事<input id="event-search" type="search" placeholder="赛事名称或主办方"></label><label>赛事状态<select id="event-status"><option>全部</option><option>报名中</option><option>已分桌</option><option>进行中</option><option>成绩公示</option><option>已结束</option><option>已取消</option><option>待处理</option></select></label></div><div id="admin-event-list">${adminEvents()}</div>`),
    results:panel("成绩异议",issues("成绩争议"))+panel("已公示成绩",db.events.filter(x=>x.results?.length).map(x=>row(e(x.name),x.results.length+" 条成绩",link("events/"+x.id+"/results","查看"))).join("")),
    funds:panel("赞助和奖励流水",table(["赛事","奖金池","待确认","发放","操作"],db.events.map(x=>[e(x.name),money(pool(x)),x.sponsors.filter(s=>s.status==="待确认").length,e(x.payout||"待发放"),link("host/"+x.id+"/funds","查看明细")]))),
    logs:panel("操作记录",table(["时间","动作","对象"],db.logs.map(x=>[e(x.time),e(x.action),e(x.target)])))}[tab]||"");
}
function adminEvents(query="",status="全部"){
  const items=db.events.filter(x=>(status==="全部"||x.status===status)&&(x.name+" "+x.host).toLowerCase().includes(query.trim().toLowerCase()));
  return table(["赛事 / 主办方","状态","报名","报名截止","赛制","操作"],items.map(x=>[
    `<strong>${e(x.name)}</strong><br><small>${e(x.host)}</small>`,tag(x.status,x.status==="报名中"?"good":"dim"),x.joined+"/"+x.cap,time(x.deadline),e(templates[x.template]?.name),link("host/"+x.id,"查看记录","quiet")
  ]));
}
function issues(type){
  return db.issues.filter(x=>x.type===type).map(x=>row(e(x.name),e(x.text),x.status==="已处理"?tag(x.status,"good"):btn("resolve:"+x.id,"标记已处理"))).join("")||empty("暂无待处理记录");
}
function render(){
  const [zone,id,tab]=route();
  const path=route().join("/");
  const isAdmin=zone==="admin";
  const event=db.events.find(x=>x.id===id);
  const car=db.cars.find(x=>x.id===id);
  document.body.classList.toggle("mini",channel==="mini"&&!isAdmin);
  document.body.classList.toggle("admin-view",isAdmin);
  const body=({home,events:()=>id==="new"?create(zone):event?eventDetail(event,tab||"info"):list(zone),cars:()=>id==="new"?create(zone):car?carDetail(car,tab||"info"):list(zone),host:()=>host(event,tab||"info"),me:()=>profile(id||"info"),admin:()=>admin(id||"home")}[zone]||home)();
  const navigation=isAdmin?adminNav:playerNav;
  $("#app").innerHTML=`<div class="shell"><aside><a class="brand" href="#home"><span class="brand-mark" aria-hidden="true"><span>✦</span></span><span>来酒馆喝一杯吧<small>${isAdmin?"平台管理后台":"酒馆战棋社群"}</small></span></a><nav class="nav">${nav(navigation,path)}</nav><div class="aside-bottom">${link(isAdmin?"home":"admin",isAdmin?"返回玩家端":"平台管理后台","quiet")}</div></aside><div><header class="top"><span class="crumb">${isAdmin?"管理后台":channel==="mini"?"来酒馆喝一杯吧":"玩家端"}　/　${({home:"首页",cars:"组队大厅",events:"赛事大厅",host:"主办工作台",me:"我的",admin:"平台管理"})[zone]||"首页"}</span><div class="top-actions">${reviewMode?`<select aria-label="切换端" id="channel"><option value="web" ${!isAdmin&&channel==="web"?"selected":""}>玩家网页</option><option value="mini" ${!isAdmin&&channel==="mini"?"selected":""}>小程序预览</option><option value="admin" ${isAdmin?"selected":""}>平台后台</option></select>`:""}${isAdmin?link("home","返回玩家端","quiet"):`<a class="account-link" href="#me"><span class="avatar">${db.signed?name().slice(0,1):"访"}</span><span>${db.signed?name():"登录"}</span></a>`}</div></header><main>${body}</main></div><nav class="bottom">${nav(isAdmin?[adminNav[0],adminNav[3],adminNav[4],adminNav[5]]:playerNav,path)}</nav></div>`;
}
function modal(title,form,body,label="确认"){
  const dialog=$("#dialog");
  dialog.innerHTML=`<h2>${title}</h2><form class="form-grid" data-form="${e(form)}">${body}${submit(label,`<button type="button" data-act="close" class="quiet">取消</button>`)}</form>`;
  if(!dialog.open)dialog.showModal();
}
function toast(message){
  const el=$("#toast");
  el.textContent=message;
  el.style.display="block";
  clearTimeout(toast.timer);
  toast.timer=setTimeout(()=>{el.style.display="none"},2400);
}
function logged(){
  if(db.signed)return true;
  toast("请先登录");
  location.hash="me";
  return false;
}
function eligible(){
  if(!logged())return false;
  if(db.gameId)return true;
  modal("登记国服游戏 ID","profile",input("游戏 ID","gameId",{required:true,full:true,placeholder:"例如 麦芽#2026"}),"保存");
  return false;
}
function record(action,target){
  db.logs.unshift({action,target,time:new Date().toLocaleString("zh-CN",{hour12:false})});
}
function update(message){
  save();
  render();
  toast(message);
}
function draw(x,force=false){
  if(x.tables&&!force)return toast("分桌已生成，沿用原结果");
  if(["已取消","已结束","成绩公示"].includes(x.status))return toast("当前状态不可抽签");
  const roster=eventRoster(x);
  const size=8;
  if(x.template===2&&roster.length!==size || roster.length<2 || roster.length>size&&roster.length<10){
    x.drawIssue="当前人数无法按该模板分桌，请先调整名单或赛制";
    x.status="待处理";
    return update(x.drawIssue);
  }
  const random=[...roster];
  for(let i=random.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [random[i],random[j]]=[random[j],random[i]];
  }
  if(x.tables)(x.oldTables??=[]).push(x.tables);
  const count=Math.ceil(random.length/size);
  x.tables=Array.from({length:count},(_,i)=>random.filter((_,j)=>j%count===i));
  x.advances=x.tables.map(group=>count===1?"单桌排名":"前 "+Math.min(4,group.length-1)+" 晋级");
  x.status="已分桌";
  x.drawIssue="";
  x.drawTime="抽签时间 "+new Date().toLocaleString("zh-CN",{hour12:false});
  record(force?"重新抽签":"截止自动抽签",x.name);
  update("分桌结果已生成");
}
function calculate(x){
  const reports=(x.reports||[]).filter(r=>r.status==="已确认");
  if(!x.tables?.length||!reports.length)return toast("先生成分桌并确认逐局成绩");
  const rounds=x.template===1?2:3;
  const advanced=[];
  for(const [index,group] of x.tables.entries()){
    const desk=index+1;
    for(let round=1;round<=rounds;round++){
      const records=reports.filter(r=>r.desk===desk&&r.round===round);
      if(group.some(member=>!records.some(r=>r.name===member))||new Set(records.map(r=>r.rank)).size!==records.length)return toast("第 "+desk+" 桌第 "+round+" 局成绩不完整或有冲突");
    }
    const standings=group.map(member=>{
      const ranks=reports.filter(r=>r.name===member&&r.desk===desk&&r.round<=rounds).sort((a,b)=>a.round-b.round).map(r=>r.rank);
      return {name:member,desk,score:ranks.reduce((sum,rank)=>sum+placement(rank,"event"),0),ranks,best:[...ranks].sort((a,b)=>a-b)};
    });
    standings.sort((a,b)=>b.score-a.score||a.best.reduce((diff,rank,i)=>diff||rank-b.best[i],0)||a.ranks.at(-1)-b.ranks.at(-1));
    advanced.push(...standings.slice(0,Math.min(4,group.length)));
  }
  x.advanced=advanced;
  record("计算晋级候选",x.name);
  update("已计算晋级候选");
}
function report(kind,item,index,manage=false){
  if(!manage&&!eligible())return;
  const display=reportForm(kind,item,index,manage);
  modal(index!==undefined?"核对或更正名次":"登记单局名次",display.key,display.body,display.label);
}
async function action(key){
  const [op,id,index]=key.split(":");
  const x=db.events.find(item=>item.id===id);
  const c=db.cars.find(item=>item.id===id);
  const profileForm=()=>modal("国服游戏资料","profile",input("游戏 ID","gameId",{full:true,value:db.gameId,placeholder:"麦芽#2026"}),"保存");
  switch(op){
    case "close": return $("#dialog").close();
    case "filter": filter=id;return render();
    case "profile":return profileForm();
    case "signin": db.signed=!db.signed;return update(db.signed?"已登录":"已退出");
    case "share":
      try{await navigator.clipboard.writeText(location.href);return toast("已复制链接")}
      catch{return modal("分享链接","dismiss",input("链接","url",{value:location.href,full:true}),"关闭")}
    case "join-car":
      if(!eligible())return;
      if(c.mine){
        const active=carRoundState(c);
        if(!active.confirmed)c.reports=c.reports.filter(r=>r.round!==active.number||r.name!==c.mine);
        c.members=c.members.filter(p=>p!==c.mine);c.mine="";return update("已退出约局");
      }
      if(c.status!=="招募中"||c.members.length>=c.cap)return toast("本车暂未开放空位");
      c.mine=db.gameId.split("#")[0];c.members.push(c.mine);return update("已加入约局");
    case "kick":{
      if(!carCaptain(c)||!Number(index)||!c.members[index])return toast("仅队长可移出成员");
      const active=carRoundState(c);
      const member=c.members[index];
      if(!active.confirmed)c.reports=c.reports.filter(r=>r.round!==active.number||r.name!==member);
      if(member===c.mine)c.mine="";
      c.members.splice(Number(index),1);
      c.status="招募中";
      record("车队移出队员",c.name+" · "+member);
      return update("已移出，空位重新开放");
    }
    case "invite":
      if(!carCaptain(c))return toast("仅队长可邀请成员");
      return modal("定向邀请","invite:"+id,input("被邀请玩家","name",{required:true,full:true}),"登记邀请");
    case "lock-car":
      if(!carCaptain(c))return toast("仅队长可调整招募状态");
      c.status=c.status==="已锁定"?"招募中":"已锁定";return update(c.status);
    case "car-rank":{
      if(!carParticipant(c))return toast("加入本车后可登记名次");
      const active=carRoundState(c);
      const member=active.members[index];
      if(!member||active.confirmed||c.status==="已结束")return toast("本局成绩已锁定");
      const current=active.reports.find(r=>r.name===member);
      return modal(current?"修改本局名次":"登记本局名次","car-rank:"+id+":"+encodeURIComponent(member)+":"+active.number,
        `<div class="report-context full"><div><strong>${e(member)}</strong><small>第 ${active.number} 局 · ${e(c.name)}</small></div></div>`+rankPicker(current?.rank)+proofField(current?.proof),"保存名次");
    }
    case "car-confirm":{
      const active=carRoundState(c);
      if(!carCaptain(c)||c.status==="已结束"||active.confirmed)return;
      if(!active.ready)return toast("请先登记所有成员的名次，并更正重复名次");
      c.currentRound=active.number;
      (c.confirmedRounds??={})[active.number]=[...active.members];
      active.reports.forEach(r=>r.status="已确认");
      record("确认车队对局",c.name+" · 第 "+active.number+" 局");
      return update("本局已确认，可以开始下一局或解散车队");
    }
    case "car-next":{
      const active=carRoundState(c);
      if(!carCaptain(c)||!active.confirmed||c.status==="已结束")return;
      c.currentRound=active.number+1;
      return update("已开始第 "+c.currentRound+" 局");
    }
    case "end-car":
      if(!carCaptain(c)||!carRoundState(c).confirmed||c.status==="已结束")return;
      return modal("解散车队","car-end:"+id,`<p class="full">已确认战绩会保留在历史成绩中。</p>`,"确认解散");
    case "register":
      if(!eligible())return;
      if(x.status!=="报名中")return toast("报名已截止");
      if(x.mine){
        if(x.mine==="已确认")x.joined--;
        x.roster=x.roster?.filter(n=>n!==x.myEntry);
        x.waitlist=x.waitlist?.filter(n=>n!==x.myEntry);
        x.mine="";return update("已取消报名");
      }
      register(x,db.gameId.split("#")[0]);return;
    case "sponsor":
      if(!logged())return;
      if(!["报名中","已分桌","待处理"].includes(x.status))return toast("本场已停止接受赞助登记");
      return modal("登记赞助","sponsor:"+id,`<div class="note full">主办方确认到账后计入奖金池。系统仅登记，不提供收款。</div>`+input("金额（人民币）","amount",{type:"number",min:.01,step:.01,full:true,required:true})+input("留言（选填）","message",{full:true})+input("公开展示","visibility",{options:["显示昵称","匿名"],full:true}),"提交登记");
    case "sponsor-confirm":
      if(x.sponsors[index].status!=="待确认")return;
      x.sponsors[index].status="已确认";record("确认赞助",x.name+" · "+money(x.sponsors[index].amount));return update("已确认到账，奖金池已更新");
    case "sponsor-refund":x.sponsors[index].status="已退款";record("登记退款",x.name);return update("退款状态已登记");
    case "report-event":return report("event",x);
    case "host-report":
    case "host-fill":{
      report("event",x,undefined,true);
      const selected=scoreSelection[x.id];
      if(selected){
        $("#dialog [name=desk]").value=selected.desk;
        $("#dialog [name=round]").value=selected.round;
        if(op==="host-fill")$("#dialog [name=name]").value=x.tables?.[selected.desk-1]?.[Number(index)]||"";
      }
      return;
    }
    case "confirm-desk":{
      const selected=scoreSelection[x.id]||{desk:1,round:1};
      const entries=(x.reports||[]).filter(r=>(r.desk||1)===selected.desk&&r.round===selected.round);
      if(new Set(entries.map(r=>r.rank)).size!==entries.length)return toast("请先更正重复名次");
      const waiting=entries.filter(r=>r.status!=="已确认");
      if(!waiting.length)return toast("本桌本局暂无待确认成绩");
      waiting.forEach(r=>r.status="已确认");
      record("确认本桌成绩",x.name+" · 第 "+selected.desk+" 桌第 "+selected.round+" 局");
      return update("已确认 "+waiting.length+" 条成绩");
    }
    case "confirm-event":return report("event",x,Number(index),true);
    case "issue":return modal("提交成绩异议","issue:"+id,input("异议说明","text",{full:true,area:true,required:true}),"提交");
    case "draw":return draw(x);
    case "redraw":return modal("申请重抽","redraw:"+id,input("调整原因","reason",{area:true,full:true,required:true}),"确认重抽");
    case "sub":return modal("登记替补","sub:"+id,input("桌号","desk",{type:"number",min:1,value:1,required:true})+input("原玩家","original",{required:true})+input("替补玩家","replacement",{full:true,required:true}),"登记替补");
    case "advance":return calculate(x);
    case "final":return modal("登记并公示最终名次","final:"+id,input("成绩（每行：玩家、名次、积分）","results",{full:true,area:true,required:true,placeholder:"青麦，1，22\n麦芽，2，19"}),"公示成绩");
    case "prize":return modal("登记奖金分配与实物","prize:"+id,input("奖金分配说明","distribution",{full:true,area:true,value:x.distribution})+input("实物奖品","goods",{full:true,value:x.goods}),"保存分配");
    case "payout":return modal("奖励发放状态","payout:"+id,input("发放状态","status",{full:true,options:["待发放","已发放","异常"]})+input("备注","note",{full:true}),"保存");
    case "cancel-event":return modal("取消赛事","cancel:"+id,input("取消原因","reason",{full:true,area:true,required:true}),"确认取消");
    case "resolve":db.issues.find(i=>i.id===id).status="已处理";record("处理申诉",id);return update("已标记处理");
    case "user":{
      const user=db.users[id];user.status=user.status==="正常"?"已限制":"正常";record("更改玩家状态",user.name);return update("玩家状态已更新");
    }
    case "moderate":c.status=c.status==="已下架"?"招募中":"已下架";record("处理邀约内容",c.name);return update("邀约状态已更新");
  }
}
function eventRoster(x){
  return x.roster||x.tables?.flat()||Array.from({length:x.joined},(_,i)=>players[i%players.length]+(i>=players.length?"·"+(Math.floor(i/players.length)+1):""));
}
function register(x,entry){
  if(!x.roster)x.roster=eventRoster(x);
  x.myEntry=entry;
  if(x.joined>=x.cap){x.mine="候补";(x.waitlist??=[]).push(entry)}
  else {x.mine="已确认";x.joined++;x.roster.push(entry)}
  update(x.mine==="候补"?"已加入候补":"已报名");
}
function formSubmit(form){
  const data=Object.fromEntries(new FormData(form));
  const [kind,id,key,idx,manager]=form.dataset.form.split(":");
  const x=db.events.find(item=>item.id===id||item.id===key);
  const car=db.cars.find(item=>item.id===id||item.id===key);
  let status="已保存";
  switch(kind){
    case "dismiss":break;
    case "profile":
      if(data.gameId&&!/^.+#[0-9]+$/.test(data.gameId.trim()))return toast("填写完整游戏 ID，例如 麦芽#2026");
      db.gameId=data.gameId.trim();break;
    case "create-car":
    case "create-event":{
      if(!eligible())return;
      const event=kind==="create-event";
      if(event&&new Date(data.deadline)>=new Date(data.time))return toast("报名截止时间须早于开赛时间");
      if(event&&+data.template===2&&+data.cap!==8)return toast("单桌赛模板报名名额为 8 人");
      const id=(event?"e":"c")+Date.now();
      const item={...data,id,mode:"单排",cap:+data.cap,template:+data.template,prize:+data.prize,host:playerName(),owner:true};
      if(event){Object.assign(item,{joined:0,status:"报名中",sponsors:[]});item.demoDeadline=true;db.events.unshift(item)}
      else {Object.assign(item,{members:[item.host],status:"招募中",reports:[],currentRound:1});db.cars.unshift(item)}
      location.hash=(event?"events/":"cars/")+id;status=event?"赛事已发布":"邀约已发布";break;
    }
    case "invite":(car.invites??=[]).push(data.name);record("登记邀约邀请",car.name+" · "+data.name);status="邀请已登记";break;
    case "sponsor":x.sponsors.push({name:data.visibility==="匿名"?"匿名赞助人":db.gameId.split("#")[0]||"社群玩家",amount:+data.amount,status:"待确认",mine:true,message:data.message});status="赞助登记已提交，待主办方确认";break;
    case "car-rank":{
      const active=carRoundState(car);
      if(!carParticipant(car)||active.confirmed||car.status==="已结束"||active.number!==+idx)return toast("本局已变更，请重新打开登记");
      const member=decodeURIComponent(key);
      if(!active.members.includes(member))return toast("本局名单已变更");
      const rank=+data.rank;
      if(!Number.isInteger(rank)||rank<1||rank>8)return toast("请选择第 1 至第 8 名");
      const previous=active.reports.find(r=>r.name===member);
      const result={name:member,round:active.number,rank,desk:1,status:"待确认",proof:data.proof?.name||previous?.proof||"",updatedBy:playerName()};
      car.currentRound=active.number;
      if(previous){
        car.reports[car.reports.indexOf(previous)]=result;
        record("修改车队名次",car.name+" · "+member+" · "+previous.rank+" → "+rank);
      }else car.reports.push(result);
      status="名次已登记";break;
    }
    case "car-end":
      if(!carCaptain(car)||!carRoundState(car).confirmed)return;
      car.status="已结束";record("解散车队",car.name);status="车队已解散，战绩已归档";break;
    case "report":{
      const item=id==="event"?x:car;
      if(!manager&&!eligible())return;
      const editing=idx!==""&&idx!==undefined;
      const round=+data.round;
      const rank=+data.rank;
      const desk=+data.desk||1;
      const reporter=data.name?.trim()||playerName();
      if(!Number.isInteger(rank)||rank<1||rank>8)return toast("名次超出本局范围");
      const records=(item.reports??=[]);
      const existing=records.findIndex(r=>r.name===reporter&&r.round===round&&(r.desk||1)===desk);
      if(!editing&&existing>=0&&records[existing].status==="已确认")return toast("该局成绩已确认，请联系负责人更正");
      const clash=records.some((r,i)=>i!==(editing?Number(idx):existing)&&(r.desk||1)===desk&&r.round===round&&r.rank===rank);
      if(manager&&clash)return toast("同桌同局已有该名次，请先核对");
      const report={name:reporter,rank,round,desk,status:manager?"已确认":"待确认",proof:data.proof?.name||(editing?records[idx].proof:"")||""};
      if(editing){record("确认或更正成绩",item.name+" · "+records[idx].rank+" → "+rank);records[idx]=report}
      else if(existing>=0)records[existing]=report;
      else records.push(report);
      status=manager?"成绩已确认":"名次已提交，待确认";break;
    }
    case "issue":db.issues.unshift({id:"i"+Date.now(),name:x.name,type:"成绩争议",text:data.text,status:"待处理"});status="异议已提交";break;
    case "redraw":record("重抽说明",data.reason);$("#dialog").close();return draw(x,true);
    case "sub":{
      const group=x.tables?.[+data.desk-1];
      const position=group?.indexOf(data.original)??-1;
      if(position<0)return toast("原玩家不在该桌");
      group[position]=data.replacement;record("登记替补",x.name+" · "+data.original+" → "+data.replacement);
      break;
    }
    case "final":{
      const results=data.results.trim().split(/\n/).map(line=>{const [name,rank,score]=line.split(/[，,、]/).map(v=>v.trim());return {name,rank:+rank,score:+score}});
      if(results.some(r=>!r.name||!Number.isInteger(r.rank)||r.rank<1||!Number.isFinite(r.score))||new Set(results.map(r=>r.rank)).size!==results.length)return toast("请核对名次、积分与重复排名");
      if(x.results)record("更正最终成绩",x.name);
      x.results=results.sort((a,b)=>a.rank-b.rank);x.status="成绩公示";status="最终成绩已公示";break;
    }
    case "prize":x.distribution=data.distribution;x.goods=data.goods;record("更新奖励分配",x.name);break;
    case "payout":x.payout=data.status;record("登记奖励发放",x.name+" · "+data.status+" · "+data.note);if(data.status==="已发放")x.status="已结束";break;
    case "cancel":x.status="已取消";record("取消赛事",x.name+" · "+data.reason);status="赛事已取消";break;
  }
  if($("#dialog").open)$("#dialog").close();
  update(status);
}
function filterAdminEvents(){
  const list=$("#admin-event-list");
  if(list)list.innerHTML=adminEvents($("#event-search").value,$("#event-status").value);
}
$("#app").addEventListener("input",event=>{
  if(event.target.id==="event-search")filterAdminEvents();
});
$("#app").addEventListener("change",event=>{
  if(event.target.id==="event-status")filterAdminEvents();
  if(event.target.dataset.score){
    const selection=scoreSelection[event.target.dataset.event];
    selection[event.target.dataset.score]=+event.target.value;
    if(event.target.dataset.score==="desk")selection.round=1;
    render();
  }
  if(event.target.id==="channel"){
    const target=event.target.value;
    if(target==="admin")location.hash="admin";
    else {channel=target;if(route()[0]==="admin")location.hash="home";else render()}
  }
  if(event.target.name==="template"){
    const t=templates[+event.target.value];
    $("#template-preview").textContent=t?t.rounds+" · "+t.final:"";
  }
});
document.addEventListener("click",event=>{
  const control=event.target.closest("[data-act]");
  if(control)action(control.dataset.act);
});
document.addEventListener("submit",event=>{
  if(!event.target.dataset.form)return;
  event.preventDefault();
  formSubmit(event.target);
});
window.addEventListener("hashchange",()=>{filter="全部";render();window.scrollTo(0,0)});
setInterval(()=>{
  const due=db.events.filter(x=>x.demoDeadline&&x.status==="报名中"&&new Date(x.deadline)<=new Date());
  due.forEach(x=>draw(x));
},1000);
window.addEventListener("storage",event=>{
  if(event.key===storeKey&&event.newValue){db=JSON.parse(event.newValue);render()}
});
render();
