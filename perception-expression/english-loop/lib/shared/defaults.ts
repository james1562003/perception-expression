/**
 * Single home for the drill/read tunables that used to be duplicated in five
 * places (plan.ts, corpus.ts, drill/page.tsx, api/books/route.ts, week_plan.py).
 *
 * These are owner *preferences*, not measurements of the deck: the authoritative
 * live copy is data/corpus/drill_config.json (and read_config.json), editable at
 * runtime; the values here are the bootstrap defaults used only when a key is
 * absent from that file. Nothing about the schedule depends on them — L, K,
 * ranks, plays and coverage come from live N alone.
 */

/** Echo gap after each MP3, per word (drill_config.delaySecondsPerWord). */
export const DELAY_SECONDS_PER_WORD = 0.05;
/** Session ring length in minutes (drill_config.sessionMinutes). */
export const SESSION_MINUTES = 66;
/** Break ring length in minutes (drill_config.breakMinutes). */
export const BREAK_MINUTES = 6;
/** Sentence font size in px (drill_config.fontSize). */
export const FONT_SIZE = 140;

/** Voice assist (READ read-along): default playback-rate multiplier, 1.0 =
 * the voice's natural pace (read_config.assistRate; [ ] keys adjust live).
 * The batch voice for books lives in tools/book_audio.py (DEFAULT_VOICE =
 * en-GB-SoniaNeural) or book-audio/voice.json via tools/voice_pick.py. */
export const ASSIST_RATE = 1;

/** T-key clock overlay size — identical in all three modes (was per-mode:
 * read/drill derived fontSize/2, talk hardcoded 14px). Equalised 2026-09-23. */
export const CLOCK_FONT_PX = Math.max(20, Math.floor(FONT_SIZE / 2));

/** Unit conversions (not tunables — named so no bare number survives). */
export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 3600;
export const MS_PER_SECOND = 1000;
export const MS_PER_MINUTE = 60_000;
export const MS_PER_DAY = 86_400_000;
