
/* ============================================================================
   11-MUSCLE COVERAGE AUDIT — computed live from the training data.
   Taxonomy = the protocol's own Section B (11 groups, sub-components):
     shoulders · chest · back · biceps · triceps · forearms · abs/core ·
     glutes · quads · hamstrings · calves.
   Direct slot sets reproduce the audited protocol numbers exactly;
   indirect/synergist overlap is counted at 0.5 (fractional counting,
   Pelland et al. 2026 meta-regression — the 2026-issue Sports Medicine paper, pub. Dec 2025). Pure functions of the planner data —
   no profile input, same coverage for every body.
   ========================================================================== */

import { P, DAYS, setsInSr, type Phase, type Exercise } from "./planner";

export type Sub = { id: string; name: string };
export type MuscleGroup = { id: string; name: string; subs: Sub[]; note: string };

export const MUSCLE_GROUPS: MuscleGroup[] = [
  {
    id: "shoulders", name: "Shoulders", note: "Lateral + rear priority (the V-width); anterior managed via pressing overlap.",
    subs: [
      { id: "lateral", name: "Lateral delt" },
      { id: "rear", name: "Rear delt" },
      { id: "anterior", name: "Anterior delt" },
    ],
  },
  {
    id: "chest", name: "Chest", note: "Upper-chest shelf bias for the visual shoulder line.",
    subs: [
      { id: "upper", name: "Upper" },
      { id: "mid", name: "Mid" },
      { id: "lower", name: "Lower" },
    ],
  },
  {
    id: "back", name: "Back", note: "Lats (flare) + traps/rhomboids (thickness) + erectors — no loaded waist work.",
    subs: [
      { id: "lats", name: "Lats" },
      { id: "rows", name: "Mid-back / rhomboids" },
      { id: "traps", name: "Traps (upper + mid/lower)" },
      { id: "erectors", name: "Erectors" },
    ],
  },
  {
    id: "biceps", name: "Biceps", note: "Long head (stretch), short head, brachialis — all every phase.",
    subs: [
      { id: "long", name: "Long head" },
      { id: "short", name: "Short head" },
      { id: "brachialis", name: "Brachialis" },
    ],
  },
  {
    id: "triceps", name: "Triceps", note: "Overhead long-head stretch work + pushdown lateral/medial ≈ all 3 heads.",
    subs: [
      { id: "long", name: "Long head" },
      { id: "latmed", name: "Lateral / medial" },
    ],
  },
  {
    id: "forearms", name: "Forearms & grip", note: "Flexor/extensor balance for elbow health + loaded grip.",
    subs: [
      { id: "flexors", name: "Flexors" },
      { id: "extensors", name: "Extensors" },
      { id: "grip", name: "Grip" },
    ],
  },
  {
    id: "core", name: "Abs / core", note: "Rectus dynamic; obliques + TVA isometric ONLY — waist stays tight.",
    subs: [
      { id: "rectus", name: "Rectus abdominis" },
      { id: "obliques", name: "Obliques (anti-rotation)" },
      { id: "tva", name: "TVA (vacuum)" },
    ],
  },
  {
    id: "glutes", name: "Glutes", note: "Hip thrust + squat/hinge overlap — capped for posterior strength, not girth.",
    subs: [{ id: "direct", name: "Direct" }],
  },
  {
    id: "quads", name: "Quads", note: "Squat pattern + extension + press — capped below MAV (girth control).",
    subs: [{ id: "direct", name: "Direct" }],
  },
  {
    id: "hamstrings", name: "Hamstrings", note: "BOTH functions every week: knee flexion (curls) AND hip extension (RDL).",
    subs: [
      { id: "knee", name: "Knee flexion" },
      { id: "hipext", name: "Hip extension" },
    ],
  },
  {
    id: "calves", name: "Calves", note: "BOTH heads: gastroc (standing, knee-extended) + soleus (seated, knee-flexed), 3×/wk.",
    subs: [
      { id: "gastroc", name: "Gastrocnemius" },
      { id: "soleus", name: "Soleus" },
    ],
  },
];

type Target = { g: string; s: string; w: number }; // w: 1 direct, 0.5 indirect

/* Exercise → muscle targets. Matched on distinctive substrings so phase
   variants ("(light)", "(less assist)", "(weighted)") map identically. */
