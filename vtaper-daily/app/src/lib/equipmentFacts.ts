"use client";

/* v5.2.2 · EQUIPMENT-NOTE INTEGRITY — THE SINGLE FACT GENERATOR.
   THE RULE (the pass's objective): one source of truth for facts. Every
   day / exercise / rep claim the product renders about a whitelist item is
   a rendering of the table this module derives from planner.json — no
   component, copy file, appendix row or test may hard-code one. The notes
   split into exactly two layers (M4):

   · FACTUAL — 100% generated here from the LIVE planner + the shipped
     EX_EQUIPMENT map (the frozen exercise→id mapping; never re-mapped):
     which (slot, days, rep-range) each item actually serves, in every
     mesocycle. Nothing in the factual layer is typed by hand.
   · RATIONALE — a short editorial string on the item (`rationale` in
     equipment.ts) anchored to the live edition's own reasoning (the
     long-length stretch selection, full ROM, machine-first stability, the
     proximity-to-failure policy, the A6/C10 lumbar-shear rules) and, where
     a trial is named, one already in the project's ledger. Rationale may
     cite trial results; it may not state days, exercises, frequencies or
     prescription ranges — those are generated here or they do not appear.

   The classification (Core/Fallback/Optional/NOT USED/duplicate-of-#X) is
   COMPUTED from actual slot usage (a label is a fact too):
   Core = at least one slot in every mesocycle; the no-slot items carry the
   whitelist's own role structure (NO_SLOT_ROLES — fallback / optional /
   unused / duplicate, the pinned editorial input the planner cannot
   derive). #18 (the half rack) computes Fallback (the v5.2.2 drift
   audit: NO slot maps to the rack — the barbell RDL runs on #26's
   implements; the rack anchors #12's hip-thrust pain alternative — its
   v2.1 "Core: Thu barbell RDL" label was neural-era prose).

   The appendix "Use in this plan" column and the Equipment editor's "Why
   this was chosen" line BOTH render from this module (appendixCell /
   factualClause) — one generator, one format; the appendix is regenerated
   from it (app/scripts/gen-appendix-usage.mjs) and the engine suite's §79
   guards re-derive the facts INDEPENDENTLY from planner.json and compare.

   Frozen: planner.json (byte-guarded elsewhere), the 26 canonical names,
   the 35-slot EX_EQUIPMENT mapping, every training value. THE WALL: no
   engine imports this module; it is labels-only. */

import raw from "@/planner.json";
import { EQUIPMENT, EX_EQUIPMENT } from "./equipment";

const P = raw as unknown as {
  phases: { id: string; days: Record<string, { ex: string; sr: string }[]> }[];
};

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
const DAY_LABEL: Record<string, string> = {
  MON: "Mon", TUE: "Tue", WED: "Wed", THU: "Thu", FRI: "Fri", SAT: "Sat",
};

/* The whitelist's own role structure for the items no planner slot maps to
   (the classification input that is structure, not planner data — pinned,
   commented, and audited against the appendix's own taxonomy). */
export const NO_SLOT_ROLES: Record<string, "fallback" | "optional" | "unused" | string> = {
  "3": "fallback",   // machine-crunch pain alternative (#22)
  "5": "optional",   // permitted glute-med work — never prescribed
  "6": "duplicate-of-#14",
  "8": "fallback",   // seated-curl pain/plateau alternative (#1)
  "9": "unused",     // no slot; no fallback role
  "13": "fallback",  // chest-press pain alternative (#2)
  "15": "duplicate-of-#1",
  "16": "unused",    // leg-press function canonical on #20
  "18": "fallback",  // anchor of #12's hip-thrust pain alternative + barbell loading; no slot maps to the rack
  "19": "fallback",  // hack-squat pain alternative (#17)
  "25": "fallback",  // RDL pain alternative (#26's barbell RDL)
};

/** "3×6–10" → the rep-range "6–10"; duration prescriptions ("2×40 s/side",
    "8 min") carry no rep range → null. The range string is the planner's
    own text (en-dash preserved) — never re-typed arithmetic. */
function repRangeOf(sr: string): string | null {
  const m = /^(\d+)\s*×\s*([\d]+[–-][\d]+)\s*(?![^\d])/.exec(sr);
  if (m) return m[2];
  return null;
}

export type SlotFact = {
  ex: string;              // the frozen planner slot label, verbatim
  days: string[];          // the day labels it appears on (union across phases)
  repRanges: string[];     // the distinct rep ranges across phases, in phase order
};

export type ItemFacts = {
  id: string;
  hasSlots: boolean;
  slotCount: number;
  slots: SlotFact[];
  phaseCoverage: string[];  // the phases with ≥1 slot
  use: string;              // the computed classification
};

