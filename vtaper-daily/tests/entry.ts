
export * from "../app/src/lib/nutrition";
export * from "../app/src/lib/cycles";
export * from "../app/src/lib/profile";
export * from "../app/src/lib/bodyfat";
export {
  P, DAYS, DELOAD_WEEKS, phaseForWeek, phaseIndexForWeek, weekTypeFor, weekNoteFor,
  deloadSr, sessionSets, setsInSr, isMeasurementWeek,
  computedWeek, todayKey, ratioOf,
} from "../app/src/lib/planner";
export * from "../app/src/lib/warmup";
export * from "../app/src/lib/equipment"; // v5.1.0 · the equipment substitution system (pure labels)
export * from "../app/src/lib/equipmentFacts"; // v5.2.2 · the planner-derived equipment fact generator (pure labels)
export * from "../app/src/lib/temporal"; // v5.1.1 · the temporal reactivity clock (pure, DOM-free core)
export * from "../app/src/lib/coverage";
export * from "../app/src/lib/progression";
export * from "../app/src/lib/explain";
// store sanitizer (pure parts) — import contract tests (goal clamping etc.)
export { parseImport, clampGoalBfPct, sanitizeProfile } from "../app/src/lib/store";





// v4.8 · Jobs A/B/C/G/H — new pure surfaces
export * from "../app/src/lib/sync";
export * from "../app/src/lib/weeklyDraft";
// v4.8.1 · Job 2 — field-calibration instrumentation (pure)
export * from "../app/src/lib/calibration";

