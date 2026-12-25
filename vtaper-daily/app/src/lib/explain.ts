
/* ============================================================================
   WHY THESE NUMBERS — a pure, human-readable derivation of a FuelPlan.

   Production-grade nutrition is not a black box. Every calorie the app shows
   can be traced back to an input, an equation, and (once enough data exists)
   the user's own weight trend. This module turns the FuelPlan into that audit
   trail. No UI, no side effects — testable.
   ========================================================================== */

import type { Profile } from "./profile";
import {
  type FuelPlan,
  KCAL_PER_KG,
  ALPERT_KCAL_PER_KG_FM,
  ENERGY_FLOOR_MULT,
  PHASE_BALANCE,
  DEFICIT_PROTEIN,
  DEFICIT_PROTEIN_LBM,
  PROTEIN_FLOOR,
  PROTEIN_CAP,
  RECOMP_MAX_DEFICIT,
  RECOMP_MIN_DEFICIT,
  CUT_MAX_DEFICIT,
  FORBES_C_KG,
  LEAN_LOSS_TOLERANCE_PCT,
  AGGRESSIVE_RATE_CAP_PCT,
  MUSCLE_GUARD_SOFTEN,
  ACCEPTED_MUSCLE_LOSS_TIERS,
} from "./nutrition";

export type ExplainStep = {
  label: string;
  formula: string;
  result: string;
  note?: string;
};

const n0 = (x: number) => Math.round(x).toLocaleString("en-US");
const n1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
const n2 = (x: number) => (Math.round(x * 100) / 100).toFixed(2);
const signedPct = (x: number) => `${x >= 0 ? "+" : ""}${n2(x)}%`;

