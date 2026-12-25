#!/usr/bin/env node

/* v4.9.0 · Job 1 — THE FIELD-STUDY INGESTION & ANALYSIS PIPELINE.
   A pure, zero-dependency Node 20+ analyzer (no network, no hidden state,
   NO Date.now()/clock in the scoring path — the same input file always
   yields a byte-identical report; asserted by the engine suite).

   INPUT: the EXACT artifact the v4.8.1 `src/lib/calibration.ts` export
   button produces — shape marker `vtaper-calibration` (fields parsed from
   that module, never re-invented):
     { format: "vtaper-calibration", version, generatedAt, summary, rows[] }
   Each row: { week, year, templateWeek, phaseId, modeLabel,
     predicted { weeklyAvgKcal, bandMinPct, bandMaxPct, adjustKcal,
                 adjustReason, tdee, tdeeSource, tdeeConfidence, bfUsed,
                 bfSource, dataGrade, dataScore },
     outcome  { weightKg, kcal, bfPct, waistCm, neckCm, hipCm },
     residual { observedDeltaKg, predictedDeltaKg, residualKg, inBand } | null }

   OPTIONAL METADATA (top level of the same file — absent in a standard
   export): `referenceBfPct` (a number, % body fat) + `referenceMethod`
   ("DEXA" | "4-site calipers") + optional informational `referenceWeek`.
   Absent → criterion (c) reports "not-assessed" — never a silent pass,
   never a fail. Present but invalid → a typed failure, not a crash.

   SCORING — the four criteria pre-registered in v15 §3.3, each operational:
   (a) Band-hit OR controller-correction. Computable week = a residual row
       (weight AND logged kcal). observedRate = Δweight ÷ prior weight × 100,
       where prior weight = weight − observedDelta (the export's own basis;
       cross-checked against the exported `inBand` flag per week). PASS-week
       = observedRate ∈ [bandMin, bandMax] inclusive, OR out-of-band with the
       controller opposing the deviation: too slow (rate > bandMax) requires
       the week's adjustKcal to be MORE NEGATIVE than the prior in-band value
       — the standing calibration, initialized to 0 before any in-band week
       exists, updated to that week's adjustKcal after each in-band week (a
       cumulative trim); too fast (rate < bandMin) requires adjustKcal above
       that baseline (a cumulative add). The reason string is read as the
       corroborating signal and recorded per week; when it names a step
       ("trimmed" / "added") whose direction disagrees with the delta, the
       disagreement is recorded as a finding — never silently accepted.
       Criterion passes at ≥70% PASS-weeks.
   (b) TDEE-vs-log consistency. Every residual week:
       impliedTDEE = loggedKcal − observedΔweight × 7700 ÷ 7; err = engine
       TDEE − impliedTDEE. Passes when median(|err|) ≤ 150 kcal/day (the
       MacroFactor ≈135 kcal anchor, Appendix A24; 7700 kcal/kg = Appendix A
       adipose-tissue constant).
   (c) Tape-vs-reference. Weeks whose bfSource tier is "tape": |bfUsed −
       referenceBfPct| ≤ 4.0 %-points for ALL of them → pass (±4 = the Navy
       ±3–4% individual error, Appendix A1). No reference → not-assessed.
   (d) Grade monotonicity. The exported dataScore series vs the running max:
       passes when no week falls more than the documented staleness
       allowance (7 points — the freshness weight a reading loses when it
       crosses the 12-week horizon) below the running max. The letter series
       is reported alongside.

   OUTPUT: field-study-report.json — pass/fail/not-assessed per criterion,
   the exact per-week residuals and errors, median |TDEE err|, the band-hit
   share, the grade series, and a one-paragraph human summary. Deterministic:
   same input → byte-identical output.

   Synthetic data validates THIS PIPELINE only (parsing, residual algebra,
   criterion scoring, determinism). It can never validate physiology — the
   strongest statement a synthetic run supports is "pipeline-validated;
   physiology pending n=1". */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const ANALYZER_VERSION = "1.0.0";

const KCAL_PER_KG_ADIPOSE = 7700;    // Appendix A — the adipose-tissue constant
const TDEE_TOLERANCE_KCAL = 150;     // Appendix A24 — MacroFactor ≈135 kcal anchor, rounded band
const TAPE_TOLERANCE_PCT = 4.0;      // Appendix A1 — Navy ±3–4% individual error
const GRADE_STALENESS_ALLOWANCE = 7; // the freshness weight lost when a reading goes stale (12-week horizon)
const BAND_HIT_SHARE_MIN = 0.7;      // criterion (a) threshold, pre-registered v15 §3.3

