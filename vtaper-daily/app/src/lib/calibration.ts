
/* v4.8.1 · Job 2.1 — FIELD-CALIBRATION INSTRUMENTATION (strictly additive).
   A pure module that turns the app into a measuring instrument: for every
   logged week it emits what the ENGINE PREDICTED at that week (weekly-average
   kcal, the target rate band, the controller adjustment, the TDEE estimate
   with source + confidence, the body-fat value actually used and its source
   tier) next to what REALITY delivered (logged weight / intake / bf / waist)
   and the residual between them.

   Residual definition (hand-checkable, unit-tested):
     observed Δweight  = weight[w] − lastKnownWeight(before w)
     predicted Δweight = (logged kcal[w] − TDEE[w]) × 7 ÷ 7700  (kcal/kg adipose tissue)
     residual          = observed Δweight − predicted Δweight
   A residual is emitted ONLY when the week logs both weight and kcal (the
   two inputs the math needs); everything else stays null, never guessed.

   Purity: re-derives everything from stored inputs via the frozen engine
   (fuelPlan replays deterministically per week) — the same week always
   yields the same row; nothing is mutated, nothing is stored. No engine
   constant, tier, guard, ladder weight or confidence flag is touched. */

import { fuelPlan, type FuelPlan, type NutriMode } from "./nutrition";
import type { Profile, WeeklyEntry } from "./profile";
import { phaseForWeek, templateWeek, cycleOf } from "./planner";

export const CALIBRATION_KCAL_PER_KG = 7700; // re-exported name for the calculation ledger (Appendix C row)

export type CalibrationRow = {
  week: number;               // absolute program week
  year: number;
  templateWeek: number;
  phaseId: string;
  modeLabel: string;
  predicted: {
    weeklyAvgKcal: number;    // engine's weekly-average prescription
    bandMinPct: number;       // target rate band (signed %BW/wk)
    bandMaxPct: number;
    adjustKcal: number;       // controller adjustment applied that week (signed)
    adjustReason: string | null;
    tdee: number;             // TDEE the engine used
    tdeeSource: "equation" | "adaptive";
    tdeeConfidence: "low" | "medium" | "high";
    bfUsed: number | null;    // body-fat value the engine used
    bfSource: "log" | "profile" | "tape" | null;
    dataGrade: string;        // data-quality grade that week (A/B/C/D)
    dataScore: number;        // score/100 that week
  };
  outcome: {
    weightKg: number | null;
    kcal: number | null;       // logged avg daily intake
    bfPct: number | null;
    waistCm: number | null;
    neckCm: number | null;
    hipCm: number | null;
  };
  residual: {
    observedDeltaKg: number | null;   // weight[w] − previous known weight
    predictedDeltaKg: number | null; // from logged intake vs engine TDEE
    residualKg: number | null;       // observed − predicted
    inBand: boolean | null;          // observed weekly rate inside the predicted band
  } | null;
};

/** The instrument core — one row per logged week, in ascending week order. */
export function calibrationRows(args: {
  profile: Profile;
  weekly: Record<string, WeeklyEntry>;
  modeSince: { mode: NutriMode; absWeek: number } | null;
  profileSync?: { lastReviewWeek: number } | null;
}): CalibrationRow[] {
  const { profile, weekly, modeSince, profileSync } = args;
  const weeks = Object.keys(weekly)
    .map(Number)
    .filter((w) => Number.isFinite(w) && w >= 1)
    .sort((a, b) => a - b);
  if (!weeks.length) return [];

  const planFor = (w: number): FuelPlan =>
    fuelPlan({ profile, absWeek: w, isRestDay: false, weekly, modeSince, profileSync: profileSync ?? null });

  // previous known weight: the last logged weight strictly before w, or the
  // profile's stated baseline for the first logged week
  const prevWeight = (w: number): number | null => {
    const prior = weeks.filter((x) => x < w && weekly[x]?.weight != null);
    if (prior.length) return weekly[prior[prior.length - 1]]!.weight ?? null;
    return profile.weightKg;
  };

  const rows: CalibrationRow[] = [];
  for (const w of weeks) {
    const e = weekly[w] ?? {};
    const plan = planFor(w);
    const prevW = prevWeight(w);
    const hasBoth = e.weight != null && e.kcal != null && prevW != null;

    const observedDelta = hasBoth ? e.weight! - prevW! : null;
    const predictedDelta = hasBoth ? ((e.kcal! - plan.tdee) * 7) / CALIBRATION_KCAL_PER_KG : null;
    const residual = hasBoth ? observedDelta! - predictedDelta! : null;
    const observedRatePct =
      hasBoth && prevW! > 0 ? (observedDelta! / prevW!) * 100 : null;
    const inBand =
      observedRatePct != null
        ? observedRatePct >= plan.band.minPct && observedRatePct <= plan.band.maxPct
        : null;

    rows.push({
      week: w,
      year: cycleOf(w),
      templateWeek: templateWeek(w),
      phaseId: phaseForWeek(w).id,
      modeLabel: plan.modeLabel,
      predicted: {
        weeklyAvgKcal: plan.weeklyAvg,
        bandMinPct: plan.band.minPct,
        bandMaxPct: plan.band.maxPct,
        adjustKcal: plan.adjustKcal,
        adjustReason: plan.adjustReason,
        tdee: plan.tdee,
        tdeeSource: plan.tdeeSource,
        tdeeConfidence: plan.tdeeConfidence,
        bfUsed: plan.bfPct,
        bfSource: plan.bfSource,
        dataGrade: plan.dataQuality.grade,
        dataScore: plan.dataQuality.score,
      },
      outcome: {
        weightKg: e.weight ?? null,
        kcal: e.kcal ?? null,
        bfPct: e.bf ?? null,
        waistCm: e.waist ?? null,
        neckCm: e.neck ?? null,
        hipCm: e.hip ?? null,
      },
      residual: residual == null
        ? null
        : {
            observedDeltaKg: round3(observedDelta),
            predictedDeltaKg: round3(predictedDelta),
            residualKg: round3(residual),
            inBand,
          },
    });
  }
  return rows;
}

