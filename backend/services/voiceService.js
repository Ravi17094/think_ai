/*
 * Voice service: speech-to-text via OpenAI's audio transcription API.
 *
 * SECURITY: OPENAI_API_KEY is read from the server environment only. It is
 * never returned to clients, logged, or included in error messages. Mobile
 * and web clients call /api/voice/* and never talk to OpenAI directly.
 *
 * Environment:
 *   OPENAI_API_KEY        (required) secret key, backend/.env only
 *   OPENAI_STT_MODEL      (optional) default "whisper-1"
 *   OPENAI_BASE_URL       (optional) default "https://api.openai.com/v1"
 *   VOICE_TIMEOUT_MS      (optional) default 60000
 */

const DEFAULT_MODEL = "whisper-1";
const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_TIMEOUT_MS = 60_000;

// OpenAI rejects uploads above 25 MB.
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

// Accepted upload MIME types -> file extension. OpenAI infers the audio
// container from the uploaded file name, so the extension must be right.
const AUDIO_MIME_EXTENSIONS = Object.freeze({
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/mp4": "mp4",
    "audio/m4a": "m4a",
    "audio/x-m4a": "m4a",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/wave": "wav",
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/flac": "flac",
    "audio/x-flac": "flac"
});

class VoiceServiceError extends Error {
    constructor(status, code, message) {
        super(message);
        this.name = "VoiceServiceError";
        this.status = status;
        this.code = code;
    }
}

/** "audio/webm;codecs=opus" -> "audio/webm" */
function normalizeMimeType(contentType) {
    return String(contentType || "").split(";")[0].trim().toLowerCase();
}

function isSupportedMimeType(contentType) {
    return Object.prototype.hasOwnProperty.call(
        AUDIO_MIME_EXTENSIONS,
        normalizeMimeType(contentType)
    );
}

function isConfigured() {
    return Boolean(process.env.OPENAI_API_KEY);
}

function getConfig() {
    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
        throw new VoiceServiceError(
            503,
            "VOICE_NOT_CONFIGURED",
            "Voice transcription is not configured on this server."
        );
    }

    const timeout = Number(process.env.VOICE_TIMEOUT_MS);

    return {
        apiKey,
        model: process.env.OPENAI_STT_MODEL || DEFAULT_MODEL,
        baseUrl: (process.env.OPENAI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ""),
        timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_MS
    };
}

/** Maps an OpenAI HTTP failure to an error that is safe to show clients. */
function mapProviderError(status, providerMessage) {
    // Server-side diagnostics only; provider messages never contain our key,
    // but they are still kept out of client responses.
    console.error(`[voice] OpenAI transcription failed (HTTP ${status}): ${String(providerMessage || "").slice(0, 300)}`);

    if (status === 400 || status === 415 || status === 422) {
        return new VoiceServiceError(422, "AUDIO_UNPROCESSABLE", "The audio could not be transcribed. Check the format and try again.");
    }
    if (status === 413) {
        return new VoiceServiceError(413, "AUDIO_TOO_LARGE", "Audio file is too large (max 25 MB).");
    }
    if (status === 401 || status === 403) {
        console.error("[voice] OpenAI rejected the server credentials. Check OPENAI_API_KEY in backend/.env.");
        return new VoiceServiceError(502, "VOICE_PROVIDER_AUTH", "Voice service is temporarily unavailable.");
    }
    if (status === 429) {
        return new VoiceServiceError(503, "VOICE_PROVIDER_BUSY", "Voice service is busy. Please try again shortly.");
    }
    return new VoiceServiceError(502, "VOICE_PROVIDER_ERROR", "Voice service is temporarily unavailable.");
}

/**
 * Transcribes an audio buffer.
 *
 * @param {object}  input
 * @param {Buffer}  input.audio     raw audio bytes
 * @param {string}  input.mimeType  one of AUDIO_MIME_EXTENSIONS
 * @param {string} [input.language] ISO-639-1 hint, e.g. "en"
 * @param {string} [input.prompt]   optional context/vocabulary hint
 * @returns {Promise<{ text: string, language: string|null, durationSeconds: number|null, model: string }>}
 */
async function transcribeAudio({ audio, mimeType, language, prompt }) {
    const { apiKey, model, baseUrl, timeoutMs } = getConfig();

    if (!Buffer.isBuffer(audio) || audio.length === 0) {
        throw new VoiceServiceError(400, "AUDIO_REQUIRED", "Audio data is required.");
    }
    if (audio.length > MAX_AUDIO_BYTES) {
        throw new VoiceServiceError(413, "AUDIO_TOO_LARGE", "Audio file is too large (max 25 MB).");
    }

    const normalizedType = normalizeMimeType(mimeType);
    const extension = AUDIO_MIME_EXTENSIONS[normalizedType];

    if (!extension) {
        throw new VoiceServiceError(415, "UNSUPPORTED_AUDIO_TYPE", "Unsupported audio type.");
    }

    // whisper-1 returns language/duration with verbose_json; the gpt-4o
    // transcription models only support "json".
    const verbose = model === "whisper-1";

    const form = new FormData();
    form.append("file", new Blob([audio], { type: normalizedType }), `audio.${extension}`);
    form.append("model", model);
    form.append("response_format", verbose ? "verbose_json" : "json");
    if (language) form.append("language", language);
    if (prompt) form.append("prompt", prompt);

    let response;
    try {
        response = await fetch(`${baseUrl}/audio/transcriptions`, {
            method: "POST",
            headers: { Authorization: `Bearer ${apiKey}` },
            body: form,
            signal: AbortSignal.timeout(timeoutMs)
        });
    } catch (error) {
        if (error && (error.name === "TimeoutError" || error.name === "AbortError")) {
            throw new VoiceServiceError(504, "VOICE_TIMEOUT", "Voice transcription timed out. Please try again.");
        }
        console.error(`[voice] Could not reach OpenAI: ${error && error.message}`);
        throw new VoiceServiceError(502, "VOICE_PROVIDER_UNREACHABLE", "Voice service is temporarily unavailable.");
    }

    let payload = null;
    try {
        payload = await response.json();
    } catch {
        payload = null;
    }

    if (!response.ok) {
        throw mapProviderError(response.status, payload && payload.error && payload.error.message);
    }

    if (!payload || typeof payload.text !== "string") {
        console.error("[voice] OpenAI returned an unexpected transcription payload.");
        throw new VoiceServiceError(502, "VOICE_PROVIDER_ERROR", "Voice service returned an unexpected response.");
    }

    return {
        text: payload.text.trim(),
        language: typeof payload.language === "string" ? payload.language : (language || null),
        durationSeconds: typeof payload.duration === "number" ? payload.duration : null,
        model
    };
}

module.exports = {
    transcribeAudio,
    isConfigured,
    isSupportedMimeType,
    normalizeMimeType,
    VoiceServiceError,
    MAX_AUDIO_BYTES,
    SUPPORTED_MIME_TYPES: Object.keys(AUDIO_MIME_EXTENSIONS)
};
