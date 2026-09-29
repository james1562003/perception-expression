#!/usr/bin/env node
/**
 * check_pacer.mjs — selftest for lib/shared/pacer.ts (READ assist pacing math).
 *
 * The pacer clock is the heartbeat of `pace:pacer` (sentence-highlight-only
 * guided reading) and its fold math also re-bases a playing VOICE sentence
 * onto the silent clock when the reader switches modes mid-flight — a wrong
 * fraction there is felt as a jumped/rewound highlight. This harness
 * transpiles pacer.ts with the repo's own typescript devDependency (the house
 * pattern of check_plan_mirror.mjs — no new deps, no build step) and pins:
 *
 *   · base      measured durMs wins; the words@wpm fallback and its floor
 *   · span      monotone in rate, floored, division-safe at rate → 0
 *   · fold      the elapsed FRACTION is the invariant across rate changes and
 *               the voice→pacer cut; clamped at both ends; idempotent at 1.0×
 *   · clamp     voice window ⊂ pacer envelope; both dials reachable in ≤30 steps
 *   · envelope  180 wpm × [0.5, 2.0] covers L2 careful reading .. L1 skimming
 *
 *   node tools/check_pacer.mjs        (npm run pacer:selftest)
 *
 * Exit 0 = PASS, 1 = a pinned invariant broke.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACER_TS = path.join(ROOT, "lib/shared/pacer.ts");

const compiled = ts.transpileModule(readFileSync(PACER_TS, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, strict: true },
  fileName: PACER_TS,
}).outputText;
const P = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

let fails = 0;
const ok = (name, cond) => {
  console.log(`  ${cond ? "ok  " : "FAIL"} ${name}`);
  if (!cond) fails += 1;
};
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

console.log("pacer.ts — base duration");
ok("measured durMs wins over words", P.pacerBaseMs(50, 4321) === 4321);
ok("words fallback = words×60000/180", P.pacerBaseMs(30, null) === 10_000);
ok("words fallback rounds", P.pacerBaseMs(7, null) === Math.round((7 * 60_000) / 180));
ok("0-word floor 500 ms", P.pacerBaseMs(0, null) === 500);
ok("durMs 0 is a measurement (not nullish)", P.pacerBaseMs(9, 0) === 0);

console.log("pacer.ts — lit span");
ok("span = base at 1.0×", P.pacerSpanMs(3000, 1) === 3000);
ok("span halves at 2.0×", P.pacerSpanMs(3000, 2) === 1500);
ok("span doubles at 0.5×", P.pacerSpanMs(3000, 0.5) === 6000);
ok("span floored at 250 ms", P.pacerSpanMs(100, 2) === 250);
ok("rate 0 is division-safe", Number.isFinite(P.pacerSpanMs(3000, 0)));
{
  let mono = true;
  for (let r = P.PACER_RATE_MIN; r < P.PACER_RATE_MAX - 1e-9; r += 0.05) {
    if (P.pacerSpanMs(9000, r + 0.05) > P.pacerSpanMs(9000, r)) mono = false;
  }
  ok("span monotone non-increasing in rate", mono);
}

console.log("pacer.ts — fold (rate change / voice→pacer cut)");
{
  // Fraction preservation over a grid of positions, spans and rate pairs.
  let preserved = true;
  let endsExact = true;
  for (const span of [250, 1333, 4000, 12_345]) {
    for (const pos of [0, span * 0.13, span * 0.5, span * 0.97, span]) {
      for (const r0 of [0.5, 0.8, 1, 1.25, 2]) {
        for (const r1 of [0.5, 0.8, 1, 1.25, 2]) {
          const base = Math.round(span * r0);
          const f = P.pacerFold(pos, span, base, r1);
          const fracBefore = span > 0 ? Math.min(1, pos / span) : 0;
          const fracAfter = f.spanMs > 0 ? f.posMs / f.spanMs : 0;
          if (!near(fracBefore, fracAfter, 1e-9)) preserved = false;
          if (pos === span && !near(f.posMs, f.spanMs, 1e-9)) endsExact = false;
          if (f.posMs < 0 || f.posMs > f.spanMs) preserved = false;
        }
      }
    }
  }
  ok("elapsed fraction preserved across every rate pair", preserved);
  ok("sentence end maps exactly onto the new end", endsExact);
}
ok("overshoot clamps to the new end", (() => {
  const f = P.pacerFold(9999, 4000, 4000, 1);
  return f.posMs === f.spanMs;
})());
ok("negative position clamps to 0", P.pacerFold(-50, 4000, 4000, 1).posMs === 0);
ok("degenerate span 0 → start of new span", P.pacerFold(10, 0, 3000, 1).posMs === 0);
ok("identity at unchanged rate", (() => {
  const f = P.pacerFold(1234, 4000, 4000, 1);
  return near(f.posMs, 1234, 0.51) && f.spanMs === 4000; // rounded to whole ms
})());
ok("voice→pacer cut: half-spoken sentence lights half the span", (() => {
  // A voice sentence at 1.0×: mediaPos/durMs is the fraction spoken; the cut
  // must land the pacer at the same fraction of the lit span.
  const durMs = 5200;
  const f = P.pacerFold(durMs / 2, durMs, durMs, 1);
  return near(f.posMs / f.spanMs, 0.5, 1e-9);
})());

console.log("pacer.ts — dial clamps & envelope");
ok("voice window inside pacer envelope",
  P.PACER_RATE_MIN < P.VOICE_RATE_MIN && P.VOICE_RATE_MAX < P.PACER_RATE_MAX);
ok("clamp voice low", P.clampAssistRate(0.1, false) === P.VOICE_RATE_MIN);
ok("clamp voice high", P.clampAssistRate(9, false) === P.VOICE_RATE_MAX);
ok("clamp pacer low", P.clampAssistRate(0.1, true) === P.PACER_RATE_MIN);
ok("clamp pacer high", P.clampAssistRate(9, true) === P.PACER_RATE_MAX);
ok("clamp passes in-range values through", P.clampAssistRate(1.1, true) === 1.1);
{
  const steps = (lo, hi, step) => Math.ceil((hi - lo) / step - 1e-9);
  ok("voice dial reachable in ≤30 steps", steps(P.VOICE_RATE_MIN, P.VOICE_RATE_MAX, P.VOICE_RATE_STEP) <= 30);
  ok("pacer dial reachable in ≤30 steps", steps(P.PACER_RATE_MIN, P.PACER_RATE_MAX, P.PACER_RATE_STEP) <= 30);
}
ok("pacer envelope covers L2 careful reading (≤120 wpm at min)",
  P.PACER_SILENT_WPM * P.PACER_RATE_MIN <= 120);
ok("pacer envelope covers L1 skimming (≥300 wpm at max)",
  P.PACER_SILENT_WPM * P.PACER_RATE_MAX >= 300);
ok("default 180 wpm sits between L2 (100–150) and L1 (≈238)",
  P.PACER_SILENT_WPM > 150 && P.PACER_SILENT_WPM < 238);

console.log(fails === 0 ? `SELFTEST PASS — pacer math pinned` : `SELFTEST FAIL — ${fails} case(s)`);
process.exit(fails === 0 ? 0 : 1);
