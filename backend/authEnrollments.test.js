/*
 * Login -> JWT -> enrollment authorization, end to end over HTTP.
 * Run: node --test authEnrollments.test.js   (no database needed)
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const express = require("express");
const bcrypt = require("bcryptjs");

process.env.ACCESS_TOKEN_SECRET = "test-access-secret-for-auth-suite";
delete process.env.ALLOW_DEMO_AUTH;

// ---- In-memory stand-in for the Prisma client (config/database) ----
const hash = bcrypt.hashSync("correct-horse", 4);
const users = [
    { id: 1, email: "admin@example.test", password: hash, name: "Admin", role: "Admin" },
    { id: 2, email: "learner@example.test", password: hash, name: "Lee", role: "Learner" },
    { id: 3, email: "nopass@example.test", password: "", name: "No Pass", role: "Learner" },
];
const enrollments = [
    { id: 10, studentName: "Lee", studentEmail: "Learner@Example.test", batchId: 1 },
    { id: 11, studentName: "Other", studentEmail: "other@example.test", batchId: 1 },
];
const db = {
    user: {
        findUnique: async ({ where }) =>
            users.find((u) => (where.id ? u.id === where.id : u.email === where.email)) || null,
    },
    enrollment: {
        findMany: async ({ where = {} } = {}) => {
            const scope = where.studentEmail;
            return scope
                ? enrollments.filter((e) => e.studentEmail.toLowerCase() === scope.equals.toLowerCase())
                : [...enrollments];
        },
        findUnique: async ({ where }) => enrollments.find((e) => e.id === where.id) || null,
    },
};
const dbPath = require.resolve("./config/database");
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };

const authRoutes = require(path.join(__dirname, "routes", "authRoutes"));
const enrollmentRoutes = require(path.join(__dirname, "routes", "enrollmentRoutes"));
const requireRole = require("./middleware/requireRole");

function withServer(fn) {
    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRoutes);
    app.use("/api/enrollments", enrollmentRoutes);
    app.get("/api/admin-only", requireRole(["Admin"]), (req, res) => res.json({ ok: true }));
    // Same envelope as app.js's global error handler.
    app.use((err, req, res, next) => res.status(err.status || 500).json({ success: false, code: err.code, message: err.message }));
    const server = http.createServer(app);
    return new Promise((resolve, reject) => {
        server.listen(0, "127.0.0.1", () => {
            const base = `http://127.0.0.1:${server.address().port}`;
            fn(base).then(() => server.close(resolve)).catch((e) => server.close(() => reject(e)));
        });
    });
}

const json = (base, p, { method = "GET", token, body, headers = {} } = {}) =>
    fetch(base + p, {
        method,
        headers: {
            ...(body ? { "Content-Type": "application/json" } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

const login = (base, email, password = "correct-horse") =>
    json(base, "/api/auth/login", { method: "POST", body: { email, password } });

test("login issues a token with the user's id and role; bad credentials are rejected", async () => {
    await withServer(async (base) => {
        const ok = await login(base, "ADMIN@example.test");
        assert.equal(ok.status, 200);
        assert.equal(typeof ok.body.token, "string");
        assert.deepEqual(ok.body.user, { id: 1, email: "admin@example.test", name: "Admin", role: "Admin" });
        assert.equal(ok.body.user.password, undefined);

        assert.equal((await login(base, "admin@example.test", "wrong")).status, 401);
        assert.equal((await login(base, "ghost@example.test")).status, 401);
        assert.equal((await login(base, "nopass@example.test", "")).status, 400);
        assert.equal((await json(base, "/api/auth/login", { method: "POST", body: { email: "not-an-email", password: "x" } })).status, 400);
    });
});

test("GET /api/auth/me returns the signed-in user", async () => {
    await withServer(async (base) => {
        const { body } = await login(base, "learner@example.test");
        const me = await json(base, "/api/auth/me", { token: body.token });
        assert.equal(me.status, 200);
        assert.equal(me.body.user.email, "learner@example.test");
        assert.equal((await json(base, "/api/auth/me")).status, 401);
    });
});

test("GET /api/enrollments requires authentication", async () => {
    await withServer(async (base) => {
        assert.equal((await json(base, "/api/enrollments")).status, 401);
        assert.equal((await json(base, "/api/enrollments/10")).status, 401);
        assert.equal((await json(base, "/api/enrollments", { token: "garbage" })).status, 401);
    });
});

test("admins see every enrollment; learners only their own", async () => {
    await withServer(async (base) => {
        const admin = (await login(base, "admin@example.test")).body.token;
        const learner = (await login(base, "learner@example.test")).body.token;

        const all = await json(base, "/api/enrollments", { token: admin });
        assert.equal(all.status, 200);
        assert.deepEqual(all.body.data.map((e) => e.id), [10, 11]);

        const mine = await json(base, "/api/enrollments", { token: learner });
        assert.equal(mine.status, 200);
        assert.deepEqual(mine.body.data.map((e) => e.id), [10]);

        assert.equal((await json(base, "/api/enrollments/10", { token: learner })).status, 200);
        assert.equal((await json(base, "/api/enrollments/11", { token: learner })).status, 404);
        assert.equal((await json(base, "/api/enrollments/11", { token: admin })).status, 200);
    });
});

test("learners cannot write enrollments", async () => {
    await withServer(async (base) => {
        const learner = (await login(base, "learner@example.test")).body.token;
        const res = await json(base, "/api/enrollments/10", { method: "DELETE", token: learner });
        assert.equal(res.status, 403);
    });
});

test("demo identity headers are ignored unless ALLOW_DEMO_AUTH=true", async () => {
    await withServer(async (base) => {
        const forged = { "x-demo-role": "Admin", "x-demo-user-id": "1" };
        assert.equal((await json(base, "/api/admin-only", { headers: forged })).status, 401);
        assert.equal((await json(base, "/api/enrollments", { headers: forged })).status, 401);

        process.env.ALLOW_DEMO_AUTH = "true";
        try {
            assert.equal((await json(base, "/api/admin-only", { headers: forged })).status, 200);
        } finally {
            delete process.env.ALLOW_DEMO_AUTH;
        }
    });
});
