// 端到端验证 nginx 反代配置：真实起一个 nginx（仓库里的 deploy/nginx 配置），
// 前面挂 TLS，后面接 Spring Boot，验证三件事：
//   1. /ws/ 显式转发 Host 后，WebSocket 能连上并保持，而不是握手后立刻被关闭
//   2. X-Forwarded-For 被覆盖后，客户端伪造的来源头无法绕过应用层登录限流
//   3. 轻量轮询接口有独立额度，多个页面共用一个出口 IP 不会被 /api/ 额度误伤
//
// 与 nginx_proxy_smoke.cjs 的区别：那个直连后端、只验证后端对请求头的反应；
// 这个必须真的经过 nginx，才能发现 nginx 配置本身的转发错误。
//
// 用法：JIUGUAN_ORIGIN=https://jiuguan.astocklab.com:8443 node nginx_e2e_smoke.cjs
//
// 注意三处测试都用「持续速率」而不是突发：
//   - 登录接口要按 nginx auth zone（12r/m）的节奏发，否则请求被 nginx 先拦掉，
//     根本到不了应用层，测的就不是应用层限流。
//   - 轮询接口要模拟多个页面的持续轮询，一次性突发会落在 burst 额度内，
//     修复前后都测不出差别。
const tls = require("node:tls");
const crypto = require("node:crypto");
const net = require("node:net");
const { setTimeout: sleep } = require("node:timers/promises");

const ORIGIN = new URL(process.env.JIUGUAN_ORIGIN || "https://jiuguan.astocklab.com:8443");
const DOMAIN = ORIGIN.hostname;
const PORT = Number(ORIGIN.port || 443);
const HOST_HEADER = ORIGIN.host; // 带上端口，与浏览器一致
const REAL_IP = process.env.JIUGUAN_REAL_IP || "198.51.100.7";
const APP_THROTTLE_MESSAGE = "操作过于频繁";

/** 解析服务端发来的 WebSocket 帧，返回 opcode 列表。 */
function parseFrames(buffer) {
  const opcodes = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const opcode = buffer[offset] & 0x0f;
    let length = buffer[offset + 1] & 0x7f;
    let headerSize = 2;
    if (length === 126) { length = buffer.readUInt16BE(offset + 2); headerSize = 4; }
    else if (length === 127) { length = Number(buffer.readBigUInt64BE(offset + 2)); headerSize = 10; }
    opcodes.push(opcode);
    offset += headerSize + length;
  }
  return opcodes;
}

