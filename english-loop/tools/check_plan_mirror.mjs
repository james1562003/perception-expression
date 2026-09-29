#!/usr/bin/env node
/**
 * check_plan_mirror.mjs — proves tools/week_plan.py and lib/shared/plan.ts agree.
 *
 * The plan exists in two places by necessity: TypeScript for the running app
 * (derived from live N on every request) and Python for the morning CLI +
 * offline artifacts. Both implement `L = 7 − d`, `K = floor(N / L)`, the same
 * measured-duration pricing and the same rounding, so this harness transpiles
 * plan.ts with the repo's own typescript devDependency (no new deps, no build
 * step), runs it against the same inputs, and diffs every field of the week
 * plan — for the live deck and for a ladder of deck sizes *derived from live N*
 * (never frozen at today's deck).
 *
 *   node tools/check_plan_mirror.mjs            # live N + derived ladder
 *   node tools/check_plan_mirror.mjs --date 2026-09-26
 *   npm run plan:check
 *
 * Exit 0 = the mirrors agree, 1 = drift (fix both sides, bump PLAN_VERSION).
 */
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PLAN_TS = path.join(ROOT, "lib/shared/plan.ts");
const DEFAULTS_TS = path.join(ROOT, "lib/shared/defaults.ts");
/** The master the app reads: sentences.txt, else the legacy JSONL. */
const CORPUS = ["data/corpus/sentences.txt", "data/corpus/spoken_chunks.jsonl"]
  .map((rel) => path.join(ROOT, rel))
  .find((p) => existsSync(p)) ?? path.join(ROOT, "data/corpus/sentences.txt");
const DURATIONS = path.join(ROOT, "data/corpus/audio_durations.json");
const CONFIG = path.join(ROOT, "data/corpus/drill_config.json");

const planMod = await loadPlanModule();

const args = process.argv.slice(2);
const dateArg = args.includes("--date") ? args[args.indexOf("--date") + 1] : undefined;
const quiet = args.includes("--quiet");

/**
 * Transpile plan.ts (+ the defaults module it imports) in memory and load it as
 * one ES module. A data: URL cannot resolve "./defaults", so the defaults source
 * is inlined as a prelude instead — no build step, no temp files, no new deps.
 */
function loadPlanModule() {
  const compile = (file) =>
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, strict: true },
      fileName: file,
    }).outputText;
  const prelude = compile(DEFAULTS_TS).replace(/^export\s+/gm, "");
  const body = compile(PLAN_TS).replace(/import\s*{[^}]*}\s*from\s*"\.\/defaults";?/g, "");
  const url = `data:text/javascript;base64,${Buffer.from(prelude + "\n" + body).toString("base64")}`;
  return import(url);
}

/** Run the python planner with --json (no writes) for a given corpus + date. */
function pythonPlan(extra = []) {
  const cmd = [path.join(ROOT, "tools/week_plan.py"), "--corpus", CORPUS,
    "--json", "--no-write", "--no-report", "--no-slices",
    ...(dateArg ? ["--date", dateArg] : []), ...extra];
  const res = spawnSync("python3", cmd, { encoding: "utf8", cwd: ROOT });
  if (res.status !== 0) throw new Error(`week_plan.py failed: ${res.stderr || res.stdout}`);
  return JSON.parse(res.stdout);
}

