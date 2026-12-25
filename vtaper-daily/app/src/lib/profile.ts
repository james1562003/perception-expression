
/* ============================================================
   V-Taper Daily — user profile & shared types (pure, no imports)
   The parameter set required for reliable daily nutrition targets:

   REQUIRED (equation seed — Mifflin-St Jeor / Katch-McArdle):
     sex, age, height, body weight, activity factor, training age
   OPTIONAL but strongly improves reliability:
     body-fat %  → Katch-McArdle BMR + lean-mass protein scaling
     waist       → waist-to-height routing + surplus waist-guard
     neck / hip  → U.S. Navy tape body-fat estimate when no % is known
     meals/day   → protein pacing split (default auto-sizes to daily protein)
     target BF%  → the DIRECTION of the engine (deficit / maintenance / surplus);
                  validated against the sex-specific essential-fat floor
   LEARNED OVER TIME (the gold standard — replaces the equation):
     weekly avg weight trend + (optional) actual kcal intake
     → adaptive TDEE estimation, re-calibrated continuously
     body-fat re-estimates at the user's chosen interval (default monthly;
     weekly logging is permitted but smoothed, and state changes need
     concordant readings)
   SAFETY FLAGS:
     age < 18, pregnancy, medical-supervision flag, BMI < 18.5,
     history of disordered eating (no deficit, no rate targets)
   ============================================================ */

export type Sex = "male" | "female";
export type TrainingAge = "novice" | "intermediate" | "advanced";
export type Units = "metric" | "imperial";

/* v4.8 · Job H — the accepted-muscle-loss tier enum. An ENUM, never a free
   number or slider: consent quality (a named choice among pre-derived
   tolerance tiers beats an unbounded input). The tier is reachable ONLY
   through the aggressive-cut opt-in; non-aggressive modes ignore it entirely.
   L_MAX values live in nutrition.ts (ACCEPTED_MUSCLE_LOSS_TIERS) next to the
   partition math that consumes them. */
export type AcceptedMuscleLossTier = "protective" | "balanced" | "maximal";

/* v4.8 · Job G — the profile-review stamp. The profile is the user-stated
   baseline; the weekly log is the ground truth that supersedes it in every
   engine read. profileSync.lastReviewWeek records when the baseline was last
   explicitly reviewed/confirmed (G3) or synced (G4) — the freshness stamp for
   PROFILE-sourced tape inputs. Absent → week 1 (onboarding default). */
export type ProfileSync = { lastReviewWeek: number };

export type Profile = {
  sex: Sex;
  age: number;            // years at onboarding — the engine ages it with program years
  heightCm: number;
  weightKg: number;       // starting weight (latest logged weight supersedes it)
  bodyFatPct?: number;    // optional — re-log monthly in the Log tab for best results
  bfAbsWeek?: number;     // program week the profile body-fat was entered (freshness clock)
  waistCm?: number;       // optional — navel, relaxed exhale
  neckCm?: number;        // optional — below the larynx; with waist it auto-derives the Navy estimate (v4.8 Job A)
  hipCm?: number;        // optional — widest point; required for the female Navy equation (v4.8 Job A)
  activity: number;       // multiplier incl. the fixed 6-day training program
  mealsPerDay?: number;   // optional protein-pacing preference: 2–8 feedings (v4.8 Job B); default auto-sizes by daily protein
  trainingAge: TrainingAge;
  goalBfPct?: number;     // optional TARGET body-fat % — drives the direction of the whole
                           // engine (deficit / maintenance / surplus). Validated against the
                           // sex-specific essential-fat floor, NEVER against the generic
                           // reading range. Empty → the sex-specific reveal midpoint.
  bfIntervalWeeks?: 1 | 2 | 4; // body-fat re-measurement interval (weeks); default 4 (monthly)
  aggressiveCut?: boolean; // v4.7 OPT-IN “aggressive muscle-sparing cut”: an explicit toggle +
                           // informed-consent confirmation, OFF by default. Refused for every
                           // safety flag and any sub-essential-fat target; when on, the deficit
                           // is the constrained optimum (min of Alpert ceiling, Forbes
                           // partition bound, taper-aware rate cap, energy floor), monitored
                           // by a lean-erosion muscle guard that softens/pauses it.
  acceptedMuscleLoss?: AcceptedMuscleLossTier; // v4.8 Job H — lean-loss tolerance tier for the
                           // aggressive cut ONLY (enum: protective / balanced / maximal).
                           // Default and import fallback = “protective”. Scales the Forbes
                           // partition bound and the muscle-guard thresholds; protein NEVER
                           // changes with the tier; every H4 hard rail stays untouched.
  pregnant?: boolean;
  medicalSupervision?: boolean; // PAR-Q-style flag → clearance banner, never a deficit
  disorderedEating?: boolean;   // history of ED → deficit disabled, no rate pressure
  /* v5.0.0 — the v4.10 D2 growthPowerMode field is RETIRED with the Dual-Dose
     mode (one training method, no selector). The sanitizer no longer reads it;
     legacy backups that carry it import cleanly with the field dropped, and
     their namespaced G| slot logs survive untouched (backup compatibility). */
};