/** 经 nginx 发起 WebSocket 握手。secure=true 走 TLS，否则明文。 */
function handshake({ origin, path, secure = true }) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString("base64");
    const request = [
      `GET ${path} HTTP/1.1`,
      `Host: ${HOST_HEADER}`,
      ...(origin === null ? [] : [`Origin: ${origin}`]),
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Key: ${key}`,
      "Sec-WebSocket-Version: 13",
      "", ""
    ].join("\r\n");
    const options = { host: "127.0.0.1", port: PORT, servername: DOMAIN, rejectUnauthorized: false };
    const socket = secure
      ? tls.connect(options, () => socket.write(request))
      : net.connect(PORT, "127.0.0.1", () => socket.write(request));
    let buffer = Buffer.alloc(0);
    let upgraded = false;
    const settle = result => { socket.destroy(); resolve(result); };
    socket.on("data", chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const headEnd = buffer.indexOf("\r\n\r\n");
        if (headEnd < 0) return;
        const status = buffer.toString("latin1", 0, headEnd).split("\r\n")[0];
        if (!status.includes("101")) return settle({ upgraded: false, status });
        upgraded = true;
        buffer = buffer.subarray(headEnd + 4);
        // 握手成功后等 1.2 秒，看服务端是否主动发 close frame（opcode 0x8）。
        setTimeout(() => {
          const opcodes = parseFrames(buffer);
          settle({ upgraded: true, opcodes, closedByServer: opcodes.includes(0x8) });
        }, 1200);
        return;
      }
      buffer = Buffer.concat([buffer, chunk]);
    });
    socket.on("error", reject);
    setTimeout(() => settle({ upgraded, timeout: true }), 8000);
  });
}

/**
 * 经 nginx 发一个请求，返回 { status, body }。
 * 用原始 TLS 而不是 fetch：这个环境的 HTTP 代理会拦截本地请求。
 */
function request(path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? "" : JSON.stringify(body);
    const lines = [
      `${method} ${path} HTTP/1.1`,
      `Host: ${HOST_HEADER}`,
      "Connection: close",
      ...(payload ? ["Content-Type: application/json", `Content-Length: ${Buffer.byteLength(payload)}`] : []),
      ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`),
      "", payload
    ].join("\r\n");
    const socket = tls.connect(
      { host: "127.0.0.1", port: PORT, servername: DOMAIN, rejectUnauthorized: false },
      () => socket.write(lines));
    let buffer = "";
    socket.on("data", chunk => { buffer += chunk.toString("utf8"); });
    socket.on("end", () => {
      const headEnd = buffer.indexOf("\r\n\r\n");
      if (headEnd < 0) return reject(new Error("no response for " + path));
      const status = Number(buffer.split(" ")[1]);
      resolve({ status, body: buffer.slice(headEnd + 4) });
    });
    socket.on("error", reject);
    setTimeout(() => { socket.destroy(); reject(new Error("timeout " + path)); }, 10000);
  });
}

/** 应用层限流返回 429 且带中文提示；nginx 限流返回的是 HTML 错误页。 */
const isAppThrottled = result =>
  result.status === 429 && result.body.includes(APP_THROTTLE_MESSAGE);
const isNginxThrottled = result =>
  result.status === 429 && !result.body.includes(APP_THROTTLE_MESSAGE);

const describe = result => {
  if (result.timeout) return "超时";
  if (!result.upgraded) return `握手失败（${result.status ?? "无响应"}）`;
  if (result.closedByServer) return `握手成功但服务端随即发 close frame（opcodes=${JSON.stringify(result.opcodes)}）`;
  return `握手成功，连接保持（opcodes=${JSON.stringify(result.opcodes ?? [])}）`;
};

