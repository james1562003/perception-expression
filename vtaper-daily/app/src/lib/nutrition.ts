
/* ============================================================
   V-TAPER DAILY — GOAL-DRIVEN RECOMP NUTRITION ENGINE v5 (pure)

   One engine for every body. The WORKOUT never changes — only fuel.
   NO bulking phase, NO cutting phase: ONE state-driven recomp mode
   routed on BODY STATE vs the user's TARGET body-fat, re-evaluated
   every week, never on a phase calendar.

   Pipeline (each stage feeds the next):
   1. GOAL       Target body-fat % (user input, validated against the
                 SEX-SPECIFIC ESSENTIAL-FAT floor: 5% ♂ / 12% ♀ — never
                 the generic reading range). Empty → the sex reveal
                 midpoint (12% ♂ / 21% ♀). The target sets the DIRECTION
                 of energy flow; it is a preference, NOT a permission:
                 safety guards always win and say so.
   2. STATE       Body-fat estimate = direct reading (newest wins) →
                 profile value → Deurenberg BMI regression (LOW
                 confidence, BMI ≥ 30 only, gentle routing only).
                 Weekly readings are MEDIAN-SMOOTHED (8-week window);
                 goal-reached needs TWO CONCORDANT fresh readings so a
                 single noisy measurement cannot flap the engine.
                 Error model: tape ±3–4% (individuals) → "at target" is
                 tolerant (±1 %-point), deficit re-entry needs +2.5.
   3. SEED        BMR: Katch-McArdle (if a BF reading exists) else
                 Mifflin-St Jeor (Frankenfield 2005). Age advances with
                 program years. TDEE₀ = BMR × activity preset.
   4. RATE        Rate-driven deficit sizing: target rate = % of body
                 weight per week from the adiposity band, TAPERED as the
                 estimate approaches the target; deficit_kcal/day =
                 rate%/100 × weight × 7700/7. Clamped by the energy floor,
                 rest-day headroom, min/max deficit, and the Alpert
                 fat-transfer ceiling (FM × 68 kcal/day) — every clamp
                 REPORTS itself (silent clamping is a defect).
   5. CONTROLLER  Persistent integral rate controller (deterministic
                 replay, uncapped memory): 3-week robust weight trend vs
                 the target band; ±5% TDEE per out-of-band week; HOLD when
                 in band; cumulative cap ±15%; resets ONLY when the
                 energy target genuinely changes (mode, or a policy
                 change) — never on the calendar.
   6. LEARN       Adaptive TDEE from the user's own logs (≤6-week
                 window): expenditure ≈ avg intake − weight-trend slope ×
                 7700/7. Logged kcal → high confidence; prescribed intake
                 is an adherence PROXY → medium. Sanity-clamped ±30%,
                 slew-limited ≤5%/week.
   7. ROUTE       Guard-first ladder (§7): safety flags → BMI <18.5 →
                 lean floor (fresh est ≤ 10% ♂ / 18% ♀ → maintenance,
                 EVERY week) → goal-reached (concordant) → deficit while
                 est > target + 2.5 → standard (maintenance / small
                 neural surplus when BELOW target). Waist-to-height
                 guard always on; diet breaks every 8th deficit week.
   8. MACROS      Protein anchored to FFM in a deficit (2.3–3.1 g/kg
                 FFM; Helms 2014 / Refalo 2025 / ISSN 2026), scaled-
                 reference otherwise; fat floor on the lean reference
                 weight; carbs fill; fiber 14 g/1000 kcal; kcal ≈ 4P +
                 4C + 9F verified for every body, every week.
   9. AGGRESSIVE  v4.7 OPT-IN layer, never a default: an explicit profile
                 toggle + an informed-consent confirmation unlock the
                 “aggressive muscle-sparing cut” — the FASTEST rate whose
                 projected lean loss stays inside the partition-derived
                 tolerance. deficit = min(Alpert ceiling, Forbes partition
                 bound, taper-aware rate cap), clamped UP against the
                 energy floor; every constraint that binds is REPORTED with
                 its magnitude. Refused (standard engine + clinician note)
                 for every safety flag and any sub-essential-fat target.
                 Monitored weekly: a lean-mass trend beyond the tolerance
                 SOFTENS (×0.75) or PAUSES the deficit; protein NEVER
                 moves. Diet breaks + the maintenance hold with hysteresis
                 run exactly as in the standard engine.

   PHYSICS, STATED EXACTLY (§1):
   - 7,700 kcal/kg is the energy density of adipose TISSUE (~87% lipid),
     NOT pure fat (≈9,400). It converts tissue mass ↔ energy. Static
     approximation: it over-predicts long-term loss (Hall; expenditure
     falls with mass) — used to SIZE the initial deficit and to INFER
     expenditure, then the rate controller + adaptive TDEE close the
     loop against the scale. Never open-loop for months.
   - TOTAL fat stores are NOT a daily deficit target: FM × 7,700 is the
     total mobilizable reserve — context/projection only. The engine
     NEVER divides it by days to prescribe intake. (reject-this-misreading
     is asserted in tests and stated in UI copy).
   - Alpert ceiling: fat-derived transfer ≈ 290 kJ/kg FM/day ≈ 68
     kcal/kg FM/day caps ANY deficit (lean bodies cannot fund large
     deficits from fat and would burn lean mass instead).
   - Partition (Forbes): allowable rate scales with body fat; high
     protein + unchanged resistance training are non-negotiable
     co-conditions of any deficit.
   - Forbes partition, quantified: the lean share of any weight change is
     C/(FM+C) with C = 10.4 kg (Forbes 1999; Hall 2004 computational
     model; Chow & Hall 2006) — the leaner the body, the larger the share
     of a deficit paid in lean mass. The aggressive mode bounds the rate
     so the PROJECTED lean loss stays ≤ 0.3% of lean mass per week (the
     muscle-preservation threshold: sized to sit at/below the tape
     method's noise floor, with Garthe 2011's slow-rate group — which
     preserved lean mass — as the athlete-data anchor).
   - Flat scale weight is not failure: recomposition holds weight while
     fat falls and lean rises — progress is judged on waist + fat mass +
     strength.

   Season-agnostic: every stage takes an ABSOLUTE program week. Nothing
   resets at week 52. Storage-compatible: OLD mode values and phase IDs
   remain valid; the sanitizer accepts old AND new field values (the new
   aggressive-cut mode is OPT-IN via a profile toggle — absent from every
   old backup, so nothing migrates).
   ============================================================ */

import type { Profile, WeeklyEntry, TrainingAge, Sex } from "./profile";
import {
  bmi, BMI_UNDERWEIGHT, BMI_LEAN_GAIN_EXIT, BMI_DEFICIT_SAFE_ENTRY, BF_ENTER, BF_EXIT, WHR_ENTER, WHR_EXIT,
  WHR_SURPLUS_GUARD, BF_FRESH_WEEKS, BF_REVEAL, BF_REVEAL_RANGE, BF_FLOOR,
  GOAL_TOLERANCE_PCT, GOAL_REENTER_MARGIN_PCT, BF_SMOOTHING_WEEKS,
} from "./profile";
import { deurenbergBodyFat, freshestTapeEstimate } from "./bodyfat";
import { templateWeek, effectiveTrainingAge, cycleOf } from "./cycles";
import type { AcceptedMuscleLossTier } from "./profile";

export type PhaseId = "M1" | "M4" | "M8" | "M12";
export type NutriMode = "standard" | "recomp-deficit" | "lean-gain" | "aggressive-cut";

/* Neural edition: surpluses are deliberately minimal — force, not bodyweight,
   is the goal. These phase balances apply ONLY when the body is BELOW its
   target (surplus direction) or has no body-state data at all; a body at or
   above target runs every phase at maintenance. M12 no longer cuts on the
   calendar — the deficit is direction-driven (§7). */
export const PHASE_BALANCE: Record<PhaseId, number> = { M1: 0, M4: 0.05, M8: 0.035, M12: 0 };
export const PHASE_PROTEIN: Record<PhaseId, number> = { M1: 2.15, M4: 2.15, M8: 2.22, M12: 2.43 };
export const RECOMP_DEFICIT = -0.2;       // legacy default; rate-sizing supersedes it
export const RECOMP_MIN_DEFICIT = 0.12;   // never a token "deficit" — at least 12% of TDEE
export const RECOMP_MAX_DEFICIT = 0.35;   // safety cap (Longland used 40% under supervision)
export const CUT_MAX_DEFICIT = 0.30;      // standard-mode cut cap (legacy; direction cuts use the recomp caps)
export const PROTEIN_FLOOR = 1.6;         // g/kg scaled — never below (Morton 2018)
export const PROTEIN_CAP = 2.6;          // g/kg scaled standard cap
export const DEFICIT_PROTEIN = 2.4;       // g/kg scaled in any deficit (Longland 2016)
export const DEFICIT_PROTEIN_LBM = 2.7;   // g/kg LBM when BF% known (Helms 2014: 2.3–3.1)
export const DAY_SPREAD = 0.145;          // train-vs-rest kcal spread / TDEE
export const DAY_SPREAD_DEFICIT = 0.08;   // smaller spread in a deficit (rest-day safety)
export const KCAL_PER_KG = 7700;          // adipose-TISSUE energy density (~87% lipid) — NOT pure fat (9,400)
export const KCAL_PER_KG_FAT = 9400;      // pure-fat energy density (context only; unused in sizing)
export const ALPERT_KCAL_PER_KG_FM = 68;  // ~290 kJ/kg FM/day (Alpert 2005) — fat-transfer ceiling
export const DIET_BREAK_EVERY = 8;        // 1 maintenance week per 8 deficit weeks
export const ADJUST_STEP_PCT = 0.05;      // ±5% TDEE per controller step
export const ADJUST_CAP_PCT = 0.15;       // cumulative controller cap
export const TDEE_SLEW_PCT = 0.05;        // max weekly change of the learned TDEE
export const TREND_WINDOW_WEEKS = 5;      // points older than this are ignored
export const ENERGY_FLOOR_MULT = 1.05;    // BMR multiplier safety floor
export const MIN_KCAL_MALE = 1500;
export const MIN_KCAL_FEMALE = 1200;

/* ---- v4.7 · AGGRESSIVE MUSCLE-SPARING CUT — the constrained optimum ------
   “As fast as physically possible while preserving muscle” is NOT “cut
   without limit”: it is maximize(rate) subject to projected lean loss ≤
   L_max/wk, with L_max derived from the Forbes partition + a cited
   muscle-preservation threshold. The deficit every week is
     min(Alpert ceiling, partition bound, taper-aware rate cap)
   clamped UP against the energy floor (the floor STAYS in aggressive mode —
   it protects metabolism and adherence, not just safety). Every binding
   constraint is reported with its magnitude; silent clamping is a defect. */
export const FORBES_C_KG = 10.4;             // kg — the Forbes dynamic-equation parameter C in ΔFFM/ΔFM = C/FM ⟺ fat share of weight change = FM/(FM+C) (Forbes 1999; Hall 2004; Chow & Hall 2006)
export const LEAN_LOSS_TOLERANCE_PCT = 0.3; // % of lean mass per week — L_max: the muscle-preservation threshold (Garthe 2011 slow-rate anchor; sized to the tape noise floor)
export const AGGRESSIVE_RATE_CAP_PCT = 1.0; // %BW/wk hard cap — the top of the muscle-sparing band (Garthe 2011: 0.7%/wk preserved lean, 1.4 did not; Helms 2014: 0.5–1.0)
export const AGGRESSIVE_TAPER_MID_PCT = 0.75;  // %BW/wk cap at gap ≤ 6 points (or a stale estimate — never tightened on stale data)
export const AGGRESSIVE_TAPER_NEAR_PCT = 0.5;   // %BW/wk cap at gap ≤ 3 points — a fast band is never run into a lean body
export const MUSCLE_GUARD_SOFTEN = 0.75;    // lean-erosion softening factor (SOFTEN before PAUSE)
export const MUSCLE_GUARD_PAUSE_MULT = 2;    // erosion beyond 2× the tolerance → PAUSE the deficit at maintenance
// NOTE: the controller replay has NO memory cap. It replays the whole balance
// segment from the mode start (linear time, a few hundred iterations even
// after a decade). A previous 104-week bound silently re-introduced
// "calibration amnesia" at the 2-year mark for long deficit-first runs —
// exactly the multi-year case this engine exists for. Never truncate memory.

export function phaseIdForAbsWeek(absWeek: number): PhaseId {
  const t = templateWeek(absWeek);
  if (t <= 13) return "M1";
  if (t <= 30) return "M4";
  if (t <= 48) return "M8";
  return "M12";
}

/* ---------------- v4.8 · Job H — ACCEPTED MUSCLE LOSS TIERS ------------------
   The single sanctioned extension to the aggressive-cut ceiling: an opt-in,
   consented lean-loss tolerance tier. EVIDENCE DERIVATION (Garthe 2011 — the
   classic two-arm athlete trial, PMID 21558571, n=24 elite athletes, 4 RT
   sessions/wk, DEXA body composition):
     • SLOW arm — target 0.7 %BW/wk (achieved 0.7±0.8): LBM INCREASED
       +2.1%±0.4% over 8.5±2.2 wk (+0.25 %LBM/wk).
     • FAST arm — target 1.4 %BW/wk (achieved 1.0±0.4): LBM UNCHANGED
       −0.2%±0.7% over 5.3±0.9 wk (energy restriction 30%±4% of intake).
   Passing the fast arm's achieved rate through the Forbes projector on that
   body (74.8 kg, FM ≈ 11–15 kg → lean share 0.41–0.48; 0.748 kg/wk weight
   change) yields a PROJECTED lean loss of ≈0.5–0.6 % of lean mass/wk — while
   DEXA measured that arm's lean mass as statistically UNCHANGED. The Forbes
   projection OVER-predicts lean loss in trained + high-protein bodies, which
   is exactly why the tolerance bounds the PROJECTION, conservatively.
   THE TWO MEASURED ARMS BOUND THE SPACE (per M4/M5: no third measured arm
   exists), so the app ships exactly those two anchors plus ONE interpolated
   middle tier, explicitly labeled DESIGN:
     protective (DEFAULT, frozen v4.7 constant): L_MAX = 0.3 % of lean mass/wk
       — the existing LEAN_LOSS_TOLERANCE_PCT (Garthe slow-arm anchor + tape
       noise floor). Default for every body; sanitizer/import fallback.
     balanced (DESIGN interpolation): L_MAX = 0.45 % of lean mass/wk — the
       midpoint of the two measured anchors; NOT a measured arm.
     maximal (least protective, measured anchor): L_MAX = 0.6 % of lean mass/wk
       — the Forbes-PROJECTED tolerance that admits the Garthe fast arm
       (measured rate 1.0±0.4 %BW/wk, restriction 30%±4%, DEXA lean −0.2%±0.7%).
   TIER-INVARIANT (frozen): the athlete rate cap (1.0 %BW/wk hard cap + the
   0.75/0.5 taper) is a SHARED RAIL — no evidence distinguishes per-tier
   tapers, and H4 freezes the absolute cap. The muscle-guard multiples (soften
   beyond 1× L_MAX, pause beyond 2× L_MAX) are the SAME multiples applied to
   the tier's own base. Protein NEVER changes with the tier — accepting
   muscle loss is not a license to under-protein (tier-INVARIANT protein rule;
   Helms 2014 / Refalo 2025 / ISSN 2026). */
export const ACCEPTED_MUSCLE_LOSS_TIERS: Record<AcceptedMuscleLossTier, { lMaxPct: number; label: string; basis: string }> = {
  protective: {
    lMaxPct: LEAN_LOSS_TOLERANCE_PCT, // 0.3 — the frozen v4.7 constant, unchanged
    label: "Protective",
    basis: "measured anchor — Garthe 2011 slow arm (0.7 %BW/wk preserved lean mass) sized to the tape noise floor",
  },
  balanced: {
    lMaxPct: 0.45,
    label: "Balanced",
    basis: "DESIGN interpolation between the two measured arms (0.3 ↔ 0.6) — not itself a measured arm",
  },
  maximal: {
    lMaxPct: 0.6,
    label: "Maximal",
    basis: "measured anchor — the Forbes-projected tolerance of the Garthe 2011 fast arm (1.0±0.4 %BW/wk; DEXA lean statistically unchanged)",
  },
};
export const ACCEPTED_MUSCLE_LOSS_DEFAULT: AcceptedMuscleLossTier = "protective";

/** The tier for a profile: validated enum value, default/fallback “protective”.
    Non-aggressive bodies keep the default tier — nothing outside the
    aggressive cut ever reads it (mode isolation, asserted). */
export function acceptedMuscleLossTier(p: Profile): AcceptedMuscleLossTier {
  return p.acceptedMuscleLoss === "balanced" || p.acceptedMuscleLoss === "maximal"
    ? p.acceptedMuscleLoss
    : ACCEPTED_MUSCLE_LOSS_DEFAULT;
}

/** L_MAX (% of lean mass per week) for the profile's tier. */
export function tierLMaxPct(p: Profile): number {
  return ACCEPTED_MUSCLE_LOSS_TIERS[acceptedMuscleLossTier(p)].lMaxPct;
}

/* ---------------- stage 0: the GOAL (target body-fat %) ---------------- */

export type GoalValidation = { ok: boolean; error?: string; warn?: string };

/**
 * Validate a TARGET body-fat % against the SEX-SPECIFIC essential-fat floor
 * (BF_FLOOR: 5% ♂ / 12% ♀), NOT the generic reading range. A target at or
 * below the floor is REJECTED with a reason and a clinician-referral note —
 * it is never silently clamped into a plan. A target below the typical
 * reveal-range floor (10% ♂ / 18% ♀) passes with a WARNING: the lean guards
 * may hold maintenance before that target is reached. Returns null when the
 * input is empty/absent (a goal is optional).
 */
