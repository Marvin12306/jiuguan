// 回归微信订阅提醒的失败路径。wechat_reminder_smoke.cjs 只覆盖成功路径，
// 这里专门测三类它没测的情况：
//   1. token 接口失败时，订阅授权是否被白白消耗
//   2. 微信返回 40001（access_token 失效）时，是否刷新 token 重试
//   3. 已订阅但状态为 failed/expired 时，用户能否重新订阅
const assert = require("node:assert/strict");
const {createServer} = require("node:http");
const {execFileSync} = require("node:child_process");
const {setTimeout: wait} = require("node:timers/promises");

const api = process.env.JIUGUAN_API;
const mockPort = Number(process.env.WECHAT_MOCK_PORT);
const mysql = process.env.JIUGUAN_TEST_MYSQL;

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

// token 模式：ok / fail / expired-then-ok
let tokenMode = "ok";
let tokenCalls = 0;
let sendCalls = 0;
let sendResponses = [];
// 微信侧返回 HTTP 错误状态码（4xx/5xx）而不是 JSON 错误码的场景。
let sendHttpStatus = 200;
const chunkedRequests = [];
const messages = [];

// 微信接口不接受分块传输的请求体：请求体长度未知时，JDK 的 HttpClient 会改用
// Transfer-Encoding: chunked，微信一律回 HTTP 412。mock 照着微信的真实行为拒收并记账。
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
    tokenCalls++;
    if (tokenMode === "fail") { response.end(JSON.stringify({errcode:40013,errmsg:"invalid appid"})); return; }
    response.end(JSON.stringify({access_token:"local-token",expires_in:7200}));
    return;
  }
  sendCalls++;
  messages.push(data);
  if (sendHttpStatus !== 200) {
    response.statusCode = sendHttpStatus;
    response.end(JSON.stringify({errcode:-1,errmsg:"http " + sendHttpStatus}));
    return;
  }
  const next = sendResponses.length ? sendResponses.shift() : {errcode:0};
  response.end(JSON.stringify(next));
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

function sql(input) {
  execFileSync(mysql,[...mysqlArgs(),"jiuguan"],{input});
}

function query(input) {
  return execFileSync(mysql,[...mysqlArgs(),"-N","-B","jiuguan","-e",input],
    {encoding:"utf8"}).trim();
}

const findings = [];
let failed = false;
const note = (label, detail) => { findings.push({label, detail}); console.log(`  ! ${label}\n      ${detail}`); };
const ok = label => console.log(`  ✓ ${label}`);

