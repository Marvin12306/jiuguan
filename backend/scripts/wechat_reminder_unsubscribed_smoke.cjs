// 回归「未订阅提醒」这条路径。
//
// 核心断言：没订阅的用户绝不能收到任何微信提醒，即使同车有人订阅了。
// 现有两个脚本都没覆盖这个组合——它们只给 host 绑了微信身份，guest 没有，
// 所以「同车两人都能收微信消息、但只有一人订阅」这种情况没被验证过。
//
// 覆盖的场景：
//   1. 同车两人都绑了微信，只有 A 订阅 → 满员时只给 A 发一条
//   2. 定时提醒同理：到点只给订阅者发
//   3. 赛事开赛提醒：多人报名，只有订阅者收到
//   4. 未订阅者的 option 返回值：能订阅时给 templateId，已订阅时给 null
//   5. 没绑微信的用户：option 的 templateId 为 null，订阅返回 409
//   6. 中途退订（删掉订阅行）后，后续提醒不再发给该用户
const assert = require("node:assert/strict");
const {createServer} = require("node:http");
const {execFileSync} = require("node:child_process");
const {setTimeout: wait} = require("node:timers/promises");

const api = process.env.JIUGUAN_API;
const mockPort = Number(process.env.WECHAT_MOCK_PORT);
const mysql = process.env.JIUGUAN_TEST_MYSQL;

// 记录每一条真正发给微信的消息。
const messages = [];
const chunkedRequests = [];

const mock = createServer(async (request, response) => {
  response.setHeader("Content-Type", "text/plain");
  // 微信接口不接受分块传输的请求体，一律回 412。照着微信的真实行为拒收并记账。
  if (request.headers["transfer-encoding"]) {
    chunkedRequests.push(request.url);
    response.statusCode = 412;
    response.end();
    return;
  }
  let body = "";
  for await (const chunk of request) body += chunk;
  const data = JSON.parse(body);
  if (request.url === "/cgi-bin/stable_token") {
    response.end(JSON.stringify({access_token:"local-token",expires_in:7200}));
    return;
  }
  messages.push(data);
  response.end(JSON.stringify({errcode:0}));
});

// MySQL 连接：给了 JIUGUAN_TEST_MYSQL_HOST 走 TCP（CI 里的容器），否则走本地 socket。
const mysqlArgs = () => {
  const host = process.env.JIUGUAN_TEST_MYSQL_HOST;
  if (host) {
    const args = ["--no-defaults","-h",host,"-P",process.env.JIUGUAN_TEST_MYSQL_PORT||"3306",
      "-u",process.env.JIUGUAN_TEST_MYSQL_USER||"root"];
    const password = process.env.JIUGUAN_TEST_MYSQL_PASSWORD;
    if (password) args.push("-p"+password);
    return args;
  }
  assert.ok(process.env.JIUGUAN_TEST_SOCKET,"Provide JIUGUAN_TEST_SOCKET or JIUGUAN_TEST_MYSQL_HOST");
  return ["--no-defaults","--socket="+process.env.JIUGUAN_TEST_SOCKET,"-uroot"];
};

function sql(input) {
  execFileSync(mysql,[...mysqlArgs(),"jiuguan"],{input});
}

function query(input) {
  return execFileSync(mysql,[...mysqlArgs(),"-N","-B","jiuguan","-e",input],{encoding:"utf8"}).trim();
}

async function call(path, method="GET", data, token, status=200) {
  const response = await fetch(api+path, {method,
    headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
    body:data===undefined?undefined:JSON.stringify(data)});
  const raw=await response.text();
  assert.equal(response.status,status,path+" "+raw);
  return raw?JSON.parse(raw):null;
}

async function player(username,gameId) {
  const password="LocalReminderTest2026";
  const profile=await call("/auth/register","POST",{username,password,gameId},null,201);
  const {token}=await call("/auth/login","POST",{username,password});
  return {...profile,token};
}

/** 给指定用户绑一个微信 openid，返回该 openid。 */
function bindWechat(user, openid) {
  sql(`INSERT INTO auth_identities(user_id,provider,provider_scope,provider_subject)
       VALUES (${Number(user.id)},'wechat_mini','local-test','${openid}');`);
  return openid;
}

async function untilCount(count, timeoutMs=4000) {
  const deadline = Date.now()+timeoutMs;
  while (Date.now() < deadline && messages.length < count) await wait(100);
  return messages.length;
}

const recipients = () => messages.map(m => m.touser);
const note = (label, detail) => console.log(`  ✓ ${label}${detail ? " — " + detail : ""}`);

