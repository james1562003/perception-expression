#!/usr/bin/env node

/* v4.9.0 · Job 2 — THE DETERMINISTIC SYNTHETIC 12-WEEK TRIAL.
   Generates a synthetic Body A, runs it through the FROZEN v4.8.1 engine,
   exports the calibration JSON (the exact artifact the Log → Backup button
   produces), attaches the reference measurement, and runs it through the
   Job 1 analyzer. NO randomness anywhere — every injection is a fixed,
   listed sequence, so the trial is reproducible to the byte (asserted).

   THE BODY (the decade-sim model, task text pinned): 100 kg / 30% BF male,
   178 cm, activity 1.5, novice. TRUE expenditure 7% below the equation
   (equations over-predict) with long-deficit suppression (>12 deficit
   weeks — latent here: a 12-week window never triggers it; recorded as a
   model property, not an outcome). Weight responds via 7,700 kcal/kg;
   lean partition 0.85 × the Forbes lean share while losing.

   THE USER (what the engine sees): a TAPE-ONLY profile — no stated body-fat
   % (the v4.8 tier story: most people do not know their body-fat %). Neck
   + waist from the onboarding tape at week-0 composition; the weekly log
   then carries waist+neck (a diligent tape user) from which the engine
   derives the live Navy estimate. The synthetic tape measurements are the
   EXACT INVERSE of the Navy formula applied to the TRUE simulated body
   composition — the tape tracks the truth with zero method bias except
   where the scenario deliberately injects error.

   SCENARIO H — honest adherence drift: eats and logs the SAME drifted
   intake (+12% of target in weeks 5–8, −8% in weeks 10–12); misses the
   week-9 tape re-measurement (a real re-measurement lapse).
   SCENARIO D — dishonest logging: eats the target EXACTLY but LOGS +12% in
   weeks 5–8 (a classic over-report); misses the weight log in weeks 3 and 7
   (a real scale lapse).
   BOTH — the week-6 tape measurement is +3.5 %-points above the true
   simulated BF (inside the ±3–4% Navy method error — must NOT trip
   criterion (c)). Reference: DEXA at week 6 = the true simulated BF at the
   end of week 6 (the concurrent-validity reference the criterion needs).

   SYNTHETIC ≠ PHYSIOLOGY (M4): this trial validates the PIPELINE —
   parsing, residual algebra, criterion scoring, determinism, and the
   separation of "log wrong" from "engine wrong". It is NOT evidence about
   human physiology; no confidence flag on any physiological constant is
   upgraded by it. */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeFieldStudy } from "./analyze-field-study.mjs";
import {
  fuelPlan, resolveMode, calibrationExport, FORBES_C_KG,
} from "../../tests/bundle.mjs";

export const TRIAL_VERSION = "1.0.0";

/* ---- the fixed synthetic clock: the export's generatedAt must be
   deterministic (the app's export stamps wall-clock time; the generator
   pins it so artifacts are byte-reproducible). Declared, not hidden. */
const SYNTH_EPOCH_MS = Date.UTC(2026, 11, 21, 0, 0, 0);

/* ---- scenario injections (fixed sequences, listed exhaustively) ---- */
export const SCENARIOS = {
  H: {
    id: "H",
    label: "honest adherence drift",
    intakeDrift: { 5: 1.12, 6: 1.12, 7: 1.12, 8: 1.12, 10: 0.92, 11: 0.92, 12: 0.92 },
    loggedDrift: null,            // honest: logs what was eaten
    missingWeightWeeks: [],       // scale used every week
    missingTapeWeeks: [9],        // the re-measurement lapse
    tapeErrorWeek: 6,             // +3.5 points above true BF
  },
  D: {
    id: "D",
    label: "dishonest logging",
    intakeDrift: null,            // eats the target exactly
    loggedDrift: { 5: 1.12, 6: 1.12, 7: 1.12, 8: 1.12 }, // logs +12% over what was eaten
    missingWeightWeeks: [3, 7],   // scale lapses
    missingTapeWeeks: [],
    tapeErrorWeek: 6,
  },
};

