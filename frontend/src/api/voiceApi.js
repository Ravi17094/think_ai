import api from "./axios";

/*
 * Voice (speech-to-text) via the backend proxy at /api/voice.
 *
 * The speech provider's API key exists only in backend/.env. Never add a
 * provider key or VITE_* secret here: everything in the frontend bundle is
 * public.
 */

/** { speechToText: boolean, maxAudioBytes: number, supportedMimeTypes: string[] } */
export const getVoiceStatus = () =>
  api.get("/voice/status").then((res) => res.data.data);

/**
 * Transcribes a recorded audio Blob (e.g. from MediaRecorder).
 * @param {Blob} audio
 * @param {{ language?: string, prompt?: string }} [options]
 * @returns {Promise<{ text: string, language: string|null, durationSeconds: number|null, model: string }>}
 */
export const transcribeAudio = (audio, { language, prompt } = {}) => {
  const type = (audio && audio.type) || "audio/webm";
  return api
    .post("/voice/transcribe", audio, {
      headers: { "Content-Type": type },
      params: {
        ...(language ? { language } : {}),
        ...(prompt ? { prompt } : {}),
      },
      // Send the Blob as-is; skip axios' JSON serialisation.
      transformRequest: [(data) => data],
      timeout: 90000,
    })
    .then((res) => res.data.data);
};
