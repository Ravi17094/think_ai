/*
 * TC-014 coverage for TC-013 (copilot:access in the RBAC matrix) and
 * TC-018 (OpenAPI documentation of the copilot endpoints).
 */
const h = require("./harness");
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const express = require("express");
const jwt = require("jsonwebtoken");

const permissionService = require("../../services/permissionService");
const auditLog = require("../../services/auditLogService");
const requirePermission = require("../../middleware/requirePermission");

test.beforeEach(() => permissionService.resetForTests());

// ---------------------------------------------------------------- inheritance
test("copilot:access is in the matrix, granted to Learner and inherited upward", () => {
    assert.ok(permissionService.PERMISSIONS.includes("copilot:access"));
    assert.deepEqual(permissionService.resolve("Learner", "copilot:access"), { allowed: true, source: "direct" });
    for (const role of ["TA", "Instructor", "Admin"]) {
        assert.deepEqual(permissionService.resolve(role, "copilot:access"), { allowed: true, source: "inherited", from: "Learner" });
    }
    assert.equal(permissionService.hasPermission("Moderator", "copilot:access"), false); // outside hierarchy
});

test("role names are normalized (ADMIN, superadmin, ta) and unknowns are denied", () => {
    assert.equal(permissionService.hasPermission("ADMIN", "copilot:access"), true);
    assert.equal(permissionService.hasPermission("superadmin", "copilot:access"), true);
    assert.equal(permissionService.hasPermission("ta", "copilot:access"), true);
    assert.equal(permissionService.hasPermission("Hacker", "copilot:access"), false);
    assert.equal(permissionService.hasPermission(null, "copilot:access"), false);
    assert.equal(permissionService.hasPermission("Admin", "not-a-permission"), false);
});

test("assignable per role: revoking the Learner grant removes it from every inheriting role", () => {
    permissionService.setGrant("Learner", "copilot:access", false, "Admin");
    for (const role of ["Learner", "TA", "Instructor", "Admin"]) {
        assert.equal(permissionService.hasPermission(role, "copilot:access"), false, role);
    }
    permissionService.setGrant("TA", "copilot:access", true, "Admin");
    assert.equal(permissionService.hasPermission("Learner", "copilot:access"), false);
    assert.equal(permissionService.hasPermission("TA", "copilot:access"), true);
    assert.equal(permissionService.resolve("Admin", "copilot:access").from, "TA");
});

test("override on a child role affects only that role", () => {
    permissionService.setOverride("Learner", "copilot:access", "deny", "Admin");
    assert.deepEqual(permissionService.resolve("Learner", "copilot:access"), { allowed: false, source: "override" });
    assert.equal(permissionService.hasPermission("TA", "copilot:access"), true);
    assert.equal(permissionService.hasPermission("Admin", "copilot:access"), true);

    permissionService.setOverride("Moderator", "copilot:access", "allow", "Admin");
    assert.equal(permissionService.hasPermission("Moderator", "copilot:access"), true);

    permissionService.setOverride("Learner", "copilot:access", null, "Admin"); // clear
    assert.equal(permissionService.hasPermission("Learner", "copilot:access"), true);
});

test("invalid grant / override input is rejected", () => {
    assert.deepEqual(permissionService.setGrant("Nobody", "copilot:access", true, "Admin"), { error: "ROLE_NOT_FOUND" });
    assert.deepEqual(permissionService.setGrant("TA", "fly", true, "Admin"), { error: "UNKNOWN_PERMISSION" });
    assert.deepEqual(permissionService.setOverride("TA", "copilot:access", "maybe", "Admin"), { error: "INVALID_EFFECT" });
    assert.deepEqual(permissionService.setOverride("Nobody", "copilot:access", "deny", "Admin"), { error: "ROLE_NOT_FOUND" });
    assert.deepEqual(permissionService.setOverride("TA", "fly", "deny", "Admin"), { error: "UNKNOWN_PERMISSION" });
});

test("audit log captures grant and override changes", () => {
    const before = auditLog.getEntries().length;
    permissionService.setGrant("TA", "copilot:access", true, "Admin");
    permissionService.setOverride("Learner", "copilot:access", "deny", "Admin");
    const entries = auditLog.getEntries().slice(before);
    assert.equal(entries.length, 2);
    assert.ok(entries.every((e) => e.action === "PERMISSION_CHANGE" && e.actorRole === "Admin"));
    assert.equal(entries[0].targetUserName, "TA - copilot:access");
    assert.match(entries[1].targetUserName, /Learner - copilot:access \(override: deny\)/);
    assert.equal(entries[1].newRole, "Denied");
});

