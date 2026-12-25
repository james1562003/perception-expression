
/* v5.2.2 · JOB 1 — THE PLANNER-DERIVED EQUIPMENT TRUTH TABLE (M1: facts come
   from data, never from prose). This script derives, for every whitelist id
   1..26, the exact set of (phase, day, slot) that uses it, the distinct
   exercise names, the day set, and the live sr/rir/tempo/rest envelope —
   straight from planner.json + the shipped EX_EQUIPMENT map. It also computes
   the Core/Fallback/Optional/NOT USED/duplicate classification from actual
   slot usage and compares it to the shipped labels. NOTHING in the app is
   edited by this script — it is the audit's ground truth emitter.

   Usage: node app/scripts/derive-equipment-facts.mjs            (human table)
          node app/scripts/derive-equipment-facts.mjs --json      (machine JSON)
   Zero dependencies (node core only). */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const ROOT = join(APP, "..");
const planner = JSON.parse(readFileSync(join(APP, "src", "planner.json"), "utf8"));
const eqSrc = readFileSync(join(APP, "src", "lib", "equipment.ts"), "utf8");

/* EX_EQUIPMENT + the shipped labels, parsed from the module source (the
   audit must read the SHIPPED state, not a re-typed copy). */
const mapBlock = /export const EX_EQUIPMENT: Record<string, string> = \{([\s\S]*?)\n\};/.exec(eqSrc)?.[1] ?? "";
const EX_EQUIPMENT = Object.fromEntries([...mapBlock.matchAll(/"([^"]+)": "(\d+)"/g)].map((m) => [m[1], m[2]]));
const shippedUse = Object.fromEntries([...eqSrc.matchAll(/\{ id: "(\d+)", name: "([^"]+)", use: "([^"]+)"/g)].map((m) => [m[1], m[3]]));
const shippedNote = Object.fromEntries([...eqSrc.matchAll(/note: "([^"]+)",/g)].map((m) => [String(shippedUse ? "" : ""), m[1]]));
const NAMES = Object.fromEntries([...eqSrc.matchAll(/\{ id: "(\d+)", name: "([^"]+)", use: "([^"]+)"/g)].map((m) => [m[1], m[2]]));

const PHASES = planner.phases.map((p) => p.id);
const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];

/* derive: id -> per phase -> day -> [slots] */
const usage = {};
for (const id of Object.keys(NAMES).sort((a, b) => Number(a) - Number(b))) {
  usage[id] = { phases: {}, exercises: {}, allDays: new Set(), phaseCoverage: new Set() };
}
for (const ph of planner.phases) {
  for (const day of DAYS) {
    for (const ex of ph.days[day] ?? []) {
      const id = EX_EQUIPMENT[ex.ex];
      if (!id) continue; // bodyweight / no-equipment slot
      const u = usage[id];
      (u.phases[ph.id] ??= {})[day] ??= [];
      u.phases[ph.id][day].push(ex);
      u.phaseCoverage.add(ph.id);
      u.allDays.add(day);
      (u.exercises[ex.ex] ??= { days: new Set(), sr: new Set(), rir: new Set(), tempo: new Set(), rest: new Set() });
      u.exercises[ex.ex].days.add(day);
      u.exercises[ex.ex].sr.add(ex.sr);
      u.exercises[ex.ex].rir.add(ex.rir);
      u.exercises[ex.ex].tempo.add(ex.tempo);
      u.exercises[ex.ex].rest.add(String(ex.rest));
    }
  }
}

/* the whitelist's own no-slot role structure (fallback/optional/duplicate/
   unused) — carried as the input to classification, NOT planner-derivable. */
const NO_SLOT_ROLES = {
  "3": "fallback", "5": "optional", "6": "duplicate-of-#14", "8": "fallback",
  "9": "unused", "13": "fallback", "15": "duplicate-of-#1", "16": "unused",
  "18": "anchor-fallback", "19": "fallback", "25": "fallback",
};

function computedUse(id) {
  const u = usage[id];
  const slotBacked = u.phaseCoverage.size > 0;
  const everyPhase = u.phaseCoverage.size === PHASES.length;
  if (slotBacked && everyPhase) return "Core";
  if (NO_SLOT_ROLES[id]?.startsWith("duplicate")) return NO_SLOT_ROLES[id];
  if (slotBacked && !everyPhase) return `PARTIAL(${[...u.phaseCoverage].join("/")})`;
  const role = NO_SLOT_ROLES[id] ?? "unused";
  if (role === "fallback" || role === "anchor-fallback") return "Fallback";
  if (role === "optional") return "Optional";
  return "NOT USED";
}

const dayLabel = { MON: "Mon", TUE: "Tue", WED: "Wed", THU: "Thu", FRI: "Fri", SAT: "Sat" };

function clause(id) {
  const u = usage[id];
  if (u.phaseCoverage.size === 0) return null;
  /* per-exercise day rendering; phase-stable days unify, phase-varying annotate */
  const parts = [];
  for (const [ex, info] of Object.entries(u.exercises)) {
    const perPhase = {};
    for (const ph of PHASES) {
      const days = (u.phases[ph] ?? {})[Symbol.for("x")] ? null : null;
    }
    parts.push(ex);
  }
  return parts;
}

const out = [];
out.push("# PLANNER-DERIVED EQUIPMENT TRUTH TABLE (generated — do not hand-edit)");
out.push("");
for (const id of Object.keys(NAMES).sort((a, b) => Number(a) - Number(b))) {
  const u = usage[id];
  const name = NAMES[id];
  out.push(`## #${id} — ${name}`);
  if (u.phaseCoverage.size === 0) {
    out.push(`- SLOTS: none (no planner slot maps to #${id} in any mesocycle)`);
  } else {
    for (const [ex, info] of Object.entries(u.exercises)) {
      const dayStr = [...info.days].map((d) => dayLabel[d]).join(", ");
      out.push(`- slot: ${ex} · days: ${dayStr} · sr: ${[...info.sr].join(" / ")} · rir: ${[...info.rir].join(" / ")} · tempo: ${[...info.tempo].join(" / ")} · rest: ${[...info.rest].join(" / ")}`);
    }
    const perPhaseDays = PHASES.map((ph) => {
      const days = DAYS.filter((d) => (u.phases[ph] ?? {})[d]).map((d) => dayLabel[d]);
      return `${ph}:${days.join("+") || "none"}`;
    });
    out.push(`- phase coverage: ${perPhaseDays.join(" · ")}`);
    out.push(`- phase-stable: ${new Set(perPhaseDays).size === 1 ? "YES" : "NO"}`);
  }
  out.push(`- computed classification: ${computedUse(id)}${shippedUse[id] !== computedUse(id) ? `  **LABEL MISMATCH — shipped: ${shippedUse[id]}**` : ` (shipped label matches)`}`);
  out.push("");
}

/* also the exercise roster per day for cross-checking the C3 menu */
out.push("## PER-DAY EXERCISE ROSTER (planner, all phases shown where they differ)");
for (const day of DAYS) {
  out.push(`### ${day}`);
  for (const ph of planner.phases) {
    const exs = (ph.days[day] ?? []).map((e) => `${e.ex}[#${EX_EQUIPMENT[e.ex] ?? "—"}]`);
    out.push(`- ${ph.id}: ${exs.join(" · ")}`);
  }
  out.push("");
}

const text = out.join("\n");
if (process.argv.includes("--json")) {
  const j = { phases: PHASES, items: {} };
  for (const id of Object.keys(NAMES).sort((a, b) => Number(a) - Number(b))) {
    const u = usage[id];
    j.items[id] = {
      name: NAMES[id],
      shippedUse: shippedUse[id],
      computedUse: computedUse(id),
      labelMatches: shippedUse[id] === computedUse(id),
      slots: Object.fromEntries(Object.entries(u.exercises).map(([ex, info]) => [ex, {
        days: [...info.days], sr: [...info.sr], rir: [...info.rir], tempo: [...info.tempo], rest: [...info.rest],
      }])),
      phaseCoverage: [...u.phaseCoverage],
      perPhaseDays: Object.fromEntries(PHASES.map((ph) => [ph, DAYS.filter((d) => (u.phases[ph] ?? {})[d])])),
    };
  }
  process.stdout.write(JSON.stringify(j, null, 2));
} else {
  process.stdout.write(text + "\n");
}
