
/* ============================================================================
   U.S. NAVY TAPE BODY-FAT ESTIMATE (Hodgdon–Beckett, 1984) — pure functions.

   Why this exists: the app is public, and most people do not know their
   body-fat %. The Navy tape method needs only a soft tape (waist, neck, and
   hip for women), is validated against hydrostatic weighing (typical error
   ~±3–4% for individuals), and is far better than guessing for:
     • Katch-McArdle BMR (lean-mass based),
     • lean-mass protein scaling in a deficit,
     • goal-driven routing (current estimate vs the user's TARGET).
   It is an ESTIMATE — the app still treats weekly re-logs as the truth and
   never routes on a single stale number without hysteresis/concordance.

   ERROR MODEL (mandatory, §3 of the spec): the ±3–4% individual error of the
   tape is exported as NAVY_ERROR_PCT and feeds the goal-reached tolerance and
   the projection width. A 0.3%/week change is below the method's noise floor
   and is NOT treated as a signal by the engine (readings are median-smoothed
   and state changes need concordant readings — see nutrition.ts).

   Formulas (measurements in INCHES, log10):
     ♂  %BF = 86.010·log10(waist − neck) − 70.041·log10(height) + 36.76
     ♀  %BF = 163.205·log10(waist + hip − neck) − 97.684·log10(height) − 78.387
   Storage is metric; convert at the edge. Output clamped to the app's
   valid body-fat range (3–60%). Every log argument is guarded > 0; failures
   return a typed reason, never NaN.

   LAST-RESORT FALLBACK (§3): deurenbergBodyFat() — a BMI/age/sex regression
   (Deurenberg 1991). INCLUDED deliberately, with hard limits:
     • LOW confidence — an estimate-of-an-estimate (SEE ≈ 5–6% BF); it is
       never allowed to size an aggressive deficit (the engine caps any
       Deurenberg-routed deficit to the gentle end of the band) and never
       replaces Mifflin-St Jeor for BMR or the lean-mass protein basis.
     • Used ONLY when no body-fat reading, no profile value AND no tape data
       exist, and only at BMI ≥ 30 — the one case where "no data" plus a
       standard-mode surplus would be the harmful answer (a 400 kg body with
       no tape and no reading still routes to a gentle deficit instead of a
       surplus). Normal-BMI bodies without data stay on the equation seed.
     • Never STORED as a `bf` log entry — it stays distinguishable from real
       measurements (recomputed deterministically every week, pure).
   ========================================================================== */

import type { Profile, WeeklyEntry, Sex } from "./profile";
import { LIMITS, CM_PER_IN, BF_ERROR_NAVY } from "./profile";

export { BF_ERROR_NAVY };

/** Typical individual error of the Navy tape method (±3–4% for individuals;
    DXA ≈ ±1–2%, BIA is hydration-sensitive). Feeds tolerance + projection. */
export const NAVY_ERROR_PCT = BF_ERROR_NAVY;

export type NavyInput = {
  sex: Sex;
  heightCm: number;
  waistCm: number;   // navel, relaxed exhale
  neckCm: number;    // below the larynx, tape sloping slightly down
  hipCm?: number;    // widest point — REQUIRED for the female equation
};

export type NavyResult =
  | { ok: true; pct: number; note: string }
  | { ok: false; reason: string };

const log10 = (x: number) => Math.log(x) / Math.LN10;

/* ---- v4.8 · Job A — the TAPE TIER, computed LIVE (never stored) -----------
   The Navy estimate is a DERIVED value: it is recomputed every week from the
   freshest waist + neck (+ hip female) across the weekly log then the profile,
   exactly as weight and waist supersede profile values today. It is NEVER
   written into the log as a `bf` entry — a stored derived value would rank
   ABOVE the live computation in the source ladder and corrupt the
   concordance/smoothing semantics that exist precisely because the tape
   carries ±3–4% error. A STATED % always beats the derived estimate; the tape
   tier ranks below both stated routes and above only the Deurenberg
   low-confidence fallback. Its freshness equals its WAIST input's freshness
   (a stale waist → a stale estimate → the deficit is never tightened on it).
   A female profile without a hip measurement returns the TYPED reason (the
   estimate is unavailable), never a crash, never a male-formula fallback. */

