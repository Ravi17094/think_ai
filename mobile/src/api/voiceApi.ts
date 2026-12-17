import { ApiError, buildHeaders, buildRequestUrl, type ApiEnvelope } from './http';

/**
 * Voice (speech-to-text) client.
 *
 * The app only ever talks to our backend (`/api/voice/*`). The speech
 * provider's API key lives exclusively in `backend/.env`; never add provider
 * keys or `EXPO_PUBLIC_*` secrets here, because anything bundled into the app
 * is readable by users.
 */

export interface VoiceStatus {
  speechToText: boolean;
  maxAudioBytes: number;
  supportedMimeTypes: string[];
}

export interface Transcription {
  text: string;
  language: string | null;
  durationSeconds: number | null;
  model: string;
}

export interface TranscribeOptions {
  /** Audio MIME type, e.g. `audio/m4a` (expo-av's default iOS/Android preset). */
  mimeType?: string;
  /** Optional ISO-639-1 language hint, e.g. `en`. */
  language?: string;
  /** Optional context / vocabulary hint (max 500 chars). */
  prompt?: string;
}

/** Whether the backend has voice transcription configured. */
export async function getVoiceStatus(): Promise<VoiceStatus> {
  const response = await fetch(buildRequestUrl('/voice/status'), {
    headers: await buildHeaders(false),
  }).catch(() => {
    throw new ApiError('Network error — is the backend running?', 0, null);
  });
  return unwrap<VoiceStatus>(response);
}

/**
 * Uploads a recorded audio file (e.g. `recording.getURI()` from expo-av)
 * and returns its transcription.
 */
export async function transcribeRecording(
  fileUri: string,
  { mimeType = 'audio/m4a', language, prompt }: TranscribeOptions = {}
): Promise<Transcription> {
  let audio: Blob;
  try {
    audio = await (await fetch(fileUri)).blob();
  } catch {
    throw new ApiError('Could not read the recorded audio file.', 0, null);
  }

  const headers = await buildHeaders(false);
  headers['Content-Type'] = mimeType;

  const response = await fetch(buildRequestUrl('/voice/transcribe', { language, prompt }), {
    method: 'POST',
    headers,
    body: audio,
  }).catch(() => {
    throw new ApiError('Network error — is the backend running?', 0, null);
  });

  return unwrap<Transcription>(response);
}

async function unwrap<T>(response: Response): Promise<T> {
  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || payload.success === false) {
    throw new ApiError(payload?.message ?? `Request failed (${response.status})`, response.status, payload);
  }

  return payload.data;
}