export function explainFuel(plan: FuelPlan, p: Profile): ExplainStep[] {
  const steps: ExplainStep[] = [];
  const bfText = plan.bfPct != null ? `${n1(plan.bfPct)}%` : "not provided";
  const lbm = plan.bfPct != null ? plan.weightKg * (1 - plan.bfPct / 100) : null;

  steps.push({
    label: "1 · Body weight used",
    formula: plan.weightSource === "log"
      ? `latest logged average (week ${plan.weightWeek})`
      : "onboarding weight (no weekly log yet)",
    result: `${n1(plan.weightKg)} kg`,
    note: plan.weightSource === "log"
      ? "Latest log supersedes onboarding — the whole calculation re-bases automatically."
      : "Log a weekly average in the Log tab; after 2–3 weeks the equation seed starts being replaced by your own data.",
  });

  steps.push({
    label: "2 · Body composition",
    formula: lbm != null
      ? plan.bfSource === "tape" && plan.bfTape
        ? `Navy tape (auto-derived): ${plan.bfTape.formula} → lean = ${n1(plan.weightKg)} kg × (1 − ${n1(plan.bfPct!)}%)`
        : `${n1(plan.weightKg)} kg × (1 − ${n1(plan.bfPct!)}%)`
      : plan.tapeUnavailableReason ?? "body-fat not provided",
    result: lbm != null ? `${n1(lbm)} kg lean mass` : "lean mass unavailable",
    note: lbm != null
      ? `Body-fat source: ${plan.bfSource === "log" ? "weekly log" : plan.bfSource === "tape" ? "tape tier — auto-derived live from the freshest waist+neck(±hip) inputs, never stored as a reading (±3–4% error model, ranks below any stated %)" : "profile"}${plan.bfFresh ? " (fresh)" : " (stale — re-log)"}. Lean mass INHERITS the body-fat error, so every downstream number carries it — which is why the adaptive layer must dominate after a few weeks of logs.`
      : "Optional, but it improves BMR (Katch-McArdle), protein scaling and goal-aware routing.",
  });

  steps.push({
    label: "3 · TARGET body-fat (the driver)",
    formula: plan.goalSource === "user"
      ? `your input ${n1(plan.goalBfPct)}% (validated against essential fat — ${p.sex === "male" ? "5" : "12"}% floor)`
      : `default ${n1(plan.goalBfPct)}% (sex-specific reveal midpoint — no user target set)`,
    result: `${n1(plan.goalBfPct)}% · current estimate ${plan.bfSmoothedPct != null ? `${n1(plan.bfSmoothedPct)}%` : "no data"} → ${plan.direction} direction${plan.goalReached ? " · GOAL REACHED (concordant readings)" : ""}`,
    note: plan.goalValid
      ? plan.goalWarn ?? "The target sets the direction of energy flow, never a deadline. Safety guards can override it — and say so when they do."
      : plan.goalError ?? "Target rejected — running on the default.",
  });

  const usingKatch = plan.bfPct != null;
  steps.push({
    label: "4 · Resting metabolism (BMR)",
    formula: usingKatch
      ? `Katch-McArdle: 370 + 21.6 × ${n1(lbm!)} kg lean`
      : `Mifflin-St Jeor: 10 × ${n1(plan.weightKg)} + 6.25 × ${n1(p.heightCm)} − 5 × ${plan.ageUsed} ${p.sex === "male" ? "+ 5" : "− 161"}`,
    result: `${n0(plan.equationTdee / p.activity)} kcal/day`,
    note: usingKatch
      ? "Katch-McArdle uses lean mass, so it is preferred whenever a body-fat estimate exists."
      : "Mifflin-St Jeor is the best population equation for most adults; it can still be >10% off for an individual — hence the adaptive layer.",
  });

  steps.push({
    label: "5 · Equation TDEE",
    formula: `BMR ${n0(plan.equationTdee / p.activity)} × activity ${p.activity}`,
    result: `${n0(plan.equationTdee)} kcal/day`,
    note: "The activity preset describes life OUTSIDE the fixed 6-day program — the program itself is already included.",
  });

  if (plan.tdeeSource === "adaptive") {
    steps.push({
      label: "6 · Learned TDEE (replaces the equation)",
      formula: `average intake − (weight trend × ${KCAL_PER_KG} ÷ 7)`,
      result: `${n0(plan.tdee)} kcal/day · ${plan.tdeeConfidence} confidence`,
      note: `Built from ${plan.trend ? `${plan.trend.weeks}-week` : "recent"} weight trend${plan.adherence ? ` + ${plan.adherence.weeks} weeks of logged intake` : " (prescribed intake used as adherence proxy)"}. Slew-limited to ≤5%/week.`,
    });
  } else {
    steps.push({
      label: "6 · Learned TDEE (not yet)",
      formula: "needs ≥2–3 weeks of weight logs spanning ≥2 weeks",
      result: "equation seed in use",
      note: "Once available, the learned TDEE absorbs metabolic adaptation and equation error automatically.",
    });
  }

  steps.push({
    label: "7 · Mode + guards",
    formula: plan.bfPct != null
      ? `estimate ${bfText} vs target ${n1(plan.goalBfPct)}%${plan.whtr != null ? ` · waist-to-height ${n2(plan.whtr)}` : ""}`
      : plan.whtr != null ? `waist-to-height ${n2(plan.whtr)}` : "no routing data",
    result: plan.modeLabel,
    note: plan.guardHold ?? (plan.mode === "recomp-deficit"
      ? "Deficit direction: training is unchanged; only fuel changes. Exits automatically on two concordant readings at/below the target (+tolerance), or when the lean guard holds."
      : plan.mode === "lean-gain"
        ? "Underweight guardrail: no deficit is ever programmed."
        : "Standard state: maintenance or the small building-phase surpluses, waist-guarded."),
  });

  steps.push({
    label: "8 · Target rate band",
    formula: "body-fat-aware band, tapered by distance to the target, % of body weight per week",
    result: `${signedPct(plan.band.minPct)} … ${signedPct(plan.band.maxPct)} /wk (target ${signedPct(plan.targetRatePct)})`,
    note: `At ${n1(plan.weightKg)} kg that is ${n2(plan.bandKg.min)} … ${n2(plan.bandKg.max)} kg/week. Higher body-fat → the faster (still muscle-sparing) end; never faster than 1.0%/wk; the band softens as the estimate approaches your ${n1(plan.goalBfPct)}% target${plan.bfFresh ? "" : " (stale estimate → capped, never tightened)"}.`,
  });

  if (plan.deficitKcal > 0) {
    steps.push({
      label: "9 · Deficit sized for this body",
      formula: `${n2(Math.abs(plan.targetRatePct))}% × ${n1(plan.weightKg)} kg × ${KCAL_PER_KG} ÷ 7`,
      result: `−${n0(plan.deficitKcal)} kcal/day = ${signedPct(plan.balancePct)} of TDEE`,
      note: plan.deficitClamps.length
        ? `Clamps that bound it: ${plan.deficitClamps.map((c) => `${c.name} (${c.wantedKcal} → ${c.allowedKcal} kcal)`).join("; ")}. Minimum meaningful deficit ≤${Math.round(RECOMP_MIN_DEFICIT * 100)}% of TDEE; recomp cap ≤${Math.round(RECOMP_MAX_DEFICIT * 100)}% (cut cap ≤${Math.round(CUT_MAX_DEFICIT * 100)}%). Silent clamping is a defect — every clamp reports itself.`
        : `Caps checked: recomp ≤${Math.round(RECOMP_MAX_DEFICIT * 100)}% of TDEE, rest day ≥ energy floor, and Alpert's fat-transfer ceiling (${ALPERT_KCAL_PER_KG_FM} kcal/kg fat mass/day) — none bound today.`,
    });
  } else if (plan.balancePct > 0) {
    steps.push({
      label: "9 · Surplus",
      formula: `building-phase balance ${signedPct(PHASE_BALANCE[plan.phase])}${plan.waistGuard ? " → clamped by waist guard" : ""}`,
      result: `+${n0(plan.balancePct * plan.tdee)} kcal/day`,
      note: "Surpluses are deliberately small and only run BELOW your target: muscle gain is rate-limited, and the waist guard protects the V-taper ratio.",
    });
  } else {
    steps.push({
      label: "9 · Maintenance",
      formula: plan.dietBreak ? "diet-break week (1 in 8 deficit weeks)" : "state-driven maintenance (at/near target, guard-held, or no routing data)",
      result: `${n0(plan.tdee)} kcal/day`,
      note: plan.dietBreak ? "Scheduled diet break."
        : plan.goalReached ? "Goal reached: recomposition continues at maintenance — judged on waist + fat mass + strength, not the scale."
        : plan.leanGuard ? "Lean guard: at/below the leanness floor — maintenance held in EVERY phase to protect muscle and health."
        : "Recomp state: weight stable while the waist trends down.",
    });
  }

  if (plan.aggressiveActive) {
    // §2 transparency: the constrained optimum + WHICH constraint bound, and
    // the §5 muscle-preservation trend — the two audit steps unique to the
    // opt-in aggressive mode (standard plans keep exactly 16 steps).
    const fat = plan.projection.fatMassKg;
    const clamps = plan.deficitClamps.map((c) => `${c.name} (${c.wantedKcal} → ${c.allowedKcal})`).join("; ");
    steps.push({
      label: "9a · Aggressive ceiling — the constrained optimum",
      formula: `max rate subject to lean loss ≤ ${plan.acceptedTierLMaxPct}% of lean mass/wk (${ACCEPTED_MUSCLE_LOSS_TIERS[plan.acceptedTier].label} tier — ${ACCEPTED_MUSCLE_LOSS_TIERS[plan.acceptedTier].basis}) → deficit = min(Alpert ${ALPERT_KCAL_PER_KG_FM}·FM, Forbes partition bound, rate cap ${AGGRESSIVE_RATE_CAP_PCT}%/wk, energy floor)`,
      result: `−${n0(plan.deficitKcal)} kcal/day · ${signedPct(plan.projectedRatePct)}/wk${plan.deficitClamps.length ? ` · binding: ${clamps}` : " · no clamp reported"}${plan.acceptedTier !== "protective" && plan.deficitClamps.length && !plan.deficitClamps[plan.deficitClamps.length - 1].name.startsWith("Forbes partition bound") ? ` · a hard rail binds: the ${plan.acceptedTier} tier buys NO extra speed while it does` : ""}`,
      note: `Fat mass ${fat != null ? `${n1(fat)} kg` : "—"} × 68 kcal/day is the Alpert hard limit; the Forbes partition (${FORBES_C_KG} kg constant) bounds the deficit so the PROJECTED lean loss stays inside the tolerance — the leaner the body, the tighter it gets (the ceiling SHRINKS as the cut progresses). Every binding constraint above is reported with its magnitude; the desire (the athlete rate cap) is bounded by physics, never by appetite.`,
    });
    steps.push({
      label: "9b · Muscle preservation (the §5 guard)",
      formula: `lean-mass trend (8-week window) vs the partition-derived tolerance; erosion while the scale falls → soften ×${MUSCLE_GUARD_SOFTEN} or pause`,
      result: `${plan.muscleStatus.status} · lean trend ${plan.muscleStatus.leanKgPerWk != null ? `${n2(plan.muscleStatus.leanKgPerWk)} kg/wk` : "—"} vs tolerance ±${plan.muscleStatus.toleranceKgPerWk != null ? `${n2(plan.muscleStatus.toleranceKgPerWk)} kg/wk` : "—"} · action: ${plan.muscleStatus.action}`,
      note: plan.muscleStatus.note + " Fat vs lean — not just the scale — is what the aggressive mode watches; protein is never the adjustment variable.",
    });
  }

  steps.push({
    label: "10 · Stored-energy reserve + Alpert ceiling",
    formula: plan.projection.fatMassKg != null
      ? `fat mass ${n1(plan.projection.fatMassKg)} kg × ${KCAL_PER_KG} (reserve) · × ${ALPERT_KCAL_PER_KG_FM} (daily ceiling)`
      : "needs a body-fat reading",
    result: plan.projection.storedFatEnergyKcal != null
      ? `reserve ≈ ${n0(plan.projection.storedFatEnergyKcal)} kcal · ceiling ≈ ${n0(plan.projection.alpertCeilingKcal ?? 0)} kcal/day`
      : "unavailable",
    note: "FM × 7,700 is the TOTAL mobilizable reserve — context and projection ONLY. It is never divided by days and prescribed as intake. The Alpert ceiling caps any DAILY deficit at fat mass × 68 kcal/day: a lean body cannot fund a large deficit from fat and would burn lean mass instead.",
  });

  steps.push({
    label: "11 · Projection to the target",
    formula: plan.projection.targetWeightKg != null
      ? `target weight = lean ${n1(plan.projection.leanMassKg ?? 0)} kg ÷ (1 − ${n1(plan.goalBfPct)}%) — assumes lean mass PRESERVED (high protein + lifting)`
      : "needs a body-fat reading",
    result: plan.projection.weeksRange && plan.projection.state === "projecting"
      ? `fat to lose ≈ ${n1(plan.projection.fatToLoseKg ?? 0)} kg → ${plan.projection.weeksRange[0]}–${plan.projection.weeksRange[1]} weeks (est., ×${plan.projection.stale ? "1.8" : "1.4"} upper bound)`
      : plan.projection.state === "at-goal" || plan.projection.state === "revealed" ? "already at/below target" : "no countdown in this state",
    note: "The lean-preservation assumption behind target weight is an ASSUMPTION, not a prediction; lean mass inherits the body-fat error, so every downstream number carries it. An estimate and a direction — never a deadline.",
  });

  steps.push({
    label: "12 · Rate controller",
    formula: "3-week weight trend vs target band → ±5% TDEE per out-of-band week, ±15% cap, hold when in band",
    result: plan.adjustKcal === 0 ? "no adjustment yet" : `${plan.adjustKcal > 0 ? "+" : ""}${n0(plan.adjustKcal)} kcal/day (${plan.adjustSteps} steps)`,
    note: plan.adjustReason ?? "Needs 2–3 weeks of weight trend before it can act. It never changes protein. Resets only when the energy target genuinely changes — never on the calendar.",
  });

  steps.push({
    label: "13 · Energy floor",
    formula: `max(${p.sex === "male" ? "1500" : "1200"} kcal, BMR × ${ENERGY_FLOOR_MULT})`,
    result: `${n0(plan.energyFloor)} kcal/day${plan.energyFloorActive ? " · ACTIVE" : ""}`,
    note: plan.energyFloorActive
      ? `The floor is binding: effective rate ${signedPct(plan.effectiveRatePct)}/wk instead of ${signedPct(plan.projectedRatePct)}/wk. Protective by design.`
      : "Not binding — targets sit above the floor.",
  });

  steps.push({
    label: "14 · Protein",
    formula: plan.mode === "recomp-deficit"
      ? (plan.proteinBasis === "lbm"
        ? `deficit protein = ${DEFICIT_PROTEIN_LBM} g/kg lean mass (range 2.3–3.1), capped at 3.1 g/kg LBM`
        : `deficit protein = ${DEFICIT_PROTEIN} g/kg scaling weight (LBM reference)`) + ` · floor ${PROTEIN_FLOOR} g/kg`
      : `phase density × scaling weight, floor ${PROTEIN_FLOOR} / cap ${PROTEIN_CAP} g/kg`,
    result: `${n0(plan.today.p)} g/day = ${n2(plan.proteinPerKg)} g/kg ${plan.proteinBasis === "lbm" ? "lean" : "scaled"}`,
    note: `Never below ${plan.proteinFloorG} g/day. Spread over ${plan.meals.count} meals ≈ ${plan.meals.perMealG} g each (minimum ≈${plan.meals.perMealMinG} g)${plan.meals.preSleepG ? `; optional pre-sleep ${plan.meals.preSleepG} g` : ""}. Protein is held constant while calories move — a non-negotiable co-condition of any deficit.`,
  });

  steps.push({
    label: "15 · Fat, carbs, fiber",
    formula: "fat ≥0.6 g/kg scaling weight and ≈23% kcal; carbs fill the remainder; fiber 14 g/1000 kcal",
    result: `${n0(plan.today.f)} g fat · ${n0(plan.today.c)} g carbs · ${plan.fiberG} g fiber`,
    note: "Fat has a hormonal/absorption floor; carbs are the training variable and fill the remaining calories. kcal ≈ 4P + 4C + 9F verified every body, every week.",
  });

  steps.push({
    label: "16 · Data quality + measurement scheduler",
    formula: `completeness (inputs providable now) + calibration (learned with time) · body-fat interval ${plan.scheduler.intervalWeeks} wk`,
    result: `Grade ${plan.dataQuality.grade} (${plan.dataQuality.score}/100) · reading ${plan.scheduler.grade}${plan.scheduler.weeksOverdue > 0 ? `, ${plan.scheduler.weeksOverdue} wk overdue` : ""}`,
    note:
      (plan.dataQuality.missing.length
        ? `Actionable now: ${plan.dataQuality.missing.slice(0, 3).join("; ")}. `
        : "Actionable now: all providable inputs are present and fresh. ") +
      (plan.dataQuality.pending.length
        ? `Pending with time: ${plan.dataQuality.pending.join("; ")} — never counted against the score. `
        : "") +
      plan.scheduler.note,
  });

  return steps;
}

