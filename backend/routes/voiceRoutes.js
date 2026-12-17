const express = require("express");
const rateLimit = require("express-rate-limit");

const { authenticateToken } = require("../middleware/lmsLegacyAccess");
const { getVoiceStatus, transcribe } = require("../controllers/voiceController");
const { validateTranscribeRequest } = require("../validations/voiceValidation");
const { isSupportedMimeType, MAX_AUDIO_BYTES } = require("../services/voiceService");

const router = express.Router();

// Transcription is billed per request: cap each signed-in user.
const transcribeLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: Number(process.env.VOICE_RATE_LIMIT_PER_MINUTE) || 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `voice:${req.lmsUser.id}`,
    handler: (req, res) =>
        res.status(429).json({
            success: false,
            code: "RATE_LIMITED",
            message: "Too many voice requests. Please wait a minute and try again."
        })
});

// Raw audio body parser; only runs for supported audio Content-Types.
const audioBody = express.raw({
    type: (req) => isSupportedMimeType(req.headers["content-type"]),
    limit: MAX_AUDIO_BYTES
});

// Turns body-parser's 413 into the API's error envelope.
const handleAudioBodyErrors = (error, req, res, next) => {
    if (error && error.type === "entity.too.large") {
        return res.status(413).json({
            success: false,
            code: "AUDIO_TOO_LARGE",
            message: "Audio file is too large (max 25 MB)."
        });
    }
    return next(error);
};

/**
 * @swagger
 * tags:
 *   name: Voice
 *   description: Voice APIs (server-side proxy; provider keys never leave the backend)
 */

/**
 * @swagger
 * /api/voice/status:
 *   get:
 *     summary: Whether voice features are available
 *     tags: [Voice]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Voice capability flags and upload limits
 *       401:
 *         description: Authentication required
 */
router.get("/status", authenticateToken, getVoiceStatus);

/**
 * @swagger
 * /api/voice/transcribe:
 *   post:
 *     summary: Transcribe speech to text
 *     description: |
 *       Send the raw audio bytes as the request body with an audio
 *       Content-Type (e.g. audio/m4a, audio/webm, audio/wav, audio/mpeg).
 *       Max 25 MB. Rate limited per user.
 *     tags: [Voice]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: language
 *         schema:
 *           type: string
 *           example: en
 *         description: Optional ISO-639-1 language hint
 *       - in: query
 *         name: prompt
 *         schema:
 *           type: string
 *           maxLength: 500
 *         description: Optional context or vocabulary hint
 *     requestBody:
 *       required: true
 *       content:
 *         audio/m4a:
 *           schema:
 *             type: string
 *             format: binary
 *         audio/webm:
 *           schema:
 *             type: string
 *             format: binary
 *         audio/wav:
 *           schema:
 *             type: string
 *             format: binary
 *     responses:
 *       200:
 *         description: Transcription result `{ text, language, durationSeconds, model }`
 *       400:
 *         description: Missing audio or invalid query parameters
 *       401:
 *         description: Authentication required
 *       413:
 *         description: Audio too large
 *       415:
 *         description: Unsupported audio type
 *       422:
 *         description: Audio could not be transcribed
 *       429:
 *         description: Rate limited
 *       502:
 *         description: Voice provider error
 *       503:
 *         description: Voice not configured or provider busy
 *       504:
 *         description: Voice provider timed out
 */
router.post(
    "/transcribe",
    authenticateToken,
    transcribeLimiter,
    audioBody,
    handleAudioBodyErrors,
    validateTranscribeRequest,
    transcribe
);

module.exports = router;
