/**
 * Central configuration. Model strings verified Sep 2026:
 *  - gemini-3.8-live            → native S2S default (async NON_BLOCKING function calling)
 *  - gemini-3.5-flash-lite      → strict-JSON suggestion fallback
 *  - Live API audio-only sessions cap at 15 min → renewal at RENEW_AT_MS.
 */
import { CEFR_LEVELS, type CefrLevel } from "./types";

export const LIVE_MODEL = process.env.SPEAKFLOW_LIVE_MODEL ?? "gemini-3.8-live";
export const FALLBACK_MODEL = process.env.SPEAKFLOW_FALLBACK_MODEL ?? "gemini-3.5-flash-lite";

/** WS endpoints (raw Live API). */
export const WS_PATH_CONSTRAINED =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
export const AUTH_TOKENS_URL = "https://generativelanguage.googleapis.com/v1beta/auth_tokens";
export const GENERATE_CONTENT_URL = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

/** Native audio voices (prebuilt). Kore = warm US female; Puck = upbeat US male. */
export const VOICES = ["Kore", "Puck", "Charon", "Fenrir", "Aoede", "Leda", "Zephyr", "Orus", "Peri"] as const;
export const DEFAULT_VOICE =
  (process.env.NEXT_PUBLIC_DEFAULT_VOICE as (typeof VOICES)[number]) ?? "Kore";

/** Default CEFR level (A2 | B1 | B2 | C1). */
export const DEFAULT_LEVEL: CefrLevel =
  CEFR_LEVELS.find((l) => l === process.env.NEXT_PUBLIC_DEFAULT_LEVEL) ?? "B1";

/** Audio format contract (Live API): 16-bit PCM LE, 16 kHz in / 24 kHz out. */
export const INPUT_SAMPLE_RATE = 16_000;
export const OUTPUT_SAMPLE_RATE = 24_000;
export const INPUT_MIME = "audio/pcm;rate=16000";
/** ~40 ms frames = 640 samples @16 kHz. */
export const CAPTURE_CHUNK_SAMPLES = 640;
/** Playback jitter buffer (s). */
export const PLAYBACK_LEAD_S = 0.08;

/**
 * VAD endpointing by CEFR level: beginners pause longer — cutting them off hurts
 * more than the ~150 ms saved. (Server default is ~800 ms; docs recommend 500–800.)
 */
export const SILENCE_DURATION_MS: Record<CefrLevel, number> = {
  A2: 850,
  B1: 700,
  B2: 600,
  C1: 600,
};
export const PREFIX_PADDING_MS = 200;

/** Suggestion reliability chain. */
export const TOOL_WATCHDOG_MS = 800; // after first audio delta → fallback
export const FALLBACK_TIMEOUT_MS = 3000;
export const MAX_SUGGESTION_CHARS = 90;

/** READ review room: Leitner box (0–4) → due interval in days. */
export const REVIEW_INTERVAL_DAYS = [1, 2, 4, 7, 14];

/** READ analytics: log-flush cadence (bounds loss on abrupt close) + the
 * extensive-reading coverage target (Webb 2021 / Laufer: 98% ≈ 1 unknown per 50 words). */
export const READ_FLUSH_MS = 5 * 60_000;
export const COVERAGE_TARGET_PCT = 98;

/** Session renewal (15-min audio-only cap). */
export const RENEW_AT_MS = 14 * 60 * 1000;
export const RENEW_SUMMARY_TURNS = 8;

/** Ephemeral token windows. */
export const TOKEN_EXPIRE_MIN = 30; // message window
export const TOKEN_NEW_SESSION_MIN = 1; // start window
