
/* ============================================================================
   V-TAPER DAILY — weekly-log DRAFT-COMMIT (v4.8 · Job G5, pure core).

   The weekly grid stages edits in COMPONENT STATE ONLY; “Save week” commits
   the whole week atomically; “Discard” restores the stored values exactly;
   a week-switch (or tab-leave) with a dirty grid PROMPTS — never silent
   loss; Enter commits. Invariants (asserted in the engine suite):
   no engine read, CSV export or JSON backup ever sees an uncommitted grid
   value (drafts never touch store.weekly until commit); committed values
   behave exactly as today (supersede profile, feed trend/controller/
   scheduler); checks, set logs and free notes outside the grid keep live
   persistence (they are not part of the grid's staged state).

   The App-level dirty-guard bridge (logDraftGuard) lets App.tsx intercept a
   tab switch while the Log grid is dirty — the only cross-component channel.
   ========================================================================== */

import type { WeeklyEntry } from "./profile";

export const GRID_KEYS = [
  "weight", "waist", "shoulders", "chest", "arm", "thigh", "neck", "hip", "bf", "kcal",
] as const;
export type GridKey = (typeof GRID_KEYS)[number];
export type GridDraft = Partial<Record<GridKey, number | undefined>>;

/** Staged edits for one week: a value per key where `undefined` = cleared. */
export type WeeklyDraft = { week: number; values: GridDraft };

/** True when any staged value differs from the stored entry (exact compare). */
export function draftIsDirty(draft: WeeklyDraft | null, entry: WeeklyEntry): boolean {
  if (!draft) return false;
  for (const k of GRID_KEYS) {
    const staged = draft.values[k];
    const stored = entry[k];
    if (staged === undefined && !(k in draft.values)) continue; // untouched key
    if (staged === undefined && stored === undefined) continue;
    if (staged !== stored) return true;
  }
  return false;
}

/** The staged value for display: draft override → stored value. */
export function stagedValue(draft: WeeklyDraft | null, entry: WeeklyEntry, key: GridKey): number | undefined {
  if (draft && key in draft.values) return draft.values[key];
  return entry[key];
}

/** COMMIT — the patch that setWeekly receives for the whole week. Atomic by
    construction (one store write). Keys staged as `undefined` clear. */
export function commitPatch(draft: WeeklyDraft | null): Partial<WeeklyEntry> {
  if (!draft) return {};
  const patch: Partial<WeeklyEntry> = {};
  for (const k of GRID_KEYS) {
    if (k in draft.values) {
      (patch as Record<string, number | undefined>)[k] = draft.values[k];
    }
  }
  return patch;
}

/** DISCARD — restore the stored values exactly: drop the draft. */
export function discardDraft(): null {
  return null;
}

/* ---- App-level dirty-guard bridge (G5: tab-leave prompts, never silent) ---- */
export const logDraftGuard = {
  dirty: false as boolean,
  /** Set by the Log component while mounted; cleared on unmount. */
  save: null as (() => void) | null,
  discard: null as (() => void) | null,
};