const TAPE_ERROR_PCT = 3.5;       // the injected week-6 tape measurement error
const WEEKS = 12;
const CM_PER_IN = 2.54;

/* The male Navy equation (bodyfat.ts): %BF = 86.010·log10(w−n) − 70.041·log10(h) + 36.76
   — inverted here so the synthetic tape EXACTLY tracks the true composition. */
function waistForBfPct(bfPct, neckCm, heightCm) {
  const h = heightCm / CM_PER_IN;
  const n = neckCm / CM_PER_IN;
  const diff = 10 ** ((bfPct - 36.76 + 70.041 * Math.log10(h)) / 86.010);
  return (n + diff) * CM_PER_IN;
}

/* One deterministic 12-week run. Returns the export-shaped file (with the
   reference metadata attached), the analyzer report, and recorded
   diagnostics (forward-plan evidence the export itself does not carry). */
export function runTrial(scenarioKey) {
  const S = SCENARIOS[scenarioKey];
  if (!S) throw new Error(`Unknown scenario ${scenarioKey}`);

  const heightCm = 178, neckCm = 40.0;
  const profile = {
    sex: "male", age: 30, heightCm, weightKg: 100, activity: 1.5,
    trainingAge: "novice",
    // TAPE-ONLY: no bodyFatPct — the live Navy estimate is the bf source
    neckCm, waistCm: Math.round(waistForBfPct(30, neckCm, heightCm) * 10) / 10,
  };

  let F = 30, L = 70;                        // the true body: 100 kg / 30% BF
  const weekly = {};
  let modeSince = null;
  const diagnostics = { adherenceNoteWeeks: [], modes: [], trueBfByWeek: {}, tapeLoggedByWeek: {}, weeklyLedger: [] };

  for (let w = 1; w <= WEEKS; w++) {
    const W = F + L;
    const mode = resolveMode(profile, W, null, modeSince, w, weekly);
    if (modeSince?.mode !== mode) {
      diagnostics.modes.push({ week: w, mode });
      modeSince = { mode, absWeek: w };
    }
    const plan = fuelPlan({ profile, absWeek: w, isRestDay: false, weekly, modeSince });

    /* the engine's own adherence check (logged vs target, trailing 4 weeks,
       |deltaPct| > 10) — recorded as the corroborating signal it is */
    if (plan.notes?.some((n) => n.includes("Adherence check"))) diagnostics.adherenceNoteWeeks.push(w);

    /* what is actually EATEN vs what is LOGGED */
    const target = plan.weeklyAvg;
    const eaten = S.intakeDrift ? target * (S.intakeDrift[w] ?? 1) : target;
    const loggedKcal = Math.round(S.loggedDrift ? target * (S.loggedDrift[w] ?? 1) : eaten);
    diagnostics.weeklyLedger.push({ week: w, target: Math.round(target * 100) / 100, eaten: Math.round(eaten), logged: loggedKcal });

    /* the true body (decade-sim model, task-pinned): expenditure 7% below
       the Katch-McArdle equation on TRUE lean mass, long-deficit
       suppression after >12 deficit weeks (latent in a 12-week window);
       7,700 kcal/kg; 0.85 × Forbes lean share while losing. */
    const eqNow = (370 + 21.6 * L) * profile.activity;
    const inDeficit = plan.balancePct < -0.02;
    const suppressed = inDeficit && modeSince && w - modeSince.absWeek > 12 ? 0.96 : 1;
    const trueTdee = eqNow * 0.93 * suppressed;
    const dW = (eaten - trueTdee) * 7 / 7700;
    if (dW < 0) {
      const leanShare = FORBES_C_KG / (FORBES_C_KG + Math.max(0.1, F));
      const dL = dW * leanShare * 0.85;
      L += dL; F = Math.max(3.5, F + dW - dL);
    } else {
      const dL = Math.min(0.02, Math.max(0, dW * 0.25 + 0.02));
      L += dL; F = Math.max(3.5, F + dW - dL);
    }

    /* the weekly log (end-of-week measurement convention, fixed): weight at
       0.1 kg scale precision; the tape (waist) inverse of the TRUE bf; the
       week-6 tape reads +3.5 points high; scenario lapses leave fields out. */
    const trueBf = (F / (F + L)) * 100;
    diagnostics.trueBfByWeek[w] = Math.round(trueBf * 100) / 100;
    const entry = { kcal: loggedKcal };
    if (!S.missingWeightWeeks.includes(w)) entry.weight = Math.round((F + L) * 10) / 10;
    if (!S.missingTapeWeeks.includes(w)) {
      const measuredBf = w === S.tapeErrorWeek ? trueBf + TAPE_ERROR_PCT : trueBf;
      entry.waist = Math.round(waistForBfPct(measuredBf, neckCm, heightCm) * 10) / 10;
      entry.neck = neckCm;
      diagnostics.tapeLoggedByWeek[w] = Math.round(measuredBf * 100) / 100;
    }
    weekly[String(w)] = entry;
  }

  /* the reference: DEXA at the end of week 6 = the TRUE simulated BF
     (rounded to measurement precision), concurrent with the tape error. */
  const trueBfW6 = Math.round(diagnostics.trueBfByWeek[6] * 10) / 10;

  /* the export — the frozen instrument, generated under the pinned clock. */
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...a) { super(a.length ? a : SYNTH_EPOCH_MS); }
    static now() { return SYNTH_EPOCH_MS; }
  };
  let file;
  try {
    file = calibrationExport({ profile, weekly, modeSince, profileSync: null });
  } finally {
    globalThis.Date = RealDate;
  }
  file.referenceBfPct = trueBfW6;
  file.referenceMethod = "DEXA";
  file.referenceWeek = 6;
  file.synthetic = {
    trial: "vtaper-synthetic-trial", version: TRIAL_VERSION, scenario: S.id,
    label: S.label, epoch: new RealDate(SYNTH_EPOCH_MS).toISOString(),
  };

  const { report } = analyzeFieldStudy(file);
  return { scenario: S, profile, weekly, file, report, diagnostics };
}

