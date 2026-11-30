// Run with an isolated player service configured to use the mock server below.
const assert = require("node:assert/strict");
const {createServer} = require("node:http");
const {execFileSync} = require("node:child_process");
const {setTimeout: wait} = require("node:timers/promises");

const api = process.env.JIUGUAN_API;
assert.equal(new URL(api).hostname,"127.0.0.1","Use an isolated loopback API");
assert.ok(process.env.JIUGUAN_TEST_SOCKET,"Provide the isolated MySQL socket");
const mockPort = Number(process.env.WECHAT_MOCK_PORT);
const messages = [];

const mock = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const data = JSON.parse(body);
  response.setHeader("Content-Type", "text/plain");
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
  execFileSync(process.env.JIUGUAN_TEST_MYSQL,["--no-defaults","--socket="+process.env.JIUGUAN_TEST_SOCKET,
    "-uroot","jiuguan"],{input:`INSERT INTO auth_identities(user_id,provider,provider_scope,provider_subject) VALUES
      (${Number(host.id)},'wechat_mini','local-test','mock-openid');`});
  const car=async(title,startsAt)=>(await call("/cars","POST",{title,capacity:2,startsAt},host.token,201)).car.id;
  const reminder=id=>"/cars/"+id+"/wechat-reminder";
  const subscribe=id=>call(reminder(id),"POST",{},host.token,204);
  const option=id=>call(reminder(id),"GET",undefined,host.token);
  const unscheduled=await car("满员测试");
  assert.equal((await call(reminder(unscheduled),"GET",undefined,guest.token)).templateId,null);
  assert.deepEqual(await option(unscheduled),{templateId:"mock-full",subscribed:false,kind:"full"});
  await subscribe(unscheduled);
  await subscribe(unscheduled);
  assert.equal((await option(unscheduled)).subscribed,true);
  await wait(850);
  assert.equal(messages.length,0,"空位尚未填满时不应发送");
  await call("/cars/"+unscheduled+"/join","POST",{},guest.token,204);
  await untilCount(1);
  assert.equal(messages[0].template_id,"mock-full");
  assert.equal(messages[0].touser,"mock-openid");
  assert.equal(messages[0].data.thing1.value,"满员测试");
  assert.equal(messages[0].page,"pages/detail/index?type=cars&id="+unscheduled);
  await wait(850);
  assert.equal(messages.length,1,"重复授权或扫描不应重复发送");
  const scheduled=await car("预约测试",new Date(Date.now()+60000).toISOString());
  assert.equal((await option(scheduled)).templateId,"mock-scheduled");
  await subscribe(scheduled);
  await untilCount(2);
  assert.equal(messages[1].template_id,"mock-scheduled");
  assert.match(messages[1].data.time2.value,/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  const cancelled=await car("解散测试");
  await subscribe(cancelled);
  const detail=await call("/cars/"+cancelled,"GET",undefined,host.token);
  await call("/cars/"+cancelled+"/rounds/"+detail.currentRound.id+"/disband","POST",{},host.token,204);
  await wait(850);
  assert.equal(messages.length,2,"已解散车队不应发送");
  console.log("PASS: member authorization, both reminders, full capacity, payload, duplicate suppression, disband");
}

mock.listen(mockPort,"127.0.0.1",()=>run().catch(error=>{
  console.error(error);
  process.exitCode=1;
}).finally(()=>mock.close()));
