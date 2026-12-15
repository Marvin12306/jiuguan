// Run with an isolated player service configured to use the mock server below.
const assert = require("node:assert/strict");
const {createServer} = require("node:http");
const {execFileSync} = require("node:child_process");
const {setTimeout: wait} = require("node:timers/promises");

const api = process.env.JIUGUAN_API;
assert.equal(new URL(api).hostname,"127.0.0.1","Use an isolated loopback API");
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
const mockPort = Number(process.env.WECHAT_MOCK_PORT);
const messages = [];
const chunkedRequests = [];

// 微信接口不接受分块传输的请求体：请求体长度未知时，JDK 的 HttpClient 会改用
// Transfer-Encoding: chunked，微信一律回 HTTP 412，提醒静默失败。
// mock 照着微信的真实行为回 412 并记账：否则回归全绿，线上却没有一条提醒发得出去。
function rejectChunked(request, response) {
  if (!request.headers["transfer-encoding"]) return false;
  chunkedRequests.push(request.url);
  response.statusCode = 412;
  response.end();
  return true;
}

const mock = createServer(async (request, response) => {
  response.setHeader("Content-Type", "text/plain");
  if (rejectChunked(request, response)) return;
  let body = "";
  for await (const chunk of request) body += chunk;
  const data = JSON.parse(body);
  if (request.url === "/cgi-bin/stable_token") {
    assert.equal(data.appid, "local-test");
    response.end(JSON.stringify({access_token:"local-token",expires_in:7200}));
    return;
  }
  assert.equal(request.url, "/cgi-bin/message/subscribe/send?access_token=local-token");
  messages.push(data);
  response.end(JSON.stringify({errcode:0}));
});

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

async function untilCount(count) {
  for(let i=0;i<35&&messages.length<count;i++) await wait(100);
  assert.equal(messages.length,count);
}

async function run() {
  const host=await player("reminder_host","提醒队长#1001");
  const guest=await player("reminder_guest","提醒队员#1002");
  execFileSync(process.env.JIUGUAN_TEST_MYSQL,[...mysqlArgs(),"jiuguan"],{input:`INSERT INTO auth_identities(user_id,provider,provider_scope,provider_subject) VALUES
      (${Number(host.id)},'wechat_mini','local-test','mock-openid');`});
  const car=async(title,startsAt)=>(await call("/cars","POST",{title,capacity:2,startsAt},host.token,201)).car.id;
  const reminder=id=>"/cars/"+id+"/wechat-reminder";
  const subscribe=id=>call(reminder(id),"POST",{},host.token,204);
  const option=id=>call(reminder(id),"GET",undefined,host.token);
  const disband=async id=>{
    const detail=await call("/cars/"+id,"GET",undefined,host.token);
    await call("/cars/"+id+"/rounds/"+detail.currentRound.id+"/disband?snapshot="+detail.scorecardVersion,"POST",{},host.token,204);
  };
  const unscheduled=await car("满员测试");
  assert.equal((await call(reminder(unscheduled),"GET",undefined,guest.token)).templateId,null);
  assert.deepEqual(await option(unscheduled),{templateId:"mock-scheduled",subscribed:false,kind:"full"});
  await subscribe(unscheduled);
  await subscribe(unscheduled);
  assert.equal((await option(unscheduled)).subscribed,true);
  await wait(850);
  assert.equal(messages.length,0,"空位尚未填满时不应发送");
  await call("/cars/"+unscheduled+"/join","POST",{},guest.token,204);
  await untilCount(1);
  assert.equal(messages[0].template_id,"mock-scheduled");
  assert.equal(messages[0].touser,"mock-openid");
  assert.equal(messages[0].data.thing1.value,"满员测试");
  assert.match(messages[0].data.time2.value,/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.equal(messages[0].page,"pages/detail/index?type=cars&id="+unscheduled);
  await wait(850);
  assert.equal(messages.length,1,"重复授权或扫描不应重复发送");
  await disband(unscheduled);
  const scheduled=await car("预约测试",new Date(Date.now()+60000).toISOString());
  assert.equal((await option(scheduled)).templateId,"mock-scheduled");
  await subscribe(scheduled);
  await untilCount(2);
  assert.equal(messages[1].template_id,"mock-scheduled");
  assert.match(messages[1].data.time2.value,/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  await disband(scheduled);
  const cancelled=await car("解散测试");
  await subscribe(cancelled);
  await disband(cancelled);
  await wait(850);
  assert.equal(messages.length,2,"已解散车队不应发送");
  const legacy=await car("旧订阅测试");
  execFileSync(process.env.JIUGUAN_TEST_MYSQL,[...mysqlArgs(),"jiuguan"],{input:`INSERT INTO car_wechat_reminders(car_id,user_id,app_id,template_id,send_at)
      VALUES (${Number(legacy)},${Number(host.id)},'local-test','mock-full',UTC_TIMESTAMP(6));`});
  assert.deepEqual(await option(legacy),{templateId:null,subscribed:true,kind:"full"});
  await subscribe(legacy);
  await call("/cars/"+legacy+"/join","POST",{},guest.token,204);
  await untilCount(3);
  assert.equal(messages[2].template_id,"mock-full");
  await wait(850);
  assert.equal(messages.length,3);
  const event=(await call("/events","POST",{
    title:"赛事提醒测试",capacity:8,templateId:1,instructions:"通知回归测试",
    signupClosesAt:new Date(Date.now()+120000).toISOString(),
    startsAt:new Date(Date.now()+180000).toISOString()
  },host.token,201)).event;
  const eventPath="/events/"+event.id;
  const entrants=[host,guest];
  for(let i=0;i<6;i++) entrants.push(await player("event_reminder_"+i,"提醒选手"+i+"#1234"));
  for(const entrant of entrants) await call(eventPath+"/registration","POST",{},entrant.token);
  const eventReminder=eventPath+"/wechat-reminder";
  assert.deepEqual(await call(eventReminder,"GET",undefined,host.token),
    {templateId:"mock-scheduled",subscribed:false,kind:"event"});
  assert.equal((await call(eventReminder,"GET",undefined,guest.token)).templateId,null);
  await call(eventReminder,"POST",{},host.token,204);
  await call(eventReminder,"POST",{},host.token,204);
  execFileSync(process.env.JIUGUAN_TEST_MYSQL,[...mysqlArgs(),"jiuguan","-e",`UPDATE events SET signup_closes_at=UTC_TIMESTAMP(6)-INTERVAL 2 SECOND,
      starts_at=UTC_TIMESTAMP(6)-INTERVAL 1 SECOND WHERE id=${Number(event.id)}`]);
  await untilCount(4);
  assert.equal(messages[3].template_id,"mock-scheduled");
  assert.equal(messages[3].page,"pages/detail/index?type=events&id="+event.id);
  await wait(850);
  assert.equal(messages.length,4);
  // 任何一条请求被微信按 412 拒收，都说明请求体又变回了分块传输。
  assert.deepEqual(chunkedRequests,[],"请求必须带 Content-Length，微信不接受 chunked");
  console.log("PASS: shared template, both triggers, legacy opt-in, duplicate suppression, disband,"
    + " fixed-length requests");
}

mock.listen(mockPort,"127.0.0.1",()=>run().catch(error=>{
  console.error(error);
  process.exitCode=1;
}).finally(()=>mock.close()));
