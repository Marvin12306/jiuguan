// Run against a player backend backed by a disposable test database.
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");

const apiRoot = new URL(process.env.JIUGUAN_API || "http://127.0.0.1:8080/api/v1");
const prefix = "socket" + randomBytes(6).toString("hex");
const sockets = [];

async function request(path, { token, method = "GET", body, status = 200 } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(apiRoot.href + path, {
    headers, method, body: JSON.stringify(body), signal: AbortSignal.timeout(10000)
  });
  const text = await response.text();
  assert.equal(response.status, status, `${method} ${path}: ${text}`);
  return text ? JSON.parse(text) : null;
}

async function until(check, description, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await sleep(50);
  }
  assert.fail(description);
}

async function subscribe(token,kind, id, origin = apiRoot.origin) {
  const url = new URL(`/ws/${kind}/${id}/scores`, apiRoot);
  url.protocol = apiRoot.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url, { headers: { Origin: origin } });
  const messages = [];
  sockets.push(socket);
  socket.addEventListener("message", event => messages.push(event.data));
  await until(() => socket.readyState !== WebSocket.CONNECTING, "Timed out opening " + url);
  assert.equal(socket.readyState, WebSocket.OPEN, "Could not open " + url);
  socket.send(token);
  await until(()=>messages.includes("ready"),"Socket authentication failed");
  messages.splice(messages.indexOf("ready"),1);
  return messages;
}

async function makePlayers() {
  const players = [];
  for (let index = 0; index < 9; index++) {
    const credentials = { username: prefix + index, password: "local-socket-regression-password" };
    await request("/auth/register", {
      method: "POST", status: 201, body: { ...credentials, gameId: credentials.username + "#2026" }
    });
    players.push((await request("/auth/login", { method: "POST", body: credentials })).token);
  }
  return players;
}