/* Deterministic number formatting for the report (never -0, never drift). */
const num = (x, d) => {
  const v = Math.round((x ?? 0) * 10 ** d) / 10 ** d;
  return v === 0 ? 0 : v; // normalize -0 → 0
};
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Typed failure — the analyzer never crashes on bad input. */
export class FieldStudyInputError extends Error {
  constructor(message) { super(message); this.name = "FieldStudyInputError"; }
}

/* ---------------------------------------------------------------- validation */

function validateFile(file) {
  if (file == null || typeof file !== "object" || Array.isArray(file))
    throw new FieldStudyInputError("The calibration file is not a JSON object.");
  if (file.format !== "vtaper-calibration")
    throw new FieldStudyInputError(
      `Missing shape marker "vtaper-calibration" (found ${JSON.stringify(file.format ?? null)}) — this analyzer reads the Log → Backup calibration export only.`);
  if (!Array.isArray(file.rows))
    throw new FieldStudyInputError("The export carries no rows[] array — regenerate it from Log → Backup.");
  if (!file.rows.length)
    throw new FieldStudyInputError("The export has zero logged weeks — nothing to analyze. Log weekly weeks first, then export.");
  const bad = file.rows.filter((r) => r == null || typeof r !== "object" || !Number.isFinite(r.week)
    || !r.predicted || typeof r.predicted !== "object");
  if (bad.length)
    throw new FieldStudyInputError(`${bad.length} row(s) lack the week/predicted block — the export shape was not produced by the app.`);

  const ref = file.referenceBfPct;
  if (ref != null && !(typeof ref === "number" && Number.isFinite(ref) && ref >= 3 && ref <= 60))
    throw new FieldStudyInputError(
      `referenceBfPct must be a number 3–60 (found ${JSON.stringify(ref)}) — remove it entirely to leave criterion (c) not-assessed.`);
  const method = file.referenceMethod;
  if (ref != null && method != null && typeof method !== "string")
    throw new FieldStudyInputError("referenceMethod must be a string (\"DEXA\" or \"4-site calipers\").");
}

/* ------------------------------------------------------------------- scoring */

