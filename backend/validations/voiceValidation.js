const { z } = require("zod");
const {
    isSupportedMimeType,
    MAX_AUDIO_BYTES,
    SUPPORTED_MIME_TYPES
} = require("../services/voiceService");

// Optional hints are passed as query params because the body is raw audio.
const transcribeQuerySchema = z.object({
    language: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z]{2}$/, "language must be a 2-letter ISO-639-1 code, e.g. \"en\"")
        .optional(),
    prompt: z
        .string()
        .trim()
        .max(500, "prompt must be at most 500 characters")
        .optional()
});

const fail = (res, status, code, message) =>
    res.status(status).json({ success: false, code, message });

/**
 * Validates POST /api/voice/transcribe.
 * Expects: raw audio body (Content-Type audio/*), optional ?language=&prompt=
 */
const validateTranscribeRequest = (req, res, next) => {
    if (!isSupportedMimeType(req.headers["content-type"])) {
        return fail(
            res,
            415,
            "UNSUPPORTED_AUDIO_TYPE",
            `Content-Type must be one of: ${SUPPORTED_MIME_TYPES.join(", ")}`
        );
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return fail(res, 400, "AUDIO_REQUIRED", "Request body must contain the audio data.");
    }

    if (req.body.length > MAX_AUDIO_BYTES) {
        return fail(res, 413, "AUDIO_TOO_LARGE", "Audio file is too large (max 25 MB).");
    }

    const parsed = transcribeQuerySchema.safeParse({
        language: typeof req.query.language === "string" && req.query.language ? req.query.language : undefined,
        prompt: typeof req.query.prompt === "string" && req.query.prompt ? req.query.prompt : undefined
    });

    if (!parsed.success) {
        return fail(res, 400, "VALIDATION_ERROR", parsed.error.issues[0].message);
    }

    req.voiceOptions = parsed.data;
    next();
};

module.exports = { validateTranscribeRequest };
