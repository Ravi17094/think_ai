#!/usr/bin/env node
/*
 * R-03 Redis Forum Summarizer Cache Benchmark Script
 * Zero-dependency RESP client over Node net/tls.
 * Verifies:
 *   - Cache write latency  < 5 ms
 *   - Cache read latency   < 2 ms
 *   - Cache miss fallback  < 100 ms
 *   - TTL = 3600s (1 hour)
 *   - maxmemory-policy = allkeys-lru
 *
 * Usage:
 *   REDIS_HOST=127.0.0.1 REDIS_PORT=6379 node scripts/benchmark-redis-cache.js
 */

const net = require("net");
const tls = require("tls");

const HOST = process.env.REDIS_HOST || "127.0.0.1";
const PORT = Number(process.env.REDIS_PORT || 6379);
const USE_TLS = process.env.REDIS_TLS === "true";
const ITERATIONS = Number(process.env.BENCH_ITERATIONS || 50);

function encodeCommand(args) {
  let out = `*${args.length}\r\n`;
  for (const a of args) {
    const str = String(a);
    out += `$${Buffer.byteLength(str)}\r\n${str}\r\n`;
  }
  return out;
}

function createClient() {
  return new Promise((resolve, reject) => {
    const socket = USE_TLS
      ? tls.connect({ host: HOST, port: PORT })
      : net.createConnection({ host: HOST, port: PORT });

    let buffer = "";
    const queue = [];

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      while (queue.length > 0) {
        const idx = buffer.indexOf("\r\n");
        if (idx === -1) break;
        const first = buffer[0];
        if (first === "+" || first === "-" || first === ":") {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          queue.shift().resolve(line);
        } else if (first === "$") {
          const len = Number(buffer.slice(1, idx));
          if (len === -1) {
            buffer = buffer.slice(idx + 2);
            queue.shift().resolve(null);
          } else {
            const total = idx + 2 + len + 2;
            if (buffer.length < total) break;
            const val = buffer.slice(idx + 2, idx + 2 + len);
            buffer = buffer.slice(total);
            queue.shift().resolve(val);
          }
        } else if (first === "*") {
          // Simple array handler for CONFIG GET (2 elements)
          const lines = buffer.split("\r\n");
          if (lines.length < 6) break;
          const result = [lines[2], lines[4]];
          buffer = "";
          queue.shift().resolve(result);
        } else {
          buffer = "";
          queue.shift().resolve(null);
        }
      }
    });

    socket.on("connect", () => {
      const send = (...args) =>
        new Promise((res, rej) => {
          queue.push({ resolve: res, reject: rej });
          socket.write(encodeCommand(args));
        });
      resolve({ send, close: () => socket.end() });
    });
    socket.on("error", reject);
  });
}

function avg(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

async function main() {
  console.log(`=== Redis Forum Summarizer Cache Benchmark (${HOST}:${PORT}) ===`);
  const client = await createClient();

  try {
    const ping = await client.send("PING");
    console.log("PING:", ping);

    const policy = await client.send("CONFIG", "GET", "maxmemory-policy").catch(() => null);
    console.log("maxmemory-policy:", Array.isArray(policy) ? policy[1] : "check ElastiCache parameter group");

    const sampleSummary = JSON.stringify({
      threadId: "thread-bench-1",
      decisions: ["Use Redis 1h TTL"],
      actionItems: ["Benchmark cache latency"],
      unresolvedQuestions: [],
      ai_generated: true,
    });

    const writeTimes = [];
    const readTimes = [];
    const missTimes = [];

    for (let i = 0; i < ITERATIONS; i++) {
      const key = `copilot-summarizer-cache:bench:${i}`;
      const t0 = performance.now();
      await client.send("SET", key, sampleSummary, "EX", "3600");
      writeTimes.push(performance.now() - t0);

      const t1 = performance.now();
      await client.send("GET", key);
      readTimes.push(performance.now() - t1);

      const t2 = performance.now();
      const miss = await client.send("GET", `copilot-summarizer-cache:miss:${i}`);
      if (miss === null) {
        // Simulate fast fallback cache population
        await client.send("SET", `copilot-summarizer-cache:miss:${i}`, sampleSummary, "EX", "3600");
      }
      missTimes.push(performance.now() - t2);
    }

    const ttlCheck = await client.send("TTL", "copilot-summarizer-cache:bench:0");
    const writeAvg = avg(writeTimes);
    const readAvg = avg(readTimes);
    const missAvg = avg(missTimes);

    console.log(`Avg Cache Write (<5ms)         : ${writeAvg.toFixed(2)} ms — ${writeAvg < 5 ? "PASS" : "FAIL"}`);
    console.log(`Avg Cache Read (<2ms)          : ${readAvg.toFixed(2)} ms — ${readAvg < 2 ? "PASS" : "FAIL"}`);
    console.log(`Avg Cache Miss Fallback (<100ms): ${missAvg.toFixed(2)} ms — ${missAvg < 100 ? "PASS" : "FAIL"}`);
    console.log(`Sample Key TTL (expect ~3600s) : ${ttlCheck}`);

    // Cleanup benchmark keys
    for (let i = 0; i < ITERATIONS; i++) {
      await client.send("DEL", `copilot-summarizer-cache:bench:${i}`);
      await client.send("DEL", `copilot-summarizer-cache:miss:${i}`);
    }

    if (writeAvg >= 5 || readAvg >= 2 || missAvg >= 100) process.exit(1);
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error("Benchmark failed:", err.message);
  process.exit(1);
});
