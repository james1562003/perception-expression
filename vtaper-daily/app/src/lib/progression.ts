
/* ============================================================================
   DOUBLE-PROGRESSION ENGINE — how the SAME workout keeps working in year 2, 3
   and beyond without changing a single exercise or body-type rule.

   The template fixes exercise, set count, rep range, RIR and tempo. Load is
   the individual variable. The rule is standard double progression:
     • all working sets at the top of the rep range AND at/above the target RIR
       → add load (2.5–5%);
     • reps below the bottom of the range → reduce load ~5% and rebuild;
     • otherwise → add reps at the same load.
   A stall detector (3 sessions without rep/load progress) suggests a set
   addition or a variation swap instead of grinding.

   Year modifiers make the SAME template age well — GROWTH EDITION rules
   (v5.0; the neural-edition labels were retired in v5.0.1):
     Y1 Foundation  — RIR as written, rest as written
     Y2 Load        — RIR one step closer to failure (FLOOR 1), rest UNCHANGED
     Y3+ Peak       — RIR one full step closer (FLOOR 1), rest UNCHANGED
   Rest is NEVER reduced in any training year: longer rests trend slightly
   better for hypertrophy with no appreciable gain past ~90 s (Singer 2024),
   and trained-lifter strength wants >2 min (Grgic 2018) — cutting rest
   would only reduce stimulus quality per set. The year-tightened RIR
   rides the proximity-to-failure slope (Robinson 2024: hypertrophy rises
   as sets end closer to failure) with the conservative floor of 1 —
   failure itself is not required (Wu 2026: non-failure ≈ failure for size,
   better for strength). Progress comes from LOAD (double progression) and
   execution, not shorter rest or failure. These depend only on the program
   year (never on sex/weight/body fat), so the "same workout for every body"
   invariant is preserved.
   ========================================================================== */

import type { Exercise } from "./planner";

export type SetEntry = { kg: number; reps: number; rir: number };

export type RepPrescription = {
  sets: number;
  low: number;
  high: number;
  timed: boolean;       // duration-based (e.g. "2×20 s/side", "8 min")
  perSide: boolean;
  raw: string;
};

/** Parse "3×10–12", "2×20 s/side", "8 min", "3×8–10 / side". */
export function parsePrescription(sr: string): RepPrescription {
  const perSide = /\/\s*side|\/\s*leg/i.test(sr);
  const setMatch = sr.match(/^(\d+)\s*×\s*(.+)$/);
  if (!setMatch) {
    const min = sr.match(/^(\d+)\s*min$/i);
    return { sets: 1, low: 0, high: 0, timed: true, perSide, raw: sr };
  }
  const sets = parseInt(setMatch[1], 10);
  const rest = setMatch[2];
  if (/^\d+\s*(s|min)\b/i.test(rest)) {
    return { sets, low: 0, high: 0, timed: true, perSide, raw: sr };
  }
  const rm = rest.match(/^(\d+)(?:\s*[–-]\s*(\d+))?/);
  if (!rm) return { sets, low: 0, high: 0, timed: true, perSide, raw: sr };
  const low = parseInt(rm[1], 10);
  const high = rm[2] ? parseInt(rm[2], 10) : low;
  return { sets, low, high, timed: false, perSide, raw: sr };
}

