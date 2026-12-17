/*
 * Runtime secret access (consumer side of TC-002).
 *
 * getSecret("OPENAI_API_KEY") resolves, in order:
 *   1. AWS Secrets Manager, when COPILOT_SECRET_ID is set. The secret may be
 *      a JSON object ({ "OPENAI_API_KEY": "..." }) or a plain string. Values
 *      are cached for SECRETS_CACHE_TTL_MS (default 5 minutes). Requires the
 *      @aws-sdk/client-secrets-manager package (provisioned in TC-002).
 *   2. The process environment (local development).
 *
 * No credential is ever hard-coded in source.
 */

class SecretConfigError extends Error {
    constructor(message) {
        super(message);
        this.name = "SecretConfigError";
    }
}

const cache = new Map(); // name -> { value, expiresAt }
let fetchSecretString = defaultFetchSecretString;

async function defaultFetchSecretString(secretId) {
    let sdk;
    try {
        sdk = require("@aws-sdk/client-secrets-manager");
    } catch {
        throw new SecretConfigError(
            "COPILOT_SECRET_ID is set but @aws-sdk/client-secrets-manager is not installed."
        );
    }
    const client = new sdk.SecretsManagerClient({ region: process.env.AWS_REGION });
    const out = await client.send(new sdk.GetSecretValueCommand({ SecretId: secretId }));
    return out.SecretString || Buffer.from(out.SecretBinary || "").toString("utf8");
}

async function getSecret(name) {
    const secretId = process.env.COPILOT_SECRET_ID;
    if (!secretId) {
        return process.env[name] || null;
    }

    const cached = cache.get(name);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const raw = await fetchSecretString(secretId);
    let value = raw;
    try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") value = parsed[name] ?? null;
    } catch {
        // plain-string secret: the whole string is the value
    }

    const ttl = Number(process.env.SECRETS_CACHE_TTL_MS) || 5 * 60 * 1000;
    cache.set(name, { value: value || null, expiresAt: Date.now() + ttl });
    return value || null;
}

/** Test seam: replace the Secrets Manager fetcher and clear the cache. */
function setSecretFetcherForTests(fn) {
    fetchSecretString = fn || defaultFetchSecretString;
    cache.clear();
}

module.exports = { getSecret, SecretConfigError, setSecretFetcherForTests };
