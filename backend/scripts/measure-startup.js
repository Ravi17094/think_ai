/*
 * TC-001 verification: measures how quickly the backend becomes reachable.
 *
 *   node scripts/measure-startup.js            # uses PORT 5077 by default
 *   PORT=5000 node scripts/measure-startup.js
 *
 * Starts `node server.js` as a child process and reports, relative to process
 * start:
 *   - when the TCP port first accepts connections
 *   - when GET /api/health first returns valid JSON   (must be <= 3000 ms)
 *   - the slowest /api/health response while the app loads (responsiveness)
 *   - when the app, sockets and notification worker report "ready"
 *   - that real routes (/api/courses, /api-docs) work once ready
 * Exits non-zero if any acceptance check fails.
 */
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const PORT = Number(process.env.PORT || 5077);
const LIMIT_MS = Number(process.env.HEALTH_LIMIT_MS || 3000);
const GIVE_UP_MS = 90000;
const base = `http://127.0.0.1:${PORT}`;

const start = Date.now();
const elapsed = () => Date.now() - start;
const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, PORT: String(PORT) },
    stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
child.stdout.on("data", (d) => (log += d));
child.stderr.on("data", (d) => (log += d));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const portOpen = () =>
    new Promise((resolve) => {
        const s = net.connect(PORT, "127.0.0.1");
        s.once("connect", () => { s.destroy(); resolve(true); });
        s.once("error", () => resolve(false));
    });

async function getHealth() {
    const t0 = Date.now();
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(5000) });
    return { latency: Date.now() - t0, status: res.status, body: await res.json() };
}

async function main() {
    const results = [];
    const check = (ok, label) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); };

    let portOpenAt = null;
    while (elapsed() < GIVE_UP_MS && portOpenAt === null) {
        if (await portOpen()) portOpenAt = elapsed();
        else await sleep(20);
    }

    let firstHealth = null;
    let slowest = 0;
    let readyAt = null;
    let allReadyAt = null;
    let last = null;
    while (elapsed() < GIVE_UP_MS) {
        try {
            const h = await getHealth();
            last = h;
            if (!firstHealth) firstHealth = { at: elapsed(), ...h };
            if (!h.body.ready) slowest = Math.max(slowest, h.latency);
            if (readyAt === null && h.body.ready) readyAt = elapsed();
            const s = h.body.services || {};
            if (s.sockets === "ready" && s.notificationWorker === "ready") { allReadyAt = elapsed(); break; }
            if (h.body.status === "error") break;
        } catch { /* not answering yet */ }
        await sleep(100);
    }

    console.log(`port ${PORT} accepting connections : ${portOpenAt} ms`);
    console.log(`first GET /api/health (valid JSON)  : ${firstHealth ? `${firstHealth.at} ms, HTTP ${firstHealth.status}, status "${firstHealth.body.status}"` : "never"}`);
    console.log(`slowest health reply while loading  : ${slowest} ms`);
    console.log(`app ready (all /api routes served)  : ${readyAt ?? "never"} ms`);
    console.log(`sockets + worker ready              : ${allReadyAt ?? "never"} ms`);
    if (last) console.log(`final health: ${JSON.stringify(last.body.services)}`);

    check(portOpenAt !== null && portOpenAt < 1000, "port opens immediately (< 1 s)");
    check(firstHealth && firstHealth.at <= LIMIT_MS, `/api/health returns valid JSON within ${LIMIT_MS} ms`);
    check(slowest < 3000, "health stays responsive while the app loads");
    check(allReadyAt !== null, "app, Socket.IO and notification worker all come up");

    if (readyAt !== null) {
        const courses = await fetch(`${base}/api/courses`).then((r) => r.status).catch(() => 0);
        check(courses === 200, `GET /api/courses works after startup (HTTP ${courses})`);
        const docs = await fetch(`${base}/api-docs/`).then((r) => r.status).catch(() => 0);
        check(docs === 200, `Swagger UI /api-docs works (HTTP ${docs})`);
    }

    const order = ["running on port", "listening; loading application", "app ready", "src/live/liveSocket ready", "notification queue worker started"]
        .map((m) => log.indexOf(m));
    check(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])), "log order: listen -> app -> liveSocket -> worker");

    child.kill();
    const ok = results.every(Boolean);
    console.log(ok ? "\nTC-001: ALL CHECKS PASSED" : "\nTC-001: SOME CHECKS FAILED");
    if (!ok) console.log("\n--- server log ---\n" + log.split(/\r?\n/).filter((l) => !/^prisma:query/.test(l)).slice(0, 40).join("\n"));
    process.exit(ok ? 0 : 1);
}

main();
