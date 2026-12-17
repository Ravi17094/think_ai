/*
 * In-memory buffer of streamed copilot tokens per session (TC-004).
 *
 * Every token gets a sequence number. A client that reconnects sends the last
 * seq it received and the server replays the buffered tokens after it. Only the
 * last COPILOT_REPLAY_BUFFER tokens (default 50, J-03) are kept per session;
 * older ones are dropped and reported as `dropped` on resume. Sessions expire
 * after COPILOT_SESSION_TTL_MS (default 10 minutes) and belong to one user.
 */
const TTL_MS = Number(process.env.COPILOT_SESSION_TTL_MS) || 10 * 60 * 1000;
const MAX_SESSIONS = 5000;
const BUFFER_SIZE = Number(process.env.COPILOT_REPLAY_BUFFER) > 0 ? Number(process.env.COPILOT_REPLAY_BUFFER) : 50;

const sessions = new Map(); // sessionId -> { userId, seq, chunks: [{seq, token, latencyMs}], complete, summary, expiresAt }

function sweep(now = Date.now()) {
    for (const [id, s] of sessions) if (s.expiresAt <= now) sessions.delete(id);
    while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
}

/** Starts (or restarts) a session for a new question. */
function start(sessionId, userId) {
    sweep();
    const session = { userId: String(userId), seq: 0, chunks: [], complete: false, summary: null, expiresAt: Date.now() + TTL_MS };
    sessions.set(sessionId, session);
    return session;
}

function append(sessionId, token, latencyMs = null) {
    const s = sessions.get(sessionId);
    if (!s) return null;
    s.seq += 1;
    const chunk = { seq: s.seq, token, latencyMs };
    s.chunks.push(chunk);
    if (s.chunks.length > BUFFER_SIZE) s.chunks.shift();
    s.expiresAt = Date.now() + TTL_MS;
    return chunk;
}

function finish(sessionId, summary) {
    const s = sessions.get(sessionId);
    if (!s) return null;
    s.complete = true;
    s.summary = summary || null;
    return { seq: s.seq + 1 };
}

/** Session if it exists and belongs to userId, else null. */
function get(sessionId, userId) {
    const s = sessions.get(sessionId);
    if (!s || s.expiresAt <= Date.now()) return null;
    if (String(userId) !== s.userId) return null;
    return s;
}

/** Buffered chunks with seq > lastSeq, plus how many newer tokens were dropped from the buffer. */
function since(sessionId, userId, lastSeq = 0) {
    const s = get(sessionId, userId);
    if (!s) return null;
    const chunks = s.chunks.filter((c) => c.seq > lastSeq);
    const dropped = Math.max(0, s.seq - lastSeq - chunks.length);
    return { chunks, dropped, complete: s.complete, summary: s.summary, total: s.seq };
}

function isActive(sessionId) {
    const s = sessions.get(sessionId);
    return Boolean(s && !s.complete);
}

function resetForTests() {
    sessions.clear();
}

module.exports = { start, append, finish, get, since, isActive, resetForTests, BUFFER_SIZE };
