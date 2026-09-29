/**
 * pacer.ts — pure pacing math for the READ voice assist (the silent pacer
 * clock + the rate dial). Single source of truth shared by the reader engine
 * (app/read/page.tsx) and the selftest (tools/check_pacer.mjs). No DOM, no
 * imports — standalone-transpilable, the house pattern of
 * tools/check_plan_mirror.mjs.
 *
 * Pacer mode (`pace:pacer`, no voice): the shared read-along highlight rides a
 * silent clock — each assist sentence keeps it for `pacerSpanMs` wall-ms (word
 * onsets spread uniformly across the span), then it moves on. Guided silent
 * reading, the reader's own inner voice does the work. The span derives from
 * the MEASURED spoken duration when the batch has one: per-sentence prosody is
 * the best difficulty proxy on disk (numbers, names and punctuation all
 * lengthen it) — else from the default silent reading rate. Time is never
 * modelled from a constant when a measurement exists (plan.ts stance).
 *
 * Rate grounding: adult L1 silent reading ≈238 wpm (Brysbaert et al. 2019,
 * meta-analysis of 190 studies); intermediate L2 ≈100–150 wpm. The 180-wpm
 * default sits between; the pacer dial spans 0.5–2.0× ≈ 90–360 wpm — careful
 * L2 reading up to skimming. The VOICE dial stays narrow because neural TTS
 * only sounds natural in a small band (below ~0.8× it drags — the 0.3.0
 * "pokey voice" removal; above ~1.25× pitch chips).
 */

/** Default silent reading rate (wpm) for unmeasured sentences. */
export const PACER_SILENT_WPM = 180;

/** Pacer dial: no audio to distort → the full silent-reading envelope. */
export const PACER_RATE_MIN = 0.5;
export const PACER_RATE_MAX = 2;
export const PACER_RATE_STEP = 0.1;

/** Voice dial: naturalness window of the neural TTS (see header). */
export const VOICE_RATE_MIN = 0.8;
export const VOICE_RATE_MAX = 1.25;
export const VOICE_RATE_STEP = 0.05;

/** Sentence base duration on the pacer clock (media ms at 1.0×): the
 * measured spoken length wins; else words at the silent default. The 500-ms
 * floor keeps a degenerate 0-word entry from flickering. */
export const pacerBaseMs = (words: number, durMs: number | null): number =>
  durMs ?? Math.max(500, Math.round((words * 60_000) / PACER_SILENT_WPM));

/** Wall-ms a sentence box stays lit at `rate`. The 250-ms floor: below it a
 * span is an unreadable flicker no matter how fast the dial is set. */
export const pacerSpanMs = (baseMs: number, rate: number): number =>
  Math.max(250, Math.round(baseMs / Math.max(0.1, rate)));

/**
 * Mid-sentence rate change (and the voice→pacer cut) preserve WHERE the
 * reader is: the elapsed fraction of the old span carries onto the new one.
 * Fraction — not absolute ms — is the invariant: the voice cut re-bases an
 * audio position (fraction of spoken time) onto the silent clock (fraction
 * of lit time) with the same call.
 */
export const pacerFold = (
  posMs: number,
  spanMs: number,
  baseMs: number,
  newRate: number,
): { posMs: number; spanMs: number } => {
  const frac = spanMs > 0 ? Math.min(1, Math.max(0, posMs / spanMs)) : 0;
  const span = pacerSpanMs(baseMs, newRate);
  return { posMs: frac * span, spanMs: span };
};

/** Mode-aware clamp for the rate dial (pacer envelope vs voice window). */
export const clampAssistRate = (rate: number, pacer: boolean): number =>
  Math.min(
    pacer ? PACER_RATE_MAX : VOICE_RATE_MAX,
    Math.max(pacer ? PACER_RATE_MIN : VOICE_RATE_MIN, rate),
  );