export type WeeklyEntry = {
  weight?: number;   // kg — 7-day rolling average
  waist?: number;    // cm
  shoulders?: number;
  chest?: number;
  arm?: number;
  thigh?: number;
  neck?: number;     // cm — Navy tape estimate
  hip?: number;      // cm — Navy tape estimate (female equation)
  bf?: number;       // % — optional monthly body-fat estimate; supersedes the profile value
  kcal?: number;     // optional: actual avg daily intake — makes adaptive TDEE "high confidence"
};

/* Activity presets — the program itself (6 lifting days + daily warm-up rope) is constant,
   so the presets describe the rest of the user's life (NEAT / job). */
export const ACTIVITY_PRESETS: { value: number; label: string; desc: string }[] = [
  { value: 1.35, label: "Mostly sitting", desc: "Desk job, little walking outside training" },
  { value: 1.5, label: "Lightly active", desc: "Some walking / standing daily" },
  { value: 1.65, label: "Active", desc: "Regular walking, on feet often (protocol default)" },
  { value: 1.8, label: "Very active", desc: "Physical job or lots of daily movement" },
];

/* Body-fat routing thresholds (nutrition ONLY — the workout never changes).
   Enter deficit-first above ENTER; return to standard phase balances at/below EXIT
   (hysteresis prevents flip-flopping). Sources: recomp literature (Barakat 2020),
   practitioner consensus for bulk-vs-cut starting state. */
export const BF_ENTER: Record<Sex, number> = { male: 25, female: 32 };
export const BF_EXIT: Record<Sex, number> = { male: 20, female: 28 };
export const WHR_ENTER = 0.55; // waist-to-height "increased risk" boundary (Ashwell/NICE)
export const WHR_EXIT = 0.5;   // "keep your waist under half your height" (Ashwell 2014)
export const WHR_SURPLUS_GUARD = 0.52; // surplus phases clamp to maintenance above this
export const BF_FRESH_WEEKS = 12;      // a body-fat reading older than this is "stale"

/* "Reveal" targets — where abdominal definition usually becomes visible.
   PRACTITIONER CONSENSUS, not a measured threshold: 10–14% (♂) / 18–22% (♀),
   with individual variation from muscle thickness, fat distribution and skin.
   The app uses the middle of the range as the DEFAULT TARGET when the user sets
   none — a *direction*, never a deadline. */
export const BF_REVEAL: Record<Sex, number> = { male: 12, female: 21 };
export const BF_REVEAL_RANGE: Record<Sex, [number, number]> = { male: [10, 14], female: [18, 22] };
/* Absolute floor the engine will not project below without a medical flag.
   ESSENTIAL FAT (sex-specific): the target-input validator REJECTS anything at
   or below this (5% ♂ / 12% ♀) with a clinician-referral note — the generic
   LIMITS.bodyFatPct floor (3%) is the acceptance range for READINGS, not goals. */
export const BF_FLOOR: Record<Sex, number> = { male: 5, female: 12 };

/* ---- goal-driven recomp constants (v4.6) -------------------------------
   Body-fat estimates carry real error (Navy tape ±3–4% for individuals), so
   "reached" / "above" / "below" are TOLERANT, ASYMMETRIC tests, and mode
   switches need CONCORDANT readings — a single noisy measurement must never
   flap the engine between deficit and maintenance (§2.5, §6 of the spec). */
export const GOAL_TOLERANCE_PCT = 1;      // %-points above target that still count as "at target"
export const GOAL_REENTER_MARGIN_PCT = 2.5; // %-points above target before a NEW deficit starts
export const BF_ERROR_NAVY = 3.5;         // typical individual error of the tape method (±3–4%)
export const BF_SMOOTHING_WEEKS = 8;      // readings inside this window are median-smoothed

/* ---- v4.8 · Job G — PROFILE_REVIEW_WEEKS derivation (measurement reliability) ---
   The review clock answers: “after how many weeks does real body-composition
   change exceed the tape method's error, so an unreviewed stated baseline is
   measurably stale?” At the standard 0.5–0.7 %BW/wk band (Garthe 2011 slow arm
   = 0.7%/wk preserved lean mass; Helms 2014 0.5–1.0%/wk for lean athletes), a
   ~25%-BF body sheds ≈0.4–0.5 %-points of body fat per week → cumulative
   change crosses the Navy tape's ±3–4% individual error (Hodgdon–Beckett
   1984) between weeks 10 and 12 at the slow end of the band. ALIGNED to the
   existing BF_FRESH_WEEKS staleness horizon (12) because the evidence supports
   exactly that alignment for the slow end: the review is due the same week a
   profile-sourced estimate would otherwise go stale. Conservatism direction:
   longer than the fast-body change>error point (≈7–8 wk at 1%/wk) — fewer
   prompts, never blocks, never penalizes the data-quality grade. */