export function validateGoalBfPct(sex: Sex, pct: number | null | undefined): GoalValidation | null {
  if (pct == null || !Number.isFinite(pct)) return null;
  if (pct < BF_FLOOR[sex] || pct > 60) {
    return {
      ok: false,
      error: `A target below ${BF_FLOOR[sex]}% body fat is below essential fat for ${
        sex === "male" ? "men" : "women"
      } — it is not a safe goal. Please involve a doctor or registered dietitian before pursuing body-fat changes this low, and choose a target of ${BF_FLOOR[sex]}% or higher.`,
    };
  }
  if (pct < BF_REVEAL_RANGE[sex][0]) {
    return {
      ok: true,
      warn: `Heads-up: below ${BF_REVEAL_RANGE[sex][0]}% body fat the engine's leanness guards may hold maintenance before your target is reached — cutting into that range is muscle-risky territory without clinical supervision.`,
    };
  }
  return { ok: true };
}

export type ResolvedGoal = {
  target: number;
  source: "user" | "default";
  valid: boolean;
  error?: string;
  warn?: string;
};

/** Resolve the effective target: user input when valid, otherwise the
    sex-specific reveal midpoint. An INVALID user target (sub-essential-fat)
    falls back to the default AND surfaces the reason — never a silent clamp. */
export function resolveGoal(p: Profile): ResolvedGoal {
  const v = validateGoalBfPct(p.sex, p.goalBfPct);
  if (v == null) return { target: BF_REVEAL[p.sex], source: "default", valid: true };
  if (!v.ok) {
    return { target: BF_REVEAL[p.sex], source: "default", valid: false, error: v.error };
  }
  return { target: p.goalBfPct as number, source: "user", valid: true, warn: v.warn };
}

/* ---------------- stage 2: body-state estimate ---------------- */

export type BfEstimateSource = "log" | "profile" | "tape" | "deurenberg";

export type BodyStateEstimate = {
  pct: number | null;                       // smoothed value that drives routing/direction/projection
  freshestPct: number | null;               // single newest reading (drives BMR/protein/freshness)
  freshestWeek: number | null;
  source: BfEstimateSource | null;
  fresh: boolean;                           // newest reading within BF_FRESH_WEEKS
  readings: { week: number; pct: number }[]; // within freshness, ascending
  lowConfidence: boolean;                   // Deurenberg (estimate-of-an-estimate)
};

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  if (!n) return NaN;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};

/**
 * The body-state estimate used by routing, direction, rate bands and the
 * projection. Readings (weekly logs supersede the profile value) are
 * MEDIAN-SMOOTHED over the last BF_SMOOTHING_WEEKS so weekly-log noise cannot
 * move the state (§6: a change smaller than the method's ±3–4% error is not a
 * signal; concordance is required before rate band / protein basis /
 * goal-reached changes). SOURCE LADDER (v4.8 · Job A2, evaluated every week,
 * pure): (1) weekly logged bf (median-smoothed, concordance-gated) →
 * (2) profile bodyFatPct (its own freshness clock) → (3) the TAPE tier — the
 * Navy estimate computed LIVE from the freshest waist + neck (+ hip female)
 * across weekly log then profile; NEVER stored as a bf reading; inherits the
 * ±3–4% error model and routes/sizes EXACTLY like a profile reading of equal
 * freshness (a STATED % always beats a derived estimate — user truth beats
 * model; its freshness equals its waist input's freshness — a stale waist
 * yields a stale estimate and never tightens a deficit; a female profile
 * without hip returns a typed “estimate unavailable” reason, never a crash,
 * never a male-formula fallback) → (4) Deurenberg regression (LOW confidence,
 * BMI ≥ 30 only, gentle routing only) when no stated reading AND no complete
 * tape inputs exist → (5) unknown (protective semantics).
 */
export function bodyStateEstimate(p: Profile, weekly: Record<string, WeeklyEntry>, absWeek: number, lastReviewWeek?: number | null): BodyStateEstimate {
  const all: { week: number; pct: number }[] = [];
  for (const [w, e] of Object.entries(weekly)) {
    const week = Number(w);
    if (!Number.isFinite(week) || week > absWeek) continue;
    if (typeof e?.bf === "number" && e.bf > 3 && e.bf < 60) all.push({ week, pct: e.bf });
  }
  let source: BfEstimateSource | null = "log";
  if (!all.length && p.bodyFatPct != null && p.bodyFatPct > 3 && p.bodyFatPct < 60) {
    all.push({ week: p.bfAbsWeek ?? 1, pct: p.bodyFatPct });
    source = "profile";
  }
  if (!all.length) {
    // v4.8 · Job A2 TIER 3 — the live tape estimate. Only reached when no
    // stated reading exists anywhere (stated % always beats a derived
    // estimate). Ranks ABOVE Deurenberg: a real tape measurement of the
    // user's own body beats a BMI regression.
    const tape = freshestTapeEstimate(p, weekly, absWeek, lastReviewWeek);
    if (tape.ok) {
      return {
        pct: tape.pct, freshestPct: tape.pct, freshestWeek: tape.waistWeek, source: "tape",
        fresh: absWeek - tape.waistWeek <= BF_FRESH_WEEKS,
        readings: [{ week: tape.waistWeek, pct: tape.pct }], lowConfidence: false,
      };
    }
    // LAST RESORT (§3): BMI/age/sex regression, gated to BMI ≥ 30 — the only
    // no-data case where standard-mode surpluses would be the harmful answer.
    // LOW confidence; never stored; never used for BMR or protein basis.
    if (bmi(p.weightKg, p.heightCm) >= 30) {
      const d = deurenbergBodyFat({ sex: p.sex, age: p.age, heightCm: p.heightCm, weightKg: p.weightKg });
      if (d.ok) {
        return {
          pct: d.pct, freshestPct: d.pct, freshestWeek: absWeek, source: "deurenberg",
          fresh: true, readings: [], lowConfidence: true,
        };
      }
    }
    return { pct: null, freshestPct: null, freshestWeek: null, source: null, fresh: false, readings: [], lowConfidence: false };
  }
  all.sort((a, b) => a.week - b.week);
  const freshest = all[all.length - 1];
  const fresh = absWeek - freshest.week <= BF_FRESH_WEEKS;
  // smoothing window: readings from the last BF_SMOOTHING_WEEKS weeks
  const window = all.filter((r) => r.week > absWeek - BF_SMOOTHING_WEEKS);
  // freshness horizon for concordance checks (readings still credible)
  const readings = all.filter((r) => absWeek - r.week <= BF_FRESH_WEEKS);
  const smooth = window.length ? median(window.map((r) => r.pct)) : freshest.pct;
  return {
    pct: Number.isFinite(smooth) ? smooth : freshest.pct,
    freshestPct: freshest.pct,
    freshestWeek: freshest.week,
    source,
    fresh,
    readings,
    lowConfidence: false,
  };
}

/**
 * Goal-reached test (§2.5): TOLERANT (freshest reading at or below
 * target + GOAL_TOLERANCE_PCT), FRESH, and requiring a CONCORDANT second
 * reading — the two most recent credible readings must BOTH sit at/below
 * target + tolerance. A single noisy measurement cannot flip the mode.
 */
export function goalReached(est: BodyStateEstimate, target: number): boolean {
  if (est.pct == null || !est.fresh || est.readings.length < 2) return false;
  const lastTwo = est.readings.slice(-2);
  return lastTwo.every((r) => r.pct <= target + GOAL_TOLERANCE_PCT);
}

export type Direction = "deficit" | "maintenance" | "surplus" | "unknown";

/**
 * The direction of energy flow set by (estimate vs target) (§2.3), with the
 * measurement-error tolerances built in (§2.5): a deficit direction requires
 * being MORE than GOAL_REENTER_MARGIN_PCT above the target (asymmetric
 * hysteresis — the noisy boundary cannot flap deficit ↔ maintenance); a
 * surplus direction requires being more than GOAL_TOLERANCE_PCT below it.
 * A target above the current reading never produces a deficit.
 */
export function directionFor(est: BodyStateEstimate, target: number): Direction {
  // A stale estimate cannot set a direction (the body may have changed) —
  // phase-default balances apply, as in v4. Deurenberg always reflects the
  // current weight/age, so it stays "current" (but LOW confidence).
  if (est.pct == null) return "unknown";
  if (!est.fresh && est.source !== "deurenberg") return "unknown";
  if (est.pct > target + GOAL_REENTER_MARGIN_PCT) return "deficit";
  if (est.pct < target - GOAL_TOLERANCE_PCT) return "surplus";
  return "maintenance";
}

/* ---------------- §4: body-composition math (pure, target-driven) ------- */

export type BodyComposition = {
  fatMassKg: number;
  leanMassKg: number;
  storedFatEnergyKcal: number;   // the total mobilizable RESERVE — context/projection only,
                                 // NEVER a daily intake target (see §1; asserted in tests)
  alpertCeilingKcal: number;     // FM × 68 kcal/day — max daily fat-derived energy transfer
};

/** fat_mass = weight × BF%/100; lean = weight − fat; stored energy = FM × 7700
    (adipose TISSUE density — 87% lipid, NOT pure fat's 9,400); Alpert
    ceiling = FM × 68 kcal/day. lean_mass inherits the body-fat error, so
    every downstream number (target weight, weeks-to-goal) carries it. */
export function bodyComposition(weightKg: number, bfPct: number): BodyComposition {
  const fatMassKg = weightKg * (bfPct / 100);
  const leanMassKg = weightKg - fatMassKg;
  return {
    fatMassKg,
    leanMassKg,
    storedFatEnergyKcal: fatMassKg * KCAL_PER_KG,
    alpertCeilingKcal: fatMassKg * ALPERT_KCAL_PER_KG_FM,
  };
}

/* ---------------- stage 1: equation seed ---------------- */

/** The profile ages with the program: year 2 uses age+1, etc. */
export function effectiveAge(p: Profile, absWeek: number): number {
  return p.age + Math.floor((Math.max(1, absWeek) - 1) / 52);
}

export type BodyFatReading = { pct: number | null; week: number | null; fresh: boolean; source: "log" | "profile" | "tape" | null };

/** Freshest body-fat READING (single value — drives BMR / protein / the plan's
    reported bf). Weekly logs supersede the onboarding value. Routing and
    direction use the smoothed bodyStateEstimate instead. v4.8 · Job A2: with
    no stated reading anywhere, the LIVE tape estimate (freshest waist+neck
    (+hip ♀) across log-then-profile) supplies the reading — source "tape",
    week = the waist input's week (freshness clock), never a stored value. */
export function currentBodyFat(p: Profile, weekly: Record<string, WeeklyEntry>, absWeek: number, lastReviewWeek?: number | null): BodyFatReading {
  let best: { pct: number; week: number } | null = null;
  for (const [w, e] of Object.entries(weekly)) {
    const week = Number(w);
    if (!Number.isFinite(week) || week > absWeek) continue;
    if (typeof e?.bf === "number" && e.bf > 3 && e.bf < 60) {
      if (!best || week > best.week) best = { pct: e.bf, week };
    }
  }
  if (best) {
    return { pct: best.pct, week: best.week, fresh: absWeek - best.week <= BF_FRESH_WEEKS, source: "log" };
  }
  if (p.bodyFatPct != null && p.bodyFatPct > 3 && p.bodyFatPct < 60) {
    const entered = p.bfAbsWeek ?? 1;
    return { pct: p.bodyFatPct, week: null, fresh: absWeek - entered <= BF_FRESH_WEEKS, source: "profile" };
  }
  const tape = freshestTapeEstimate(p, weekly, absWeek, lastReviewWeek);
  if (tape.ok) {
    return { pct: tape.pct, week: tape.waistWeek, fresh: absWeek - tape.waistWeek <= BF_FRESH_WEEKS, source: "tape" };
  }
  return { pct: null, week: null, fresh: false, source: null };
}

export function bmr(p: Profile, weightKg: number, absWeek = 1, bfPct: number | null = p.bodyFatPct ?? null): number {
  if (bfPct != null && bfPct > 3 && bfPct < 60) {
    return 370 + 21.6 * (weightKg * (1 - bfPct / 100)); // Katch-McArdle
  }
  return 10 * weightKg + 6.25 * p.heightCm - 5 * effectiveAge(p, absWeek) + (p.sex === "male" ? 5 : -161); // Mifflin-St Jeor
}

export function equationTdee(p: Profile, weightKg: number, absWeek = 1, bfPct: number | null = p.bodyFatPct ?? null): number {
  return bmr(p, weightKg, absWeek, bfPct) * p.activity;
}

/** Protein scaling weight — avoid over-prescribing in obesity (Hruby 2020). */
export function proteinWeight(p: Profile, weightKg: number, bfPct: number | null = p.bodyFatPct ?? null): number {
  if (bfPct != null && bfPct > 3 && bfPct < 60) {
    return (weightKg * (1 - bfPct / 100)) / 0.85; // LBM reference weight (≈ weight at 15% BF)
  }
  return Math.min(weightKg, 25 * (p.heightCm / 100) ** 2);
}

export function leanMassKg(p: Profile, weightKg: number, bfPct: number | null = p.bodyFatPct ?? null): number | null {
  if (bfPct != null && bfPct > 3 && bfPct < 60) {
    return weightKg * (1 - bfPct / 100);
  }
  return null;
}

/** Safety floor for daily intake. BMR × 1.05 plus an absolute minimum. */
export function energyFloorKcal(p: Profile, weightKg: number, absWeek = 1, bfPct: number | null = p.bodyFatPct ?? null): number {
  const absolute = p.sex === "male" ? MIN_KCAL_MALE : MIN_KCAL_FEMALE;
  return Math.max(absolute, bmr(p, weightKg, absWeek, bfPct) * ENERGY_FLOOR_MULT);
}

/* ---------------- weight series helpers ---------------- */

export type WeightPoint = { week: number; kg: number };

export function weightSeries(weekly: Record<string, WeeklyEntry>, upToWeek: number): WeightPoint[] {
  return Object.entries(weekly)
    .map(([w, e]) => ({ week: Number(w), kg: e?.weight }))
    .filter((p): p is WeightPoint => Number.isFinite(p.week) && p.week <= upToWeek && typeof p.kg === "number" && p.kg > 20)
    .sort((a, b) => a.week - b.week);
}

/** Only points within `span` weeks of `upToWeek` — a trend must be recent. */
export function recentSeries(series: WeightPoint[], upToWeek: number, span = TREND_WINDOW_WEEKS): WeightPoint[] {
  return series.filter((p) => p.week >= upToWeek - span);
}

export function currentWeight(p: Profile, weekly: Record<string, WeeklyEntry>, absWeek: number): number {
  const s = weightSeries(weekly, absWeek);
  return s.length ? s[s.length - 1].kg : p.weightKg;
}

export function latestWaist(p: Profile, weekly: Record<string, WeeklyEntry>, absWeek: number): number | null {
  const entries = Object.entries(weekly)
    .map(([w, e]) => ({ week: Number(w), waist: e?.waist }))
    .filter((e) => Number.isFinite(e.week) && e.week <= absWeek && typeof e.waist === "number" && e.waist > 30)
    .sort((a, b) => a.week - b.week);
  if (entries.length) return entries[entries.length - 1].waist as number;
  return p.waistCm ?? null;
}

/** Least-squares slope, kg per week, over the last `maxPoints` entries. */
export function weightTrend(series: WeightPoint[], maxPoints = 4): { slopeKgPerWk: number; weeks: number; points: number } | null {
  const pts = series.slice(-maxPoints);
  if (pts.length < 2) return null;
  const span = pts[pts.length - 1].week - pts[0].week;
  if (span < 2) return null; // need ≥2 weeks of span for a meaningful trend
  const n = pts.length;
  const mx = pts.reduce((a, p) => a + p.week, 0) / n;
  const my = pts.reduce((a, p) => a + p.kg, 0) / n;
  let num = 0, den = 0;
  for (const p of pts) { num += (p.week - mx) * (p.kg - my); den += (p.week - mx) ** 2; }
  return { slopeKgPerWk: den ? num / den : 0, weeks: span, points: n };
}

/* ---------------- safety + mode routing (guard-first, goal-aware) ------- */

export function deficitDisabled(p: Profile, weightKg: number, absWeek = 1): boolean {
  return (
    effectiveAge(p, absWeek) < 18 ||
    !!p.pregnant ||
    !!p.medicalSupervision ||
    !!p.disorderedEating || // history of disordered eating → no deficit, no rate pressure (public-safety guard)
    bmi(weightKg, p.heightCm) < BMI_UNDERWEIGHT
  );
}

/* ---------------- v4.7 · §3 OPT-IN GATING: refusal conditions ----------------
   Aggressive cutting is a deliberate, informed choice, never a default.
   The mode is REFUSED (and the standard engine — maintenance + clinician
   referral — applies instead) for: age < 18, pregnancy/breastfeeding,
   medical-supervision flag, disordered-eating history, BMI < 18.5, or a
   user target at/below the sex-specific essential-fat floor. The engine
   NEVER runs an aggressive cut into essential-fat territory; the leanness
   floor still overrides the target exactly as in v4.6, and the refusal
   NAMES the guard that held. Pure. */

export type AggressiveRefusal = { allowed: boolean; guard: string | null };

/** `goalOverride` lets aggressiveCutCeiling(p, targetBfPct) check the target
    it was explicitly asked about; routing calls it with the profile goal. */
