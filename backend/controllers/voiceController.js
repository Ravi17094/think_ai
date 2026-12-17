const voiceService = require("../services/voiceService");

/**
 * GET /api/voice/status
 * Lets clients decide whether to show voice input. Never exposes the key.
 */
const getVoiceStatus = (req, res) => {
    return res.status(200).json({
        success: true,
        data: {
            speechToText: voiceService.isConfigured(),
            maxAudioBytes: voiceService.MAX_AUDIO_BYTES,
            supportedMimeTypes: voiceService.SUPPORTED_MIME_TYPES
        }
    });
};

/**
 * POST /api/voice/transcribe
 * Body: raw audio bytes. Query: optional language, prompt.
 */
const transcribe = async (req, res) => {
    try {
        const result = await voiceService.transcribeAudio({
            audio: req.body,
            mimeType: req.headers["content-type"],
            language: req.voiceOptions && req.voiceOptions.language,
            prompt: req.voiceOptions && req.voiceOptions.prompt
        });

        return res.status(200).json({ success: true, data: result });
    } catch (error) {
        if (error instanceof voiceService.VoiceServiceError) {
            return res.status(error.status).json({
                success: false,
                code: error.code,
                message: error.message
            });
        }

        console.error("[voice] Unexpected transcription error:", error && error.message);
        return res.status(500).json({
            success: false,
            code: "VOICE_INTERNAL_ERROR",
            message: "Voice transcription failed."
        });
    }
};

module.exports = { getVoiceStatus, transcribe };