export type TapeEstimate =
  | {
      ok: true;
      pct: number;
      waistCm: number;
      neckCm: number;
      hipCm: number | null;      // null for the male equation
      waistWeek: number;         // the freshness clock = the waist input's week
      formula: string;           // the actual formula with the user's numbers (explain step 2)
    }
  | { ok: false; reason: string; waistWeek: number | null };

/** The freshest value of one measurement across weekly log then profile. */
function freshestLength(
  key: "waist" | "neck" | "hip",
  p: Profile,
  weekly: Record<string, WeeklyEntry>,
  absWeek: number
): { cm: number | null; week: number | null } {
  let cm: number | null = null;
  let week: number | null = null;
  for (const [w, e] of Object.entries(weekly)) {
    const wk = Number(w);
    if (!Number.isFinite(wk) || wk > absWeek) continue;
    const v = e?.[key];
    if (typeof v === "number" && v > 20 && (week == null || wk > week)) { cm = v; week = wk; }
  }
  if (cm == null && week == null) {
    const pv = key === "waist" ? p.waistCm : key === "neck" ? p.neckCm : p.hipCm;
    if (typeof pv === "number" && pv > 0) return { cm: pv, week: null };
    return { cm: null, week: null };
  }
  return { cm, week };
}

/** v4.8 · Job A2 tier 3 — the LIVE Navy tape estimate from the freshest
    waist + neck (+ hip female) across weekly log then profile. Pure: identical
    inputs → identical output. `lastReviewWeek` (from store.profileSync, default
    1) stamps PROFILE-sourced waist inputs — weekly-grid values always carry
    their own log week. */
export function freshestTapeEstimate(
  p: Profile,
  weekly: Record<string, WeeklyEntry>,
  absWeek: number,
  lastReviewWeek?: number | null
): TapeEstimate {
  const waist = freshestLength("waist", p, weekly, absWeek);
  const neck = freshestLength("neck", p, weekly, absWeek);
  const profileStamp = Math.max(1, lastReviewWeek ?? 1);
  const waistWeek = waist.week ?? (waist.cm != null ? profileStamp : null);
  if (waist.cm == null || neck.cm == null) {
    return {
      ok: false,
      waistWeek,
      reason: waist.cm == null
        ? "The tape estimate needs a waist measurement — enter it in the weekly grid (or your profile)."
        : "The tape estimate also needs a neck measurement (just below the larynx) — enter it in the weekly grid (or your profile).",
    };
  }
  if (p.sex === "female") {
    const hip = freshestLength("hip", p, weekly, absWeek);
    if (hip.cm == null) {
      return {
        ok: false,
        waistWeek,
        reason: "The female Navy equation also needs the hip measurement (widest point) — the tape estimate is unavailable without it.",
      };
    }
    const r = navyBodyFat({ sex: p.sex, heightCm: p.heightCm, waistCm: waist.cm, neckCm: neck.cm, hipCm: hip.cm });
    if (!r.ok) return { ok: false, waistWeek, reason: r.reason };
    return {
      ok: true, pct: r.pct, waistCm: waist.cm, neckCm: neck.cm, hipCm: hip.cm, waistWeek: waistWeek ?? 1,
      formula: `163.205·log10(${Math.round(waist.cm)}+${Math.round(hip.cm)}−${Math.round(neck.cm)}) − 97.684·log10(${Math.round(p.heightCm)}) − 78.387 = ${r.pct}%`,
    };
  }
  const r = navyBodyFat({ sex: p.sex, heightCm: p.heightCm, waistCm: waist.cm, neckCm: neck.cm });
  if (!r.ok) return { ok: false, waistWeek, reason: r.reason };
  return {
    ok: true, pct: r.pct, waistCm: waist.cm, neckCm: neck.cm, hipCm: null, waistWeek: waistWeek ?? 1,
    formula: `86.010·log10(${Math.round(waist.cm)}−${Math.round(neck.cm)}) − 70.041·log10(${Math.round(p.heightCm)}) + 36.76 = ${r.pct}%`,
  };
}

