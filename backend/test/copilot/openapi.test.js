/*
 * J-09: the OpenAPI spec for /chat, /generate and /hint is valid OpenAPI 3,
 * documents schemas, success/error examples, rate limits and RBAC, and matches
 * what the code actually does (enums, required fields, and live responses to
 * the documented examples).
 */
const h = require("./harness");
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const express = require("express");
const swaggerJsdoc = require("swagger-jsdoc");
const SwaggerParser = require("@apidevtools/swagger-parser");

const copilot = require("../../services/copilot/copilotService");
const permissionService = require("../../services/permissionService");
const { limiters } = require("../../services/copilot/rateLimiter");

const routes = (file) => path.join(__dirname, "..", "..", "routes", file);
const spec = swaggerJsdoc({
    definition: {
        openapi: "3.0.0",
        info: { title: "Thinkz copilot", version: "1" },
        servers: [{ url: "/" }],
        components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } } },
    },
    apis: [routes("copilotRoutes.js"), routes("adminRbacRoutes.js")],
});
const ENDPOINTS = ["/api/copilot/chat", "/api/copilot/generate", "/api/copilot/hint"];
const op = (p) => spec.paths[p].post;
const bodySchema = (p) => op(p).requestBody.content["application/json"].schema;

let fakeServer;
let apiServer;
let base;

test.before(async () => {
    fakeServer = await h.startFakeOpenAI();
    const app = express();
    app.use(express.json());
    app.use("/api/copilot", require("../../routes/copilotRoutes"));
    app.use((err, req, res, next) => res.status(err.status || 500).json({ success: false, code: err.code, message: err.message }));
    apiServer = http.createServer(app);
    await new Promise((r) => apiServer.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${apiServer.address().port}`;
});

test.after(() => {
    apiServer.close();
    fakeServer.close();
});

test.beforeEach(() => {
    h.resetFake();
    permissionService.resetForTests();
    Object.values(limiters).forEach((l) => l.reset());
});

test("the generated spec is valid OpenAPI 3 ($refs resolve)", async () => {
    const copy = JSON.parse(JSON.stringify(spec));
    await SwaggerParser.validate(copy);
    assert.ok(spec.paths["/api/admin/rbac/matrix"].get);
    assert.ok(spec.paths["/api/admin/rbac/permissions"].patch);
});

test("each copilot endpoint documents auth, RBAC, rate limit, schemas and success/error examples", () => {
    for (const p of ENDPOINTS) {
        const o = op(p);
        assert.deepEqual(o.tags, ["Copilot"], p);
        assert.deepEqual(o.security, [{ bearerAuth: [] }], p);
        assert.match(o.description, /\*\*RBAC:\*\* `copilot:access`/, `${p} states RBAC`);
        assert.match(o.description, /\*\*Rate limit:\*\*/, `${p} states its rate limit`);
        for (const status of ["200", "400", "401", "403", "429"]) assert.ok(o.responses[status], `${p} documents ${status}`);
        assert.ok(bodySchema(p).required.length > 0, `${p} lists required fields`);
        const success = JSON.stringify(o.responses["200"]);
        const failure = JSON.stringify(o.responses["400"]) + JSON.stringify(spec.components.responses.CopilotRateLimited);
        assert.match(success, /example/, `${p} success example`);
        assert.match(failure, /VALIDATION_ERROR|example/, `${p} error example`);
    }
    const tag = spec.tags.find((t) => t.name === "Copilot").description;
    for (const limit of ["20 req/min per user (free)", "100 req/min (premium)", "5 hints per hint session", "10 req/min per user"]) {
        assert.ok(tag.includes(limit), `rate limit table lists "${limit}"`);
    }
});

test("documented enums and required fields match the code", () => {
    assert.deepEqual(bodySchema("/api/copilot/chat").properties.contextType.enum, [...copilot.CONTEXT_TYPES]);
    assert.deepEqual(bodySchema("/api/copilot/generate").properties.contentType.enum, [...copilot.DRAFT_TYPES]);
    assert.deepEqual(bodySchema("/api/copilot/hint").properties.language.enum, [...copilot.LANGUAGES]);
    assert.deepEqual(bodySchema("/api/copilot/chat").required, ["question", "contextType"]);
    assert.deepEqual(bodySchema("/api/copilot/generate").required, ["topic", "contentType"]);
    assert.deepEqual(bodySchema("/api/copilot/hint").required, ["codeSnippet", "language"]);
    assert.deepEqual(Object.keys(bodySchema("/api/copilot/hint").properties).sort(), ["codeSnippet", "errorOutput", "language", "questionContext", "sessionId"]);
    assert.deepEqual(Object.keys(bodySchema("/api/copilot/generate").properties).sort(), ["additionalContext", "contentType", "topic"]);
});

/** Collects documented request examples for an endpoint. */
function requestExamples(p) {
    const media = op(p).requestBody.content["application/json"];
    if (media.examples) return Object.values(media.examples).map((e) => e.value);
    const schema = media.schema;
    return [Object.fromEntries(Object.entries(schema.properties).filter(([, v]) => v.example !== undefined).map(([k, v]) => [k, v.example]))];
}

/** The documented 200 example's `data` keys. */
function documentedDataKeys(p) {
    const content = op(p).responses["200"].content["application/json"];
    const example = content.example || Object.values(content.examples)[0].value;
    return Object.keys(example.data);
}

test("try-it-out: every documented request example succeeds and returns the documented fields", async () => {
    const users = { "/api/copilot/chat": 2, "/api/copilot/hint": 2, "/api/copilot/generate": 4 };
    for (const p of ENDPOINTS) {
        for (const example of requestExamples(p)) {
            h.resetFake();
            if (p.endsWith("generate")) h.fake.tokens = [JSON.stringify({ title: "REST", questions: [{ question: "q", options: ["a", "b", "c", "d"], answerIndex: 0 }] })];
            const body = p.endsWith("chat") ? { ...example, stream: false, lessonId: undefined, contextType: example.lessonId ? "general" : example.contextType } : example;
            const res = await fetch(`${base}${p}`, {
                method: "POST",
                headers: { "Content-Type": "application/json", ...h.auth(users[p]) },
                body: JSON.stringify(body),
            });
            assert.equal(res.status, 200, `${p} ${JSON.stringify(example)}`);
            const { data } = await res.json();
            for (const key of documentedDataKeys(p)) assert.ok(key in data, `${p} response has documented field "${key}"`);
        }
    }
});

test("documented error codes are what the API returns", async () => {
    const res = await fetch(`${base}/api/copilot/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...h.auth(4) },
        body: JSON.stringify({ topic: "REST APIs", contentType: "poem" }),
    });
    const documented = op("/api/copilot/generate").responses["400"].content["application/json"].example;
    assert.deepEqual(await res.json(), documented);

    const hint = await fetch(`${base}/api/copilot/hint`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...h.auth(2) },
        body: JSON.stringify({ codeSnippet: "x", language: "ruby" }),
    });
    assert.deepEqual(await hint.json(), op("/api/copilot/hint").responses["400"].content["application/json"].example);

    const unauth = await fetch(`${base}/api/copilot/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal(unauth.status, 401);
    assert.equal((await unauth.json()).code, spec.components.responses.CopilotUnauthorized.content["application/json"].example.code);
});