function targetsFor(ex: Exercise): Target[] {
  const n = ex.ex.toLowerCase();
  const has = (re: RegExp) => re.test(n);

  if (has(/mobility flow/)) return []; // mobility, not a working set
  if (has(/incline db press|incline smith press|low-to-high cable fly/))
    return [{ g: "chest", s: "upper", w: 1 }, { g: "shoulders", s: "anterior", w: 0.5 }];
  if (has(/flat db press|seated chest press/))
    return [{ g: "chest", s: "mid", w: 1 }, { g: "shoulders", s: "anterior", w: 0.5 }];
  if (has(/assisted dip/)) return [{ g: "chest", s: "lower", w: 1 }];
  if (has(/lat pulldown/)) return [{ g: "back", s: "lats", w: 1 }];
  if (has(/assisted chin-up/))
    return [{ g: "back", s: "lats", w: 1 }, { g: "biceps", s: "brachialis", w: 0.5 }];
  if (has(/chest-supported row|seated cable low row/))
    /* Rows also load the rear delt moderately (Franke 2015 EMG) — the
       original protocol counted this overlap at 0.5; restored so the
       effective-volume audit and the rear-delt trim floor are honest. */
    return [{ g: "back", s: "rows", w: 1 }, { g: "back", s: "lats", w: 0.5 }, { g: "shoulders", s: "rear", w: 0.5 }];
  if (has(/smith shrug/)) return [{ g: "back", s: "traps", w: 1 }];
  if (has(/db shrug/)) return [{ g: "back", s: "traps", w: 1 }];
  if (has(/cable face pull/))
    return [{ g: "back", s: "traps", w: 1 }, { g: "shoulders", s: "rear", w: 0.5 }];
  if (has(/barbell rdl/))
    return [{ g: "hamstrings", s: "hipext", w: 1 }, { g: "back", s: "erectors", w: 1 }, { g: "glutes", s: "direct", w: 0.5 }];
  if (has(/db rdl/))
    return [{ g: "hamstrings", s: "hipext", w: 1 }, { g: "back", s: "erectors", w: 1 }];
  if (has(/cable lateral raise|db lateral raise/)) return [{ g: "shoulders", s: "lateral", w: 1 }];
  if (has(/reverse pec-fly|cable rear-delt fly/)) return [{ g: "shoulders", s: "rear", w: 1 }];
  if (has(/cable front raise/)) return [{ g: "shoulders", s: "anterior", w: 1 }];
  if (has(/overhead cable ext/)) return [{ g: "triceps", s: "long", w: 1 }];
  if (has(/rope pushdown/)) return [{ g: "triceps", s: "latmed", w: 1 }];
  if (has(/incline db curl/)) return [{ g: "biceps", s: "long", w: 1 }];
  if (has(/seated bicep curl machine/)) return [{ g: "biceps", s: "short", w: 1 }];
  if (has(/cable curl/)) return [{ g: "biceps", s: "short", w: 1 }];
  if (has(/db hammer curl/)) return [{ g: "biceps", s: "brachialis", w: 1 }];
  if (has(/ez reverse curl/))
    return [{ g: "biceps", s: "brachialis", w: 1 }, { g: "forearms", s: "extensors", w: 1 }];
  if (has(/db reverse wrist curl/)) return [{ g: "forearms", s: "extensors", w: 1 }];
  if (has(/db wrist curl|cable wrist curl/)) return [{ g: "forearms", s: "flexors", w: 1 }];
  if (has(/db farmer hold/))
    return [{ g: "forearms", s: "flexors", w: 1 }, { g: "forearms", s: "grip", w: 1 }];
  if (has(/seated ab crunch|decline crunch|kneeling cable crunch/)) return [{ g: "core", s: "rectus", w: 1 }];
  if (has(/pallof|side plank/)) return [{ g: "core", s: "obliques", w: 1 }];
  if (has(/stomach vacuum/)) return [{ g: "core", s: "tva", w: 1 }];
  if (has(/hip thrust/)) return [{ g: "glutes", s: "direct", w: 1 }];
  if (has(/hack squat/))
    return [{ g: "quads", s: "direct", w: 1 }, { g: "glutes", s: "direct", w: 0.5 }];
  if (has(/45° leg press|leg press/))
    return [{ g: "quads", s: "direct", w: 1 }, { g: "glutes", s: "direct", w: 0.5 }];
  if (has(/leg extension/)) return [{ g: "quads", s: "direct", w: 1 }];
  if (has(/seated leg curl|kneeling plate-loaded leg curl/)) return [{ g: "hamstrings", s: "knee", w: 1 }];
  if (has(/smith standing calf/)) return [{ g: "calves", s: "gastroc", w: 1 }];
  if (has(/seated calf raise/)) return [{ g: "calves", s: "soleus", w: 1 }];
  return [];
}

export type CoverageCell = { direct: number; indirect: number; effective: number; days: number };
export type GroupCoverage = {
  group: MuscleGroup;
  subs: Record<string, CoverageCell>;
  total: CoverageCell;
  exercises: string[];
};

const cell = (): CoverageCell => ({ direct: 0, indirect: 0, effective: 0, days: 0 });
const add = (c: CoverageCell, sets: number, w: number) => {
  if (w >= 1) c.direct += sets;
  else c.indirect += sets * w;
  c.effective += sets * w;
};