export function analyzeFieldStudy(file) {
  validateFile(file);

  const rows = [...file.rows].sort((a, b) => a.week - b.week);
  const weeks = [];          // the per-week evidence table
  const crossCheckMismatches = [];
  const directionMismatches = [];
  let baselineAdj = 0;       // the standing calibration: 0 until the first in-band week, then that week's adjustKcal
  let passWeeks = 0, computableWeeks = 0, bandHitWeeks = 0;
  const tdeeErrs = [];
  let maxGradeDrop = 0;
  let runningMaxScore = -Infinity;
  const gradeSeries = [];
  const tapeDeviations = []; // only when a reference exists

  for (const r of rows) {
    const p = r.predicted ?? {};
    const o = r.outcome ?? {};
    const res = r.residual ?? null;
    const week = r.week;

    /* criterion (d) — the ladder never silently regresses a previously-earned
       grade beyond the staleness allowance */
    const score = p.dataScore ?? 0;
    gradeSeries.push(p.dataGrade ?? "?");
    if (Number.isFinite(score)) {
      const drop = runningMaxScore - score;
      if (drop > maxGradeDrop) maxGradeDrop = drop;
      if (score > runningMaxScore) runningMaxScore = score;
    }

    /* criterion (c) — tape-tier weeks vs the reference (when one exists) */
    if (file.referenceBfPct != null && p.bfSource === "tape" && p.bfUsed != null) {
      tapeDeviations.push({ week, deviationPct: p.bfUsed - file.referenceBfPct });
    }

    /* no residual → no computable rate or TDEE error (the export never
       guesses; neither does the analyzer) */
    if (!res || res.observedDeltaKg == null || o.kcal == null) {
      weeks.push({
        week, phaseId: r.phaseId ?? null, modeLabel: r.modeLabel ?? null,
        observedRatePct: null, inBand: null, residualKg: null,
        tdeeErrKcal: null, adjustKcal: p.adjustKcal ?? 0, adjustReason: p.adjustReason ?? null,
        grade: p.dataGrade ?? "?", score,
      });
      continue;
    }

    computableWeeks++;
    const priorWeight = (o.weightKg ?? 0) - res.observedDeltaKg; // the export's own Δ basis
    const observedRatePct = priorWeight > 0 ? (res.observedDeltaKg / priorWeight) * 100 : null;

    const bandMin = p.bandMinPct ?? -Infinity;
    const bandMax = p.bandMaxPct ?? Infinity;
    const inBand = observedRatePct != null && observedRatePct >= bandMin && observedRatePct <= bandMax;
    if (res.inBand != null && res.inBand !== inBand)
      crossCheckMismatches.push(`W${week}: recomputed inBand=${inBand} vs exported ${res.inBand}`);
    if (inBand) bandHitWeeks++;

    /* controller-correction branch — defined exactly (the pre-registered
       wording): out-of-band week whose deviation the controller opposes,
       measured against the PRIOR IN-BAND VALUE — the standing calibration
       (0 until the first in-band week, then that week's adjustKcal) */
    let correcting = false, correctionDir = "none";
    if (!inBand && observedRatePct != null) {
      const adj = p.adjustKcal ?? 0;
      const reason = p.adjustReason ?? "";
      if (observedRatePct > bandMax) {          // losing too slowly → needs a trim
        correcting = adj < baselineAdj;
        correctionDir = "trim-needed";
        if (reason.includes("trimmed") && !(adj < baselineAdj))
          directionMismatches.push(`W${week}: reason says "trimmed" but adjustKcal ${adj} is not below the in-band baseline ${baselineAdj}`);
      } else if (observedRatePct < bandMin) {   // losing too fast → needs an add
        correcting = adj > baselineAdj;
        correctionDir = "add-needed";
        if (reason.includes("added") && !(adj > baselineAdj))
          directionMismatches.push(`W${week}: reason says "added" but adjustKcal ${adj} is not above the in-band baseline ${baselineAdj}`);
      }
    }
    if (inBand || correcting) passWeeks++;
    if (inBand) baselineAdj = p.adjustKcal ?? 0; // the standing calibration after an in-band week

    /* criterion (b) — implied TDEE from the logged energy balance */
    const impliedTdee = o.kcal - (res.observedDeltaKg * KCAL_PER_KG_ADIPOSE) / 7;
    const tdeeErr = (p.tdee ?? 0) - impliedTdee;
    if (Number.isFinite(tdeeErr)) tdeeErrs.push(tdeeErr);

    weeks.push({
      week, phaseId: r.phaseId ?? null, modeLabel: r.modeLabel ?? null,
      observedRatePct: num(observedRatePct, 2),
      inBand, correcting, correctionDir, correctionBaselineAdj: num(baselineAdj, 0),
      residualKg: num(res.residualKg, 3),
      observedDeltaKg: num(res.observedDeltaKg, 3),
      loggedKcal: o.kcal ?? null, tdee: p.tdee ?? null,
      impliedTdee: num(impliedTdee, 0), tdeeErrKcal: num(tdeeErr, 0),
      adjustKcal: p.adjustKcal ?? 0,
      adjustReason: p.adjustReason ?? null,
      grade: p.dataGrade ?? "?", score,
    });
  }

  const bandHitShare = computableWeeks ? bandHitWeeks / computableWeeks : null;
  const passShare = computableWeeks ? passWeeks / computableWeeks : null;
  const medianAbsTdeeErr = tdeeErrs.length ? median(tdeeErrs.map(Math.abs)) : null;

  /* ---- criterion verdicts (operational, no judgment calls) ---- */
  const critA = computableWeeks
    ? { id: "band-hit-or-controller-correction",
        status: passShare >= BAND_HIT_SHARE_MIN ? "pass" : "fail",
        passWeeks, computableWeeks, share: num(passShare, 3),
        bandHitWeeks, bandHitShare: num(bandHitShare, 3),
        threshold: BAND_HIT_SHARE_MIN }
    : { id: "band-hit-or-controller-correction", status: "not-assessed",
        reason: "no week with a computable observed rate (weight + prior weight + logged kcal)" };

  const critB = tdeeErrs.length
    ? { id: "tdee-vs-log-consistency",
        status: medianAbsTdeeErr <= TDEE_TOLERANCE_KCAL ? "pass" : "fail",
        weeks: tdeeErrs.length, medianAbsErrKcal: num(medianAbsTdeeErr, 0),
        threshold: TDEE_TOLERANCE_KCAL }
    : { id: "tdee-vs-log-consistency", status: "not-assessed",
        reason: "no week with both weight and logged kcal" };

  let critC;
  if (file.referenceBfPct == null) {
    critC = { id: "tape-vs-reference", status: "not-assessed",
      reason: "no reference measurement in the file's metadata (referenceBfPct absent)",
      tapeWeeks: tapeDeviations.length };
  } else if (!tapeDeviations.length) {
    critC = { id: "tape-vs-reference", status: "not-assessed",
      reason: "reference present but no tape-tier week in the export (nothing to compare — never a vacuous pass)",
      referenceBfPct: file.referenceBfPct, referenceMethod: file.referenceMethod ?? null,
      tapeWeeks: 0 };
  } else {
    const worst = tapeDeviations.reduce((m, d) => Math.max(m, Math.abs(d.deviationPct)), 0);
    critC = { id: "tape-vs-reference",
      status: tapeDeviations.every((d) => Math.abs(d.deviationPct) <= TAPE_TOLERANCE_PCT) ? "pass" : "fail",
      referenceBfPct: file.referenceBfPct, referenceMethod: file.referenceMethod ?? null,
      referenceWeek: file.referenceWeek ?? null,
      tapeWeeks: tapeDeviations.length,
      maxAbsDeviationPct: num(worst, 2), tolerance: TAPE_TOLERANCE_PCT,
      deviations: tapeDeviations.map((d) => ({ week: d.week, deviationPct: num(d.deviationPct, 2) })) };
  }

  const critD = { id: "grade-monotonicity",
    status: maxGradeDrop <= GRADE_STALENESS_ALLOWANCE + 1e-9 ? "pass" : "fail",
    allowance: GRADE_STALENESS_ALLOWANCE,
    maxDrop: num(Math.max(0, maxGradeDrop), 0),
    gradeSeries: gradeSeries.join("→") };

  const report = {
    format: "vtaper-field-study-report",
    analyzerVersion: ANALYZER_VERSION,
    input: {
      format: file.format, version: file.version ?? null,
      generatedAt: file.generatedAt ?? null,   // echoed from the input — the analyzer adds no clock
      weeks: rows.length,
    },
    reference: file.referenceBfPct != null
      ? { bfPct: file.referenceBfPct, method: file.referenceMethod ?? null, week: file.referenceWeek ?? null }
      : null,
    criteria: { a: critA, b: critB, c: critC, d: critD },
    evidence: {
      weeks,
      medianAbsTdeeErrKcal: medianAbsTdeeErr == null ? null : num(medianAbsTdeeErr, 0),
      bandHitShare: bandHitShare == null ? null : num(bandHitShare, 3),
      crossCheckMismatches,
      directionMismatches,
    },
    summary: "",
  };
  report.summary = humanSummary(report);
  return { ok: true, report };
}