async function run() {
  const host = await player("unsub_host","未订阅队长#3001");
  const subscriber = await player("unsub_sub","已订阅队员#3002");
  const bystander = await player("unsub_bystander","未订阅队员#3003");
  const noWechat = await player("unsub_nowechat","没绑微信#3004");

  const hostOpenid = bindWechat(host,"openid-host");
  const subOpenid = bindWechat(subscriber,"openid-subscriber");
  const bystanderOpenid = bindWechat(bystander,"openid-bystander");
  // noWechat 故意不绑微信。

  const car = async (title,startsAt,capacity=2) =>
    (await call("/cars","POST",{title,capacity,startsAt},host.token,201)).car.id;
  const reminder = id => "/cars/"+id+"/wechat-reminder";
  const option = (id,token) => call(reminder(id),"GET",undefined,token);
  const subscribe = (id,token) => call(reminder(id),"POST",{},token,204);
  const disband = async id => {
    const detail = await call("/cars/"+id,"GET",undefined,host.token);
    await call("/cars/"+id+"/rounds/"+detail.currentRound.id+"/disband?snapshot="+detail.scorecardVersion,"POST",{},host.token,204);
  };

  console.log("=== 1. 满员提醒：同车三人都绑微信，只有 subscriber 订阅 ===");
  // capacity=3：host 建车后还有两个空位，subscriber 和 bystander 都能上。
  const fullCar = await car("满员只发订阅者", undefined, 3);
  await call("/cars/"+fullCar+"/join","POST",{},subscriber.token,204);

  // 满员前：两人都还有空位，option 应当给出 templateId。
  const subOption = await option(fullCar, subscriber.token);
  console.log(`  subscriber option（满员前）: ${JSON.stringify(subOption)}`);
  assert.deepEqual(subOption,{templateId:"mock-scheduled",subscribed:false,kind:"full"});
  note("有空位时未订阅者的 option 给出 templateId，可以订阅");

  await subscribe(fullCar, subscriber.token);
  assert.equal((await option(fullCar, subscriber.token)).subscribed,true);
  note("订阅后 subscriber 变为已订阅");

  // bystander 上车前先看 option：它还不是成员，应当什么都拿不到。
  const beforeJoin = await option(fullCar, bystander.token);
  console.log(`  bystander option（未加入车队）: ${JSON.stringify(beforeJoin)}`);
  assert.deepEqual(beforeJoin,{templateId:null,subscribed:false,kind:null,reason:"not_member"});
  note("不是车队成员时 option 不给 templateId，reason 说明原因");

  // bystander 上车，凑满 3 人触发满员提醒。
  await call("/cars/"+fullCar+"/join","POST",{},bystander.token,204);
  const bystanderOption = await option(fullCar, bystander.token);
  console.log(`  bystander option（满员后）: ${JSON.stringify(bystanderOption)}`);
  assert.equal(bystanderOption.subscribed,false);
  assert.equal(bystanderOption.templateId,null,"满员后不能再订阅满员提醒");
  assert.equal(bystanderOption.reason,"full");
  note("满员后未订阅者的 templateId 为 null，无法再订阅");

  const sent = await untilCount(1);
  console.log(`  发出 ${sent} 条，收件人: ${JSON.stringify(recipients())}`);
  assert.equal(sent,1,"应当只发一条给订阅者");
  assert.deepEqual(recipients(),[subOpenid]);
  assert.ok(!recipients().includes(bystanderOpenid),"未订阅的 bystander 绝不能收到");
  assert.ok(!recipients().includes(hostOpenid),"未订阅的 host 绝不能收到");
  note("满员时只给 subscriber 发一条，未订阅者一条都没收到");

  await wait(900);
  assert.equal(messages.length,1,"不应有额外发送");
  await disband(fullCar);

  console.log("\n=== 2. 定时提醒：到点只发订阅者 ===");
  const scheduledCar = await car("定时只发订阅者",new Date(Date.now()+60000).toISOString(),3);
  await call("/cars/"+scheduledCar+"/join","POST",{},subscriber.token,204);
  await call("/cars/"+scheduledCar+"/join","POST",{},bystander.token,204);
  await subscribe(scheduledCar, subscriber.token);
  const afterScheduled = await untilCount(2);
  console.log(`  发出 ${afterScheduled} 条，收件人: ${JSON.stringify(recipients())}`);
  assert.equal(afterScheduled,2);
  assert.deepEqual(recipients().slice(1),[subOpenid]);
  note("定时提醒同样只发给订阅者");
  await disband(scheduledCar);

  console.log("\n=== 3. 没绑微信的用户 ===");
  const noWechatCar = await car("没绑微信测试", undefined, 3);
  await call("/cars/"+noWechatCar+"/join","POST",{},noWechat.token,204);
  const noWechatOption = await option(noWechatCar, noWechat.token);
  console.log(`  option: ${JSON.stringify(noWechatOption)}`);
  assert.deepEqual(noWechatOption,{templateId:null,subscribed:false,kind:null,reason:"no_wechat"});
  note("没绑微信时 templateId 为 null，reason 为 no_wechat");

  // 直接调订阅接口应当被拒，而不是静默写入一条永远发不出去的订阅。
  const rejected = await call(reminder(noWechatCar),"POST",{},noWechat.token,409);
  console.log(`  POST 订阅返回 409: ${JSON.stringify(rejected)}`);
  const rowCount = query(`SELECT COUNT(*) FROM car_wechat_reminders WHERE car_id=${Number(noWechatCar)}`);
  assert.equal(rowCount,"0","没绑微信的用户不应留下订阅行");
  note("没绑微信时订阅被拒，且不留下订阅行");

  // 即使补绑微信后再订阅，也不会给没绑微信期间的车队补发。
  await call("/cars/"+noWechatCar+"/join","POST",{},bystander.token,204);
  await wait(900);
  assert.equal(messages.length,2,"未订阅的车队满员不应发消息");
  note("该车队满员时没有发出任何消息");
  await disband(noWechatCar);

  console.log("\n=== 4. 退订后不再收到 ===");
  const unsubCar = await car("退订测试", undefined, 3);
  await call("/cars/"+unsubCar+"/join","POST",{},subscriber.token,204);
  await subscribe(unsubCar, subscriber.token);
  // 退订：直接删掉订阅行，模拟用户在小程序里取消订阅。
  sql(`DELETE FROM car_wechat_reminders WHERE car_id=${Number(unsubCar)}`);
  const afterUnsub = await option(unsubCar, subscriber.token);
  console.log(`  退订后 option: ${JSON.stringify(afterUnsub)}`);
  assert.equal(afterUnsub.subscribed,false);
  assert.ok(afterUnsub.templateId,"退订后应当能重新订阅");
  await call("/cars/"+unsubCar+"/join","POST",{},bystander.token,204);
  await wait(1200);
  assert.equal(messages.length,2,"退订后满员不应再发消息");
  note("退订后满员不再发消息，且可以重新订阅");
  await disband(unsubCar);

  console.log("\n=== 5. 赛事开赛提醒：多人报名，只有订阅者收到 ===");
  const event=(await call("/events","POST",{
    title:"未订阅赛事测试",capacity:8,templateId:1,instructions:"未订阅回归",
    signupClosesAt:new Date(Date.now()+120000).toISOString(),
    startsAt:new Date(Date.now()+180000).toISOString()
  },host.token,201)).event;
  const eventPath="/events/"+event.id;
  const eventReminder=eventPath+"/wechat-reminder";
  const entrants=[host,subscriber,bystander];
  for(let i=0;i<5;i++) entrants.push(await player("unsub_event_"+i,"未订阅选手"+i+"#1234"));
  for(const entrant of entrants) await call(eventPath+"/registration","POST",{},entrant.token);

  // 只有 subscriber 订阅赛事提醒。
  const eventOpt = await call(eventReminder,"GET",undefined,subscriber.token);
  console.log(`  subscriber 赛事 option: ${JSON.stringify(eventOpt)}`);
  assert.equal(eventOpt.kind,"event");
  assert.equal(eventOpt.subscribed,false);
  await call(eventReminder,"POST",{},subscriber.token,204);
  assert.equal((await call(eventReminder,"GET",undefined,subscriber.token)).subscribed,true);
  assert.equal((await call(eventReminder,"GET",undefined,bystander.token)).subscribed,false);
  note("赛事提醒：subscriber 已订阅，bystander 未订阅");

  sql(`UPDATE events SET signup_closes_at=UTC_TIMESTAMP(6)-INTERVAL 2 SECOND,
        starts_at=UTC_TIMESTAMP(6)-INTERVAL 1 SECOND WHERE id=${Number(event.id)}`);
  const eventSent = await untilCount(3);
  console.log(`  发出 ${eventSent} 条，收件人: ${JSON.stringify(recipients())}`);
  assert.equal(eventSent,3);
  const eventRecipients = recipients().slice(2);
  assert.deepEqual(eventRecipients,[subOpenid]);
  assert.ok(!eventRecipients.includes(bystanderOpenid),"未订阅的 bystander 不能收到赛事提醒");
  assert.ok(!eventRecipients.includes(hostOpenid),"未订阅的 host 不能收到赛事提醒");
  note("赛事开赛时只给订阅者发一条");

  await wait(900);
  assert.equal(messages.length,3,"不应有额外发送");

  // 任何一条请求被微信按 412 拒收，都说明请求体又变回了分块传输。
  assert.deepEqual(chunkedRequests,[],"请求必须带 Content-Length，微信不接受 chunked");

  console.log("\n=== 结论 ===");
  console.log("PASS: 未订阅者不收到任何提醒（满员、定时、赛事三条路径），订阅状态与可订阅性正确，"
    + "定长请求体");
}

mock.listen(mockPort,"127.0.0.1",()=>run().catch(error=>{
  console.error(error);
  process.exitCode=1;
}).finally(()=>mock.close()));
