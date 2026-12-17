/*
 * ai_assisted metadata log (J-08).
 *
 * Every hint served is recorded with metadata only: who, which session and
 * language, whether code was redacted, token count and latency. The learner's
 * code and the hint text are never stored. Entries go to a bounded in-memory
 * ring (newest first via recent()) and to stdout as one JSON line, so log
 * shipping (CloudWatch) can pick them up.
 */
const MAX_ENTRIES = 1000;
const entries = [];

function record(entry) {
    const row = { ai_assisted: true, at: new Date().toISOString(), ...entry };
    entries.push(row);
    if (entries.length > MAX_ENTRIES) entries.shift();
    if (process.env.COPILOT_AI_LOG_STDOUT !== "false") console.info(`[copilot:ai_assisted] ${JSON.stringify(row)}`);
    return row;
}

const recent = (limit = 50) => entries.slice(-limit).reverse();
const resetForTests = () => { entries.length = 0; };

module.exports = { record, recent, resetForTests };