async function main() {
  const failures = [];
  const check = (label, ok, detail) => {
    console.log(`  ${ok ? "✓" : "✗"} ${label}${detail ? " — " + detail : ""}`);
    if (!ok) failures.push(label);
  };

  console.log(`=== 1. WebSocket 经 nginx 握手（${ORIGIN.origin}）===\n`);

  const browser = await handshake({ origin: `https://${DOMAIN}`, path: "/ws/cars/1/scores" });
  console.log(`  浏览器来源: ${describe(browser)}`);
  check("/ws/ 转发 Host 后连接保持", browser.upgraded && !browser.closedByServer);

  const wechat = await handshake({ origin: "https://servicewechat.com", path: "/ws/cars/1/scores" });
  console.log(`  小程序来源: ${describe(wechat)}`);
  check("小程序来源仍可用", wechat.upgraded && !wechat.closedByServer);

  const noOrigin = await handshake({ origin: null, path: "/ws/cars/1/scores" });
  console.log(`  无 Origin: ${describe(noOrigin)}`);
  check("无 Origin 仍被拒绝", !noOrigin.upgraded || noOrigin.closedByServer);

  console.log("\n=== 2. 登录限流：伪造 X-Forwarded-For 经 nginx 后是否失效 ===\n");
  console.log("  按 nginx auth zone（12r/m）的节奏发请求，让请求真正到达应用层。");

  // nginx 用 $remote_addr 覆盖 XFF，客户端伪造的首项被丢弃，后端拿到同一个真实来源。
  // 应用层是 10 次/分钟，所以第 11 次起应当返回应用层 429。
  const attempts = 14;
  const intervalMs = Number(process.env.JIUGUAN_LOGIN_INTERVAL_MS || 5200);
  const logins = [];
  for (let i = 0; i < attempts; i++) {
    logins.push(await request("/api/v1/auth/login", {
      method: "POST",
      headers: { "X-Forwarded-For": `203.0.113.${i}, ${REAL_IP}` },
      body: { username: "nobody", password: "wrong" }
    }));
    if (i < attempts - 1) await sleep(intervalMs);
  }
  const appThrottled = logins.filter(isAppThrottled).length;
  const nginxThrottled = logins.filter(isNginxThrottled).length;
  console.log(`  ${attempts} 次登录（间隔 ${intervalMs}ms）: 应用层 429 ${appThrottled} 次，nginx 429 ${nginxThrottled} 次`);
  check("伪造 XFF 无法绕过应用层限流", appThrottled > 0,
    appThrottled > 0 ? "应用层返回了 429" : "应用层一次都没限流，说明伪造的首项被当成了限流键");

  console.log("\n=== 3. 轮询接口独立额度 ===\n");
  console.log("  模拟多个页面共用一个出口 IP，每个页面每 1.8 秒查一次版本。");

  // 页面数要够多，速率才能真正超过额度：
  // 修复前 /api/ 是 120r/m（2/s），8 页 × 1.8 秒 = 4.4/s，净消耗 2.4/s，约 25 秒耗尽 burst=60。
  // 修复后轮询接口是 600r/m（10/s），同样 4.4/s 远低于额度，不应被拒。
  const pages = Number(process.env.JIUGUAN_POLL_PAGES || 8);
  const pollIntervalMs = Number(process.env.JIUGUAN_POLL_INTERVAL_MS || 1800);
  const seconds = Number(process.env.JIUGUAN_POLL_SECONDS || 40);
  const rounds = Math.floor((seconds * 1000) / pollIntervalMs);
  const polls = [];
  for (let round = 0; round < rounds; round++) {
    const batch = await Promise.all(
      Array.from({ length: pages }, () => request("/api/v1/cars/1/refresh-version")));
    polls.push(...batch);
    await sleep(pollIntervalMs);
  }
  const pollRejected = polls.filter(result => result.status === 429).length;
  console.log(`  ${pages} 页 × ${rounds} 轮 = ${polls.length} 次 refresh-version: 429 出现 ${pollRejected} 次`);
  check("多页面共用出口 IP 时轮询不被限流", pollRejected === 0,
    pollRejected === 0 ? "" : `${pollRejected} 次被拒，共用出口 IP 的玩家会被误伤`);

  // 反过来确认 /api/ 额度仍然生效。速率要超过修复后的 300r/m（5/s），
  // 所以用 20 页 × 1.8 秒 ≈ 11/s。
  const scrapePages = Number(process.env.JIUGUAN_SCRAPE_PAGES || 20);
  const others = [];
  for (let round = 0; round < rounds; round++) {
    const batch = await Promise.all(
      Array.from({ length: scrapePages }, () => request("/api/v1/leaderboards")));
    others.push(...batch);
    await sleep(pollIntervalMs);
  }
  const otherRejected = others.filter(result => result.status === 429).length;
  console.log(`  ${scrapePages} 页 × ${rounds} 轮 = ${others.length} 次 /leaderboards: 429 出现 ${otherRejected} 次`);
  check("/api/ 额度仍然生效（失控抓取被拦）", otherRejected > 0);

  console.log("\n=== 结论 ===");
  if (failures.length === 0) {
    console.log("全部通过：nginx 正确转发 Host、覆盖 XFF、轮询接口有独立额度。");
  } else {
    console.log(`未通过 ${failures.length} 项：`);
    for (const item of failures) console.log("  - " + item);
    process.exitCode = 1;
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