/* The parameter table shown in Rules → Method. Kept next to the explainer so
   the documentation and the engine cannot drift apart. */
export const NUTRITION_PARAMETERS: {
  group: "Required" | "Optional" | "Learned" | "Safety";
  name: string;
  role: string;
}[] = [
  { group: "Required", name: "Sex", role: "BMR equation constant (+5 / −161); sex-specific target floors (essential fat 5% ♂ / 12% ♀; reveal 12% ♂ / 21% ♀)" },
  { group: "Required", name: "Age", role: "BMR (−5 kcal/year); under-18 guardrail. Auto-ages with program years" },
  { group: "Required", name: "Height", role: "BMR; BMI guardrail; waist-to-height routing" },
  { group: "Required", name: "Body weight", role: "BMR; %BW rate targets; protein scaling; deficit kcal" },
  { group: "Required", name: "Activity preset", role: "TDEE = BMR × multiplier (1.35–1.8; the program is already included)" },
  { group: "Required", name: "Training age", role: "Rate-of-gain bands (novice / intermediate / advanced)" },
  { group: "Optional", name: "TARGET body-fat %", role: "The driver: sets the direction (deficit / maintenance / surplus) of the whole engine; validated against the sex-specific essential-fat floor; default = reveal midpoint. A preference, not a permission — guards override it and say so" },
  { group: "Optional", name: "Aggressive cut mode", role: "v4.7 OPT-IN toggle + informed consent: the fastest muscle-sparing cut (constrained optimum: Alpert ceiling, Forbes partition bound, taper-aware rate cap, energy floor — the binding constraint reported). Refused for every safety flag and any sub-essential-fat target; a muscle guard softens/pauses it on lean erosion; diet breaks + maintenance hold as standard" },
  { group: "Optional", name: "Accepted muscle loss (tier)", role: "v4.8 OPT-IN enum, aggressive-cut-only: the consented lean-loss tolerance — Protective 0.3% / Balanced 0.45% / Maximal 0.6% of lean mass per week. Scales the Forbes partition bound and the muscle-guard thresholds only; protein NEVER changes with it; every hard rail (energy floor, Alpert ceiling, 1%/wk cap, refusals, floors, cadences) is tier-invariant. When a rail binds, the tier buys no extra speed and the copy says so" },
  { group: "Optional", name: "Body-fat %", role: "Katch-McArdle BMR; lean-mass protein; BF-aware rate bands; goal-aware routing (median-smoothed; concordance before state changes)" },
  { group: "Optional", name: "Waist at navel", role: "Waist-to-height routing when BF is unknown/stale; surplus waist guard" },
  { group: "Optional", name: "Body-fat interval", role: "Weekly / biweekly / monthly re-measurement cadence (default monthly); the scheduler exposes due week + overdue nudge" },
  { group: "Learned", name: "Weekly average weight", role: "THE ground truth: adaptive TDEE, rate controller, re-baselining" },
  { group: "Learned", name: "Actual kcal intake", role: "Upgrades adaptive TDEE from medium to high confidence; adherence check" },
  { group: "Learned", name: "Body-fat re-estimates", role: "Keep routing, protein and the rate band honest; concordant pairs gate state changes; >12 weeks = stale" },
  { group: "Learned", name: "Profile review / sync stamp", role: "v4.8 Job G: the stated baseline is re-reviewed or synced from committed logs at an explicit act (profileSync.lastReviewWeek, default week 1). Stamps profile-sourced tape inputs; a synced body-fat keeps its SOURCE log week — adoption never restarts a freshness clock" },
  { group: "Optional", name: "Neck / hip tape", role: "auto-derives the U.S. Navy body-fat estimate every week from the freshest waist+neck (+hip ♀) across log then profile when no % is entered — computed live, never stored as a reading, never a manual button (v4.8 Job A). Ranks below any stated %; ±3–4% error model; stale waist → stale estimate" },
  { group: "Optional", name: "Meals per day", role: "Protein pacing split (2–8 feedings, or auto 3–5 by daily protein). Daily total is primary, distribution secondary (honesty note fires below 0.3 g/kg/meal); pacing never changes totals" },
  { group: "Safety", name: "Age <18 · pregnancy · medical flag · BMI <18.5 · ED history", role: "No deficit is ever programmed; maintenance or lean-gain instead" },
];