/* ----------------------------------------------------- the human paragraph */

function humanSummary(r) {
  const a = r.criteria.a, b = r.criteria.b, c = r.criteria.c, d = r.criteria.d;
  const fmt = (x) => (x && x.status === "pass" ? "PASS" : x && x.status === "fail" ? "FAIL" : "NOT ASSESSED");
  const weeksNote = `${r.input.weeks} logged week${r.input.weeks === 1 ? "" : "s"}`;
  const aDetail = a.status === "not-assessed"
    ? "no computable week"
    : `${a.passWeeks}/${a.computableWeeks} weeks in-band-or-corrected (${Math.round(a.share * 100)}%)`;
  const bDetail = b.status === "not-assessed"
    ? "no week with weight + intake"
    : `median |TDEE error| ${Math.round(b.medianAbsErrKcal)} kcal/day vs the ≤150 tolerance`;
  const cDetail = c.status === "not-assessed"
    ? "no reference measurement — not assessed (never a silent pass)"
    : `tape-tier max deviation ${c.maxAbsDeviationPct} points vs the ±4 tolerance`;
  const dDetail = `largest grade drop ${d.maxDrop} points (staleness allowance ${d.allowance})`;
  const verdict = [a, b, c, d].every((x) => x.status === "pass")
    ? "All four criteria pass"
    : [a, b, c, d].some((x) => x.status === "fail")
      ? "At least one criterion fails — a finding to record, not a defect to hide"
      : "Assessment incomplete (criteria not computable)";
  return `${verdict} on this ${weeksNote} export. (a) ${aDetail}; (b) ${bDetail}; (c) ${cDetail}; (d) ${dDetail}. The engine is a controller, not a prophet — residuals shrink as honest logs accumulate, and a synthetic or single-human run is one data point, not a population claim.`;
}

/* ------------------------------------------------------------------- the CLI */

export function main(argv = process.argv.slice(2)) {
  const [input, output] = argv;
  if (!input) {
    console.error("Usage: node scripts/analyze-field-study.mjs <vtaper-calibration.json> [field-study-report.json]");
    return 2;
  }
  let file;
  try {
    file = JSON.parse(readFileSync(resolve(input), "utf8"));
  } catch (e) {
    console.error(`Could not read/parse ${input}: ${e.message}`);
    return 1;
  }
  let result;
  try {
    result = analyzeFieldStudy(file);
  } catch (e) {
    if (e instanceof FieldStudyInputError) { console.error(`Input rejected: ${e.message}`); return 1; }
    throw e;
  }
  const outPath = output ? resolve(output) : join(dirname(resolve(input)), "field-study-report.json");
  writeFileSync(outPath, JSON.stringify(result.report, null, 2) + "\n");
  console.log(`field-study-report.json → ${outPath}`);
  console.log(result.report.summary);
  const flags = Object.entries(result.report.criteria).map(([k, v]) => `(${k}) ${v.status.toUpperCase()}`).join("  ");
  console.log(`Criteria: ${flags}`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main());
}
