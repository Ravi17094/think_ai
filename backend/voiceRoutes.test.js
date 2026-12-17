/*
 * Voice API tests. Run: node --test voiceRoutes.test.js
 * Auth and the OpenAI HTTP call are stubbed; no network or real key needed.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const express = require("express");

// Stub strict auth (it queries the DB) with a fixed signed-in user.
const authPath = require.resolve("./middleware/lmsLegacyAccess");
require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: {
        authenticateToken: (req, res, next) => {
            if (req.headers.authorization !== "Bearer good") {
                return res.status(401).json({ success: false, message: "Authentication required" });
            }
            req.lmsUser = { id: 7, role: "Learner" };
            next();
        },
        authorizeRoles: () => (req, res, next) => next()
    }
};

const voiceRoutes = require(path.join(__dirname, "routes", "voiceRoutes"));

const FAKE_KEY = "sk-test-not-a-real-key-1234567890";
const realFetch = global.fetch;

function withServer(fn) {
    const app = express();
    app.use(express.json());
    app.use("/api/voice", voiceRoutes);
    const server = http.createServer(app);
    return new Promise((resolve, reject) => {
        server.listen(0, "127.0.0.1", () => {
            const base = `http://127.0.0.1:${server.address().port}`;
            fn(base)
                .then(() => server.close(resolve))
                .catch((err) => server.close(() => reject(err)));
        });
    });
}

// Routes our own server's requests to the real fetch; stubs OpenAI calls.
function stubOpenAI(handler) {
    const calls = [];
    global.fetch = async (url, init) => {
        if (String(url).startsWith("http://127.0.0.1")) return realFetch(url, init);
        calls.push({ url: String(url), init });
        return handler(url, init);
    };
    return calls;
}

const post = (base, { type = "audio/m4a", body = Buffer.from("fake-audio"), query = "", auth = "Bearer good" } = {}) =>
    fetch(`${base}/api/voice/transcribe${query}`, {
        method: "POST",
        headers: { "Content-Type": type, Authorization: auth },
        body
    });

test.afterEach(() => {
    global.fetch = realFetch;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_STT_MODEL;
});

test("requires authentication", async () => {
    process.env.OPENAI_API_KEY = FAKE_KEY;
    await withServer(async (base) => {
        const res = await post(base, { auth: "" });
        assert.equal(res.status, 401);
    });
});

test("returns 503 VOICE_NOT_CONFIGURED when OPENAI_API_KEY is missing", async () => {
    await withServer(async (base) => {
        const res = await post(base);
        const body = await res.json();
        assert.equal(res.status, 503);
        assert.equal(body.code, "VOICE_NOT_CONFIGURED");
    });
});

test("validates content type, body and query", async () => {
    process.env.OPENAI_API_KEY = FAKE_KEY;
    const calls = stubOpenAI(() => { throw new Error("must not be called"); });
    await withServer(async (base) => {
        assert.equal((await post(base, { type: "text/plain" })).status, 415);
        assert.equal((await post(base, { body: Buffer.alloc(0) })).status, 400);
        const badLang = await post(base, { query: "?language=english" });
        assert.equal(badLang.status, 400);
        assert.equal((await badLang.json()).code, "VALIDATION_ERROR");
        assert.equal((await post(base, { query: `?prompt=${"x".repeat(501)}` })).status, 400);
    });
    assert.equal(calls.length, 0);
});

test("transcribes audio and keeps the key server-side", async () => {
    process.env.OPENAI_API_KEY = FAKE_KEY;
    const calls = stubOpenAI(async () =>
        new Response(JSON.stringify({ text: "  hello world  ", language: "english", duration: 1.5 }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
        })
    );

    await withServer(async (base) => {
        const res = await post(base, { type: "audio/webm;codecs=opus", query: "?language=EN" });
        const raw = await res.text();
        assert.equal(res.status, 200);
        assert.ok(!raw.includes(FAKE_KEY), "response must not contain the API key");

        const body = JSON.parse(raw);
        assert.deepEqual(body.data, { text: "hello world", language: "english", durationSeconds: 1.5, model: "whisper-1" });
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.openai.com/v1/audio/transcriptions");
    assert.equal(calls[0].init.headers.Authorization, `Bearer ${FAKE_KEY}`);
    const form = calls[0].init.body;
    assert.equal(form.get("model"), "whisper-1");
    assert.equal(form.get("language"), "en");
    assert.equal(form.get("response_format"), "verbose_json");
    assert.equal(form.get("file").name, "audio.webm");
});

test("maps provider failures to safe errors without leaking details", async () => {
    process.env.OPENAI_API_KEY = FAKE_KEY;
    const cases = [
        [401, 502, "VOICE_PROVIDER_AUTH"],
        [400, 422, "AUDIO_UNPROCESSABLE"],
        [429, 503, "VOICE_PROVIDER_BUSY"],
        [500, 502, "VOICE_PROVIDER_ERROR"]
    ];
    const originalError = console.error;
    console.error = () => {};
    try {
        for (const [providerStatus, expectedStatus, expectedCode] of cases) {
            stubOpenAI(async () =>
                new Response(JSON.stringify({ error: { message: `Incorrect API key provided: ${FAKE_KEY}` } }), {
                    status: providerStatus,
                    headers: { "Content-Type": "application/json" }
                })
            );
            await withServer(async (base) => {
                const res = await post(base);
                const raw = await res.text();
                assert.equal(res.status, expectedStatus);
                assert.equal(JSON.parse(raw).code, expectedCode);
                assert.ok(!raw.includes(FAKE_KEY));
                assert.ok(!raw.includes("Incorrect API key"));
            });
        }
    } finally {
        console.error = originalError;
    }
});

test("gpt-4o transcription models use the json response format", async () => {
    process.env.OPENAI_API_KEY = FAKE_KEY;
    process.env.OPENAI_STT_MODEL = "gpt-4o-mini-transcribe";
    const calls = stubOpenAI(async () =>
        new Response(JSON.stringify({ text: "hi" }), { status: 200, headers: { "Content-Type": "application/json" } })
    );
    await withServer(async (base) => {
        const res = await post(base, { type: "audio/wav" });
        assert.equal(res.status, 200);
        assert.equal((await res.json()).data.model, "gpt-4o-mini-transcribe");
    });
    assert.equal(calls[0].init.body.get("response_format"), "json");
    assert.equal(calls[0].init.body.get("file").name, "audio.wav");
});

test("GET /status reports availability without exposing the key", async () => {
    process.env.OPENAI_API_KEY = FAKE_KEY;
    await withServer(async (base) => {
        const res = await fetch(`${base}/api/voice/status`, { headers: { Authorization: "Bearer good" } });
        const raw = await res.text();
        assert.equal(res.status, 200);
        assert.equal(JSON.parse(raw).data.speechToText, true);
        assert.ok(!raw.includes(FAKE_KEY));
    });
});
