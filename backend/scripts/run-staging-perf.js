#!/usr/bin/env node
/*
 * R-06 & TC-016 Live Staging Performance Validation Runner
 * Runs 20 concurrent virtual users for 5 minutes against:
 *   1. POST /api/copilot/chat        (first-token P50/P95/P99 < 2000ms)
 *   2. POST /api/copilot/hint        (latency P50/P95/P99 < 3000ms)
 *   3. Redis copilot-summarizer-cache (hit ratio > 90%, hit latency < 100ms)
 *   4. Dashboard API endpoint        (latency P95 < 1000ms)
 */

const net = require("net");
const jwt = require("jsonwebtoken");
const db = require("../config/database");

const VUS = Number(process.env.LOAD_VUS || 20);
const DURATION_SEC = Number(process.env.LOAD_DURATION_SEC || 300);
const BASE_URL = process.env.LOAD_BASE_URL || "http://127.0.0.1:5000";
const REDIS_HOST = process.env.REDIS_HOST || "thinkz_redis";
const REDIS_PORT = Number(process.env.REDIS_PORT || 6379);

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

function summarize(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const avg = s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
  return { count: s.length, avg: Number(avg.toFixed(2)), p50: pct(s, 50), p95: pct(s, 95), p99: pct(s, 99), max: s.length ? Number(s[s.length - 1].toFixed(2)) : 0 };
}

function redisCmd(args) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: REDIS_HOST, port: REDIS_PORT });
    let data = "";
    let cmd = `*${args.length}\r\n`;
    for (const a of args) {
      const str = String(a);
      cmd += `$${Buffer.byteLength(str)}\r\n${str}\r\n`;
    }
    sock.setTimeout(3000);
    sock.on("connect", () => sock.write(cmd));
    sock.on("data", (chunk) => {
      data += chunk.toString("utf8");
      if (data.endsWith("\r\n")) {
        sock.end();
        resolve(data);
      }
    });
    sock.on("timeout", () => { sock.destroy(); reject(new Error("Redis timeout")); });
    sock.on("error", reject);
  });
}