async function run() {
  const host = await player("diag_host","诊断队长#2001");
  const guest = await player("diag_guest","诊断队员#2002");
  sql(`INSERT INTO auth_identities(user_id,provider,provider_scope,provider_subject) VALUES
    (${Number(host.id)},'wechat_mini','local-test','diag-openid'),
    (${Number(guest.id)},'wechat_mini','local-test','diag-guest-openid');`);

  const car = async (title,startsAt) =>
    (await call("/cars","POST",{title,capacity:2,startsAt},host.token,201)).car.id;
  const reminder = id => "/cars/"+id+"/wechat-reminder";
  const option = id => call(reminder(id),"GET",undefined,host.token);
  const subscribe = id => call(reminder(id),"POST",{},host.token,204);
  const disband = async id => {
    const detail = await call("/cars/"+id,"GET",undefined,host.token);
    await call("/cars/"+id+"/rounds/"+detail.currentRound.id+"/disband?snapshot="+detail.scorecardVersion,"POST",{},host.token,204);
  };

  console.log("=== 1. token 接口失败时是否消耗订阅授权 ===");
  const tokenFailCar = await car("token失败测试");
  await subscribe(tokenFailCar);
  tokenMode = "fail";
  const beforeSends = sendCalls;
  await call("/cars/"+tokenFailCar+"/join","POST",{},guest.token,204);
  await wait(2500);
  const stateAfterTokenFail = query(
    `SELECT state FROM car_wechat_reminders WHERE car_id=${Number(tokenFailCar)}`);
  console.log(`  订阅行状态: ${stateAfterTokenFail}（token 失败，未发出任何消息）`);
  if (stateAfterTokenFail === "failed") {
    note("token 获取失败时订阅授权被消耗",
      `提醒被标为 ${stateAfterTokenFail}，但微信侧一次都没收到请求（sendCalls 增加 ${sendCalls-beforeSends}）。` +
      "订阅授权是一次性的，用户必须重新授权才能再收一次。");
  } else ok(`token 失败时状态为 ${stateAfterTokenFail}，授权未消耗`);
  tokenMode = "ok";
  await disband(tokenFailCar);

  console.log("\n=== 2. 微信返回 40001（token 失效）时是否刷新重试 ===");
  const expiredCar = await car("token失效测试");
  await subscribe(expiredCar);
  sendResponses = [{errcode:40001,errmsg:"invalid credential"}, {errcode:0}];
  const sendsBefore = sendCalls;
  const tokensBefore = tokenCalls;
  await call("/cars/"+expiredCar+"/join","POST",{},guest.token,204);
  await wait(2500);
  const stateAfter40001 = query(
    `SELECT state FROM car_wechat_reminders WHERE car_id=${Number(expiredCar)}`);
  const retried = sendCalls - sendsBefore;
  const tokenRefreshed = tokenCalls - tokensBefore;
  console.log(`  状态: ${stateAfter40001}，发送尝试 ${retried} 次，token 请求 ${tokenRefreshed} 次`);
  // 40001 表示微信明确拒绝了请求，消息确定没发出去，刷新 token 重试是安全的。
  // 期望：发送 2 次（首次被拒 + 重试成功），最终状态 sent。
  if (stateAfter40001 === "sent" && retried >= 2) {
    ok("40001 时刷新 token 并重试成功");
  } else {
    note("40001 时不刷新 token 也不重试",
      `access_token 失效是微信侧的可恢复错误，刷新 token 后重试即可成功。` +
      `当前实现发送 ${retried} 次后把提醒标为 ${stateAfter40001}，订阅授权作废。`);
  }
  await disband(expiredCar);

  console.log("\n=== 3. 已订阅但状态为 failed 时能否重新订阅 ===");
  const resubscribeCar = await car("重新订阅测试");
  await subscribe(resubscribeCar);
  sql(`UPDATE car_wechat_reminders SET state='failed' WHERE car_id=${Number(resubscribeCar)}`);
  const opt = await option(resubscribeCar);
  console.log(`  状态为 failed 时 option 返回: ${JSON.stringify(opt)}`);
  if (opt.subscribed === true && opt.templateId === null) {
    note("提醒失败后用户无法重新订阅",
      "existsCarSubscription 只看行是否存在、不看 state。状态为 failed/expired 时前端仍显示「已订阅」，" +
      "且 templateId 为 null 导致订阅按钮不出现，用户无法重新授权。");
  } else ok("失败后可重新订阅");
  await disband(resubscribeCar);

  console.log("\n=== 4. 已订阅且状态为 expired 时能否重新订阅 ===");
  const expiredStateCar = await car("过期重订测试");
  await subscribe(expiredStateCar);
  sql(`UPDATE car_wechat_reminders SET state='expired' WHERE car_id=${Number(expiredStateCar)}`);
  const opt2 = await option(expiredStateCar);
  console.log(`  状态为 expired 时 option 返回: ${JSON.stringify(opt2)}`);
  if (opt2.subscribed === true && opt2.templateId === null) {
    note("提醒过期后用户无法重新订阅", "同上，expired 状态的行同样阻止重新订阅。");
  } else ok("过期后可重新订阅");
  await disband(expiredStateCar);

  console.log("\n=== 5. 微信返回 HTTP 错误状态时是否仍能读到错误并收敛为失败 ===");
  // 微信拒绝投递时回的是 HTTP 状态码加 JSON 错误说明，不是 200。
  // 服务端必须把状态码和错误说明读出来，而不是在默认状态处理器上抛异常后把原因吞掉。
  const httpErrorCar = await car("HTTP错误测试");
  await subscribe(httpErrorCar);
  sendHttpStatus = 412;
  await call("/cars/"+httpErrorCar+"/join","POST",{},guest.token,204);
  await wait(2500);
  sendHttpStatus = 200;
  const stateAfterHttpError = query(
    `SELECT state FROM car_wechat_reminders WHERE car_id=${Number(httpErrorCar)}`);
  if (stateAfterHttpError === "failed") {
    ok(`HTTP 412 时状态为 ${stateAfterHttpError}，原因记入日志而不是被异常吞掉`);
  } else {
    note("HTTP 错误状态没有落到 failed", `期望 failed，实际 ${stateAfterHttpError}。`);
  }
  await disband(httpErrorCar);

  console.log("\n=== 6. 所有请求都必须是定长请求体 ===");
  // 任何一条被 412 拒收的请求，都说明请求体又变回了 chunked。
  if (chunkedRequests.length === 0) {
    ok("全部请求都带 Content-Length，微信没有按 412 拒收");
  } else {
    note("存在分块传输的请求", `微信按 412 拒收了 ${chunkedRequests.length} 条请求：${chunkedRequests.join(", ")}`);
  }

  console.log("\n=== 结论 ===");
  if (findings.length === 0) {
    console.log("PASS: token 失败保留授权、40001 刷新重试、失败与过期后可重新订阅、"
      + "HTTP 错误可读、定长请求体");
  } else {
    failed = true;
    console.log(`FAIL: ${findings.length} 项未通过：`);
    findings.forEach((f, i) => console.log(`  ${i+1}. ${f.label}\n      ${f.detail}`));
  }
}

mock.listen(mockPort,"127.0.0.1",()=>run().catch(error=>{
  console.error(error);
  process.exitCode=1;
}).finally(()=>{mock.close(); if(failed) process.exitCode=1;}));