export const PROFILE_REVIEW_WEEKS = 12;   // aligns with BF_FRESH_WEEKS (derived above)

/** v4.8 · Job G — the profile-review clock (pure helper).
    nextDueWeek = lastReviewWeek + interval; due on/after nextDueWeek (a
    non-blocking Log row); weeksOverdue ≥ 2 escalates to a non-blocking Today
    banner naming the action. Acting (review-and-confirm or one-tap sync)
    sets lastReviewWeek = the current week and clears it; ignoring it never
    blocks, never penalizes the grade, never tightens a deficit. */
export function profileReviewDue(
  lastReviewWeek: number,
  absWeek: number,
  interval: number = PROFILE_REVIEW_WEEKS
): { due: boolean; overdue: boolean; nextDueWeek: number; weeksOverdue: number } {
  const nextDueWeek = Math.max(1, lastReviewWeek) + interval;
  const weeksOverdue = Math.max(0, absWeek - nextDueWeek);
  return { due: absWeek >= nextDueWeek, overdue: weeksOverdue >= 2, nextDueWeek, weeksOverdue };
}

/* Body-fat re-measurement intervals the user can pick (§6). Default MONTHLY:
   the tape's ±3–4% error cannot resolve weekly change, so weekly logging is
   permitted but smoothed, and monthly is the honest default cadence. */
export const BF_INTERVALS: { weeks: 1 | 2 | 4; label: string; hint: string }[] = [
  { weeks: 1, label: "Weekly", hint: "permitted, but noisy — readings are median-smoothed" },
  { weeks: 2, label: "Biweekly", hint: "good balance of signal vs ±3–4% method error" },
  { weeks: 4, label: "Monthly", hint: "default — the tape cannot resolve weekly change" },
];

export const BMI_UNDERWEIGHT = 18.5;
/* Lean-gain EXIT margin (v4.3): a saved lean-gain user returns to standard
   only at BMI ≥ 19.0 — 0.5 above the 18.5 entry line. Without this hysteresis,
   a body sitting on the BMI boundary flips lean-gain ↔ standard every few
   weeks and every reveal phase would micro-cut a borderline-underweight user
   (observed in the 520-week simulation, body C, weeks 46–55). Deficits remain
   forbidden below BMI 18.5 — only the exit direction gains a safety margin. */
export const BMI_LEAN_GAIN_EXIT = 19.0;

/* Deficit-entry BMI margin (v5): a borderline-underweight body (BMI < 19.5)
   that is NOT genuinely adipose (estimate ≤ BF_ENTER) holds maintenance —
   cutting a BMI-18.9 "skinny-fat" body risks the underweight line, and the
   band also stops BMI noise flapping the deficit on/off at the margin
   (observed in the 520-week simulation, body B, year 8). */
export const BMI_DEFICIT_SAFE_ENTRY = 19.5;

/* Validation ranges — the SINGLE source of truth for onboarding, profile
   edits and backup import (store sanitizer). Deliberately generous: the app
   is for EVERY body. Class-III obesity (up to 400 kg) must be able to
   onboard — the engine scales protein to a lean reference weight and the
   adaptive loop learns the real TDEE, so high weights are safe to accept. */
export const LIMITS = {
  age: [13, 100],
  heightCm: [100, 250],
  weightKg: [35, 400],
  waistCm: [40, 300],
  neckCm: [20, 80],
  hipCm: [50, 200],
  bodyFatPct: [3, 60],   // acceptance range for READINGS (current measurements)
  goalBfPct: [3, 60],     // pre-validation acceptance range for TARGETS — the
                           // sex-specific essential-fat floor (BF_FLOOR) is applied
                           // by validateGoalBfPct and the import sanitizer
  activity: [1.2, 2.0],
  mealsPerDay: [2, 8],  // v4.8 Job B — the feeding-count preference extended to 8 (auto + 2–8)
} as const;

export function bmi(weightKg: number, heightCm: number): number {
  const m = heightCm / 100;
  return weightKg / (m * m);
}

/* ---- unit helpers (storage is always metric; convert at the edges) ---- */
export const KG_PER_LB = 0.45359237;
export const CM_PER_IN = 2.54;

export function weightToDisplay(kg: number, units: Units): number {
  return units === "imperial" ? kg / KG_PER_LB : kg;
}
export function weightFromDisplay(v: number, units: Units): number {
  return units === "imperial" ? v * KG_PER_LB : v;
}
export function lengthToDisplay(cm: number, units: Units): number {
  return units === "imperial" ? cm / CM_PER_IN : cm;
}
export function lengthFromDisplay(v: number, units: Units): number {
  return units === "imperial" ? v * CM_PER_IN : v;
}
export const weightUnit = (u: Units) => (u === "imperial" ? "lb" : "kg");
export const lengthUnit = (u: Units) => (u === "imperial" ? "in" : "cm");