/* --------------------------------------------------------------- the CLI */

export function main(argv = process.argv.slice(2)) {
  const outDir = argv[0] ? resolve(argv[0]) : join(process.cwd(), "vtaper-synthetic-trial");
  mkdirSync(outDir, { recursive: true });
  const manifest = { generator: "app/scripts/make-synthetic-trial.mjs", command: `node app/scripts/make-synthetic-trial.mjs ${argv[0] ?? "vtaper-synthetic-trial"}`, trials: [] };
  for (const key of ["H", "D"]) {
    const t = runTrial(key);
    const dir = join(outDir, `scenario-${key}`);
    mkdirSync(dir, { recursive: true });
    const exportPath = join(dir, "vtaper-calibration.json");
    const reportPath = join(dir, "field-study-report.json");
    writeFileSync(exportPath, JSON.stringify(t.file, null, 2) + "\n");
    writeFileSync(reportPath, JSON.stringify(t.report, null, 2) + "\n");
    manifest.trials.push({
      scenario: key, label: t.scenario.label,
      export: exportPath, report: reportPath,
      criteria: Object.fromEntries(Object.entries(t.report.criteria).map(([k, v]) => [k, v.status])),
      adherenceNoteWeeks: t.diagnostics.adherenceNoteWeeks,
      weeklyLedger: t.diagnostics.weeklyLedger,
      trueBfByWeek: t.diagnostics.trueBfByWeek,
      tapeLoggedByWeek: t.diagnostics.tapeLoggedByWeek,
    });
    const flags = Object.entries(t.report.criteria).map(([k, v]) => `(${k}) ${v.status.toUpperCase()}`).join("  ");
    console.log(`Scenario ${key} (${t.scenario.label}) → ${dir}`);
    console.log(`  Criteria: ${flags}`);
    console.log(`  median |TDEE err| = ${t.report.criteria.b.medianAbsErrKcal ?? "n/a"} kcal/day; band-hit+corrected share = ${t.report.criteria.a.share ?? "n/a"}; tape max dev = ${t.report.criteria.c.maxAbsDeviationPct ?? "n/a"} pts`);
  }
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(`manifest.json → ${join(outDir, "manifest.json")}`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main());
}