export function aggressiveCutAllowed(p: Profile, weightKg: number, absWeek = 1, goalOverride?: number | null): AggressiveRefusal {
  if (!p.aggressiveCut) return { allowed: false, guard: "Aggressive cut mode is off (the default)." };
  const goal = goalOverride !== undefined ? goalOverride : p.goalBfPct ?? null;
  if (effectiveAge(p, absWeek) < 18)
    return { allowed: false, guard: "Age < 18 — growth comes first; no aggressive cutting, ever." };
  if (p.pregnant)
    return { allowed: false, guard: "Pregnancy or breastfeeding — no calorie deficit of any kind; maintenance + clinician guidance applies." };
  if (p.medicalSupervision)
    return { allowed: false, guard: "Medical-supervision flag — obtain clearance first; maintenance + clinician guidance applies." };
  if (p.disorderedEating)
    return { allowed: false, guard: "Disordered-eating history — no rate pressure of any kind; maintenance + clinician guidance applies." };
  if (bmi(weightKg, p.heightCm) < BMI_UNDERWEIGHT)
    return { allowed: false, guard: `BMI < 18.5 (underweight) — no deficit, no aggressive mode.` };
  if (goal != null && goal <= BF_FLOOR[p.sex])
    return { allowed: false, guard: `Target at/below essential fat (${BF_FLOOR[p.sex]}% for ${
      p.sex === "male" ? "men" : "women"
    }) — the engine will never run an aggressive cut into essential-fat territory.` };
  return { allowed: true, guard: null };
}

/* ---------------- v4.7 · §2 THE CONSTRAINED OPTIMUM -----------------------
   Objective: maximize weekly fat-loss rate subject to projected lean
   loss ≤ L_max per week, where L_max = LEAN_LOSS_TOLERANCE_PCT of lean mass
   (the muscle-preservation threshold). Four constraint candidates, all in
   kcal/day of deficit:
     1. Alpert ceiling      FM × 68 — the hard physical limit on fat-derived
                            energy (beyond it the shortfall is taken from
                            lean tissue).
     2. Partition bound     the deficit whose Forbes-projected lean loss
                            (lean share × weekly loss) equals exactly L_max:
                            D ≤ L_max × 7700/7 ÷ leanShare. Rises with fat
                            mass AND lean mass — never a flat number.
     3. Rate cap            taper-aware %BW/wk (1.0 base; 0.75 at gap ≤ 6 or
                            stale; 0.5 at gap ≤ 3) — Garthe 2011 / Helms 2014.
     4. Energy floor        TDEE − floor − rest-day spread (intake never
                            below the floor — the floor STAYS in aggressive
                            mode; it protects metabolism and adherence). */

export type AggressiveBinding = "alpert" | "partition" | "rate-cap" | "energy-floor";

export type AggressiveCandidates = {
  fatMassKg: number;
  leanMassKg: number;
  leanShare: number;             // C/(FM+C) — the Forbes lean share of any weight change
  toleranceKgPerWk: number;      // L_max for THIS body
  alpertKcal: number;
  partitionKcal: number;
  rateCapKcal: number;
  taperCapPct: number;            // the rate cap actually applied (1.0 / 0.75 / 0.5)
  floorHeadroomKcal: number;
  deficitKcal: number;           // min of the four — the max defensible deficit
  binding: AggressiveBinding;    // WHICH constraint bound — reported, never silent
};

/** The Forbes lean share of any weight change: C/(FM+C), C = 10.4 kg.
    Rises as fat mass falls — the leaner the body, the more of the deficit is
    paid in lean mass (Forbes 1999; Hall 2004 computational model). */
export function leanShareOfChange(fatMassKg: number): number {
  return FORBES_C_KG / (Math.max(0, fatMassKg) + FORBES_C_KG);
}

/** L_max — the lean-loss tolerance (kg/week) for a given lean mass at the
    profile's accepted-muscle-loss tier (v4.8 · Job H). Default tier = the
    frozen v4.7 constant (0.3 % of lean mass/wk) — bodies without the field
    keep exactly the v4.7.1 behavior. */
export function leanLossToleranceKg(lbmKg: number, tier: AcceptedMuscleLossTier = ACCEPTED_MUSCLE_LOSS_DEFAULT): number {
  return (ACCEPTED_MUSCLE_LOSS_TIERS[tier].lMaxPct / 100) * lbmKg;
}

export function aggressiveCandidates(args: {
  weightKg: number;
  bfPct: number;
  sex: Sex;
  tdee: number;
  floorKcal: number;
  gap: number;            // est − target (points); ≤ 0 is handled by routing, not sizing
  bfFresh: boolean;
  tier?: AcceptedMuscleLossTier;   // v4.8 · Job H — the partition bound scales with L_MAX(tier)
}): AggressiveCandidates {
  const { weightKg, bfPct, tdee, floorKcal, gap, bfFresh } = args;
  const tier = args.tier ?? ACCEPTED_MUSCLE_LOSS_DEFAULT;
  const fatMassKg = weightKg * (bfPct / 100);
  const leanMassKg = weightKg - fatMassKg;
  const leanShare = leanShareOfChange(fatMassKg);
  const toleranceKgPerWk = leanLossToleranceKg(leanMassKg, tier);
  const alpertKcal = fatMassKg * ALPERT_KCAL_PER_KG_FM;
  // partition bound: leanShare × (D×7/7700) ≤ L_max  →  D ≤ L_max×7700/7 ÷ leanShare
  const partitionKcal = (toleranceKgPerWk * KCAL_PER_KG / 7) / leanShare;
  // taper-aware rate cap — a fast band is never run into a lean body (§4.5);
  // a STALE estimate caps at the mid tier (the deficit is never tightened on
  // stale data, same discipline as the standard engine).
  let taperCapPct = AGGRESSIVE_RATE_CAP_PCT;
  if (!bfFresh) taperCapPct = Math.min(taperCapPct, AGGRESSIVE_TAPER_MID_PCT);
  if (gap <= 3) taperCapPct = Math.min(taperCapPct, AGGRESSIVE_TAPER_NEAR_PCT);
  else if (gap <= 6) taperCapPct = Math.min(taperCapPct, AGGRESSIVE_TAPER_MID_PCT);
  const rateCapKcal = (taperCapPct / 100) * weightKg * KCAL_PER_KG / 7;
  const floorHeadroomKcal = Math.max(0, tdee - floorKcal - DAY_SPREAD_DEFICIT * tdee);
  const cands: [AggressiveBinding, number][] = [
    ["alpert", alpertKcal],
    ["partition", partitionKcal],
    ["rate-cap", rateCapKcal],
    ["energy-floor", floorHeadroomKcal],
  ];
  let binding: AggressiveBinding = "alpert";
  let deficitKcal = alpertKcal;
  for (const [name, kcal] of cands) if (kcal < deficitKcal) { binding = name; deficitKcal = kcal; }
  return { fatMassKg, leanMassKg, leanShare, toleranceKgPerWk, alpertKcal, partitionKcal, rateCapKcal, taperCapPct, floorHeadroomKcal, deficitKcal: Math.max(0, deficitKcal), binding };
}

export type AggressiveCutCeiling = {
  allowed: boolean;                       // §3 refusal gates
  refusal: string | null;                 // names the guard that held
  weightKg: number;
  bfPct: number | null;
  fatMassKg: number | null;
  leanMassKg: number | null;
  leanShare: number | null;
  leanToleranceKgPerWk: number | null;    // L_max
  alpertKcal: number | null;
  partitionKcal: number | null;
  rateCapKcal: number | null;
  taperCapPct: number | null;
  tdee: number | null;
  floorKcal: number | null;
  floorHeadroomKcal: number | null;
  deficitKcal: number | null;              // the maximum defensible deficit/day
  ratePctPerWk: number | null;            // the resulting rate, %BW/week
  bindingConstraint: AggressiveBinding | null;
  clamps: ClampReport[];                   // every clamp that bound, with magnitudes
  targetWeightKg: number | null;           // lean ÷ (1 − target) — lean-preservation assumption
  fatToLoseKg: number | null;
  weeksToTarget: number | null;            // conservative estimate (×1.4 upper bound)
  weeksRange: [number, number] | null;
  note: string;                           // honest disclosure (§10) — never softened
};

/** §2 DELIVERABLE — aggressiveCutCeiling(profile, targetBfPct): the fastest
    muscle-sparing deficit for THIS body against THIS target: the max
    defensible deficit/day, the resulting rate %/wk, the projected weeks to
    target (a range — direction, not a deadline), and WHICH constraint
    bound (Alpert vs partition vs energy floor vs rate cap), every binding
    constraint reported with its magnitude. Refusal conditions are checked
    FIRST (§3). Uses profile data (weight/body-fat as entered); pass an
    override for a live weekly view. Pure — identical inputs, identical output. */
export function aggressiveCutCeiling(
  p: Profile,
  targetBfPct: number,
  override?: { weightKg?: number; bfPct?: number | null; absWeek?: number }
): AggressiveCutCeiling {
  const weightKg = override?.weightKg ?? p.weightKg;
  const bfPct = override?.bfPct !== undefined ? override.bfPct : p.bodyFatPct ?? null;
  const absWeek = override?.absWeek ?? 1;
  // v4.8 · Job H: the consented lean-loss tier scales the partition bound.
  const tier = acceptedMuscleLossTier(p);
  const tierLMax = ACCEPTED_MUSCLE_LOSS_TIERS[tier].lMaxPct;
  const refusal = aggressiveCutAllowed(p, weightKg, absWeek, targetBfPct);
  const base = { weightKg, bfPct, allowed: refusal.allowed, refusal: refusal.guard };
  if (!refusal.allowed) {
    return { ...base, fatMassKg: null, leanMassKg: null, leanShare: null, leanToleranceKgPerWk: null,
      alpertKcal: null, partitionKcal: null, rateCapKcal: null, taperCapPct: null, tdee: null,
      floorKcal: null, floorHeadroomKcal: null, deficitKcal: null, ratePctPerWk: null,
      bindingConstraint: null, clamps: [], targetWeightKg: null, fatToLoseKg: null,
      weeksToTarget: null, weeksRange: null,
      note: `Aggressive cut REFUSED — ${refusal.guard} Falling back to the standard engine: maintenance + clinician referral. The refusal is the guard that held; it is never silently overridden.` } as AggressiveCutCeiling;
  }
  if (bfPct == null) {
    return { ...base, fatMassKg: null, leanMassKg: null, leanShare: null, leanToleranceKgPerWk: null,
      alpertKcal: null, partitionKcal: null, rateCapKcal: null, taperCapPct: null, tdee: null,
      floorKcal: null, floorHeadroomKcal: null, deficitKcal: null, ratePctPerWk: null,
      bindingConstraint: null, clamps: [], targetWeightKg: null, fatToLoseKg: null,
      weeksToTarget: null, weeksRange: null,
      note: `The ceiling needs a body-fat estimate to size the constrained optimum — enter waist + neck in the Log tab's weekly grid (the Navy tape estimate auto-derives from them; no manual conversion needed). The mode is on hold at the standard engine's routing until then; a BMI-based estimate can never size it.` } as AggressiveCutCeiling;
  }
  const tdee = equationTdee(p, weightKg, absWeek, bfPct);
  const floorKcal = energyFloorKcal(p, weightKg, absWeek, bfPct);
  const gap = Math.max(0, bfPct - targetBfPct);
  const c = aggressiveCandidates({ weightKg, bfPct, sex: p.sex, tdee, floorKcal, gap, bfFresh: true, tier });
  // Clamp ladder: the DESIRE is the taper-aware rate cap (the athlete-data
  // ceiling); Alpert, the Forbes partition bound and the energy floor can
  // each pull it down. Every clamp that binds reports itself with magnitudes.
  const clamps: ClampReport[] = [];
  const want = c.rateCapKcal;
  let kcal = want;
  const consider = (name: string, allowed: number) => {
    if (allowed < kcal) {
      clamps.push({ name, wantedKcal: Math.round(want), allowedKcal: Math.round(allowed) });
      kcal = allowed;
    }
  };
  consider(`Alpert fat-transfer ceiling (fat mass × ${ALPERT_KCAL_PER_KG_FM} kcal/day)`, c.alpertKcal);
  consider(`Forbes partition bound (projected lean loss ≤ ${tierLMax}% of lean mass/wk — ${ACCEPTED_MUSCLE_LOSS_TIERS[tier].label.toLowerCase()} tier)`, c.partitionKcal);
  consider(`rest-day energy-floor headroom (intake ≥ ${Math.round(floorKcal)} kcal)`, c.floorHeadroomKcal);
  const deficitKcal = Math.max(0, kcal);
  const ratePctPerWk = (deficitKcal * 7 / KCAL_PER_KG / weightKg) * 100;
  const targetWeightKg = c.leanMassKg / (1 - targetBfPct / 100); // assumes lean mass PRESERVED — an assumption, not a prediction
  const fatToLoseKg = Math.max(0, weightKg - targetWeightKg);
  const weeklyLossKg = (deficitKcal * 7) / KCAL_PER_KG;
  const weeksToTarget = weeklyLossKg > 0 ? Math.max(1, Math.round(fatToLoseKg / weeklyLossKg)) : null;
  const weeksRange: [number, number] | null =
    weeksToTarget != null ? [weeksToTarget, Math.max(weeksToTarget + 1, Math.round(weeksToTarget * 1.4))] : null;
  // v4.8 · Job H4/H5: when a HARD RAIL (not the partition bound) binds, the
  // tier buys NO extra speed — and the note SAYS so, naming the binding rail.
  const railBound = c.binding !== "partition";
  const tierLine = `${ACCEPTED_MUSCLE_LOSS_TIERS[tier].label} tier (accepted muscle loss ≤ ${tierLMax}% of lean mass/wk — ${ACCEPTED_MUSCLE_LOSS_TIERS[tier].basis})`;
  const railLine = railBound
    ? ` The ${tier.toLowerCase()} tolerance buys no extra speed while the ${
        c.binding === "alpert" ? "Alpert fat-transfer ceiling" : c.binding === "rate-cap" ? "athlete rate cap" : "energy floor"
      } binds — the hard rails never move.`
    : "";
  return {
    ...base,
    fatMassKg: round1(c.fatMassKg), leanMassKg: round1(c.leanMassKg), leanShare: Math.round(c.leanShare * 1000) / 1000,
    leanToleranceKgPerWk: Math.round(c.toleranceKgPerWk * 1000) / 1000,
    alpertKcal: Math.round(c.alpertKcal), partitionKcal: Math.round(c.partitionKcal),
    rateCapKcal: Math.round(c.rateCapKcal), taperCapPct: c.taperCapPct,
    tdee: Math.round(tdee), floorKcal: Math.round(floorKcal), floorHeadroomKcal: Math.round(c.floorHeadroomKcal),
    deficitKcal: Math.round(deficitKcal), ratePctPerWk: Math.round(ratePctPerWk * 100) / 100,
    bindingConstraint: c.binding, clamps,
    targetWeightKg: round1(targetWeightKg), fatToLoseKg: round1(fatToLoseKg), weeksToTarget, weeksRange,
    note:
      `The fastest muscle-sparing deficit for this body: ${Math.round(deficitKcal)} kcal/day ≈ ${Math.round(ratePctPerWk * 100) / 100}% body weight/week, bound by the ${
        c.binding === "alpert" ? "Alpert fat-transfer ceiling" : c.binding === "partition" ? "Forbes partition bound" : c.binding === "rate-cap" ? "athlete rate cap" : "energy floor"
      } (reported, not hidden). Consent tier: ${tierLine}.${railLine} Near an already-lean body this trades speed for muscle-preservation risk: the fastest MUSCLE-SPARING rate is slower than the fastest possible rate, and progress slows as body fat falls (the ceiling shrinks with fat mass). Expect fatigue and possible dips in strength and hormonal markers; the engine softens itself automatically if lean mass trends down. Your fat stores hold ${
        Math.round(c.fatMassKg * KCAL_PER_KG).toLocaleString("en-US")
      } kcal of mobilizable energy — a reserve, NEVER divided by days as an intake target. Educational tool — not medical advice; anyone with a medical condition, on medication, or with an eating-disorder history must be clinician-guided.`,
  };
}

/* ---------------- v4.7 · §5 MUSCLE GUARD — monitoring + de-escalation -------
   Lean mass is tracked as a TREND with the same smoothing window as body
   fat (readings inside 8 weeks). If lean erodes beyond the partition-derived
   tolerance while the scale falls, the deficit SOFTENS (×0.75) or PAUSES —
   and the guard is NAMED: “scale down, readings flat” means the weight
   coming off is not fat. Needs ≥3 lean readings spanning ≥4 weeks; below
   that the guard cannot act (grace period). Pure re-derivation from logs. */

export type MuscleStatus = {
  status: "no-data" | "preserving" | "watch" | "eroding";
  action: "none" | "soften" | "pause";   // SOFTEN or PAUSE the deficit (aggressive mode only)
  leanKgPerWk: number | null;             // least-squares lean-mass trend
  toleranceKgPerWk: number | null;        // partition-derived tolerance for THIS body
  points: number;
  weeksSpan: number;
  scaleFalling: boolean;                   // the weight trend is negative too
  note: string;
};