function derive(id: string): ItemFacts {
  const byEx = new Map<string, SlotFact & { daySet: Set<string> }>();
  const phaseCoverage = new Set<string>();
  for (const ph of P.phases) {
    for (const day of DAYS) {
      for (const ex of ph.days[day] ?? []) {
        if (EX_EQUIPMENT[ex.ex] !== id) continue;
        phaseCoverage.add(ph.id);
        let s = byEx.get(ex.ex);
        if (!s) { s = { ex: ex.ex, days: [], repRanges: [], daySet: new Set<string>() }; byEx.set(ex.ex, s); }
        if (!s.daySet.has(DAY_LABEL[day])) { s.daySet.add(DAY_LABEL[day]); s.days.push(DAY_LABEL[day]); }
        const r = repRangeOf(ex.sr);
        if (r && !s.repRanges.includes(r)) s.repRanges.push(r);
      }
    }
  }
  const slots = [...byEx.values()].map((s) => ({ ex: s.ex, days: s.days, repRanges: s.repRanges }));
  const hasSlots = slots.length > 0;
  let use: string;
  if (hasSlots && phaseCoverage.size === P.phases.length) {
    use = "Core";
  } else if (hasSlots) {
    use = `PARTIAL(${[...phaseCoverage].join("/")})`; // never shipped: the audit flag
  } else {
    const role = NO_SLOT_ROLES[id] ?? "unused";
    if (role === "duplicate-of-#14") use = "duplicate-of-#14";
    else if (role === "duplicate-of-#1") use = "duplicate-of-#1";
    else if (role.startsWith("duplicate")) use = role;
    else if (role === "fallback") use = "Fallback";
    else if (role === "optional") use = "Optional";
    else use = "NOT USED";
  }
  return { id, hasSlots, slotCount: slots.length, slots, phaseCoverage: [...phaseCoverage], use };
}

/* the derived table (pure — one pass over planner.json at module init) */
export const EQUIPMENT_FACTS: Record<string, ItemFacts> = Object.fromEntries(
  EQUIPMENT.map((e) => [e.id, derive(e.id)])
);

export function factsFor(id: string): ItemFacts {
  return EQUIPMENT_FACTS[id] ?? { id, hasSlots: false, slotCount: 0, slots: [], phaseCoverage: [], use: "NOT USED" };
}

/** the computed classification (Core / Fallback / Optional / NOT USED /
    duplicate-of-#X) — replaces the hand-written `use` field for good. */
export function computedUse(id: string): string {
  return factsFor(id).use;
}

/** THE FACTUAL CLAUSE — the generated "where the plan actually uses it"
    sentence: "<frozen slot label> (<days>; <rep ranges> reps)" per slot,
    joined by "; ". e.g. #24: "Incline Smith press 30° (Mon; 6–10 reps);
    Smith standing calf raise (Tue, Sat; 8–12 / 10–12 reps)". Items no slot
    maps to get the honest negative (the rationale carries their role). */
export function factualClause(id: string): string {
  const f = factsFor(id);
  if (!f.hasSlots) return "No planner slot maps to this item in any block.";
  return f.slots
    .map((s) => {
      const reps = s.repRanges.length ? `; ${s.repRanges.join(" / ")} reps` : "";
      return `${s.ex} (${s.days.join(", ")}${reps})`;
    })
    .join("; ");
}

/* The appendix "Use in this plan" cell — the SAME generated facts the
   editor renders, in the document's own label style. Tails are short
   EDITORIAL notes (no day / exercise / rep claims — asserted by the
   retired-rationale guard); they may name the whitelist's own roles and
   ledger trials. */
export const APPENDIX_TAILS: Record<string, string> = {
  "1": "(hip-flexed, long-length — Maeo 2021)",
  "2": "(machine-first; Muyor 2023 EMG)",
  "3": "machine-crunch pain alternative",
  "4": "",
  "5": "permitted but not required — no slot in any block; never prescribed",
  "6": "labeled fallback only",
  "7": "(rear delt)",
  "8": "seated-curl pain/plateau alternative (shorter muscle length — Maeo 2021)",
  "9": "no slot; the live press prescriptions run on the fixed-path machines solo-safe; the free-weight station adds nothing this edition needs",
  "10": "",
  "11": "(row function consolidated on #14)",
  "12": "(dedicated machine replaces the barbell + bench + rack setup)",
  "13": "chest-press pain/plateau alternative (iso-lateral variant of #2)",
  "14": "",
  "15": "labeled fallback only",
  "16": "no slot; the leg-press function is canonical on #20",
  "17": "(successor to the removed V-squat)",
  "18": "no slot maps to the rack — the barbell work runs on #26's implements; the rack anchors barbell loading and #12's hip-thrust pain alternative",
  "19": "hack-squat pain alternative (spine-unloaded)",
  "20": "",
  "21": "",
  "22": "(machine-first; the weekly volume cap is Vispute 2011)",
  "23": "(soleus — knee-flexed)",
  "24": "",
  "25": "RDL pain alternative (lumbar-friendly erector work)",
  "26": "",
};

/** the appendix cell: "<label><sep><content>" — Core/Fallback/Optional use
    ": ", NOT USED and the duplicates use " — ", exactly the v2.1 row style.
    Slot-backed content is the generated factual clause (+ editorial tail);
    no-slot content is the editorial tail alone. */
export function appendixCell(id: string): string {
  const use = computedUse(id);
  const sep = use === "NOT USED" || use.startsWith("duplicate-of") ? " — " : ": ";
  const f = factsFor(id);
  if (!f.hasSlots) return `${use}${sep}${APPENDIX_TAILS[id] ?? ""}`.trim();
  const tail = APPENDIX_TAILS[id] ?? "";
  return `${use}${sep}${factualClause(id)}${tail ? ` ${tail}` : ""}`;
}