/** Parse "2", "1–2", "≥4", "0–1" → a single target RIR. */
export function parseRir(rir: string): number {
  const cleaned = rir.replace(/≥/g, "").replace(/≤/g, "").trim();
  const m = cleaned.match(/^(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?/);
  if (!m) return 2;
  const a = parseFloat(m[1]);
  const b = m[2] ? parseFloat(m[2]) : a;
  return (a + b) / 2;
}

export type YearPrescription = {
  cycle: number;
  tier: "Foundation" | "Load" | "Peak" | "Mastery";
  label: string;
  rirShift: number;       // subtracted from the written RIR (closer to failure, FLOOR 1)
  restFactor: number;     // multiplier on rest seconds — ALWAYS 1 (rest is never cut; re-derived)
  note: string;
};

/** Year-only modifier. No profile input — same for every body.
    Growth edition: rest is never reduced (per-set stimulus quality); RIR tightens only to a floor of 1. */
export function yearPrescription(cycle: number): YearPrescription {
  const c = Math.max(1, Math.round(cycle));
  if (c <= 1) {
    return {
      cycle: 1, tier: "Foundation", label: "Y1 · Foundation",
      rirShift: 0, restFactor: 1,
      note: "Technique first: RIR and rest exactly as written. Add load only when every set reaches the top of its range at the target RIR. Rest is full as listed — never shortened.",
    };
  }
  if (c === 2) {
    return {
      cycle: 2, tier: "Load", label: "Y2 · Load",
      rirShift: 0.5, restFactor: 1,
      note: "Same exercises, sets and rest. RIR moves one step closer to failure (never below 1); double progression decides the load. Rest stays full — force quality, not metabolic fatigue. Year-2 gain is roughly half of year 1.",
    };
  }
  if (c === 3) {
    return {
      cycle: 3, tier: "Peak", label: "Y3 · Peak",
      rirShift: 1, restFactor: 1,
      note: "Same split and rest. RIR one full step closer (floor 1). Progress is now load and execution; if a lift stalls 3 sessions, take a variation week or an extra deload — never junk volume or shorter rest.",
    };
  }
  return {
    cycle: c, tier: "Mastery", label: `Y${c} · Mastery`,
    rirShift: 1, restFactor: 1,
    note: "Advanced training age: the season repeats, rate targets are those of an advanced lifter, rest stays full. Maintenance of technique, sleep and protein matters more than any new program.",
  };
}

/** Apply the year modifier to the written RIR string, preserving its shape.
    Growth floor: working-set RIR never drops below 1 (compounds never to
    failure — Robinson 2024 slope, Wu 2026 failure-not-required). */
export function adjustRir(rir: string, shift: number): string {
  if (shift <= 0) return rir;
  if (/≥/.test(rir)) return rir; // deload / safety floor — never tighten
  const base = parseRir(rir);
  const next = Math.max(1, base - shift);
  const low = Math.max(1, Math.floor(next));
  const high = Math.max(low, Math.ceil(base - 0.5));
  if (high <= low) return `${low}`;
  return shift >= 1 ? `${low}` : `${low}–${high}`;
}

/** Apply the year modifier to rest. "—" and text are left alone. */
export function adjustRest(rest: number | string, factor: number): number | string {
  if (typeof rest !== "number") return rest;
  if (factor === 1) return rest;
  return Math.max(15, Math.round((rest * factor) / 5) * 5);
}

export type NextSetSuggestion = {
  action: "start" | "load" | "reps" | "reduce" | "stall" | "timed";
  nextKg: number | null;
  targetReps: number | null;
  message: string;
};

const roundLoad = (kg: number) => {
  const step = kg >= 60 ? 5 : kg >= 20 ? 2.5 : 1;
  return Math.max(step, Math.round(kg / step) * step);
};

function avg(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

/**
 * Next-session suggestion from the last logged series.
 * `history` is optional: oldest → newest, each entry one session's sets.
 * Used only for the stall detector.
 */
export function suggestNext(args: {
  ex: Exercise;
  sets: SetEntry[];
  cycle: number;
  history?: SetEntry[][];
}): NextSetSuggestion {
  const { ex, sets, cycle, history = [] } = args;
  const rx = parsePrescription(ex.sr);
  const working = sets.filter((s) => Number.isFinite(s.kg) && Number.isFinite(s.reps) && s.kg > 0 && s.reps > 0);

  if (rx.timed) {
    // v5.0.1 — the only timed prescriptions left are the yielding holds
    // (Pallof + hold, side plank, stomach vacuum, DB farmer hold): the
    // waist-safeguard/grip isometric work. The overcoming-isometric advice
    // was retired with the neural overlay (zero overcoming isos ship).
    return {
      action: "timed",
      nextKg: null,
      targetReps: null,
      message: `Timed yielding hold — progress by adding 5–10 s (or a little load for the loaded holds) once ${ex.sr} feels steady. These are the waist-safeguard/grip holds: controlled, never max-intent pushes.`,
    };
  }
  if (working.length === 0) {
    return {
      action: "start",
      nextKg: null,
      targetReps: null,
      message: `No sets logged yet. Start at a load that leaves ${ex.rir} RIR on every set of ${rx.low}–${rx.high}.`,
    };
  }

  const topLoad = Math.max(...working.map((s) => s.kg));
  const topSets = working.filter((s) => s.kg >= topLoad * 0.98);
  const repsAtTop = avg(topSets.map((s) => s.reps));
  const minRir = Math.min(...topSets.map((s) => s.rir));
  const targetRir = Math.max(0, parseRir(ex.rir) - yearPrescription(cycle).rirShift);

  // Stall: last 3 sessions all at the same top load with no rep improvement.
  const recent = history.slice(-3);
  if (recent.length === 3) {
    const tops = recent.map((h) => {
      const w = h.filter((s) => s.kg > 0 && s.reps > 0);
      return w.length ? { kg: Math.max(...w.map((s) => s.kg)), reps: avg(w.filter((s) => s.kg >= Math.max(...w.map((x) => x.kg)) * 0.98).map((s) => s.reps)) } : null;
    });
    if (tops.every(Boolean) && tops[0] && tops[1] && tops[2]) {
      const sameLoad = Math.abs(tops[0].kg - tops[2].kg) < 0.01;
      const repGain = tops[2].reps - tops[0].reps;
      if (sameLoad && repGain <= 0 && minRir <= targetRir) {
        return {
          action: "stall",
          nextKg: topLoad,
          targetReps: Math.min(rx.high, Math.ceil(repsAtTop) + 1),
          message: `Stalled for ~3 sessions at ${topLoad} kg. Do NOT grind: add one set (max +2 for this exercise), take a deload, or rotate a variation for 2–3 weeks — then rebuild.`,
        };
      }
    }
  }

  if (repsAtTop >= rx.high - 0.01 && minRir >= targetRir) {
    // Guarantee at least one real increment: for small loads, +2.5% can round
    // back to the same number (e.g. 20 kg → 20.5 → 20), which would tell the
    // user to "add load: 20 → 20 kg". Always move up by at least one step.
    const step = topLoad >= 60 ? 5 : topLoad >= 20 ? 2.5 : 1;
    const nextKg = Math.max(roundLoad(topLoad * 1.025), topLoad + step);
    return {
      action: "load",
      nextKg,
      targetReps: rx.low,
      message: `Top of range at RIR ${minRir} (target ${targetRir}) → add load: ${topLoad} → ${nextKg} kg, rebuild from ${rx.low} reps.`,
    };
  }
  if (repsAtTop < rx.low) {
    const nextKg = roundLoad(topLoad * 0.95);
    return {
      action: "reduce",
      nextKg,
      targetReps: rx.low,
      message: `Below the rep range (${repsAtTop.toFixed(1)} < ${rx.low}) → reduce ~5% to ${nextKg} kg and rebuild quality reps.`,
    };
  }
  return {
    action: "reps",
    nextKg: topLoad,
    targetReps: Math.min(rx.high, Math.floor(repsAtTop) + 1),
    message: `Add reps at ${topLoad} kg: target ${Math.min(rx.high, Math.floor(repsAtTop) + 1)} reps per set, RIR ${targetRir}.`,
  };
}

/** Epley estimated 1RM — a trend metric, not a max attempt. */
export function e1rm(kg: number, reps: number): number {
  if (kg <= 0 || reps <= 0) return 0;
  return kg * (1 + reps / 30);
}

export function sessionTonnage(sets: SetEntry[]): number {
  return Math.round(sets.reduce((a, s) => a + (s.kg > 0 && s.reps > 0 ? s.kg * s.reps : 0), 0));
}

export const PROGRESSION_RULES: string[] = [
  "Double progression: work inside the written rep range. When ALL working sets hit the top of the range at the target RIR, add 2.5–5% load next session and rebuild from the bottom of the range. Compounds run 6–10 reps, isolations 8–15 — load is the main progress variable once the top of the range is reached at the target RIR.",
  "If reps fall below the bottom of the range, reduce ~5% and rebuild — do not shorten the range or cut rest.",
  "If the same load and reps repeat for ~3 sessions with RIR at/below target, STOP grinding: add one set (max +2 for that exercise), take a deload, or rotate a variation for 2–3 weeks.",
  "Timed sets are the yielding holds (Pallof, side plank, vacuum, farmer hold) — progress by duration (+5–10 s) or a little load on the loaded holds, never by max-intent pushing. Log them as timed sets.",
  "Year modifiers (year-only, never body-type): Y2 RIR one step closer to failure (floor 1); Y3+ one full step closer (floor 1) — riding the proximity-to-failure slope (Robinson 2024) while failure itself stays unnecessary (Wu 2026). REST IS NEVER REDUCED — the rest column is the stimulus budget in every training year (Singer 2024; Grgic 2018). Progress comes from load and execution, not shorter rest or training to failure.",
  "RIR is a skill. Estimate honestly: 2 RIR means you could have done ~2 clean reps. Compounds never go to failure (RIR 1 floor); isolations may end at RIR 0–1 (Wu 2026: failure is not required for growth). Logging every set is what makes the autoregulation work.",
  "Never add volume to 'make up' for a missed session. The plan's weekly dose already sits inside the 5–10 high-efficiency tier (Pelland 2026) — consistency beats compensation.",
  "Deloads are prescribed (weeks 4/8/12/19/25/30/36/42/48): dynamic sets halve, load −10–15%, RIR ≥4; the yielding holds halve their sets and durations — the waist safeguard and grip work continue. Warm-up unchanged.",
  "Year 1 e1RM rises fast; year 2 slows; year 3+ is maintenance-plus. Comparing your rate to year 1 is the fastest way to lose perspective.",
];