export function muscleGuardState(args: {
  p: Profile;
  weekly: Record<string, WeeklyEntry>;
  absWeek: number;
  weightKg: number;
  bfPct: number | null;                   // the smoothed body-state estimate
}): MuscleStatus {
  const { p, weekly, absWeek, weightKg, bfPct } = args;
  if (bfPct == null) {
    return { status: "no-data", action: "none", leanKgPerWk: null, toleranceKgPerWk: null, points: 0, weeksSpan: 0, scaleFalling: false,
      note: "Muscle-preservation tracking needs body-fat readings (plus weekly weight) — log a reading to size the lean trend." };
  }
  const lbm = weightKg * (1 - bfPct / 100);
  // v4.8 · Job H: the guard's tolerance scales at the SAME multiples on the
  // tier's own base (soften beyond 1× L_MAX(tier), pause beyond 2×) — the
  // de-escalation structure is unchanged; only the base moves with consent.
  // MODE ISOLATION: the tier is read ONLY for aggressive bodies — a tier in an
  // imported backup of a non-aggressive profile is ignored entirely (asserted:
  // identical plans across tiers for any non-aggressive body).
  const guardTier = p.aggressiveCut ? acceptedMuscleLossTier(p) : ACCEPTED_MUSCLE_LOSS_DEFAULT;
  const tolerance = leanLossToleranceKg(lbm, guardTier);
  // lean series: weeks with BOTH a weight and a body-fat reading, inside the
  // SAME freshness horizon the concordance checks use (12 weeks — at the
  // default MONTHLY cadence that yields the 3–4 points a trend needs; the
  // smoothed-estimate discipline from body-fat routing applies here too).
  const leanPts: { week: number; kg: number }[] = [];
  for (const [w, e] of Object.entries(weekly)) {
    const week = Number(w);
    if (!Number.isFinite(week) || week > absWeek || week <= absWeek - BF_FRESH_WEEKS) continue;
    if (typeof e?.weight === "number" && e.weight > 20 && typeof e?.bf === "number" && e.bf > 3 && e.bf < 60) {
      leanPts.push({ week, kg: e.weight * (1 - e.bf / 100) });
    }
  }
  leanPts.sort((a, b) => a.week - b.week);
  const recent = leanPts.slice(-4);
  const trend = recent.length >= 3 ? weightTrend(recent, 4) : null;
  if (!trend || trend.weeks < 4) {
    return { status: "no-data", action: "none", leanKgPerWk: null, toleranceKgPerWk: Math.round(tolerance * 1000) / 1000, points: recent.length, weeksSpan: trend?.weeks ?? 0, scaleFalling: false,
      note: `Muscle-preservation tracking needs ≥3 body-fat readings spanning ≥4 weeks (tolerance for this body: ±${Math.round(tolerance * 1000) / 1000} kg lean/wk). Until then the guard cannot act.` };
  }
  const slope = trend.slopeKgPerWk;
  const wSeries = recentSeries(weightSeries(weekly, absWeek), absWeek);
  const wTrend = weightTrend(wSeries, 3);
  const scaleFalling = wTrend != null && wTrend.slopeKgPerWk < 0;
  const r1 = (x: number) => Math.round(x * 1000) / 1000;
  if (slope < -tolerance && scaleFalling) {
    const erosion = -slope;
    if (erosion > MUSCLE_GUARD_PAUSE_MULT * tolerance) {
      return { status: "eroding", action: "pause", leanKgPerWk: r1(slope), toleranceKgPerWk: r1(tolerance), points: recent.length, weeksSpan: trend.weeks, scaleFalling,
        note: `Muscle guard PAUSED the deficit: the lean-mass trend is ${r1(slope)} kg/wk — beyond ${MUSCLE_GUARD_PAUSE_MULT}× the ±${r1(tolerance)} kg/wk tolerance — while the scale falls. The weight coming off is NOT all fat. Maintenance is held (protein and training unchanged); the cut resumes only when the lean trend recovers within tolerance.` };
    }
    return { status: "eroding", action: "soften", leanKgPerWk: r1(slope), toleranceKgPerWk: r1(tolerance), points: recent.length, weeksSpan: trend.weeks, scaleFalling,
      note: `Muscle guard SOFTENED the deficit (×${MUSCLE_GUARD_SOFTEN}): the lean-mass trend is ${r1(slope)} kg/wk vs the ±${r1(tolerance)} kg/wk tolerance while the scale falls. Fat vs lean — not just the scale — is what the engine watches.` };
  }
  if (slope < 0) {
    return { status: "watch", action: "none", leanKgPerWk: r1(slope), toleranceKgPerWk: r1(tolerance), points: recent.length, weeksSpan: trend.weeks, scaleFalling,
      note: `Lean-mass trend ${r1(slope)} kg/wk — a slight downward drift inside the ±${r1(tolerance)} kg/wk tolerance. Watch, no action: judge fat vs lean (waist + readings), not the scale alone.` };
  }
  return { status: "preserving", action: "none", leanKgPerWk: r1(slope), toleranceKgPerWk: r1(tolerance), points: recent.length, weeksSpan: trend.weeks, scaleFalling,
    note: `Lean-mass trend ${r1(slope) >= 0 ? "+" : ""}${r1(slope)} kg/wk vs tolerance ±${r1(tolerance)} — muscle PRESERVED while fat comes off. This is what a muscle-sparing cut looks like.` };
}

/** NO-PROGRESS guard (§5: "never open-loop for months"): after ≥12 deficit
    weeks, if the scale fell ≥3% but the body-fat estimate did NOT improve
    (≤0.5 points), the deficit is paused at maintenance and the user is told to
    re-measure — the cut is buying lean mass / measurement drift, not fat loss.
    Flat weight is not failure; falling weight with no fat-loss IS. Pure:
    re-derived from the stored weekly log every week. */
export function noProgressHold(
  p: Profile,
  weekly: Record<string, WeeklyEntry>,
  weightKg: number,
  modeSince: { mode: NutriMode; absWeek: number } | null,
  absWeek: number,
  est: BodyStateEstimate,
  lastReviewWeek?: number | null
): boolean {
  if (!modeSince || (modeSince.mode !== "recomp-deficit" && modeSince.mode !== "aggressive-cut")) return false;
  const wks = absWeek - modeSince.absWeek;
  if (wks < 12 || est.pct == null || !est.fresh) return false;
  const est0 = bodyStateEstimate(p, weekly, modeSince.absWeek, lastReviewWeek).pct;
  if (est0 == null) return false;
  const s0 = weightSeries(weekly, modeSince.absWeek);
  const w0 = s0.length ? s0[s0.length - 1].kg : p.weightKg;
  return weightKg <= w0 * 0.97 && est.pct >= est0 - 0.5;
}

/**
 * ROUTE on BODY STATE vs the TARGET (§7), re-evaluated weekly — never on a
 * phase calendar. Guard-first ladder; storage-compatible mode values:
 *   1. Safety flags (age < 18 / pregnancy / medical / ED) → maintenance or,
 *      if BMI < 18.5, lean-gain. No deficit, whatever the target says.
 *   2. BMI < 18.5 → lean-gain (exit hysteresis at BMI ≥ 19, v4.3).
 *   3. LEAN FLOOR guard — GENERALIZED to EVERY week (was M12-only): a fresh
 *      estimate at/below the reveal-range floor (10% ♂ / 18% ♀) holds
 *      maintenance, overriding even a user target set below it.
 *   4. GOAL REACHED (tolerant + concordant, §2.5) → maintenance; recomposition
 *      continues (same training, high protein).
 *   5. Above target beyond the re-entry margin (> target + 2.5) → the
 *      deficit (tapers as it approaches the target, §5).
 *   6. At/near or below target → standard (maintenance; the small neural
 *      phase surpluses only when BELOW target, waist-guarded).
 * With a STALE estimate the old protective semantics hold (a high stale
 * reading is assumed to still hold; exits need a lean waist or fresh data).
 * With NO estimate: waist-to-height routing; a Deurenberg regression only at
 * BMI ≥ 30 (gentle deficit at most, LOW confidence).
 */
export function resolveMode(
  p: Profile,
  weightKg: number,
  waistCm: number | null,
  saved: { mode: NutriMode; absWeek: number } | null,
  absWeek = 1,
  weekly: Record<string, WeeklyEntry> = {},
  lastReviewWeek?: number | null
): NutriMode {
  if (deficitDisabled(p, weightKg, absWeek)) {
    return bmi(weightKg, p.heightCm) < BMI_UNDERWEIGHT ? "lean-gain" : "standard";
  }
  const est = bodyStateEstimate(p, weekly, absWeek, lastReviewWeek);
  const whtr = waistCm != null ? waistCm / p.heightCm : null;
  const { target } = resolveGoal(p);

  // v4.7 · AGGRESSIVE opt-in eligibility (§3): the toggle must be ON, every
  // refusal flag must be clear (age < 18 / pregnancy / medical / ED / BMI
  // < 18.5 / a target at/below essential fat), and the estimate must be a
  // REAL reading — the low-confidence BMI fallback can never size an
  // aggressive deficit (bodyfat.ts contract). Ineligible → the standard
  // v4.6 ladder runs unchanged below.
  const aggressiveEligible =
    aggressiveCutAllowed(p, weightKg, absWeek).allowed &&
    (est.source === "log" || est.source === "profile" || est.source === "tape");
  const deficitMode: NutriMode = aggressiveEligible ? "aggressive-cut" : "recomp-deficit";

  // §5 MUSCLE GUARD (mode-level): lean mass eroding beyond the partition
  // tolerance while the scale falls PAUSES the aggressive deficit at
  // maintenance — the guard is NAMED in the plan. SOFTEN (×0.75) acts at the
  // sizing step instead (see balanceFor).
  if (aggressiveEligible) {
    const muscle = muscleGuardState({ p, weekly, absWeek, weightKg, bfPct: est.pct });
    if (muscle.action === "pause") return "standard";
  }

  // Lean-gain EXIT hysteresis (v4.3, unchanged): return to standard only at
  // BMI ≥ 19.0 so a body on the 18.5 line cannot flap (each flip would
  // micro-cut a borderline-underweight body and reset the calibration).
  if (saved?.mode === "lean-gain" && bmi(weightKg, p.heightCm) < BMI_LEAN_GAIN_EXIT) {
    return "lean-gain";
  }

  // LEAN FLOOR guard (v5, every week): overrides ANY target — the target is a
  // preference, not a permission. Deurenberg values can never trigger it.
  if (est.source === "log" || est.source === "profile" || est.source === "tape") {
    const leanFloor = BF_REVEAL_RANGE[p.sex][0];
    if (est.fresh && est.pct != null && est.pct <= leanFloor) return "standard";
    // GOAL REACHED: tolerant + concordant → maintenance (recomposition continues)
    if (goalReached(est, target)) return "standard";
  }

  if (saved?.mode === "recomp-deficit" || saved?.mode === "aggressive-cut") {
    if (est.pct != null && est.fresh && est.source !== "deurenberg") {
      // NO-PROGRESS guard: a long deficit with no reading progress → maintenance
      if (noProgressHold(p, weekly, weightKg, saved, absWeek, est)) return "standard";
      // Anti-flap (§6): the deficit CONTINUES down to BMI 19.0 (asymmetric
      // dead-band vs the 19.5 entry line below) — weight noise around the
      // margin cannot flip the mode and discard the calibration. Genuinely
      // adipose estimates still cut.
      if (bmi(weightKg, p.heightCm) < BMI_LEAN_GAIN_EXIT && est.pct <= BF_ENTER[p.sex]) return "standard";
      // fresh reading: stay in deficit while clearly above target; the loose
      // exit (≤ target + tolerance) is handled by goalReached above
      return est.pct > target + GOAL_TOLERANCE_PCT ? deficitMode : "standard";
    }
    if (est.source === "deurenberg") {
      return est.pct != null && est.pct > BF_ENTER[p.sex] ? "recomp-deficit" : "standard";
    }
    // STALE / no estimate: protective hold — assume a high reading still
    // holds; exit only on a lean waist (waist is the only fresh-ish signal).
    if (whtr != null && whtr <= WHR_EXIT) return "standard";
    return deficitMode;
  }

  if (est.source === "deurenberg") {
    // LOW-confidence fallback: continuous deficit only at genuine adiposity
    // (est > BF_ENTER); a gentle deficit at most (rateBandFor caps it).
    return est.pct != null && est.pct > BF_ENTER[p.sex] ? "recomp-deficit" : "standard";
  }

  if (est.pct != null && est.fresh) {
    // fresh reading (standard/lean-gain saved): enter the deficit only
    // beyond the asymmetric re-entry margin; at/near/below → standard.
    // A single reading is enough when the signal is UNAMBIGUOUS — genuinely
    // adipose (est > BF_ENTER, the onboarding case) or ≥5 points above the
    // target. In the marginal zone (2.5–5 points) the two most recent
    // readings must CONCUR above the margin — a noisy boundary cannot flap
    // the engine into and out of the deficit (§2.5/§6). A borderline-
    // underweight BMI (< 19.5) that is not genuinely adipose holds maintenance.
    const margin = target + GOAL_REENTER_MARGIN_PCT;
    const adipose = est.pct > BF_ENTER[p.sex];
    const bigGap = est.pct >= target + 5;
    const concordantAbove = est.readings.length >= 2 && est.readings.slice(-2).every((r) => r.pct > margin);
    if (est.pct > margin && (adipose || bigGap || concordantAbove)) {
      if (bmi(weightKg, p.heightCm) < BMI_DEFICIT_SAFE_ENTRY && est.pct <= BF_ENTER[p.sex]) return "standard";
      return deficitMode;
    }
    return "standard";
  }

  if (est.pct != null && !est.fresh) {
    // stale: protective ENTRY semantics of v4 (a high stale reading counts)
    if (est.pct > BF_ENTER[p.sex]) return deficitMode;
    if (whtr != null && whtr > WHR_ENTER) return deficitMode;
    return "standard";
  }

  // NO estimate at all: waist-to-height routing (unknown BF), unchanged v4.
  const wHigh = whtr != null && whtr > WHR_ENTER;
  const wLow = whtr != null && whtr <= WHR_EXIT;
  if (wHigh) return deficitMode;
  if (wLow) return "standard";
  return "standard";
}

/* ---------------- §6: re-measurement scheduler ---------------- */

export type BfScheduler = {
  intervalWeeks: 1 | 2 | 4;
  lastBfWeek: number | null;
  nextDueWeek: number | null;
  weeksOverdue: number;                 // > 0 when overdue (non-blocking nudge)
  grade: "fresh" | "ok" | "due-soon" | "overdue" | "stale" | "no-data";
  note: string;
};

/** The recalculation contract made explicit: body fat is re-measured at the
    user's chosen interval (default MONTHLY — the tape's ±3–4% error cannot
    resolve weekly change). Past due → non-blocking nudge; beyond the
    staleness horizon → the estimate is marked stale (routing widens, the
    deficit is never tightened on stale data). */
export function bfScheduler(p: Profile, weekly: Record<string, WeeklyEntry>, absWeek: number, lastReviewWeek?: number | null): BfScheduler {
  const intervalWeeks: 1 | 2 | 4 = p.bfIntervalWeeks === 1 || p.bfIntervalWeeks === 2 ? p.bfIntervalWeeks : 4;
  const bf = currentBodyFat(p, weekly, absWeek, lastReviewWeek);
  const lastBfWeek = bf.week ?? (bf.pct != null ? p.bfAbsWeek ?? 1 : null);
  const nextDueWeek = lastBfWeek != null ? lastBfWeek + intervalWeeks : null;
  const weeksOverdue = nextDueWeek != null ? Math.max(0, absWeek - nextDueWeek) : 0;
  let grade: BfScheduler["grade"];
  let note: string;
  if (bf.pct == null) {
    grade = "no-data";
    note = "No body-fat reading yet — log one (or a tape estimate) to unlock goal-aware routing.";
  } else if (!bf.fresh) {
    grade = "stale";
    note = `Your last body-fat reading is ${absWeek - (lastBfWeek ?? 1)} weeks old (stale): the projection widens, deficit routing falls back to waist, and the deficit is never tightened on stale data. Log a fresh estimate.`;
  } else if (weeksOverdue > 0) {
    grade = "overdue";
    note = `Body-fat reading is ${weeksOverdue} week${weeksOverdue === 1 ? "" : "s"} past due at your ${intervalWeeks === 1 ? "weekly" : intervalWeeks === 2 ? "biweekly" : "monthly"} interval — log a fresh one when you can (non-blocking).`;
  } else if (nextDueWeek != null && nextDueWeek - absWeek <= 1) {
    grade = "due-soon";
    note = `Next body-fat reading due around week ${nextDueWeek}.`;
  } else {
    grade = bf.fresh ? "fresh" : "ok";
    note = `Body-fat reading is fresh; next one due around week ${nextDueWeek}.`;
  }
  return { intervalWeeks, lastBfWeek, nextDueWeek, weeksOverdue, grade, note };
}

/* ---------------- rate target bands (%BW/week) ---------------- */

export type RateBand = { minPct: number; maxPct: number }; // signed % of current BW per week

/**
 * Body-fat-aware, goal-aware rate bands. Base tiers scale with adiposity
 * (Garthe 2011: 0.7%/wk preserved lean mass and strength in athletes, 1.4%
 * did not; Helms 2014 0.5–1%/wk; never faster than 1.0%/wk). Then:
 *   - TAPER: as the estimate approaches the target the band softens — never
 *     run a fast band into a lean body (§5). gap ≤ 3 → gentle −0.4…−0.3%/wk;
 *     gap ≤ 6 → capped at −0.6…−0.4%/wk.
 *   - STALE: a stale estimate caps the band at the mid tier (−0.6…−0.4) —
 *     the deficit is never TIGHTENED on stale data (§6).
 *   - DEURENBERG: a low-confidence estimate can only ever route at the gentle
 *     end (−0.5…−0.3) — it never sizes an aggressive deficit (§3).
 * Standard mode: maintenance-direction bodies run the maintenance drift band
 * in every phase; surplus-direction (below target) bodies keep the neural
 * phase bands (M4/M8 minimal surpluses by training age). M12 no longer cuts —
 * the deficit is direction-driven.
 */