function deepDiff(a, b, at = "") {
  const out = [];
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return [`${at}: array vs ${typeof b}`];
    if (a.length !== b.length) out.push(`${at}: length ${a.length} ≠ ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) out.push(...deepDiff(a[i], b[i], `${at}[${i}]`));
    return out;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out.push(...deepDiff(a[k], b[k], at ? `${at}.${k}` : k));
    return out;
  }
  if (typeof a === "number" && typeof b === "number") {
    if (Math.abs(a - b) > 1e-9) out.push(`${at}: ${a} ≠ ${b}`);
    return out;
  }
  if (a !== b) out.push(`${at}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
  return out;
}

/** The python artifact carries CLI metadata the TS side does not produce. */
const PY_ONLY = new Set(["generatedAt", "tool"]);
const stripPy = (plan) => Object.fromEntries(Object.entries(plan).filter(([k]) => !PY_ONLY.has(k)));

const audioFileName = (text) => text.replace(/\//g, "-").replace(/\\/g, "-") + ".mp3";

const records = readFileSync(CORPUS, "utf8").split("\n").filter(Boolean).map((l) => {
  try {
    const r = JSON.parse(l);
    const text = r.text ?? "";
    return { text, words: Number.isInteger(r.words) && r.words > 0 ? r.words : text.split(/\s+/).filter(Boolean).length };
  } catch {
    return { text: l.trim(), words: l.split(/\s+/).filter(Boolean).length };
  }
});
const N = records.length;
const words = records.map((r) => r.words);

const cfg = existsSync(CONFIG) ? JSON.parse(readFileSync(CONFIG, "utf8")) : {};
const inputsCfg = {
  delaySecondsPerWord: cfg.delaySecondsPerWord ?? 0.05,
  sessionMinutes: cfg.sessionMinutes ?? 66,
  breakMinutes: cfg.breakMinutes ?? 6,
};

/** Measured durations, aligned to ranks by the pygame filename rule (null = miss). */
let durations = null;
let measurement = null;
if (existsSync(DURATIONS)) {
  const raw = JSON.parse(readFileSync(DURATIONS, "utf8"));
  const table = raw.durations || {};
  if (Object.keys(table).length) {
    durations = records.map((r) => {
      const s = table[audioFileName(r.text)];
      return typeof s === "number" && Number.isFinite(s) ? s : null;
    });
    measurement = {
      measuredAt: raw.measuredAt ?? "", method: raw.method ?? "unknown", store: raw.store ?? "",
      files: raw.files ?? Object.keys(table).length,
      totalSeconds: raw.totalSeconds ?? Object.values(table).reduce((a, b) => a + b, 0),
      missing: raw.missing ?? 0,
    };
  }
}

const anchor = dateArg ?? new Date().toISOString().slice(0, 10);
const [ay, am, ad] = anchor.split("-").map(Number);
const anchorDate = new Date(ay, am - 1, ad);

const failures = [];
const checks = [];

function compare(label, jsPlan, pyPlan) {
  const js = JSON.parse(JSON.stringify(jsPlan)); // normalize undefined → absent
  const diffs = deepDiff(js, stripPy(pyPlan));
  checks.push({ label, diffs });
  if (diffs.length) failures.push({ label, diffs });
}

// 1) live deck, exactly the inputs the app serves (words + measured durations when present)
compare(
  `live N=${N} · ${durations ? "measured audio" : "audio unmeasured"}`,
  planMod.weekPlan(N, anchorDate, { ...inputsCfg, words, durations, measurement }),
  pythonPlan(),
);

// 2) the structural re-flow path: synthetic deck sizes derived from live N
const structural = (w) => ({
  n: w.n, monday: w.monday, isoWeek: w.isoWeek, planVersion: w.planVersion,
  days: w.days.map((d) => ({
    date: d.date, weekday: d.weekday, d: d.d, loops: d.loops, slice: d.slice, toRank: d.toRank,
    plays: d.plays, shortfall: d.shortfall, sessions: d.sessions, recovery: d.recovery,
  })),
  coverage: w.coverage,
  totals: { plays: w.totals.plays, passesPerLine: w.totals.passesPerLine },
});
/** Deck sizes that stress the floor boundaries: small structural cases plus a
 * ladder derived from live N (never frozen at today's deck size). */
const ladder = [
  ...[0, 1, 5, 6, 7, 12, 13, 20, 42, 61],
  ...[N - 2, N - 1, N, N + 1, N + 2, Math.floor(N / 2), N * 2, N * 3 + 1].map((x) => Math.max(0, x)),
].filter((v, i, a) => a.indexOf(v) === i);
for (const m of ladder) {
  compare(
    `synthetic N=${m}`,
    structural(planMod.weekPlan(m, anchorDate, inputsCfg)),
    structural(pythonPlan(["--fake-n", String(m)])),
  );
}

// 3) regression: an all-null duration list must yield null estimates, never 0
{
  const ghost = planMod.weekPlan(N, anchorDate, { ...inputsCfg, words, durations: records.map(() => null) });
  const bad = ghost.days.some((d) => d.estAudioSec !== null || d.estWorkSec !== null || d.sessions !== null)
    || ghost.totals.estAudioSec !== null || ghost.totals.elapsedSec !== null;
  checks.push({ label: "unmeasured deck → null estimates (never 0)", diffs: bad ? ["invented minutes"] : [] });
  if (bad) failures.push({ label: "unmeasured deck → null estimates", diffs: ["a day or total was priced without a measurement"] });
}

if (!quiet) {
  console.log(`plan mirror check · anchor ${anchor} · planVersion ${planMod.PLAN_VERSION}`);
  for (const c of checks) console.log(`  ${c.diffs.length ? "FAIL" : "ok  "}  ${c.label}${c.diffs.length ? ` (${c.diffs.length} diffs)` : ""}`);
}
if (failures.length) {
  console.error("\nDRIFT between tools/week_plan.py and lib/shared/plan.ts:");
  for (const f of failures) {
    console.error(`  ${f.label}`);
    for (const d of f.diffs.slice(0, 12)) console.error(`    - ${d}`);
  }
  process.exit(1);
}
console.log(`\nPASS — ${checks.length} comparisons identical (live deck + ${checks.length - 1} synthetic sizes derived from N=${N})`);