/** Per-group coverage for one phase. Pure function of the planner data. */
export function coverageForPhase(phase: Phase): GroupCoverage[] {
  const byGroup = new Map<string, GroupCoverage>();
  for (const g of MUSCLE_GROUPS) {
    const subs: Record<string, CoverageCell> = {};
    g.subs.forEach((s) => (subs[s.id] = cell()));
    byGroup.set(g.id, { group: g, subs, total: cell(), exercises: [] });
  }
  const dayHits = new Map<string, Set<string>>(); // `${g}|${s}` → days with DIRECT work

  for (const d of DAYS) {
    for (const ex of phase.days[d] ?? []) {
      const sets = setsInSr(ex.sr);
      const ts = targetsFor(ex);
      for (const g of new Set(ts.map((t) => t.g))) {
        const gc = byGroup.get(g)!;
        if (!gc.exercises.includes(ex.ex)) gc.exercises.push(ex.ex);
      }
      for (const t of ts) {
        const gc = byGroup.get(t.g)!;
        add(gc.subs[t.s], sets, t.w);
        add(gc.total, sets, t.w);
        if (t.w >= 1) {
          const k = `${t.g}|${t.s}`;
          if (!dayHits.has(k)) dayHits.set(k, new Set());
          dayHits.get(k)!.add(d);
        }
      }
    }
  }
  for (const gc of byGroup.values()) {
    const gdays = new Set<string>();
    for (const s of gc.group.subs) {
      const hits = dayHits.get(`${gc.group.id}|${s.id}`);
      gc.subs[s.id].days = hits ? hits.size : 0;
      hits?.forEach((d) => gdays.add(d));
    }
    gc.total.days = gdays.size;
  }
  return MUSCLE_GROUPS.map((g) => byGroup.get(g.id)!);
}

/** Weekly working-set total (excludes mobility flows). Audited: 113/144/144/102 (v5.0 growth edition). */
export function weeklyWorkingSets(phase: Phase): number {
  let n = 0;
  for (const d of DAYS)
    for (const ex of phase.days[d] ?? [])
      if (/^\d+\s*×/.test(ex.sr)) n += setsInSr(ex.sr);
  return n;
}

/** Full audit across all four mesocycles — used by the Rules tab and tests. */
export function coverageAudit() {
  return P.phases.map((ph) => ({
    id: ph.id,
    name: ph.shortName,
    weeklySets: weeklyWorkingSets(ph),
    groups: coverageForPhase(ph),
  }));
}

/** Every group + every sub-component has direct work in this phase. */
export function fullCoverage(phase: Phase): boolean {
  return coverageForPhase(phase).every((gc) =>
    gc.group.subs.every((s) => gc.subs[s.id].direct > 0),
  );
}

/* ---- overcoming-isometric detector (legacy audit helper) -------------------
   An overcoming isometric = maximal intent against an immovable resistance,
   prescribed as a short timed set (6–12 s). Detected by name ("iso" /
   "max push") + a timed prescription whose duration ceiling is ≤12 s.
   Yielding holds (farmer hold, side plank, vacuum, Pallof + hold) are NOT
   overcoming isometrics — they are the waist-safeguard/grip isometric work
   and are counted separately. The v5.0 plan asserts ZERO overcoming isos. */

export function isOvercomingIso(ex: Exercise): boolean {
  if (!/iso|max push/i.test(ex.ex)) return false;
  const m = ex.sr.match(/^\d+\s*×\s*(\d+)(?:\s*[–-]\s*(\d+))?\s*s\b/i);
  if (!m) return false;
  const hi = m[2] ? parseInt(m[2], 10) : parseInt(m[1], 10);
  return hi <= 12;
}

/** Overcoming-isometric exercises in a phase (all days). */
export function overcomingIsosForPhase(phase: Phase): Exercise[] {
  const out: Exercise[] = [];
  for (const d of DAYS)
    for (const ex of phase.days[d] ?? [])
      if (isOvercomingIso(ex)) out.push(ex);
  return out;
}

/** Set of group ids that receive ≥1 overcoming isometric in this phase. */
export function isoGroupIds(phase: Phase): Set<string> {
  const ids = new Set<string>();
  for (const ex of overcomingIsosForPhase(phase))
    for (const t of targetsFor(ex))
      if (t.w >= 1) ids.add(t.g);
  return ids;
}

/** v5.0: the shipped plan carries ZERO overcoming isometrics (the neural
    overlay was removed; isometric work = the waist-safeguard/grip yielding
    holds only). This helper stays for auditing legacy/external plans. */
export function fullIsoCoverage(phase: Phase): boolean {
  return isoGroupIds(phase).size === MUSCLE_GROUPS.length;
}

/** Rep-based dynamic working sets (excludes all timed sets + mobility). */
export function weeklyDynamicSets(phase: Phase): number {
  let n = 0;
  for (const d of DAYS)
    for (const ex of phase.days[d] ?? [])
      if (/^\d+\s*×\s*\d/.test(ex.sr) && !/s\b|min\b/i.test(ex.sr.split("×")[1] ?? ""))
        n += setsInSr(ex.sr);
  return n;
}

/** Overcoming-isometric sets (short timed, max intent). */
export function weeklyIsoSets(phase: Phase): number {
  let n = 0;
  for (const d of DAYS)
    for (const ex of phase.days[d] ?? [])
      if (isOvercomingIso(ex)) n += setsInSr(ex.sr);
  return n;
}