const round3 = (x: number | null) => (x == null ? null : Math.round(x * 1000) / 1000);

export type CalibrationSummary = {
  weeks: number;                    // weeks with a computable residual
  windowWeeks: number;              // weeks inspected (logged weeks in the last 8)
  meanAbsResidualKg: number | null; // mean |residual| kg/wk
  inBandShare: number | null;        // share of residual weeks landing inside the band
  tdeeDriftKcal: number | null;      // |tdee[first] − tdee[last]| of the window
  gradeTrend: string;               // "B→A" style sequence over the window
  honesty: string;                   // the fixed honesty line (no new claims)
};

/** The in-app review card's numbers — the last 8 logged weeks. */
export function calibrationSummary(args: {
  profile: Profile;
  weekly: Record<string, WeeklyEntry>;
  modeSince: { mode: NutriMode; absWeek: number } | null;
  profileSync?: { lastReviewWeek: number } | null;
}): CalibrationSummary {
  const rows = calibrationRows(args);
  const window = rows.slice(-8);
  const resRows = window.filter((r) => r.residual != null);
  const weeks = resRows.length;
  if (!weeks) {
    return {
      weeks: 0,
      windowWeeks: window.length,
      meanAbsResidualKg: null,
      inBandShare: null,
      tdeeDriftKcal: null,
      gradeTrend: window.length ? window.map((r) => r.predicted.dataGrade).join("→") : "",
      honesty: CALIBRATION_HONESTY,
    };
  }
  const meanAbs = resRows.reduce((s, r) => s + Math.abs(r.residual!.residualKg!), 0) / weeks;
  const inBand = resRows.filter((r) => r.residual!.inBand === true).length;
  const tdeeFirst = window[0]?.predicted.tdee ?? null;
  const tdeeLast = window[window.length - 1]?.predicted.tdee ?? null;
  return {
    weeks,
    windowWeeks: window.length,
    meanAbsResidualKg: Math.round(meanAbs * 1000) / 1000,
    inBandShare: Math.round((inBand / weeks) * 100) / 100,
    tdeeDriftKcal: tdeeFirst != null && tdeeLast != null ? Math.round(tdeeLast - tdeeFirst) : null,
    gradeTrend: window.map((r) => r.predicted.dataGrade).join("→"),
    honesty: CALIBRATION_HONESTY,
  };
}

export const CALIBRATION_HONESTY =
  "The engine is a controller, not a prophet — it steers from your logged trend, and residuals shrink as logs accumulate. One human is one data point: these numbers check the engine against you, not against a population.";

/** The JSON export artifact (Log → Backup card). Nothing here is stored — the
    file is generated on demand and carries its own shape marker. */
export function calibrationExport(args: {
  profile: Profile;
  weekly: Record<string, WeeklyEntry>;
  modeSince: { mode: NutriMode; absWeek: number } | null;
  profileSync?: { lastReviewWeek: number } | null;
}): { format: string; version: string; generatedAt: string; summary: CalibrationSummary; rows: CalibrationRow[] } {
  return {
    format: "vtaper-calibration",
    version: "5.2.2", // ship string — tracks the app version (the artifact's provenance marker; the math is frozen v4.8.1)
    generatedAt: new Date().toISOString(),
    summary: calibrationSummary(args),
    rows: calibrationRows(args),
  };
}