export function rateBandFor(args: {
  mode: NutriMode;
  phase: PhaseId;
  ta: TrainingAge;
  dietBreak: boolean;
  disabled: boolean;
  sex: Sex;
  bfPct: number | null;      // body-state ESTIMATE (smoothed); null = no data
  bfFresh?: boolean;         // estimate freshness (default true — back-compat)
  goalBfPct?: number;        // resolved target (default: sex reveal midpoint)
  direction?: Direction;     // standard-mode direction (default "unknown")
  lowConfidence?: boolean;   // Deurenberg-sourced estimate
}): RateBand {
  const { mode, phase, ta, dietBreak, disabled, sex, bfPct } = args;
  const bfFresh = args.bfFresh ?? true;
  const goal = args.goalBfPct ?? BF_REVEAL[sex];
  const direction = args.direction ?? "unknown";
  if (dietBreak) return { minPct: -0.15, maxPct: 0.15 };
  if (mode === "aggressive-cut") {
    // §4.5 TAPER: the aggressive band is the muscle-sparing athlete band
    // (0.5–1.0 %BW/wk — Garthe 2011 / Helms 2014), narrowing as the
    // estimate approaches the target so a fast band is never run into a
    // lean body. A stale estimate caps at the mid tier — never tightened on
    // stale data. This band is also the CONTROLLER's target band: a 3-week
    // trend outside it steps calories ±5%/wk (cap ±15%), protein never moves.
    let cap = AGGRESSIVE_RATE_CAP_PCT;
    if (!bfFresh) cap = Math.min(cap, AGGRESSIVE_TAPER_MID_PCT);
    if (bfPct != null) {
      const gap = bfPct - goal;
      if (gap <= 3) cap = Math.min(cap, AGGRESSIVE_TAPER_NEAR_PCT);
      else if (gap <= 6) cap = Math.min(cap, AGGRESSIVE_TAPER_MID_PCT);
    }
    return { minPct: -cap, maxPct: -cap / 2 };
  }
  if (mode === "recomp-deficit") {
    const gentle: RateBand = { minPct: -0.4, maxPct: -0.3 };
    const midCap: RateBand = { minPct: -0.6, maxPct: -0.4 };
    if (args.lowConfidence) return { minPct: -0.5, maxPct: -0.3 };
    const base: RateBand = sex === "male"
      ? bfPct == null ? { minPct: -0.8, maxPct: -0.4 }
        : bfPct >= 35 ? { minPct: -1.0, maxPct: -0.6 }
        : bfPct >= 28 ? { minPct: -0.9, maxPct: -0.5 }
        : { minPct: -0.8, maxPct: -0.4 }
      : bfPct == null ? { minPct: -0.75, maxPct: -0.4 }
        : bfPct >= 42 ? { minPct: -1.0, maxPct: -0.6 }
        : bfPct >= 35 ? { minPct: -0.9, maxPct: -0.5 }
        : { minPct: -0.75, maxPct: -0.4 };
    const cap = (b: RateBand, c: RateBand): RateBand => ({ minPct: Math.max(b.minPct, c.minPct), maxPct: Math.max(b.maxPct, c.maxPct) });
    if (!bfFresh) return cap(base, midCap);        // stale → never tighten
    if (bfPct != null) {
      const gap = bfPct - goal;                     // taper toward the target
      if (gap <= 3) return cap(base, gentle);
      if (gap <= 6) return cap(base, midCap);
    }
    return base;
  }
  if (mode === "lean-gain") return { minPct: 0.1, maxPct: 0.35 };
  if (disabled) return { minPct: -0.15, maxPct: 0.15 };
  // standard mode: above/at target (or no direction data) → maintenance drift;
  // below target → the neural phase surpluses (waist-guarded at the balance step)
  if (direction === "maintenance") return { minPct: -0.15, maxPct: 0.15 };
  switch (phase) {
    case "M1": return { minPct: -0.15, maxPct: 0.15 }; // recomp: weight stable, waist ↓
    case "M4":
      // Neural edition: minimal surplus (+0.1–0.25%/wk novice) — force, not mass.
      return ta === "novice" ? { minPct: 0.1, maxPct: 0.25 }
        : ta === "intermediate" ? { minPct: 0.05, maxPct: 0.15 }
        : { minPct: 0.025, maxPct: 0.1 };
    case "M8":
      return ta === "novice" ? { minPct: 0.05, maxPct: 0.2 }
        : ta === "intermediate" ? { minPct: 0.05, maxPct: 0.125 }
        : { minPct: 0.0, maxPct: 0.075 };
    case "M12": return { minPct: -0.15, maxPct: 0.15 }; // v5: no calendar cut — direction drives
  }
}

/** Back-compat wrapper used by older call sites. */
export function targetBand(
  mode: NutriMode,
  phase: PhaseId,
  ta: TrainingAge,
  dietBreak: boolean,
  disabled: boolean,
  sex: Sex = "male",
  bfPct: number | null = null
): RateBand {
  return rateBandFor({ mode, phase, ta, dietBreak, disabled, sex, bfPct });
}

/* ---------------- §5: deficit sizing with clamp REPORTING -------------- */

export type ClampReport = { name: string; wantedKcal: number; allowedKcal: number };

export type SizedDeficit = { balance: number; clamps: ClampReport[] };

/**
 * Convert a target %BW/week into an energy balance fraction for THIS body.
 * kcal/day deficit = rate% × weight × 7700/7 (the TISSUE constant). Clamped
 * by ALL of, in order: a minimum meaningful deficit (12% recomp / 10% cut),
 * the maximum deficit (35% / 30%), rest-day headroom (rest ≥ energy floor),
 * and the Alpert ceiling (FM × 68 kcal/day — a lean body cannot fund a large
 * deficit from fat and would lose lean mass instead). Every clamp that
 * binds is REPORTED — silent clamping is a defect (§5).
 */
export function deficitToBalance(args: {
  ratePct: number;
  weightKg: number;
  tdee: number;
  floorKcal: number;
  minDeficit: number;
  maxDeficit: number;
  bfPct: number | null;
}): SizedDeficit {
  const { ratePct, weightKg, tdee, floorKcal, minDeficit, maxDeficit, bfPct } = args;
  const desired = (Math.abs(ratePct) / 100) * weightKg * KCAL_PER_KG / 7;
  const minKcal = minDeficit * tdee;
  const maxKcal = maxDeficit * tdee;
  // Rest day = avg − (6/7)(deficit spread). Keep it at/above the floor.
  const restDayHeadroom = Math.max(0, tdee - floorKcal - DAY_SPREAD_DEFICIT * tdee);
  // Alpert 2005: fat-derived energy transfer ≈ 290 kJ/kg FM/day ≈ 68 kcal/kg FM.
  const fatKg = bfPct != null ? weightKg * (bfPct / 100) : weightKg * 0.25;
  const alpertCeiling = Math.max(0, fatKg * ALPERT_KCAL_PER_KG_FM);

  const wanted = Math.max(desired, minKcal); // the minimum meaningful deficit
  const candidates: { name: string; kcal: number }[] = [
    { name: `maximum deficit (${Math.round(maxDeficit * 100)}% of TDEE)`, kcal: maxKcal },
    { name: `rest-day energy-floor headroom (rest day ≥ ${Math.round(floorKcal)} kcal)`, kcal: restDayHeadroom },
    { name: `Alpert fat-transfer ceiling (fat mass × ${ALPERT_KCAL_PER_KG_FM} kcal/day)`, kcal: alpertCeiling },
  ];
  const clamps: ClampReport[] = [];
  let kcal = wanted;
  for (const c of candidates) {
    if (c.kcal < kcal) {
      clamps.push({ name: c.name, wantedKcal: Math.round(wanted), allowedKcal: Math.round(c.kcal) });
      kcal = c.kcal;
    }
  }
  if (kcal < desired) {
    // already reported above via the binding candidate
  } else if (minKcal > desired) {
    clamps.push({ name: `minimum meaningful deficit (${Math.round(minDeficit * 100)}% of TDEE)`, wantedKcal: Math.round(desired), allowedKcal: Math.round(minKcal) });
  }
  kcal = Math.max(0, kcal);
  return { balance: -kcal / tdee, clamps };
}

/** Full balance policy (mode-, direction- and goal-aware), with clamp report. */
export function balanceFor(args: {
  p: Profile;
  mode: NutriMode;
  phase: PhaseId;
  disabled: boolean;
  ta: TrainingAge;
  weightKg: number;
  tdee: number;
  absWeek: number;
  bfPct: number | null;        // body-state estimate
  bfFresh: boolean;
  goalBfPct: number;           // resolved target
  direction: Direction;
  lowConfidence?: boolean;
  weekly: Record<string, WeeklyEntry>;  // for the §5 muscle guard (pure re-derivation)
}): SizedDeficit {
  const { p, mode, phase, disabled, ta, weightKg, tdee, absWeek, bfPct, bfFresh, goalBfPct, direction, weekly } = args;
  if (mode === "aggressive-cut") {
    // §4.3: deficit = min(Alpert ceiling, partition-bound deficit,
    // rate-cap-derived deficit) — then clamped UP against the energy floor
    // (the floor STAYS in aggressive mode: it protects metabolism and
    // adherence, not just safety). §5: the muscle guard can SOFTEN (×0.75)
    // first. Every clamp that binds is REPORTED with its magnitude.
    const floorKcal = energyFloorKcal(p, weightKg, absWeek, bfPct);
    const gap = bfPct != null ? Math.max(0, bfPct - goalBfPct) : 999;
    const bf = bfPct ?? p.bodyFatPct ?? 25; // defensive: routing guarantees a real reading
    const tier = acceptedMuscleLossTier(p);          // v4.8 · Job H
    const c = aggressiveCandidates({ weightKg, bfPct: bf, sex: p.sex, tdee, floorKcal, gap, bfFresh, tier });
    const clamps: ClampReport[] = [];
    const want = c.rateCapKcal;             // the athlete-data desire (taper-aware)
    let kcal = want;
    const consider = (name: string, allowed: number) => {
      if (allowed < kcal) {
        clamps.push({ name, wantedKcal: Math.round(want), allowedKcal: Math.round(allowed) });
        kcal = allowed;
      }
    };
    consider(`Alpert fat-transfer ceiling (fat mass × ${ALPERT_KCAL_PER_KG_FM} kcal/day)`, c.alpertKcal);
    consider(`Forbes partition bound (projected lean loss ≤ ${ACCEPTED_MUSCLE_LOSS_TIERS[tier].lMaxPct}% of lean mass/wk — ${ACCEPTED_MUSCLE_LOSS_TIERS[tier].label.toLowerCase()} tier)`, c.partitionKcal);
    consider(`rest-day energy-floor headroom (rest day ≥ ${Math.round(floorKcal)} kcal)`, c.floorHeadroomKcal);
    const muscle = muscleGuardState({ p, weekly, absWeek, weightKg, bfPct });
    if (muscle.action === "soften") {
      consider(
        `muscle guard — lean-erosion softening (×${MUSCLE_GUARD_SOFTEN}; lean trend ${muscle.leanKgPerWk} kg/wk vs ±${muscle.toleranceKgPerWk} tolerance)`,
        kcal * MUSCLE_GUARD_SOFTEN
      );
    }
    return { balance: -Math.max(0, kcal) / tdee, clamps };
  }
  if (mode === "recomp-deficit") {
    const band = rateBandFor({
      mode, phase, ta, dietBreak: false, disabled, sex: p.sex, bfPct,
      bfFresh, goalBfPct, direction, lowConfidence: args.lowConfidence,
    });
    const target = (band.minPct + band.maxPct) / 2; // negative
    return deficitToBalance({
      ratePct: target,
      weightKg,
      tdee,
      floorKcal: energyFloorKcal(p, weightKg, absWeek, bfPct),
      minDeficit: RECOMP_MIN_DEFICIT,
      maxDeficit: RECOMP_MAX_DEFICIT,
      bfPct,
    });
  }
  // standard / lean-gain: no deficit unless direction-driven (mode carries it).
  if (mode === "lean-gain") {
    const bal = phase === "M12" ? 0 : phase === "M1" ? 0.05 : PHASE_BALANCE[phase];
    return { balance: bal, clamps: [] };
  }
  if (disabled) return { balance: 0, clamps: [] };
  // v5: a body at/above target (maintenance direction) or without data runs
  // every phase at maintenance; a body BELOW target keeps the neural phase
  // surpluses (the waist guard clamps them at the fuelPlan step).
  if (direction !== "surplus" && direction !== "unknown") return { balance: 0, clamps: [] };
  if (phase === "M1" || phase === "M12") return { balance: 0, clamps: [] };
  return { balance: PHASE_BALANCE[phase], clamps: [] };
}

/** Back-compat: number-only wrapper (controller/adaptive call sites). */
export function balancePctFor(args: Parameters<typeof balanceFor>[0]): number {
  return balanceFor(args).balance;
}

/* ---------------- diet-break clock ---------------- */

export function isDietBreak(mode: NutriMode, absWeek: number, modeSince: { mode: NutriMode; absWeek: number } | null): boolean {
  if ((mode !== "recomp-deficit" && mode !== "aggressive-cut") || !modeSince || modeSince.mode !== mode) return false;
  const deficitWeeks = absWeek - modeSince.absWeek;
  // §6: 1 maintenance week per ~8 deficit weeks in BOTH deficit modes. The
  // break PAUSES the deficit clock — it does not cancel it (the count keeps
  // running through break weeks, so the cadence is not reset by a break).
  return deficitWeeks > 0 && deficitWeeks % DIET_BREAK_EVERY === DIET_BREAK_EVERY - 1;
}

/* ---------------- stage 2: persistent integral rate controller ----------------
   Deterministic replay of the current BALANCE SEGMENT — the run of weeks whose
   energy-balance POLICY is unchanged. The replay starts at the mode start
   (uncapped — memory must never expire) and resets the accumulated adjustment
   whenever the policy changes:
     - deficit mode (recomp-deficit): one segment for the whole deficit →
       calibration is NOT reset at phase boundaries and persists for years;
     - standard/lean-gain: the segment key is the MODE + the BALANCE POLICY
       (rounded), not the calendar phase — a maintenance-direction body keeps
       ONE segment across M1/M4/M8/M12 (the target never changed, so nothing
       resets); a surplus body segments at M1(0) → M4(+5%) → M8(+3.5%) because
       the energy target genuinely changes there.
   Each out-of-band week steps ±5%; in-band weeks HOLD (integral action — the
   adjustment that fixed the trend is kept, so calories never yo-yo). Diet-break
   weeks hold. Cumulative cap ±15% of the equation TDEE. Pure: same inputs →
   same output for any browsed week, no extra stored state.
   -------------------------------------------------------------------------- */

export type CtrlState = { adj: number; reason: string | null; steps: number };

function segmentKey(mode: NutriMode, balance: number, tier: AcceptedMuscleLossTier = ACCEPTED_MUSCLE_LOSS_DEFAULT): string {
  // §4.6: the controller segments on the ENERGY POLICY, not the calendar
  // phase — each deficit MODE is one segment for its whole run (the aggressive
  // cut keeps its calibration through the taper; only a genuine policy change
  // — mode flip or a standard-mode balance change — resets it).
  // v4.8 · Job H: a mid-run TIER CHANGE is a genuine energy-policy change —
  // the partition bound moves, so the aggressive segment key carries the tier
  // and the calibration resets on a tier switch. The diet-break clock is
  // modeSince-based and does NOT reset (asserted in tests).
  if (mode === "recomp-deficit") return mode;
  if (mode === "aggressive-cut") return `${mode}:${tier}`;
  return `${mode}:${Math.round(balance * 1000)}`;
}

/** Per-week routing context (estimate + goal + direction) — the STATE the
    engine routes on. Pure re-derivation from stored inputs (§6): no hidden
    mutable state; the same week always yields the same context. */
export function weekContext(p: Profile, weekly: Record<string, WeeklyEntry>, absWeek: number, lastReviewWeek?: number | null): {
  est: BodyStateEstimate;
  goal: ResolvedGoal;
  direction: Direction;
} {
  const est = bodyStateEstimate(p, weekly, absWeek, lastReviewWeek);
  const goal = resolveGoal(p);
  return { est, goal, direction: directionFor(est, goal.target) };
}