/* ENGINE CONSTANTS — every constant, its value, its source, its confidence
   and what it clamps (deliverable #2). Rendered in Rules → Method and used
   by the report. Confidence: HIGH = primary literature; MED = consensus /
   derived; LOW = estimate-of-an-estimate. */
export const ENGINE_CONSTANTS: {
  name: string;
  value: string;
  source: string;
  confidence: "HIGH" | "MED" | "LOW";
  clamps: string;
}[] = [
  { name: "KCAL_PER_KG (tissue)", value: "7,700 kcal/kg", source: "Wishnofsky 1958 (via Hall 2008 validation); adipose tissue ≈87% lipid — NOT pure fat (9,400)", confidence: "MED", clamps: "rate→kcal conversion, adaptive-TDEE inference; a static approximation — the controller closes the loop" },
  { name: "KCAL_PER_KG_FAT (pure)", value: "9,400 kcal/kg", source: "Atwater × lipid density", confidence: "MED", clamps: "context only — never used in sizing" },
  { name: "Alpert ceiling", value: "68 kcal/kg FM/day", source: "Alpert 2005 (~290 kJ/kg FM/day)", confidence: "HIGH", clamps: "any daily deficit (FM × 68); unit-tested. Standard mode: subsumed by the ≤1%/wk bands + lean-floor guard. AGGRESSIVE mode: a first-class binding candidate, reported with its magnitude" },
  { name: "Forbes partition constant", value: "C = 10.4 kg", source: "Forbes dynamic equation ΔFFM/ΔFM = C/FM (Forbes 1999; Hall 2004 Lancet computational model; Chow & Hall 2006 validation)", confidence: "MED", clamps: "the aggressive partition bound: lean share of weight change = C/(FM+C); projected lean loss ≤ tolerance sizes the maximum muscle-sparing deficit" },
  { name: "Lean-loss tolerance (L_max)", value: "0.3% of lean mass / wk", source: "muscle-preservation threshold: at/below the tape noise floor (±3.5% dominates weekly LBM deltas); anchored on Garthe 2011's slow-rate group (0.7%/wk preserved lean mass)", confidence: "MED", clamps: "the aggressive objective's constraint (max rate s.t. lean loss ≤ L_max) + the §5 muscle-guard de-escalation threshold" },
  { name: "Aggressive rate cap + taper", value: "1.0 %BW/wk; 0.75 at gap ≤ 6 or stale; 0.5 at gap ≤ 3", source: "Garthe 2011 (0.7%/wk preserved lean mass and performance; 1.4 did not); Helms 2014 (0.5–1.0%/wk for lean athletes)", confidence: "HIGH", clamps: "the aggressive band + the §4.5 taper (a fast band is never run into a lean body); never tightened on stale data" },
  { name: "Muscle guard (§5)", value: "soften ×0.75; pause beyond 2× tolerance", source: "app design (deterministic de-escalation from the lean-mass trend; protein never moves)", confidence: "MED", clamps: "lean erosion while the scale falls → soften, then pause the aggressive deficit; the guard is named" },
  { name: "Accepted-muscle-loss tiers", value: "L_MAX 0.3 / 0.45 / 0.6 % of lean mass per wk", source: "protective & maximal: the two measured Garthe 2011 arms (slow 0.7%/wk preserved lean, +2.1% LBM; fast 1.0±0.4%/wk, DEXA lean −0.2%±0.7% — its Forbes-projected tolerance ≈0.6%/wk); balanced: DESIGN interpolation between them (no third measured arm exists)", confidence: "MED", clamps: "the aggressive partition bound + the muscle-guard base only; tier-invariant: protein, rate cap 1.0%/wk, taper, energy floor, Alpert ceiling, refusals, floors, cadences, hold — all frozen rails" },
  { name: "Profile review interval", value: "12 weeks", source: "derived: at the 0.5–0.7%/wk standard band, body-fat change crosses the tape's ±3.5% individual error (Hodgdon–Beckett 1984) at ~10–12 wk → aligned to the BF freshness horizon", confidence: "MED", clamps: "review-due Log row + overdue Today banner (non-blocking; never grades, never tightens a deficit)" },
  { name: "Per-meal protein minimum", value: "0.3 g/kg scaling weight / meal", source: "derived between Moore 2009's near-maximal acute dose (~0.25 g/kg) and Schoenfeld & Aragon 2018's 0.4–0.55 g/kg/meal target; Areta 2013's 8×10 g arm was the weakest acutely", confidence: "MED", clamps: "the pacing honesty note (non-blocking; totals never change with meal count)" },
  { name: "Goal tolerance", value: "+1 %-point", source: "error model: Navy tape ±3–4% for individuals (Hodgdon–Beckett 1984)", confidence: "MED", clamps: "\"at target\" test + goal-reached concordance" },
  { name: "Goal re-entry margin", value: "+2.5 %-points", source: "asymmetric hysteresis sized by the same error model (§2.5/§6)", confidence: "MED", clamps: "maintenance→deficit re-entry; prevents mode flapping" },
  { name: "Essential-fat floors", value: "5% ♂ / 12% ♀", source: "physiological essential fat (ACSM/ACE reference ranges)", confidence: "HIGH", clamps: "TARGET validation (reject, with clinician note) + import clamp" },
  { name: "Leanness floor (guard)", value: "10% ♂ / 18% ♀", source: "reveal-range floor (practitioner consensus)", confidence: "MED", clamps: "deficit forbidden at/below — every week (generalized lean guard)" },
  { name: "Default target", value: "12% ♂ / 21% ♀", source: "reveal midpoint (practitioner consensus, not a measured threshold)", confidence: "MED", clamps: "the fallback target when none is set" },
  { name: "Deficit rate bands", value: "0.4–1.0 %BW/wk", source: "Garthe 2011 (0.7 preserved LBM; 1.4 did not), Helms 2014 (0.5–1%), Naddafha 2026", confidence: "HIGH", clamps: "rate band by adiposity; taper ≤3/≤6 points from target; stale capped at −0.6…−0.4" },
  { name: "Min meaningful deficit", value: "12% of TDEE", source: "recomp-mode floor (v4 synthesis)", confidence: "MED", clamps: "deficitToBalance lower bound" },
  { name: "Max deficit", value: "35% (recomp) / 30% (cut) of TDEE", source: "Longland 2016 used 40% under supervision; conservative app cap", confidence: "MED", clamps: "deficitToBalance upper bound" },
  { name: "Energy floor", value: "BMR × 1.05; 1500/1200 kcal absolute", source: "app safety standard (v4)", confidence: "MED", clamps: "rest-day headroom; train/rest kcal minimum" },
  { name: "Protein (deficit)", value: "2.3–3.1 g/kg FFM (2.7 anchor, 3.1 cap)", source: "Helms 2014; Refalo-Trexler-Helms 2025; ISSN 2026 (1.9–3.2)", confidence: "HIGH", clamps: "deficit protein; never moves when calories move" },
  { name: "Protein (floor/cap)", value: "1.6 / 2.6 g/kg scaled", source: "Morton 2018 (floor); app cap", confidence: "HIGH", clamps: "standard-mode protein range; lean-reference scaling in obesity" },
  { name: "Fat floor", value: "0.6 g/kg lean-reference weight", source: "app safety standard (v4.1 fix)", confidence: "MED", clamps: "macro split; essential-fat needs track lean mass" },
  { name: "Fiber", value: "14 g/1000 kcal (25–45 g)", source: "IOM adequate intake", confidence: "HIGH", clamps: "macro split" },
  { name: "Controller step / cap", value: "±5% TDEE per out-of-band week / ±15% cumulative", source: "app design (deterministic integral control)", confidence: "MED", clamps: "auto-calibration; uncapped memory, never resets on the calendar" },
  { name: "Adaptive-TDEE blend / slew", value: "0.5–0.75 blend; ±5%/wk slew; ±30% sanity clamp", source: "Trexler 2014 adaptive thermogenesis literature; app design", confidence: "MED", clamps: "learned TDEE vs equation seed" },
  { name: "Diet breaks", value: "1 maintenance week / 8 deficit weeks", source: "MATADOR (Byrne 2018); ICECAP (Peos 2021) — evidence mixed, honestly framed", confidence: "MED", clamps: "deficit cadence only" },
  { name: "Navy tape error", value: "±3–4% (individuals)", source: "Hodgdon–Beckett 1984 vs hydrostatic weighing", confidence: "HIGH", clamps: "tolerance bands, smoothing window, projection width (×1.4 fresh / ×1.8 stale)" },
  { name: "Deurenberg fallback", value: "1.2·BMI + 0.23·age − 10.8·sex − 5.4", source: "Deurenberg 1991; SEE ≈ 5–6% BF", confidence: "LOW", clamps: "routing ONLY, at BMI ≥ 30, gentle band (−0.5…−0.3) — never BMR/protein/aggressive deficits" },
  { name: "BF freshness horizon", value: "12 weeks", source: "app design (monthly re-log cadence × error model)", confidence: "MED", clamps: "stale routing, scheduler grade, projection widening" },
  { name: "BF smoothing window", value: "8 weeks (median)", source: "app design (§6: weekly noise is not a signal)", confidence: "MED", clamps: "the estimate that routes the engine" },
  { name: "Hydration", value: "33 ml/kg, capped 4 L", source: "EFSA/IOM adequate intakes ~2.0–3.7 L total water", confidence: "MED", clamps: "daily water anchor" },
];





