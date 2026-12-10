// 验证 nginx 反代配置对 WebSocket 握手和登录限流的影响。
// 用原始 TCP 发握手请求，精确控制 Host / Origin / X-Forwarded-For，
// 复现 nginx「/ws/ 漏掉 Host」和「XFF 追加客户端值」两种情况的真实后果。
//
// WebSocket 部分解析服务端帧：opcode 0x8 是 close frame，
// 只看 TCP 是否断开不可靠——服务端发 close frame 后连接可能还开着。
const net = require("node:net");
const crypto = require("node:crypto");

const HOST = "127.0.0.1";
const PORT = Number(process.env.JIUGUAN_PORT || 8083);
const DOMAIN = process.env.JIUGUAN_DOMAIN || "jiuguan.astocklab.com";
const REAL_IP = "198.51.100.7";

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

function handshake({ host, origin, path = "/ws/cars/1/scores" }) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString("base64");
    const headers = [
      `GET ${path} HTTP/1.1`,
      `Host: ${host}`,
      ...(origin === null ? [] : [`Origin: ${origin}`]),
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Key: ${key}`,
      "Sec-WebSocket-Version: 13",
      "", ""
    ].join("\r\n");
    const socket = net.connect(PORT, HOST, () => socket.write(headers));
    let buffer = Buffer.alloc(0);
    let headEnd = -1;
    let upgraded = false;
    const settle = result => { socket.destroy(); resolve(result); };
    socket.on("data", chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        headEnd = buffer.indexOf("\r\n\r\n");
        if (headEnd < 0) return;
        const status = buffer.toString("latin1", 0, headEnd).split("\r\n")[0];
        if (!status.includes("101")) return settle({ upgraded: false, status });
        upgraded = true;
        buffer = buffer.subarray(headEnd + 4);
        // 握手成功后再等 1.2 秒，看服务端是否主动发 close frame。
        setTimeout(() => {
          const opcodes = parseFrames(buffer);
          settle({ upgraded: true, opcodes, closedByServer: opcodes.includes(0x8) });
        }, 1200);
        return;
      }
      buffer = Buffer.concat([buffer, chunk]);
    });
    socket.on("error", reject);
    setTimeout(() => settle({ upgraded, timeout: true }), 5000);
  });
}

function post(path, headers, body) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const lines = [
      `POST ${path} HTTP/1.1`,
      `Host: ${DOMAIN}`,
      "Content-Type: application/json",
      `Content-Length: ${Buffer.byteLength(payload)}`,
      ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`),
      "", payload
    ].join("\r\n");
    const socket = net.connect(PORT, HOST, () => socket.write(lines));
    let buffer = "";
    socket.on("data", chunk => {
      buffer += chunk.toString("latin1");
      if (buffer.includes("\r\n\r\n")) {
        const status = Number(buffer.split(" ")[1]);
        socket.destroy();
        resolve(status);
      }
    });
    socket.on("error", reject);
    setTimeout(() => { socket.destroy(); reject(new Error("timeout")); }, 5000);
  });
}

const describe = result => {
  if (!result.upgraded) return `握手失败（${result.status ?? "timeout"}）`;
  if (result.closedByServer) return `握手成功，服务端随即发 close frame（opcodes=${JSON.stringify(result.opcodes)}）`;
  return `握手成功，连接保持（opcodes=${JSON.stringify(result.opcodes ?? [])}）`;
};

async function main() {
  console.log("=== 1. WebSocket 握手：Host 头的影响 ===\n");

  // nginx 修复前：/ws/ 定义了 Upgrade/Connection，上层 Host 不再继承，
  // 后端收到的是 $proxy_host，即 127.0.0.1:8083，与浏览器 Origin 的主机名对不上。
  const broken = await handshake({ host: `${HOST}:${PORT}`, origin: `https://${DOMAIN}` });
  console.log(`修复前 Host=${HOST}:${PORT}（nginx $proxy_host）: ${describe(broken)}`);

  // nginx 修复后：/ws/ 显式转发原始 Host。
  const fixed = await handshake({ host: DOMAIN, origin: `https://${DOMAIN}` });
  console.log(`修复后 Host=${DOMAIN}（原始 Host）: ${describe(fixed)}`);

  // 小程序来源必须继续可用（Host 无关，只看 Origin 的 servicewechat.com）。
  const wechat = await handshake({ host: DOMAIN, origin: "https://servicewechat.com" });
  console.log(`小程序 Origin=servicewechat.com: ${describe(wechat)}`);

  // 不带 Origin 的客户端必须继续被拒绝。
  const noOrigin = await handshake({ host: DOMAIN, origin: null });
  console.log(`不带 Origin（应被拒绝）: ${describe(noOrigin)}`);

  console.log("\n=== 2. 登录限流：X-Forwarded-For 的影响 ===\n");

  // 修复前 nginx 用 $proxy_add_x_forwarded_for，客户端伪造值排在第一项，
  // 后端 clientIp() 取 split(",")[0]，等于拿攻击者填的值当限流键。
  const spoofed = [];
  for (let i = 0; i < 14; i++) {
    spoofed.push(await post("/api/v1/auth/login",
      { "X-Forwarded-For": `203.0.113.${i}, ${REAL_IP}` },
      { username: "nobody", password: "wrong" }));
  }
  console.log(`修复前（XFF 首项每次伪造）14 次: ${spoofed.join(",")}`);
  console.log(`  → 应用层限流${spoofed.includes(429) ? "仍生效" : "被绕过，无一 429"}`);

  // 修复后 nginx 用 $remote_addr 覆盖，客户端伪造的头被丢弃，
  // 后端收到的永远是同一个真实来源，10 次/分钟的限流恢复生效。
  const sanitized = [];
  for (let i = 0; i < 14; i++) {
    sanitized.push(await post("/api/v1/auth/login",
      { "X-Forwarded-For": REAL_IP },
      { username: "nobody", password: "wrong" }));
  }
  console.log(`修复后（XFF 被覆盖为真实 IP）14 次: ${sanitized.join(",")}`);
  console.log(`  → 应用层限流${sanitized.includes(429) ? "生效，出现 429" : "未生效"}`);

  console.log("\n=== 结论 ===");
  const issue1 = broken.upgraded && broken.closedByServer;
  const fix1 = fixed.upgraded && !fixed.closedByServer;
  const issue2 = !spoofed.includes(429);
  const fix2 = sanitized.includes(429);
  console.log(`问题 1（/ws/ 缺 Host 导致连接被关闭）: ${issue1 ? "复现" : "未复现"}`);
  console.log(`  修复后连接保持: ${fix1 ? "是" : "否"}`);
  console.log(`  小程序来源仍可用: ${wechat.upgraded && !wechat.closedByServer ? "是" : "否"}`);
  console.log(`  无 Origin 仍被拒绝: ${!noOrigin.upgraded || noOrigin.closedByServer ? "是" : "否"}`);
  console.log(`问题 2（XFF 伪造绕过应用层限流）: ${issue2 ? "复现" : "未复现"}`);
  console.log(`  修复后限流恢复: ${fix2 ? "是" : "否"}`);

  if (issue1 && fix1 && issue2 && fix2
      && wechat.upgraded && !wechat.closedByServer
      && (!noOrigin.upgraded || noOrigin.closedByServer)) {
    console.log("\n全部符合预期：两条问题均复现，修复方案有效，小程序来源与无 Origin 拒绝行为未受影响。");
  } else {
    console.log("\n有断言未通过，需要复核。");
    process.exitCode = 1;
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