export function controllerReplay(args: {
  p: Profile;
  weekly: Record<string, WeeklyEntry>;
  absWeek: number;
  mode: NutriMode;
  modeSince: { mode: NutriMode; absWeek: number } | null;
  eqTdee: number;
  disabled: boolean;
  ta: TrainingAge;
  bfPct: number | null;          // freshest reading (BMR seed parity with v4)
  lastReviewWeek?: number | null; // v4.8: profile-review stamp for the tape tier
}): Map<number, CtrlState> {
  const { p, weekly, absWeek, mode, modeSince, eqTdee, disabled, ta, bfPct, lastReviewWeek } = args;
  const out = new Map<number, CtrlState>();
  const modeStart = modeSince && modeSince.mode === mode ? modeSince.absWeek : 1;
  const from = Math.max(1, modeStart); // full-segment replay — no memory cap, ever
  const series = weightSeries(weekly, absWeek);
  const goal = resolveGoal(p);
  let lo = 0, hi = 0; // sliding window: points with week in [w - TREND_WINDOW_WEEKS, w]
  let adj = 0, reason: string | null = null, steps = 0;
  let prevKey: string | null = null;
  let weightCursor = 0;
  let lastWeight = p.weightKg;
  // The STEP COUNT must be deterministic for a given balance segment, independent
  // of which week you query. If the step/cap were recomputed from the *current*
  // weight every week, a shrinking TDEE (weight loss) would cross a rounding
  // boundary and silently add/drop a step — "calibration amnesia" by rounding.
  // So we count steps against a FIXED reference fixed at the segment start
  // (the weight known then). fuelPlan converts the stable step count back into
  // kcal at the CURRENT TDEE, so the magnitude still tracks the live body.
  let refStep = round10(ADJUST_STEP_PCT * eqTdee);
  let refCap = round10(ADJUST_CAP_PCT * eqTdee);

  for (let w = from; w <= absWeek; w++) {
    while (weightCursor < series.length && series[weightCursor].week <= w) {
      lastWeight = series[weightCursor].kg;
      weightCursor++;
    }
    while (hi < series.length && series[hi].week <= w) hi++;
    while (lo < hi && series[lo].week < w - TREND_WINDOW_WEEKS) lo++;

    const phase = phaseIdForAbsWeek(w);
    const wctx = weekContext(p, weekly, w, lastReviewWeek);
    const balance = balancePctFor({
      p, mode, phase, disabled, ta,
      weightKg: lastWeight, tdee: eqTdee, absWeek: w,
      bfPct: wctx.est.pct, bfFresh: wctx.est.fresh,
      goalBfPct: goal.target, direction: wctx.direction,
      lowConfidence: wctx.est.lowConfidence, weekly,
    });
    const key = segmentKey(mode, balance, acceptedMuscleLossTier(p));
    const segmentStart = w === modeStart || key !== prevKey;
    prevKey = key;

    if (segmentStart) {
      // New energy target: the old calibration addressed the OLD policy.
      // Reset, fix the counting reference at this segment's starting weight,
      // and give the new target a grace week before reacting.
      const refEq = bmr(p, lastWeight, w, bfPct) * p.activity;
      refStep = round10(ADJUST_STEP_PCT * refEq);
      refCap = round10(ADJUST_CAP_PCT * refEq);
      adj = 0; steps = 0; reason = null;
      out.set(w, { adj, reason, steps });
      continue;
    }

    const brk = isDietBreak(mode, w, modeSince);
    const band = rateBandFor({
      mode, phase, ta, dietBreak: brk, disabled, sex: p.sex, bfPct: wctx.est.pct,
      bfFresh: wctx.est.fresh, goalBfPct: goal.target, direction: wctx.direction,
      lowConfidence: wctx.est.lowConfidence,
    });
    const pts = series.slice(lo, hi);
    const trend = weightTrend(pts, 3);
    if (brk) {
      reason = adj !== 0 ? "Diet-break week — the calorie calibration is held, not reset." : reason;
    } else if (trend) {
      const kg = pts[pts.length - 1].kg;
      const slopePct = (trend.slopeKgPerWk / kg) * 100;
      if (slopePct > band.maxPct) {
        if (adj > -refCap) {
          adj = Math.max(-refCap, adj - refStep);
          steps++;
          reason = `${trend.weeks}-week trend ${fmtPct(slopePct)}%/wk is above the ${fmtPct(band.maxPct)}%/wk target — calories trimmed, protein held.`;
        } else {
          reason = `Trend still above target but the −${Math.round(ADJUST_CAP_PCT * 100)}% safety cap is reached — calories held. Check adherence honestly; the diet-break clock keeps running.`;
        }
      } else if (slopePct < band.minPct) {
        if (adj < refCap) {
          adj = Math.min(refCap, adj + refStep);
          steps++;
          reason = `${trend.weeks}-week trend ${fmtPct(slopePct)}%/wk is below the ${fmtPct(band.minPct)}%/wk target — calories added, protein held.`;
        } else {
          reason = `Trend still below target but the +${Math.round(ADJUST_CAP_PCT * 100)}% safety cap is reached — calories held. Log actual intake to sharpen the TDEE estimate.`;
        }
      } else if (adj !== 0) {
        reason = `${trend.weeks}-week trend ${fmtPct(slopePct)}%/wk is inside the target band — holding the accumulated calorie calibration (protein unchanged).`;
      } else {
        reason = null;
      }
    }
    out.set(w, { adj, reason, steps });
  }
  return out;
}