export function navyBodyFat(input: NavyInput): NavyResult {
  const { sex, heightCm, waistCm, neckCm, hipCm } = input;
  if (!(heightCm > 0 && waistCm > 0 && neckCm > 0)) {
    return { ok: false, reason: "Enter height, waist and neck measurements first." };
  }
  const h = heightCm / CM_PER_IN;
  const w = waistCm / CM_PER_IN;
  const n = neckCm / CM_PER_IN;
  if (sex === "female") {
    if (!(hipCm && hipCm > 0)) {
      return { ok: false, reason: "The female Navy equation also needs the hip measurement (widest point)." };
    }
    const hp = hipCm / CM_PER_IN;
    if (w + hp - n <= 0) return { ok: false, reason: "Waist + hip must exceed neck — check the tape readings." };
    const pct = 163.205 * log10(w + hp - n) - 97.684 * log10(h) - 78.387;
    return finish(pct);
  }
  if (w - n <= 0) return { ok: false, reason: "Waist must exceed neck — check the tape readings." };
  const pct = 86.010 * log10(w - n) - 70.041 * log10(h) + 36.76;
  return finish(pct);
}

function finish(pct: number): NavyResult {
  if (!Number.isFinite(pct)) return { ok: false, reason: "Could not compute — check the measurements." };
  const clamped = Math.min(LIMITS.bodyFatPct[1], Math.max(LIMITS.bodyFatPct[0], pct));
  const rounded = Math.round(clamped * 10) / 10;
  return {
    ok: true,
    pct: rounded,
    note: `U.S. Navy tape estimate ≈ ${rounded}% (±3–4% typical error). Re-measure monthly under the same conditions; the weekly log supersedes older readings.`,
  };
}

/* ---- Deurenberg BMI/age/sex regression — LOW-confidence last resort ----
   %BF = 1.2·BMI + 0.23·age − 10.8·sex(male=1) − 5.4   (Deurenberg 1991)
   SEE ≈ 5–6% BF for individuals — an estimate-of-an-estimate. Gate it to
   BMI ≥ 30 and never let it size an aggressive deficit (see header). */
export function deurenbergBodyFat(input: {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
}): NavyResult {
  const { sex, age, heightCm, weightKg } = input;
  const m = heightCm / 100;
  if (!(m > 0) || !(weightKg > 0)) return { ok: false, reason: "Height and weight are needed first." };
  const bmiVal = weightKg / (m * m);
  const pct = 1.2 * bmiVal + 0.23 * age - (sex === "male" ? 10.8 : 0) - 5.4;
  if (!Number.isFinite(pct)) return { ok: false, reason: "Could not compute — check height and weight." };
  const clamped = Math.min(LIMITS.bodyFatPct[1], Math.max(LIMITS.bodyFatPct[0], pct));
  const rounded = Math.round(clamped * 10) / 10;
  return {
    ok: true,
    pct: rounded,
    note: `BMI-based estimate ≈ ${rounded}% — LOW confidence (an estimate-of-an-estimate, error ±5–6%). It can only route you GENTLY (never size an aggressive deficit). A tape or body-fat reading replaces it the moment you log one.`,
  };
}

/** Measurement standardization contract (§3): an unstandardized delta is not
    a signal. Surfaced by the UI next to every tape-based estimate. */
export const MEASUREMENT_STANDARDIZATION: string[] = [
  "Waist at the navel, relaxed exhale — same spot every time",
  "Neck just below the larynx, tape sloping slightly down",
  "Hip at the widest point (female equation)",
  "Same time of day, same tape tension, same conditions",
  "A change smaller than the method's ±3–4% error is noise, not progress",
];