async function run() {
  const [host, ...players] = await makePlayers();
  const car = (await request("/cars", { token: host, method: "POST", status: 201, body: {} })).car.id;
  const event = (await request("/events", {
    token: host, method: "POST", status: 201,
    body: { title: "实时同步回归", instructions: "验证坐席与报分", capacity: 8, templateId: 1, instantEvent: true }
  })).event.id;
  const carPath = "/cars/" + car;
  const eventPath = "/events/" + event;
  const rejected = new WebSocket(new URL("/ws/cars/"+car+"/scores",apiRoot.href.replace(/^http/,"ws")), {headers:{Origin:apiRoot.origin}});
  rejected.addEventListener("open",()=>rejected.send("invalid"));
  rejected.addEventListener("message",()=>assert.fail("Unauthenticated socket received a signal"));
  await until(()=>rejected.readyState===WebSocket.CLOSED,"Invalid session not closed");
  const carMessages = await subscribe(host,"cars", car, "https://servicewechat.com");
  const eventMessages = await subscribe(host,"events", event);
  const otherEventMessages = await subscribe(host,"events", String(BigInt(event) + 1n));
  const sameIdOtherKind = event === car ? eventMessages : await subscribe(host,"events", car);

  const activeCars = token => request("/cars/mine/active", { token });
  assert.ok((await activeCars(host)).some(item=>item.id===car && item.status==="recruiting"));
  assert.ok(!(await activeCars(players[0])).some(item=>item.id===car));
  const beforeJoin = await request(carPath + "/refresh-version", { token: host });
  // 接口一律要求登录：没有令牌的请求必须被统一拦截器挡掉。
  await request(carPath + "/refresh-version", { status: 401 });
  assert.equal(beforeJoin.status, "recruiting");
  assert.deepEqual(await request(carPath + "/refresh-version", { token: host }), beforeJoin);
  for (const token of players.slice(0, 7)) {
    await request(carPath + "/join", { token, method: "POST", status: 204 });
  }
  await until(() => carMessages.includes("scores-changed"), "Missing car roster notification");
  assert.notEqual((await request(carPath + "/refresh-version", { token: host })).revision, beforeJoin.revision);
  assert.equal(sameIdOtherKind.length, 0, "Car update reached an event channel");
  const roster=await request(carPath,{token:host});
  await request(carPath + "/recruitment", { token: host, method: "PUT", status: 204, body: { locked: true, roundId:roster.currentRound.id,carVersion:roster.carVersion } });

  const beforeRank = await request(carPath + "/refresh-version", { token: host });
  assert.equal(beforeRank.status, "locked");
  assert.ok((await activeCars(host)).some(item=>item.id===car && item.status==="locked"));
  const carDetail = await request(carPath, { token: host });
  const carSeat = `${carPath}/rounds/${carDetail.currentRound.id}/players/${carDetail.scores[0].playerId}`;
  await request(carSeat, { token: host, method: "PUT", status: 204, body: { rank: 1, version: carDetail.scores[0].version } });
  assert.notEqual((await request(carPath + "/refresh-version", { token: host })).revision, beforeRank.revision);

  for (const token of players) await request(eventPath + "/registration", { token, method: "POST" });
  const desk = await until(async () => {
    const board = await request(eventPath + "/scores", { token: host });
    return board.desks.find(table => table.open);
  }, "Event did not draw and open for scoring");
  await until(() => eventMessages.includes("scores-changed"), "Missing event seat notification");
  const game = `${eventPath}/scores/desks/${desk.id}/games/1`;
  const seatPath = index => `${game}/seats/${desk.seats[index].id}`;
  // Wait for the existing registration and draw signals to drain before counting score changes.
  await sleep(300);
  const beforeScore = eventMessages.length;
  const beforeCar = carMessages.length;
  await request(seatPath(0), { token: host, method: "PUT", status: 204, body: { rank: 1, version: 0 } });
  await until(() => eventMessages.length > beforeScore, "Missing committed score notification");
  const afterScore = eventMessages.length;
  await request(seatPath(1), { token: host, method: "PUT", status: 409, body: { rank: 1, version: 0 } });
  await sleep(300);
  assert.equal(eventMessages.length, afterScore, "Rejected score emitted an update");
  assert.equal(carMessages.length, beforeCar, "Event score reached the car channel");
  assert.equal(otherEventMessages.length, 0, "Score reached another event channel");
  await request(seatPath(0) + "?rank=1&version=1", { token: host, method: "DELETE", status: 204 });
  await until(() => eventMessages.length > afterScore, "Missing rank cancellation notification");
  const rankedCar = await request(carPath, { token: host });
  await request(carSeat + "?rank=1&version=" + rankedCar.scores[0].version, { token: host, method: "DELETE", status: 204 });
  const carRound = `${carPath}/rounds/${carDetail.currentRound.id}`;
  const departingToken = players[0];
  const departing = await request("/me", { token: departingToken });
  const currentCar = await request(carPath, { token: host });
  const rankedSeats = currentCar.scores.filter(score => score.playerId!==departing.id);
  await request(carRound + "/players/" + departing.id, {
    token: departingToken, method: "PUT", status: 204,
    body: { rank: 8, version: currentCar.scores.find(score => score.playerId===departing.id).version }
  });
  const duplicateCar = await request("/cars", { token: departingToken, method: "POST", status: 409, body: {} });
  assert.equal(duplicateCar.carId, car);
  const otherCar = (await request("/cars", {
    token: players[7], method: "POST", status: 201, body: {}
  })).car.id;
  const duplicateJoin = await request(`/cars/${otherCar}/join`, { token: departingToken, method: "POST", status: 409 });
  assert.equal(duplicateJoin.carId, car);
  await request(carPath + "/members/" + departing.id + "?membershipId="+currentCar.members.find(m=>m.id===departing.id).membershipId+"&roundId="+currentCar.currentRound.id+"&carVersion="+currentCar.carVersion, {
    token: departingToken, method: "DELETE", status: 204
  });
  await request("/cars", { token: departingToken, method: "POST", status: 201, body: {} });
  await request(carRound + "/disband?snapshot=" + (await request(carPath,{token:host})).scorecardVersion, { token: host, method: "POST", status: 409 });
  for (const [index,score] of rankedSeats.entries()) {
    await request(carRound + "/players/" + score.playerId, {
      token: host, method: "PUT", status: 204, body: { rank: index+1, version: score.version }
    });
  }
  await request(carRound + "/disband?snapshot=" + (await request(carPath,{token:host})).scorecardVersion, { token: host, method: "POST", status: 204 });
  await request(carRound + "/disband?snapshot=" + (await request(carPath,{token:host})).scorecardVersion, { token: host, method: "POST", status: 204 });
  const closed = await request(carPath, { token: host });
  assert.equal(closed.car.status, "disbanded");
  assert.ok(!(await activeCars(host)).some(item=>item.id===car));
  assert.equal(closed.currentRound.status, "confirmed");
  assert.equal((await request(carPath + "/history", { token: host })).length, 8);
  console.log("PASS: car and event seat notifications, committed ranks, conflict suppression and channel isolation");
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  for (const socket of sockets) socket.close();
});