test("matrix exposes grants, overrides and effective permissions", () => {
    permissionService.setOverride("Learner", "copilot:access", "deny", "Admin");
    const matrix = permissionService.getMatrix();
    assert.ok(matrix.permissions.includes("copilot:access"));
    assert.ok(matrix.grants.Learner.includes("copilot:access"));
    assert.equal(matrix.overrides.Learner["copilot:access"], "deny");
    assert.ok(!matrix.effective.Learner.includes("copilot:access"));
    assert.ok(matrix.effective.Instructor.includes("copilot:access"));
    assert.deepEqual(matrix.inheritance, ["Admin", "Instructor", "TA", "Learner"]);
});

// ---------------------------------------------------------------- HTTP: matrix routes
test("role matrix API: GET shows copilot:access, PUT override + PATCH grant are audited", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/roles", require("../../routes/roleMatrix"));
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${server.address().port}/api/roles`;
    const admin = { Authorization: `Bearer ${jwt.sign({ id: 1, role: "Admin" }, process.env.ACCESS_TOKEN_SECRET)}`, "Content-Type": "application/json" };
    const learner = { Authorization: `Bearer ${jwt.sign({ id: 2, role: "Learner" }, process.env.ACCESS_TOKEN_SECRET)}`, "Content-Type": "application/json" };
    try {
        let res = await fetch(`${base}/matrix`, { headers: admin });
        let body = await res.json();
        assert.equal(res.status, 200);
        assert.ok(body.permissions.includes("copilot:access"));
        assert.ok(body.effective.Admin.includes("copilot:access"));

        res = await fetch(`${base}/Learner/overrides/copilot:access`, { method: "PUT", headers: admin, body: JSON.stringify({ effect: "deny" }) });
        body = await res.json();
        assert.equal(res.status, 200);
        assert.equal(body.effective, false);
        assert.equal(body.auditEntry.action, "PERMISSION_CHANGE");

        res = await fetch(`${base}/Learner/overrides/copilot:access`, { method: "PUT", headers: admin, body: JSON.stringify({}) });
        assert.equal(res.status, 400);
        res = await fetch(`${base}/Learner/permissions/not-real`, { method: "PATCH", headers: admin, body: JSON.stringify({ granted: true }) });
        assert.equal(res.status, 400);
        res = await fetch(`${base}/Ghost/overrides/copilot:access`, { method: "PUT", headers: admin, body: JSON.stringify({ effect: "deny" }) });
        assert.equal(res.status, 404);

        res = await fetch(`${base}/Learner/overrides/copilot:access`, { method: "PUT", headers: learner, body: JSON.stringify({ effect: "allow" }) });
        assert.equal(res.status, 403); // only Admin manages the matrix
    } finally {
        server.close();
    }
});

// ---------------------------------------------------------------- middleware
test("requirePermission: 401 without user, 403 + audit when denied, next() when allowed", () => {
    const mw = requirePermission("copilot:access");
    const res = () => ({ code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });

    let r = res();
    mw({ originalUrl: "/x" }, r, () => assert.fail("next"));
    assert.equal(r.code, 401);

    const before = auditLog.getEntries().length;
    r = res();
    mw({ originalUrl: "/api/copilot/chat", lmsUser: { id: 9, role: "Moderator" } }, r, () => assert.fail("next"));
    assert.equal(r.code, 403);
    assert.equal(r.body.requiredPermission, "copilot:access");
    assert.equal(auditLog.getEntries().length, before + 1);

    let called = false;
    mw({ originalUrl: "/x", lmsUser: { id: 2, role: "Learner" } }, res(), () => { called = true; });
    assert.ok(called);
});

// ---------------------------------------------------------------- J-04 admin API
async function withRbacServer(fn) {
    const app = express();
    app.use(express.json());
    app.use("/api/admin/rbac", require("../../routes/adminRbacRoutes"));
    app.use((err, req, res, next) => res.status(err.status || 500).json({ success: false, code: err.code, message: err.message }));
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${server.address().port}/api/admin/rbac`;
    const call = (method, p, user, body) =>
        fetch(`${base}${p}`, {
            method,
            headers: { "Content-Type": "application/json", ...(user ? h.auth(user) : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
    try {
        await fn(call);
    } finally {
        server.close();
    }
}

test("admin RBAC API: GET /admin/rbac/matrix shows copilot:access per role with its source", async () => {
    await withRbacServer(async (call) => {
        const res = await call("GET", "/matrix", 1);
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.deepEqual(body.hierarchy, ["Admin", "Instructor", "TA", "Learner"]);
        assert.ok(body.permissions.includes("copilot:access"));
        assert.deepEqual(body.matrix.Learner["copilot:access"], { allowed: true, source: "direct" });
        assert.deepEqual(body.matrix.Admin["copilot:access"], { allowed: true, source: "inherited", from: "Learner" });
        assert.deepEqual(body.matrix.Moderator["copilot:access"], { allowed: false, source: "none" });
    });
});

test("admin RBAC API: PATCH grant is inherited up the hierarchy and audit-logged", async () => {
    await withRbacServer(async (call) => {
        const before = auditLog.getEntries().length;
        let res = await call("PATCH", "/permissions", 1, { role: "Learner", permission: "copilot:access", granted: false });
        const body = await res.json();
        assert.equal(res.status, 200);
        assert.equal(body.effective, false);
        assert.equal(body.auditEntries[0].action, "PERMISSION_CHANGE");
        assert.equal(auditLog.getEntries().length, before + 1);
        let matrix = (await (await call("GET", "/matrix", 1)).json()).matrix;
        for (const role of ["Learner", "TA", "Instructor", "Admin"]) assert.equal(matrix[role]["copilot:access"].allowed, false, role);

        // Granting it on TA only: TA and its parents get it, Learner does not.
        res = await call("PATCH", "/permissions", 1, { role: "TA", permission: "copilot:access", granted: true });
        assert.equal((await res.json()).resolution.source, "direct");
        matrix = (await (await call("GET", "/matrix", 1)).json()).matrix;
        assert.equal(matrix.Learner["copilot:access"].allowed, false);
        assert.deepEqual(matrix.Instructor["copilot:access"], { allowed: true, source: "inherited", from: "TA" });
    });
});

test("admin RBAC API: child override beats inheritance, can be cleared, and is audited", async () => {
    await withRbacServer(async (call) => {
        let res = await call("PATCH", "/permissions", 1, { role: "Learner", permission: "copilot:access", effect: "deny" });
        let body = await res.json();
        assert.equal(body.effective, false);
        assert.deepEqual(body.resolution, { allowed: false, source: "override" });
        assert.match(body.auditEntries[0].targetUserName, /override: deny/);
        const matrix = (await (await call("GET", "/matrix", 1)).json()).matrix;
        assert.equal(matrix.TA["copilot:access"].allowed, true, "parent keeps it");

        res = await call("PATCH", "/permissions", 1, { role: "Moderator", permission: "copilot:access", effect: "allow" });
        assert.equal((await res.json()).effective, true);

        res = await call("PATCH", "/permissions", 1, { role: "Learner", permission: "copilot:access", effect: null });
        body = await res.json();
        assert.deepEqual(body.resolution, { allowed: true, source: "direct" });
    });
});

test("admin RBAC API: validation, unknown role/permission and non-admins", async () => {
    await withRbacServer(async (call) => {
        assert.equal((await call("PATCH", "/permissions", 1, { role: "Learner" })).status, 400);
        assert.equal((await call("PATCH", "/permissions", 1, { role: "Learner", permission: "copilot:access" })).status, 400);
        assert.equal((await call("PATCH", "/permissions", 1, { role: "Learner", permission: "copilot:access", effect: "maybe" })).status, 400);
        let res = await call("PATCH", "/permissions", 1, { role: "Ghost", permission: "copilot:access", granted: true });
        assert.equal(res.status, 404);
        res = await call("PATCH", "/permissions", 1, { role: "Learner", permission: "not-real", granted: true });
        assert.equal((await res.json()).code, "UNKNOWN_PERMISSION");
        assert.equal((await call("GET", "/matrix", 2)).status, 403, "learner");
        assert.equal((await call("PATCH", "/permissions", 4, { role: "Learner", permission: "copilot:access", granted: true })).status, 403, "instructor");
        assert.equal((await call("GET", "/matrix", null)).status, 401);
    });
});