const fmtPct = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(2)}`;

/* ---------------- stage 3: adaptive TDEE ---------------- */

type AdaptiveEstimate = { tdee: number; confidence: "medium" | "high"; weeks: number; points: number };

/** Raw adaptive estimate from data up to `uptoWeek` (≤6-week window).
    The intake proxy includes the controller's adjustments and diet breaks,
    so the estimator and the controller never fight each other. */
function rawAdaptiveTdee(args: {
  p: Profile;
  weekly: Record<string, WeeklyEntry>;
  uptoWeek: number;
  mode: NutriMode;
  modeSince: { mode: NutriMode; absWeek: number } | null;
  eqTdee: number;
  disabled: boolean;
  ctrl: Map<number, CtrlState>;
  bfPct: number | null;
  lastReviewWeek?: number | null;
}): AdaptiveEstimate | null {
  const { p, weekly, uptoWeek, mode, modeSince, eqTdee, disabled, ctrl, bfPct, lastReviewWeek } = args;
  const series = recentSeries(weightSeries(weekly, uptoWeek), uptoWeek);
  const trend = weightTrend(series, 4);
  if (!trend || trend.points < 3 || trend.weeks < 2) return null;
  const from = series.slice(-4)[0].week;
  let intakeSum = 0, intakeN = 0, actualN = 0;
  for (let w = from; w <= uptoWeek; w++) {
    const e = weekly[String(w)];
    if (e?.kcal && e.kcal > 500 && e.kcal < 10000) {
      intakeSum += e.kcal; intakeN++; actualN++;
    } else {
      const brk = isDietBreak(mode, w, modeSince);
      const wctx = weekContext(p, weekly, w, lastReviewWeek);
      const bal = brk ? 0 : balancePctFor({
        p, mode, phase: phaseIdForAbsWeek(w), disabled,
        ta: effectiveTrainingAge(p.trainingAge, cycleOf(w)),
        weightKg: currentWeight(p, weekly, w), tdee: eqTdee, absWeek: w,
        bfPct: wctx.est.pct, bfFresh: wctx.est.fresh,
        goalBfPct: wctx.goal.target, direction: wctx.direction,
        lowConfidence: wctx.est.lowConfidence, weekly,
      });
      const adj = ctrl.get(w)?.adj ?? 0;
      intakeSum += eqTdee * (1 + bal) + adj;
      intakeN++;
    }
  }
  if (intakeN < 3) return null;
  const avgIntake = intakeSum / intakeN;
  const observed = avgIntake - (trend.slopeKgPerWk / 7) * KCAL_PER_KG;
  const clamped = Math.min(eqTdee * 1.3, Math.max(eqTdee * 0.7, observed));
  const actualShare = actualN / intakeN;
  const high = actualShare >= 0.5 && trend.weeks >= 3;
  const wAdapt = high ? 0.75 : 0.5;
  return {
    tdee: wAdapt * clamped + (1 - wAdapt) * eqTdee,
    confidence: high ? "high" : "medium",
    weeks: trend.weeks,
    points: trend.points,
  };
}

/* ---------------- data quality + adherence ----------------
   v4.8 · Job C — grade what is POSSIBLE, not what is missing.
   A grade measures data quality relative to what is attainable at the CURRENT
   program age — a fresh install is never punished for not having history.
   Two axes (C2):
     • COMPLETENESS (max 84) — inputs providable NOW: the core profile (always
       present post-onboarding, 45 pts), a body-fat source (stated % OR
       tape-derivable — 17 pts; with the Job A ladder the tape estimate is a
       first-class source, so a neck+waist user is COMPLETE, not “missing bf”),
       a waist measurement (12 pts) and source freshness (10 pts — a stale
       source is a defect worth naming even when present).
     • CALIBRATION (max 16) — learned data that arrives with TIME: the weekly
       weight trend (10 pts — ≥2 entries in the last 4 weeks; the engine's
       adaptive-TDEE/controller need ≥2 weeks of logs, and the MacroFactor
       algorithm-accuracy data put median expenditure error ≈135 kcal after
       3–4 consistent weeks) and logged intake (6 pts — the high-confidence
       TDEE upgrade). Before the user could POSSIBLY have 2+ weeks of logs
       (program age < 2) these render as PENDING — “arrives with your first
       weekly logs” — and score ZERO points (never negative, never listed as
       missing): the day-1 ceiling is 84 = Grade B, and Grade A stays reserved
       for calibrated states exactly as before.
   Grade-letter bands (A ≥ 85, B ≥ 70, C ≥ 55, else D) are DESIGN (M5) —
   communication bands kept identical to v4.7.1 for compatibility, documented
   in Appendix B of the report, not measurement. Outcome pins asserted in the
   test suite: day-1 complete → B; day-1 tape case → B with a pending-only
   list; day-1 lacking bf+tape+waist → C with named actions; every logged
   pre-v4.8 body keeps its grade or improves (regression-asserted on the sim
   bodies week by week); the Job H tier never changes the grade. */

export type DataQuality = {
  score: number;
  grade: "A" | "B" | "C" | "D";
  missing: string[];      // actionable NOW
  pending: string[];      // arrives with time — never counted against the score
  nextBest: string | null; // the single next best action (actionable only)
};

export function dataQualityFor(
  p: Profile,
  weekly: Record<string, WeeklyEntry>,
  absWeek: number,
  bf: BodyFatReading
): DataQuality {
  const missing: string[] = [];
  const pending: string[] = [];
  // COMPLETENESS — inputs providable now (max 84 on day 1). A stated % or the
  // tape estimate both count: the ladder's job is to compute the estimate from
  // whatever exists. DESIGN weights (M5/Appendix B): core 55 (always present
  // post-onboarding), body-fat source 12, waist 10, source freshness 7 — the
  // day-1 ceiling is 84 (Grade B) and a day-1 body lacking bf+tape+waist sits
  // at 55 (Grade C) with every absent item named as an action.
  const bfSource = bf.pct != null;
  const waist = latestWaist(p, weekly, absWeek);
  let score = 55;                                   // core profile — present once onboarded
  if (bfSource) score += 12;
  else missing.push("body-fat % or tape inputs (neck + waist, + hip female) — improves BMR, protein and routing");
  if (waist != null) score += 10;
  else missing.push("waist measurement (routing + surplus guard)");
  if (bfSource && bf.fresh) score += 7;
  else if (bfSource) missing.push("re-log body fat — the freshest source is stale (older than 12 weeks)");
  // CALIBRATION — learned data (max 16). Program age < 2 weeks: impossible to
  // have two weekly entries; PENDING, zero points, never listed as missing.
  const calibrationPossible = absWeek >= 2;
  const recentWeights = weightSeries(weekly, absWeek).filter((x) => x.week > absWeek - 4).length;
  const recentIntake = Object.entries(weekly).filter(([w, e]) => {
    const wk = Number(w);
    return Number.isFinite(wk) && wk > absWeek - 4 && typeof e?.kcal === "number";
  }).length;
  if (!calibrationPossible) {
    pending.push("weekly weight trend — pending, arrives with your first weekly logs");
    pending.push("logged intake — pending, arrives with your first weekly logs");
  } else {
    if (recentWeights >= 2) score += 10;
    else missing.push("log weekly weight — 2 entries start the TDEE learning");
    if (recentIntake >= 2) score += 6;
    else missing.push("log actual kcal intake (optional — high-confidence TDEE)");
  }
  score = Math.max(0, score);
  const grade = score >= 85 ? "A" : score >= 70 ? "B" : score >= 55 ? "C" : "D";
  return { score, grade, missing, pending, nextBest: missing[0] ?? null };
}

export type Adherence = { weeks: number; avgKcal: number; targetAvg: number; deltaPct: number };

function adherenceFor(
  weekly: Record<string, WeeklyEntry>,
  absWeek: number,
  targetAvg: number
): Adherence | null {
  const rows: number[] = [];
  for (let w = Math.max(1, absWeek - 3); w <= absWeek; w++) {
    const kcal = weekly[String(w)]?.kcal;
    if (typeof kcal === "number" && kcal > 500 && kcal < 10000) rows.push(kcal);
  }
  if (rows.length < 2) return null;
  const avg = rows.reduce((a, b) => a + b, 0) / rows.length;
  return {
    weeks: rows.length,
    avgKcal: Math.round(avg),
    targetAvg: Math.round(targetAvg),
    deltaPct: targetAvg > 0 ? ((avg - targetAvg) / targetAvg) * 100 : 0,
  };
}

/* ---------------- target-driven projection (§4 — honest, direction-not-deadline)
   Projects the body to the TARGET (user goal or the sex-specific default) with
   the full §4 body-composition set: fat mass, lean mass, the stored-energy
   RESERVE (FM × 7,700 — context only, NEVER an intake target), the target
   weight (lean-preservation assumption — labelled as an assumption), fat to
   lose, and the weeks-to-goal RANGE with a conservative upper bound (×1.4
   fresh, ×1.8 stale) for adherence and metabolic adaptation. Never a deadline.
   The lean-mass-preservation assumption behind target_weight is an ASSUMPTION
   (high protein + unchanged lifting), not a prediction — and lean_mass
   inherits the body-fat error, so every downstream number carries it. */
export type RevealProjection = {
  state: "revealed" | "projecting" | "building" | "no-data" | "paused" | "at-goal";
  currentBfPct: number | null;
  goalBfPct: number;                      // the target ACTUALLY used
  goalSource: "user" | "default";
  revealRange: [number, number];
  revealMid: number;
  direction: Direction;
  goalReached: boolean;
  stale: boolean;
  fatMassKg: number | null;
  leanMassKg: number | null;
  storedFatEnergyKcal: number | null;    // RESERVE — never divide by days as intake
  alpertCeilingKcal: number | null;
  targetWeightKg: number | null;
  fatToLoseKg: number | null;
  weeklyLossKg: number | null;
  weeksToMid: number | null;
  weeksRange: [number, number] | null;
  note: string;
};

export function revealProjection(args: {
  sex: Sex;
  bfPct: number | null;         // the body-state estimate
  weightKg: number;
  deficitKcal: number;
  disabled: boolean;
  goalBfPct: number;            // resolved target
  goalSource: "user" | "default";
  fresh: boolean;
  direction: Direction;
  goalReached: boolean;
}): RevealProjection {
  const { sex, bfPct, weightKg, deficitKcal, disabled, goalBfPct, goalSource, fresh, direction, goalReached } = args;
  const revealRange = BF_REVEAL_RANGE[sex];
  const revealMid = BF_REVEAL[sex];
  const base = {
    currentBfPct: bfPct, goalBfPct, goalSource, revealRange, revealMid, direction, goalReached, stale: !fresh,
  };
  if (disabled) {
    return { ...base, state: "paused", fatMassKg: null, leanMassKg: null, storedFatEnergyKcal: null,
      alpertCeilingKcal: null, targetWeightKg: null, fatToLoseKg: null, weeklyLossKg: null,
      weeksToMid: null, weeksRange: null,
      note: "No deficit is programmed for your safety flags, so there is no goal countdown. Focus on protein, training and professional guidance." } as RevealProjection;
  }
  if (bfPct == null) {
    return { ...base, state: "no-data", fatMassKg: null, leanMassKg: null, storedFatEnergyKcal: null,
      alpertCeilingKcal: null, targetWeightKg: null, fatToLoseKg: null, weeklyLossKg: null,
      weeksToMid: null, weeksRange: null,
      note: `Log a body-fat estimate (or a tape reading) to project when you reach your ${goalBfPct}% target — the direction is set, the math needs a reading.` } as RevealProjection;
  }
  const comp = bodyComposition(weightKg, bfPct);
  const targetWeight = comp.leanMassKg / (1 - goalBfPct / 100); // assumes lean mass PRESERVED
  const fatToLoseKg = Math.max(0, weightKg - targetWeight);
  const weeklyLoss = (deficitKcal * 7) / KCAL_PER_KG; // kg/wk at the current deficit
  const weeklyLossStr = weeklyLoss > 0 ? weeklyLoss : null;
  if (goalReached) {
    return { ...base, state: "at-goal", ...compFields(comp), targetWeightKg: round1(targetWeight),
      fatToLoseKg: round1(fatToLoseKg), weeklyLossKg: weeklyLossStr, weeksToMid: 0, weeksRange: [0, 0],
      note: `Target reached: your latest readings sit at/below ${goalBfPct}% (within the measurement tolerance). The engine holds maintenance and recomposition continues — protein high, training unchanged. Judge progress on waist + fat mass + strength, not the scale.` } as RevealProjection;
  }
  if (bfPct <= revealRange[1]) {
    return { ...base, state: "revealed", ...compFields(comp), targetWeightKg: round1(targetWeight),
      fatToLoseKg: round1(fatToLoseKg), weeklyLossKg: weeklyLossStr, weeksToMid: 0, weeksRange: [0, 0],
      note: `You are already at/below the typical reveal range (${revealRange[0]}–${revealRange[1]}%). Definition should be visible — keep protein high and keep lifting to preserve it.` } as RevealProjection;
  }
  if (direction !== "deficit" && deficitKcal <= 0) {
    return { ...base, state: "building", ...compFields(comp), targetWeightKg: round1(targetWeight),
      fatToLoseKg: round1(fatToLoseKg), weeklyLossKg: weeklyLossStr, weeksToMid: null, weeksRange: null,
      note: `You are at/below your ${goalBfPct}% target right now (${bfPct.toFixed(1)}%) — the engine is building/maintaining, not cutting. The workouts that build the muscle are the same ones you do now.` } as RevealProjection;
  }
  const raw = weeklyLoss > 0 ? fatToLoseKg / weeklyLoss : 0;
  const weeksToMid = Math.max(1, Math.round(raw));
  const mult = fresh ? 1.4 : 1.8; // stale estimate → wider honest range
  const weeksRange: [number, number] = [weeksToMid, Math.max(weeksToMid + 1, Math.round(raw * mult))];
  return { ...base, state: "projecting", ...compFields(comp), targetWeightKg: round1(targetWeight),
    fatToLoseKg: round1(fatToLoseKg), weeklyLossKg: weeklyLossStr, weeksToMid, weeksRange,
    note: `≈${weeksRange[0]}–${weeksRange[1]} weeks to ~${goalBfPct}% at your current deficit, assuming muscle is preserved (high protein + lifting — an assumption, not a prediction). An estimate, not a deadline — fat distribution, adherence and metabolic adaptation shift it; the upper bound allows for them. Your fat stores hold ≈${Math.round(comp.storedFatEnergyKcal).toLocaleString("en-US")} kcal of mobilizable energy — a reserve, NOT an intake target.` } as RevealProjection;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const compFields = (c: BodyComposition) => ({
  fatMassKg: round1(c.fatMassKg), leanMassKg: round1(c.leanMassKg),
  storedFatEnergyKcal: Math.round(c.storedFatEnergyKcal), alpertCeilingKcal: Math.round(c.alpertCeilingKcal),
});

/* ---------------- the full plan ---------------- */

export type MacroSet = { kcal: number; p: number; c: number; f: number };

export type FuelPlan = {
  phase: PhaseId;
  mode: NutriMode;
  modeLabel: string;
  dietBreak: boolean;
  deficitDisabled: boolean;
  balancePct: number;             // applied energy balance vs TDEE (fraction)
  deficitPct: number;             // positive magnitude of the deficit (0 if none)
  deficitKcal: number;            // kcal/day at the current TDEE
  deficitClamps: ClampReport[];   // §5: every clamp that bound the deficit, with magnitude
  targetRatePct: number;          // midpoint of the target band (signed)
  projectedRatePct: number;       // what the sized deficit implies at this weight
  effectiveRatePct: number;       // after controller adjustment + floor
  waistGuard: boolean;            // surplus clamped to maintenance by the waist guard
  leanGuard: boolean;             // lean-floor guard holding maintenance (every week)
  guardHold: string | null;       // names the guard that overrode the target, if any
  tdee: number;                   // kcal/day used
  tdeeSource: "equation" | "adaptive";
  tdeeConfidence: "low" | "medium" | "high";
  equationTdee: number;
  weightKg: number;               // current weight used
  weightSource: "log" | "profile";
  weightWeek: number | null;
  bfPct: number | null;           // freshest body-fat READING used (BMR/protein/reporting)
  bfSource: "log" | "profile" | "tape" | null;   // v4.8 · Job A2: the tape tier renders honestly everywhere
  bfFresh: boolean;
  bfSmoothedPct: number | null;   // the median-smoothed ESTIMATE that routes the engine
  bfEstimateSource: BfEstimateSource | null;
  bfTape: {                       // v4.8 · Job A4 — the LIVE tape estimate with its inputs (explain step 2)
    pct: number;
    waistCm: number;
    neckCm: number;
    hipCm: number | null;
    waistWeek: number;
    formula: string;
  } | null;
  tapeUnavailableReason: string | null;   // typed reason (e.g. female missing hip) — surfaced, never a crash
  acceptedTier: "protective" | "balanced" | "maximal";  // v4.8 · Job H — the consented lean-loss tier
  acceptedTierLMaxPct: number;             // L_MAX for the tier (% of lean mass/wk)
  bfLowConfidence: boolean;       // Deurenberg (estimate-of-an-estimate)
  whtr: number | null;
  ageUsed: number;
  train: MacroSet;
  rest: MacroSet;
  today: MacroSet;
  otherDay: MacroSet;
  weeklyAvg: number;
  fiber: string;
  fiberG: number;
  proteinFloorG: number;
  proteinBasis: "lbm" | "scaled";
  proteinPerKg: number;           // g per kg of the scaling weight
  proteinPerKgLbm: number | null; // g per kg lean mass (when BF% is known)
  meals: { count: number; perMealG: number; perMealMinG: number; preSleepG: number };
  waterMl: number;                // 33 ml/kg general hydration anchor
  goalBfPct: number;              // the RESOLVED target driving the engine
  goalSource: "user" | "default";
  goalValid: boolean;             // user target passed the sex-specific floor validation
  goalWarn: string | null;        // sub-reveal-floor warning (non-blocking)
  goalError: string | null;       // rejection reason when the target was invalid
  direction: Direction;           // deficit / maintenance / surplus / unknown
  goalReached: boolean;           // tolerant + concordant (§2.5)
  aggressive: boolean;            // v4.7: the opt-in toggle is ON (profile)
  aggressiveActive: boolean;      // the aggressive-cut mode is RUNNING this week
  muscleStatus: MuscleStatus;      // §5 weekly muscle-preservation status (fat vs lean, not just the scale)
  scheduler: BfScheduler;         // §6 re-measurement contract
  projection: RevealProjection;   // target-driven projection (§4)
  band: RateBand;
  bandKg: { min: number; max: number };
  trend: { slopeKgPerWk: number; slopePctPerWk: number; weeks: number } | null;
  adjustKcal: number;             // applied auto-calibration (signed, cumulative)
  adjustSteps: number;            // controller steps accumulated this phase/mode
  adjustReason: string | null;
  energyFloorActive: boolean;     // safety floor is clamping the targets
  energyFloor: number;
  dataQuality: DataQuality;
  adherence: Adherence | null;
  notes: string[];
};

const round10 = (x: number) => Math.round(x / 10) * 10;
const round50 = (x: number) => Math.round(x / 50) * 50;

/** Hydration anchor: 33 ml/kg, CAPPED at 4 L. Uncapped ml/kg math prescribes
    dangerous volumes at extreme body weights (400 kg → 13 L). EFSA/IOM adequate
    intakes are ~2.0–3.7 L total water; thirst + sweat losses govern the rest. */
export const WATER_ML_PER_KG = 33;
export const WATER_CAP_ML = 4000;

function macrosFromKcal(kcal: number, proteinG: number, scalingKg: number): MacroSet {
  // Fat floor scales with the LEAN REFERENCE weight, not total body weight:
  // essential-fat needs track lean mass, so a 150 kg user is not prescribed
  // 90 g fat on top of 240 g protein (which could exceed the whole calorie
  // target in a deep deficit). For BMI < 25 the scaling weight IS body weight,
  // so normal-weight prescriptions are unchanged.
  let f = Math.max(0.6 * scalingKg, (0.23 * kcal) / 9);
  let target = kcal;
  // Consistency guard: protein + essential fat must always fit the target.
  // If they cannot (pathological inputs), protein is the non-negotiable macro:
  // trim fat toward 20% kcal (never below 30 g), then raise kcal to the sum.
  if (proteinG * 4 + f * 9 > target) {
    f = Math.max(30, Math.min(f, (0.20 * target) / 9));
    if (proteinG * 4 + f * 9 > target) target = proteinG * 4 + f * 9;
  }
  const c = Math.max(0, (target - proteinG * 4 - f * 9) / 4);
  return { kcal: round10(target), p: Math.round(proteinG), c: Math.round(c), f: Math.round(f) };
}


/** v4.8 · Job H4: true when the LAST binding clamp of the sized deficit is a
    hard rail (anything other than the Forbes partition bound) — i.e. the
    consented tier is not what is limiting speed this week. Pure. */
function bindingIsRail(sized: SizedDeficit): boolean {
  const names = sized.clamps.map((c) => c.name);
  if (!names.length) return false;
  const last = names[names.length - 1];
  return !last.startsWith("Forbes partition bound");
}

export function fuelPlan(args: {
  profile: Profile;
  absWeek: number;
  isRestDay: boolean;
  weekly: Record<string, WeeklyEntry>;
  modeSince: { mode: NutriMode; absWeek: number } | null;
  profileSync?: { lastReviewWeek: number } | null;   // v4.8 · Job G — stamps profile-sourced tape inputs
}): FuelPlan {
  const { profile: p, absWeek, isRestDay, weekly, modeSince, profileSync } = args;
  const lastReviewWeek = profileSync?.lastReviewWeek ?? null;
  const phase = phaseIdForAbsWeek(absWeek);
  const cycle = cycleOf(absWeek);
  const ta = effectiveTrainingAge(p.trainingAge, cycle);

  const wSeries = weightSeries(weekly, absWeek);
  const weightKg = wSeries.length ? wSeries[wSeries.length - 1].kg : p.weightKg;
  const lastWeightWeek = wSeries.length ? wSeries[wSeries.length - 1].week : null;
  const waist = latestWaist(p, weekly, absWeek);
  const whtr = waist != null ? waist / p.heightCm : null;
  const bf = currentBodyFat(p, weekly, absWeek, lastReviewWeek);
  const wctx = weekContext(p, weekly, absWeek, lastReviewWeek);
  const est = wctx.est;
  const goal = wctx.goal;
  const direction = wctx.direction;
  const reached = goalReached(est, goal.target);
  const disabled = deficitDisabled(p, weightKg, absWeek);
  const mode = resolveMode(p, weightKg, waist, modeSince, absWeek, weekly, lastReviewWeek);
  const ageUsed = effectiveAge(p, absWeek);
  /* --- v4.7 aggressive state (pure re-derivation) --- */
  const aggressiveOn = !!p.aggressiveCut;
  const aggressiveRefusal = aggressiveCutAllowed(p, weightKg, absWeek); // §3 gates (includes the toggle check)
  const aggressiveActive = mode === "aggressive-cut";
  // §7: opting in sets the PROTEIN policy for the whole journey — the
  // muscle-sparing dose (2.3–3.1 g/kg FFM) holds through the cut AND the
  // maintenance hold at the target, while calories move.
  const aggressiveJourney = aggressiveOn && aggressiveRefusal.allowed;
  // §5: the weekly muscle-preservation status (always computed when a
  // reading exists — the user sees fat vs lean, not just scale weight).
  const muscle = muscleGuardState({ p, weekly, absWeek, weightKg, bfPct: est.pct });
  // v4.8 · Job A4: the LIVE tape estimate with its inputs — carried on the plan
  // so explain step 2 and the Fuel card can render the actual formula. Computed
  // regardless of rank (a stated % beats it in the ladder); surfaced only as
  // context when it is the active source. Typed failure reasons (female
  // missing hip etc.) surface as tapeUnavailableReason — never a crash.
  const tape = freshestTapeEstimate(p, weekly, absWeek, lastReviewWeek);
  const bfTape = tape.ok ? { pct: tape.pct, waistCm: tape.waistCm, neckCm: tape.neckCm, hipCm: tape.hipCm, waistWeek: tape.waistWeek, formula: tape.formula } : null;
  const tapeUnavailableReason =
    !tape.ok && est.source !== "deurenberg" && !bf.pct
      ? tape.reason
      : null;
  // v4.8 · Job H: the consented tier drives the partition bound + guard base.
  // MODE ISOLATION: the tier is reported (and consumed by the guard) ONLY for
  // aggressive bodies — a non-aggressive body's plan is identical across tiers.
  const acceptedTier = aggressiveOn ? acceptedMuscleLossTier(p) : ACCEPTED_MUSCLE_LOSS_DEFAULT;
  const acceptedTierLMaxPct = ACCEPTED_MUSCLE_LOSS_TIERS[acceptedTier].lMaxPct;
  // The plan-level direction is the MODE-RECONCILED direction: while a deficit
  // is RUNNING (saved recomp-deficit/aggressive-cut, loose exit at ≤ target+1)
  // the body IS in the fat-loss direction even if the raw weekly comparison sits
  // inside the hysteresis band — the label must never contradict the programmed
  // balance.
  const planDirection: Direction =
    mode === "recomp-deficit" || mode === "aggressive-cut" ? "deficit"
    : mode === "lean-gain" ? "surplus"
    : direction;

  /* --- stage 1: seed (BMR/protein on the freshest READING — v4 semantics;
         routing/direction/projection on the smoothed ESTIMATE — v5) --- */
  const eqTdee = equationTdee(p, weightKg, absWeek, bf.pct);
  const floor = energyFloorKcal(p, weightKg, absWeek, bf.pct);

  /* --- stage 2: persistent rate controller (replay) --- */
  const ctrl = controllerReplay({ p, weekly, absWeek, mode, modeSince, eqTdee, disabled, ta, bfPct: bf.pct, lastReviewWeek });
  const ctrlNow = ctrl.get(absWeek) ?? { adj: 0, reason: null, steps: 0 };
  // Convert the deterministic step count into kcal at the CURRENT equation TDEE
  // (direction from the replay). The count is stable across query weeks; the
  // magnitude tracks the live body. Capped at ±15% of the current TDEE.
  const curStep = round10(ADJUST_STEP_PCT * eqTdee);
  const curCap = round10(ADJUST_CAP_PCT * eqTdee);
  const adjustKcal = Math.sign(ctrlNow.adj) * Math.min(curCap, ctrlNow.steps * curStep);

  /* --- stage 3: adaptive TDEE (slew-limited) --- */
  let tdee = eqTdee;
  let tdeeSource: FuelPlan["tdeeSource"] = "equation";
  let confidence: FuelPlan["tdeeConfidence"] = "low";
  let adaptWeeks = 0;
  const est0 = rawAdaptiveTdee({ p, weekly, uptoWeek: absWeek, mode, modeSince, eqTdee, disabled, ctrl, bfPct: bf.pct, lastReviewWeek });
  if (est0) {
    let learned = est0.tdee;
    const prev = rawAdaptiveTdee({ p, weekly, uptoWeek: absWeek - 1, mode, modeSince, eqTdee, disabled, ctrl, bfPct: bf.pct, lastReviewWeek });
    if (prev) {
      // ≤5% change per week — one odd week never whiplashes the targets.
      learned = Math.min(prev.tdee * (1 + TDEE_SLEW_PCT), Math.max(prev.tdee * (1 - TDEE_SLEW_PCT), learned));
    }
    tdee = learned;
    tdeeSource = "adaptive";
    confidence = est0.confidence;
    adaptWeeks = est0.weeks;
  }

  /* --- stage 4: balance (goal-aware) + diet breaks + guards --- */
  const dietBreak = isDietBreak(mode, absWeek, modeSince);
  // fresh lean reading bypasses the waist guard (a muscular body with a thick
  // waist is not over-fat) — v4 semantics, kept
  const bfLeanFresh = bf.fresh && bf.pct != null && bf.pct <= BF_EXIT[p.sex];
  const leanFloor = BF_REVEAL_RANGE[p.sex][0];
  // NO-PROGRESS guard state (mirrors resolveMode — pure re-derivation)
  const noProgress = noProgressHold(p, weekly, weightKg, modeSince, absWeek, est, lastReviewWeek);
  // LEAN GUARD (v5, generalized): fresh estimate at/below the reveal-range floor
  // holds maintenance in EVERY phase — it overrides any target.
  const leanGuard = !disabled && !noProgress && (est.fresh && est.pct != null && est.pct <= leanFloor);
  const dietBreakHold = dietBreak;
  const sized = dietBreak
    ? { balance: 0, clamps: [] as ClampReport[] }
    : balanceFor({
        p, mode, phase, disabled, ta, weightKg, tdee, absWeek,
        bfPct: est.pct, bfFresh: est.fresh, goalBfPct: goal.target,
        direction, lowConfidence: est.lowConfidence, weekly,
      });
  // WAIST GUARD (v5, always on): ANY surplus (standard or lean-gain) is clamped
  // to maintenance when waist-to-height is high and no fresh lean reading
  // overrides. The surplus is paused, not the workout.
  const waistGuard =
    (mode === "standard" || mode === "lean-gain") &&
    whtr != null && whtr > WHR_SURPLUS_GUARD && !bfLeanFresh &&
    sized.balance > 0;
  let balancePct = sized.balance;
  if (waistGuard) balancePct = Math.min(balancePct, 0);

  /* --- display band + rates --- */
  const band = rateBandFor({
    mode, phase, ta, dietBreak, disabled, sex: p.sex, bfPct: est.pct,
    bfFresh: est.fresh, goalBfPct: goal.target, direction, lowConfidence: est.lowConfidence,
  });
  const trend3 = weightTrend(recentSeries(weightSeries(weekly, absWeek), absWeek), 3);
  const slopePct = trend3 ? (trend3.slopeKgPerWk / weightKg) * 100 : null;
  const deficitKcal = Math.max(0, -balancePct * tdee);
  const targetRatePct = (band.minPct + band.maxPct) / 2;
  const projectedRatePct = -((deficitKcal * 7) / KCAL_PER_KG / weightKg) * 100;

  /* --- stage 6: macros --- */
  const avg = tdee * (1 + balancePct) + adjustKcal;
  const deficitNow = balancePct < -0.02 || avg < tdee;
  const spread = tdee * (deficitNow ? DAY_SPREAD_DEFICIT : DAY_SPREAD);
  const trainRaw = avg + spread / 7;
  const restRaw = avg - (6 / 7) * spread;
  // Transparency: the floor "binds" when it forces the sized deficit to shrink.
  // The rest-day headroom clamp in deficitToBalance already keeps rest ≥ floor,
  // so restRaw < floor rarely fires — instead detect that the applied deficit
  // was limited by the floor headroom (the rate target wanted more). Also flag
  // the rare controller-driven case where a raw day dips below the floor.
  const floorHeadroom = Math.max(0, tdee - floor - DAY_SPREAD_DEFICIT * tdee);
  const floorConstrained = balancePct < -0.02 && (-balancePct * tdee) >= floorHeadroom - 1;
  const energyFloorActive = trainRaw < floor || restRaw < floor || floorConstrained;
  const trainKcal = Math.max(floor, trainRaw);
  const restKcal = Math.max(floor, restRaw);
  const effectiveAvg = (6 * trainKcal + restKcal) / 7;
  const effectiveRatePct = (((effectiveAvg - tdee) * 7) / KCAL_PER_KG / weightKg) * 100;

  const pw = proteinWeight(p, weightKg, bf.pct);
  const lbm = leanMassKg(p, weightKg, bf.pct);
  let proteinG: number;
  let proteinBasis: "lbm" | "scaled";
  // v4.7: the aggressive journey keeps the deficit protein dose (2.7 g/kg
  // LBM, capped 3.1, floored 2.2 g/kg scaled) even at the maintenance hold —
  // §1: “protein is the lever that keeps muscle … hold protein FIXED at the
  // muscle-sparing dose while calories move.”
  if (mode === "recomp-deficit" || mode === "aggressive-cut" || aggressiveJourney) {
    if (lbm != null) {
      proteinG = Math.min(3.1 * lbm, Math.max(2.2 * pw, DEFICIT_PROTEIN_LBM * lbm));
      proteinBasis = "lbm";
    } else {
      proteinG = Math.min(2.8 * pw, DEFICIT_PROTEIN * pw);
      proteinBasis = "scaled";
    }
  } else {
    proteinG = Math.min(PROTEIN_CAP * pw, Math.max(PROTEIN_FLOOR * pw, PHASE_PROTEIN[phase] * pw));
    proteinBasis = "scaled";
  }
  // Protein pacing (v4.8 · Job B): the user's preferred feeding count
  // (2–8, profile; LIMITS-validated) wins — e.g. a 3-meals-a-day lifter gets
  // 3 × ~52 g and no pre-sleep suggestion (that would add a 4th feeding).
  // Without a preference, auto-size by daily protein (3/4/5). The pre-sleep
  // dose rule is unchanged: offered ONLY when the structure already has ≥4
  // feedings — and the day's protein is reconstructed EXACTLY:
  //   count × perMeal + preSleep(when present) = daily protein (± rounding)
  // (the pre-sleep feeding is carved out of the day's total, not added on top
  // of it). PER-MEAL MINIMUM (derived, B3): 0.3 g/kg of the scaling weight —
  // between Moore 2009's near-maximal acute dose (~20 g ≈ 0.25 g/kg in ~80 kg
  // trained men) and Schoenfeld & Aragon 2018's practical target 0.4–0.55
  // g/kg/meal (echoed by Ruiz-Castellano 2021 and the ISSN 2026 stand);
  // Areta 2013's 8 × 10 g pattern (0.125 g/kg) was the WORST acute arm.
  // Below it an HONESTY note fires: what the evidence actually claims is
  // daily total PRIMARY (Hudson 2020 distribution review; Schoenfeld 2013
  // timing meta — no longitudinal difference once totals match) with
  // distribution secondary (Areta 2013 acute MPS only). Non-blocking, no
  // grade penalty, no change to totals.
  const mealCount = p.mealsPerDay ?? (proteinG >= 210 ? 5 : proteinG <= 115 ? 3 : 4);
  const perMealMinG = Math.round(0.3 * pw);
  const preSleepG = mealCount >= 4 ? Math.min(40, Math.round(proteinG * 0.15)) : 0;
  const perMealG = Math.round((proteinG - preSleepG) / mealCount);
  // Fat floor scales with the LEAN REFERENCE weight (pw), not total body
  // weight — essential-fat needs track lean mass (matches macrosFromKcal's
  // contract; for BMI < 25 with no BF% reading, pw IS body weight).
  const train = macrosFromKcal(trainKcal, proteinG, pw);
  const rest = macrosFromKcal(restKcal, proteinG, pw);
  const scheduler = bfScheduler(p, weekly, absWeek, lastReviewWeek);
  const projection = revealProjection({
    sex: p.sex, bfPct: est.pct, weightKg, deficitKcal, disabled,
    goalBfPct: goal.target, goalSource: goal.source, fresh: est.fresh,
    direction: planDirection, goalReached: reached,
  });
  const weeklyAvg = round10((6 * trainKcal + restKcal) / 7);
  const fiberG = Math.min(45, Math.max(25, Math.round((14 * trainKcal) / 1000)));

  // which guard (if any) overrode the target's direction — §2.4 transparency
  let guardHold: string | null = null;
  if (disabled) {
    guardHold = "Safety flags (age < 18 / pregnancy / medical / ED history / BMI < 18.5) hold maintenance — the target cannot unlock a deficit.";
  } else if (leanGuard) {
    guardHold = `Lean guard: ${est.pct}% body fat is at/below the leanness floor (${leanFloor}%) — maintenance held, overriding the target.`;
  } else if (noProgress) {
    guardHold = "No-progress guard: the deficit is paused — the scale fell but your body-fat readings did not improve. Most likely the cut is costing lean mass or the readings drifted. Maintenance is held; re-measure body fat (same conditions), keep protein high and keep lifting.";
  } else if (aggressiveOn && muscle.action === "pause") {
    guardHold = muscle.note;
  } else if (mode === "aggressive-cut" && muscle.action === "soften") {
    guardHold = muscle.note;
  } else if (dietBreakHold) {
    guardHold = "Scheduled diet break (1 in 8 deficit weeks) — maintenance this week; the deficit clock pauses, it is not cancelled.";
  } else if (reached && mode !== "recomp-deficit") {
    guardHold = null;
  }

  const modeLabel =
    dietBreak ? "Diet break · maintenance"
    : mode === "aggressive-cut" ? `Aggressive cut · −${Math.round(-balancePct * 100)}% → ${goal.target}%`
    : aggressiveOn && muscle.action === "pause" ? "Maintenance · muscle guard"
    : mode === "recomp-deficit" ? `Recomp · deficit −${Math.round(-balancePct * 100)}% → ${goal.target}%`
    : mode === "lean-gain" ? (phase === "M12" || phase === "M1" ? "Maintenance" : "Lean gain")
    : waistGuard ? "Maintenance · waist guard"
    : leanGuard ? "Maintenance · lean guard"
    : noProgress ? "Maintenance · no-progress guard"
    : planDirection === "surplus" ? (phase === "M4" ? "Neural · small surplus" : phase === "M8" ? "Intensity · slight surplus" : "Recomp · maintenance")
    : phase === "M1" ? "Recomp · maintenance"
    : disabled ? "Maintenance"
    : phase === "M4" ? "Neural · small surplus"
    : phase === "M8" ? "Intensity · slight surplus"
    : "Recomp · maintenance";

  const dataQuality = dataQualityFor(p, weekly, absWeek, bf);
  const adherence = adherenceFor(weekly, absWeek, weeklyAvg);

  const notes: string[] = [];
  notes.push(
    tdeeSource === "adaptive"
      ? `TDEE ${round10(tdee)} kcal — learned from your ${adaptWeeks}-week weight trend${confidence === "high" ? " + logged intake" : " (assuming you follow the targets — prescribed intake is an adherence proxy)"}; equation seed ${round10(eqTdee)}. Updates move ≤5%/week so targets stay steady.`
      : `TDEE ${round10(eqTdee)} kcal — equation seed (${bf.pct != null ? "Katch-McArdle" : "Mifflin-St Jeor"} × ${p.activity}). Log weight weekly for 2–3 weeks and the app starts learning your real expenditure.`
  );
  if (goal.source === "user" && goal.valid) {
    notes.push(`Target body fat ${goal.target}% (your input) sets the direction: current estimate ${est.pct != null ? est.pct.toFixed(1) : "?"}% → ${planDirection === "deficit" ? "deficit" : planDirection === "surplus" ? "maintenance/surplus" : planDirection === "maintenance" ? "maintenance (at/near target)" : "maintenance until a fresh reading exists"}. A direction, not a deadline.`);
    if (goal.warn) notes.push(goal.warn);
  } else if (!goal.valid && goal.error) {
    notes.push(`Target rejected: ${goal.error} The engine is running on the default ${goal.target}% instead — a dangerous goal is never silently clamped into a plan.`);
  } else {
    notes.push(`No target set — using the default ${goal.target}% (typical reveal midpoint for you). Set a target body fat in your profile (first screen) to steer the direction yourself.`);
  }
  if (est.lowConfidence) {
    notes.push(`Body-fat estimate ${est.pct?.toFixed(1)}% is BMI-based (LOW confidence — an estimate-of-an-estimate). It only routes you GENTLY; it never sizes an aggressive deficit and never feeds BMR or protein math. A tape reading replaces it the moment you log one.`);
  }
  if (bf.source === "tape" || est.source === "tape") {
    notes.push(`Body-fat estimate ${est.pct?.toFixed(1)}% auto-derived from your tape measurements (U.S. Navy equation, computed live from waist ${Math.round(bfTape?.waistCm ?? 0)} + neck ${Math.round(bfTape?.neckCm ?? 0)}${bfTape?.hipCm != null ? ` + hip ${Math.round(bfTape.hipCm)}` : ""} — ${bfTape?.formula ?? ""}). Carries the tape method's ±3–4% individual error; a stated % always outranks it; it is never stored as a reading.`);
  }
  if (tapeUnavailableReason) {
    notes.push(tapeUnavailableReason);
  }
  if (deficitKcal > 0) {
    notes.push(
      `Deficit sized for YOUR weight: ${Math.abs(targetRatePct).toFixed(2)}%/wk × ${Math.round(weightKg)} kg ≈ ${Math.round((Math.abs(targetRatePct) / 100) * weightKg * 1000)} g/wk ≈ ${round10(deficitKcal)} kcal/day at TDEE ${round10(tdee)} (${Math.round(-balancePct * 100)}%). The rate controller then corrects for metabolic adaptation — it does not assume the equation was right.`
    );
  }
  for (const c of sized.clamps) {
    notes.push(`Clamp active — ${c.name}: the rate target wanted ${c.wantedKcal} kcal/day, the clamp allows ${c.allowedKcal}. Reported, not hidden.`);
  }
  if (energyFloorActive) {
    notes.push(
      `Safety floor active: intake is floored near BMR × ${ENERGY_FLOOR_MULT} (≈${round10(floor)} kcal/day), so the effective deficit is ${Math.abs(effectiveRatePct).toFixed(2)}%/wk instead of the ${Math.abs(projectedRatePct).toFixed(2)}%/wk the rate target wanted. This is protective, not a bug — the controller works inside the floor.`
    );
  }
  if (reached) {
    notes.push(`Goal reached (two concordant readings at/below ${goal.target}% + tolerance): the engine holds maintenance. Recomposition continues — judge progress on waist, fat mass and strength; flat scale weight is not failure.`);
  }
  if (guardHold) notes.push(guardHold);
  if (p.disorderedEating) {
    notes.push(
      "Disordered-eating history flagged: no calorie deficit and no rate pressure are programmed. Targets sit at maintenance or a gentle lean-gain; please work with a clinician or dietitian on body-composition goals. The workouts are unchanged and safe to follow."
    );
  }
  if (mode === "recomp-deficit" || mode === "aggressive-cut") {
    notes.push("Your training is unchanged — the deficit is nutrition-only. High protein + lifting builds muscle while fat comes off; the taper softens the rate as you approach the target.");
    if (dietBreak) notes.push("Scheduled maintenance week (1 in 8): eases diet fatigue and may blunt metabolic adaptation (MATADOR, Byrne 2018; trial evidence is mixed — ICECAP, Peos 2021). The deficit resumes next week.");
  }
  if (aggressiveOn && !aggressiveRefusal.allowed) {
    notes.push(`Aggressive cut mode refused — ${aggressiveRefusal.guard} The standard engine applies instead (maintenance + clinician referral for the flags); the refusal is the guard that held, never silently overridden.`);
  }
  if (aggressiveActive) {
    // §10 honest disclosure — do not soften. v4.8 · Job H: names the
    // consented tier + L_MAX, and says plainly when a hard rail binds that
    // the tier buys no extra speed.
    notes.push(
      `Aggressive cut mode is ON — ${ACCEPTED_MUSCLE_LOSS_TIERS[acceptedTier].label} tier: accepted muscle loss ≤ ${acceptedTierLMaxPct}% of lean mass per week (${ACCEPTED_MUSCLE_LOSS_TIERS[acceptedTier].basis}). The deficit is the fastest your fat mass AND lean-mass math can defend — the constrained optimum (Alpert ceiling, Forbes partition bound, athlete rate cap, energy floor — the binding one is reported under “Clamp active”), never the fastest possible.${sized.clamps.length && sized.clamps[sized.clamps.length - 1].name !== undefined && bindingIsRail(sized) ? ` While a hard rail (not the partition bound) binds, the ${acceptedTier} tolerance buys NO extra speed — the rails never move.` : ""} It runs as a monitored closed loop: the ceiling SHRINKS as body fat falls, protein holds at the muscle-sparing dose while calories move, a maintenance refeed lands every ~8th deficit week, and the engine softens or pauses itself if lean mass trends down (guard thresholds scale with the tier's tolerance). Near an already-lean body this trades speed for muscle-preservation risk: expect fatigue and possible small dips in strength and hormonal markers. Educational tool — not medical advice; anyone with a medical condition, on medication, or with an eating-disorder history must be clinician-guided.`
    );
    notes.push(`Muscle preservation: ${muscle.note}`);
  } else if (aggressiveJourney) {
    notes.push("Aggressive cut mode ON: the mode engages whenever a fresh body-fat reading puts you clearly above your target (re-entry margin +2.5). Protein stays at the muscle-sparing dose throughout — including this maintenance hold — and the ceiling recomputes weekly from the latest readings.");
  }
  if (perMealG < perMealMinG) {
    notes.push(
      `Protein pacing honesty note: ${mealCount} feedings × ${perMealG} g sits below the ~${perMealMinG} g per-meal minimum for your scaling weight (0.3 g/kg/meal — between Moore 2009's near-maximal acute dose and the 0.4–0.55 g/kg/meal practical target; Areta 2013's smaller 10 g doses stimulated the least muscle protein synthesis acutely). What the evidence actually claims: the DAILY TOTAL is primary — matched-total comparisons show no longitudinal body-composition difference across feeding patterns (Hudson 2020 distribution review; Schoenfeld 2013 timing meta) — and per-meal distribution is secondary (acute MPS evidence only, extrapolation flagged). Non-blocking: totals, calories and the deficit do not change with meal count.`
    );
  }
  if (waistGuard) notes.push(`Waist guard: waist-to-height ${whtr!.toFixed(2)} > ${WHR_SURPLUS_GUARD} — the surplus is paused at maintenance until the waist comes down. Workouts unchanged.`);
  if (leanGuard) notes.push(
    `Lean guard: at ${est.pct}% body fat you are at/below the leanness floor (${leanFloor}%). Every phase holds MAINTENANCE — cutting below this range risks muscle and health, not the look. Keep protein high and keep lifting. Workouts unchanged.`
  );
  if (noProgress) notes.push(
    "No-progress guard: your last 12+ deficit weeks moved the scale down but not your body-fat readings — the engine pauses the deficit at maintenance. Judge progress on waist + fat mass + strength (flat weight is not failure; falling weight with no fat-loss is). Re-measure body fat under the same conditions; the deficit resumes only when the readings justify it."
  );
  if (mode === "lean-gain") notes.push("BMI < 18.5: no deficit is ever programmed; surplus phases run only without a high waist-to-height.");
  if (disabled && mode !== "lean-gain") notes.push("Deficit disabled (age < 18 / pregnancy / medical flag) — targets hold maintenance. Get professional guidance for body-composition changes.");
  if (scheduler.grade === "overdue" || scheduler.grade === "stale") notes.push(scheduler.note);
  if (est.pct != null && !est.fresh) notes.push(`Body-fat estimate (${est.pct}%) is over ${BF_FRESH_WEEKS} weeks old — log a fresh one so direction, rate and protein stay accurate; the deficit is not tightened on stale data.`);
  if (est.pct == null && whtr == null && !est.lowConfidence) notes.push("Add a waist measurement (or body-fat estimate) to enable goal-aware routing and the waist guard.");
  if (lastWeightWeek != null && absWeek - lastWeightWeek > 4) notes.push(`Your weight reading is ${absWeek - lastWeightWeek} weeks old — log this week's average so targets track your current body.`);
  if (WATER_ML_PER_KG * weightKg > WATER_CAP_ML) {
    notes.push(`Hydration anchor capped at ${WATER_CAP_ML / 1000} L (33 ml/kg would overshoot at your weight). Drink to thirst; add fluids for heat and sweat. Total water includes food — extreme volumes are not safer.`);
  }
  if (adherence && Math.abs(adherence.deltaPct) > 10) {
    notes.push(`Adherence check: your logged intake averages ${adherence.avgKcal} kcal vs a ${adherence.targetAvg} kcal target (${adherence.deltaPct > 0 ? "+" : ""}${adherence.deltaPct.toFixed(0)}%). The trend controller responds to the scale, but the first fix is usually the log — aim within ±10%.`);
  }
  if (cycle > 1) notes.push(`Year ${cycle}: the same split continues; rate targets auto-tighten for ${ta} training age (year-2 muscle gain is ~half of year-1). Progress now comes from load (double progression) and execution, not new exercises.`);

  return {
    phase, mode, modeLabel, dietBreak, deficitDisabled: disabled, balancePct,
    deficitPct: Math.max(0, -balancePct), deficitKcal: round10(deficitKcal),
    deficitClamps: sized.clamps,
    targetRatePct, projectedRatePct, effectiveRatePct,
    waistGuard, leanGuard, guardHold,
    tdee: round10(tdee), tdeeSource, tdeeConfidence: confidence, equationTdee: round10(eqTdee),
    weightKg, weightSource: lastWeightWeek != null ? "log" : "profile", weightWeek: lastWeightWeek,
    bfPct: bf.pct, bfSource: bf.source, bfFresh: bf.fresh,
    bfSmoothedPct: est.pct != null ? Math.round(est.pct * 10) / 10 : null,
    bfEstimateSource: est.source, bfLowConfidence: est.lowConfidence,
    bfTape, tapeUnavailableReason,
    acceptedTier, acceptedTierLMaxPct,
    whtr, ageUsed,
    train, rest,
    today: isRestDay ? rest : train,
    otherDay: isRestDay ? train : rest,
    weeklyAvg,
    fiber: `${fiberG}`, fiberG,
    proteinFloorG: Math.round(PROTEIN_FLOOR * pw),
    proteinBasis,
    proteinPerKg: Math.round((proteinG / pw) * 100) / 100,
    proteinPerKgLbm: lbm != null ? Math.round((proteinG / lbm) * 100) / 100 : null,
    meals: { count: mealCount, perMealG, perMealMinG, preSleepG },
    waterMl: Math.min(WATER_CAP_ML, Math.round((WATER_ML_PER_KG * weightKg) / 50) * 50),
    goalBfPct: goal.target,
    goalSource: goal.source,
    goalValid: goal.valid,
    goalWarn: goal.warn ?? null,
    goalError: goal.error ?? null,
    direction: planDirection,
    goalReached: reached,
    aggressive: aggressiveOn,
    aggressiveActive,
    muscleStatus: muscle,
    scheduler,
    projection,
    band,
    bandKg: { min: (band.minPct / 100) * weightKg, max: (band.maxPct / 100) * weightKg },
    trend: trend3 ? { slopeKgPerWk: trend3.slopeKgPerWk, slopePctPerWk: slopePct!, weeks: trend3.weeks } : null,
    adjustKcal: round10(adjustKcal),
    adjustSteps: ctrlNow.steps,
    adjustReason: ctrlNow.reason,
    energyFloorActive,
    energyFloor: round50(floor),
    dataQuality,
    adherence,
    notes,
  };
}