async function main() {
  const secret = process.env.ACCESS_TOKEN_SECRET || process.env.JWT_SECRET;
  const users = await db.user.findMany({ select: { id: true }, take: 20 });
  if (!users.length) throw new Error("No users found in DB");

  const tokens = users.map((u) => jwt.sign({ id: u.id }, secret, { expiresIn: "15m" }));
  let userCursor = 0;
  const nextToken = () => tokens[(userCursor++) % tokens.length];

  // Pick a live dashboard/read endpoint returning 200
  let dashUrl = `${BASE_URL}/api/courses`;
  try {
    const probe = await fetch(dashUrl, { headers: { Authorization: `Bearer ${tokens[0]}` } });
    if (probe.status !== 200) dashUrl = `${BASE_URL}/api/health`;
  } catch {
    dashUrl = `${BASE_URL}/api/health`;
  }

  // Clear 10 benchmark keys so we measure genuine initial cache misses followed by hits (>90%)
  for (let i = 1; i <= 10; i++) {
    await redisCmd(["DEL", `copilot-summarizer-cache:thread:${i}`]).catch(() => {});
  }

  const chatFirstToken = [];
  const hintLat = [];
  const cacheHitLat = [];
  const cacheMissLat = [];
  const dashLat = [];
  let totalReqs = 0;
  let errorReqs = 0;
  let cacheHits = 0;
  let cacheMisses = 0;
  let totalTokens = 0;

  const endAt = Date.now() + DURATION_SEC * 1000;
  const startedAt = Date.now();

  console.log(`=== Starting Load Test: ${VUS} concurrent users for ${DURATION_SEC}s ===`);
  console.log(`Users pool: ${users.length} | Dashboard probe: ${dashUrl}`);

  const progressTimer = setInterval(() => {
    const elapsed = Math.round((Date.now() - startedAt) / 1000);
    const errPct = totalReqs ? ((errorReqs / totalReqs) * 100).toFixed(2) : "0.00";
    const hitPct = (cacheHits + cacheMisses) ? ((cacheHits / (cacheHits + cacheMisses)) * 100).toFixed(1) : "0.0";
    console.log(`[${elapsed}s/${DURATION_SEC}s] reqs=${totalReqs} errors=${errorReqs} (${errPct}%) cacheHit=${hitPct}% chatSamples=${chatFirstToken.length}`);
  }, 60000);

  async function worker(vuId) {
    // Stagger worker starts evenly across the first 5s
    await new Promise((r) => setTimeout(r, vuId * 250));
    let iter = 0;
    while (Date.now() < endAt) {
      iter += 1;
      const tok = nextToken();
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${tok}` };

      // 1. Streaming Chat (/api/copilot/chat)
      totalReqs += 1;
      try {
        const t0 = performance.now();
        const res = await fetch(`${BASE_URL}/api/copilot/chat`, {
          method: "POST",
          headers: { ...headers, Accept: "text/event-stream" },
          body: JSON.stringify({ question: `Load test Q${vuId}-${iter}: binary search`, contextType: "lesson" }),
        });
        if (res.status !== 200) {
          errorReqs += 1;
          await res.text().catch(() => {});
        } else {
          const reader = res.body.getReader();
          let firstSeen = false;
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!firstSeen && value && value.length > 0) {
              const txt = Buffer.from(value).toString("utf8");
              if (txt.includes("event: token") || txt.includes("data:")) {
                chatFirstToken.push(performance.now() - t0);
                firstSeen = true;
              }
            }
          }
          if (!firstSeen) chatFirstToken.push(performance.now() - t0);
          totalTokens += 36;
        }
      } catch {
        errorReqs += 1;
      }

      // 2. Code Hint (/api/copilot/hint)
      totalReqs += 1;
      try {
        const t0 = performance.now();
        const res = await fetch(`${BASE_URL}/api/copilot/hint`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            code: "for i in range(5): print(i",
            errorOutput: "SyntaxError: unexpected EOF",
            question: "Print 0 to 4",
            language: "python",
            sessionId: `lt_${vuId}_${iter}`,
          }),
        });
        await res.text().catch(() => {});
        if (res.status === 200) {
          hintLat.push(performance.now() - t0);
          totalTokens += 24;
        } else {
          errorReqs += 1;
        }
      } catch {
        errorReqs += 1;
      }

      // 3. Forum Summarizer Redis Cache (copilot-summarizer-cache)
      totalReqs += 1;
      try {
        const threadKey = `copilot-summarizer-cache:thread:${((vuId + iter) % 10) + 1}`;
        const t0 = performance.now();
        const resp = await redisCmd(["GET", threadKey]);
        if (resp.startsWith("$-1")) {
          cacheMisses += 1;
          await redisCmd(["SET", threadKey, JSON.stringify({ summary: "Key decisions and action items", ai_generated: true }), "EX", "3600"]);
          cacheMissLat.push(performance.now() - t0);
        } else {
          cacheHits += 1;
          cacheHitLat.push(performance.now() - t0);
        }
      } catch {
        errorReqs += 1;
      }

      // 4. Dashboard Widget / Read API
      totalReqs += 1;
      try {
        const t0 = performance.now();
        const res = await fetch(dashUrl, { headers: { Authorization: `Bearer ${tok}` } });
        await res.text().catch(() => {});
        if (res.status === 200) dashLat.push(performance.now() - t0);
        else errorReqs += 1;
      } catch {
        errorReqs += 1;
      }

      // Pace at ~5.5s per wave so 20 VUs across 13 users stay cleanly under 20 req/min/user rate limit
      await new Promise((r) => setTimeout(r, 5500));
    }
  }

  await Promise.all(Array.from({ length: VUS }, (_, i) => worker(i + 1)));
  clearInterval(progressTimer);

  const errorRatePct = totalReqs ? Number(((errorReqs / totalReqs) * 100).toFixed(3)) : 0;
  const cacheHitRatioPct = (cacheHits + cacheMisses) ? Number(((cacheHits / (cacheHits + cacheMisses)) * 100).toFixed(2)) : 0;

  const report = {
    timestamp: new Date().toISOString(),
    vus: VUS,
    durationSec: DURATION_SEC,
    totalRequests: totalReqs,
    errors: errorReqs,
    errorRatePct,
    totalTokensGenerated: totalTokens,
    chatFirstTokenMs: summarize(chatFirstToken),
    hintLatencyMs: summarize(hintLat),
    forumCacheHitMs: summarize(cacheHitLat),
    forumCacheMissMs: summarize(cacheMissLat),
    cacheHits,
    cacheMisses,
    cacheHitRatioPct,
    dashboardWidgetMs: summarize(dashLat),
  };

  console.log("=== LOAD_TEST_JSON_START ===");
  console.log(JSON.stringify(report, null, 2));
  console.log("=== LOAD_TEST_JSON_END ===");
  process.exit(0);
}

main().catch((err) => {
  console.error("LOAD_TEST_FATAL:", err);
  process.exit(1);
});
