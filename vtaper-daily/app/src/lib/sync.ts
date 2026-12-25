
/* ============================================================================
   V-TAPER DAILY — log→profile sync + review prefill (v4.8 · Job G, pure).

   MODEL (G1, pinned): profile = the user-stated baseline; weekly log = the
   ground truth that supersedes it in EVERY engine read; nothing silently
   writes the profile from a log. Convergence happens ONLY through the two
   explicit paths this module powers:
     • G3 review-and-confirm — Edit profile pre-fills each measurement field
       from the freshest COMMITTED log when newer, with per-field “from your
       week N log — save to adopt” hints; saving adopts the shown values,
       sets lastReviewWeek, and stamps an adopted bf with its SOURCE log week.
     • G4 one-tap sync — “Sync profile from latest logs” copies field-by-field;
       bf is adopted only within the freshness horizon (else skipped with a
       re-measure toast); an adopted bf KEEPS its source-week stamp (syncing
       never makes a stale reading fresh); tape-derived or Deurenberg values
       are NEVER written into the profile (only stored log fields are copied);
       idempotent — a second tap reports “already up to date”.

   Appendix B rationale: silent auto-mutation would destroy the stated-vs-
   measured distinction the freshness clocks rely on. Pure — testable.
   ========================================================================== */

import type { Profile, WeeklyEntry } from "./profile";
import { BF_FRESH_WEEKS } from "./profile";

/** The freshest committed log value of one field (≤ absWeek), with its week. */
function freshest<K extends "weight" | "waist" | "neck" | "hip" | "bf">(
  weekly: Record<string, WeeklyEntry>,
  absWeek: number,
  key: K
): { value: number; week: number } | null {
  let out: { value: number; week: number } | null = null;
  for (const [w, e] of Object.entries(weekly)) {
    const week = Number(w);
    if (!Number.isFinite(week) || week > absWeek) continue;
    const v = e?.[key];
    if (typeof v === "number" && Number.isFinite(v) && (!out || week > out.week)) {
      out = { value: v, week };
    }
  }
  return out;
}

export type SyncField = {
  key: "weightKg" | "waistCm" | "neckCm" | "hipCm" | "bodyFatPct";
  value: number;
  week: number;              // the SOURCE log week — toasts name it
  changed: boolean;           // differs from the current profile value
};

export type SyncPlan = {
  fields: SyncField[];        // every field a sync would adopt (bf only when fresh)
  bfSkipped: "stale" | null;  // the freshness-horizon skip (with the source week)
  skippedBfWeek: number | null;
  anyChange: boolean;         // false → “already up to date” (idempotence)
  reviewWeek: number;         // lastReviewWeek the sync would stamp (absWeek)
  notes: string[];            // the field-wise toast lines
};

/** G4 — compute the one-tap sync from the latest committed logs. PURE:
    returns WHAT would be adopted; the caller applies it to the profile and
    stores profileSync.lastReviewWeek. Bf is adopted only when its log week is
    within BF_FRESH_WEEKS of absWeek — syncing never launders a stale reading
    into a fresh one, and the stamp preserved on adoption is the SOURCE week. */
export function computeProfileSync(
  p: Profile,
  weekly: Record<string, WeeklyEntry>,
  absWeek: number
): SyncPlan {
  const fields: SyncField[] = [];
  const notes: string[] = [];
  let bfSkipped: "stale" | null = null;
  let skippedBfWeek: number | null = null;

  const consider = (
    key: SyncField["key"],
    f: { value: number; week: number } | null,
    label: string
  ) => {
    if (!f) return;
    const current = key === "weightKg" ? p.weightKg
      : key === "waistCm" ? p.waistCm
      : key === "neckCm" ? p.neckCm
      : key === "hipCm" ? p.hipCm
      : p.bodyFatPct;
    if (current === f.value) return; // nothing to adopt — idempotent
    fields.push({ key, value: f.value, week: f.week, changed: true });
    notes.push(`${label} ${f.value} ← W${f.week} log`);
  };

  consider("weightKg", freshest(weekly, absWeek, "weight"), "Weight");
  consider("waistCm", freshest(weekly, absWeek, "waist"), "Waist");
  consider("neckCm", freshest(weekly, absWeek, "neck"), "Neck");
  consider("hipCm", freshest(weekly, absWeek, "hip"), "Hip");

  const bfLog = freshest(weekly, absWeek, "bf");
  if (bfLog) {
    const withinHorizon = absWeek - bfLog.week <= BF_FRESH_WEEKS;
    if (withinHorizon && p.bodyFatPct !== bfLog.value) {
      fields.push({ key: "bodyFatPct", value: bfLog.value, week: bfLog.week, changed: true });
      notes.push(`Body fat ${bfLog.value}% ← W${bfLog.week} log (stamp kept: week ${bfLog.week} — syncing never makes a stale reading fresh)`);
    } else if (!withinHorizon) {
      bfSkipped = "stale";
      skippedBfWeek = bfLog.week;
      notes.push(`Body fat skipped — the W${bfLog.week} reading is older than the ${BF_FRESH_WEEKS}-week freshness horizon; re-measure instead`);
    }
  }

  return {
    fields,
    bfSkipped,
    skippedBfWeek,
    anyChange: fields.length > 0,
    reviewWeek: absWeek,
    notes,
  };
}

/** Apply a computed sync plan to a profile (returns a NEW profile — the
    caller stores it; the engine never mutates the stored profile itself).
    The adopted bf is stamped bfAbsWeek = its SOURCE log week. */
export function applyProfileSync(p: Profile, plan: SyncPlan): Profile {
  const next: Profile = { ...p };
  for (const f of plan.fields) {
    if (f.key === "bodyFatPct") {
      next.bodyFatPct = f.value;
      next.bfAbsWeek = f.week; // the stamp rule: bfAbsWeek = source log week
    } else {
      (next as Record<string, unknown>)[f.key] = f.value;
    }
  }
  return next;
}

export type Prefill = {
  weightKg?: { value: number; week: number };
  waistCm?: { value: number; week: number };
  neckCm?: { value: number; week: number };
  hipCm?: { value: number; week: number };
  bodyFatPct?: { value: number; week: number };
};

/** G3 — the Edit-profile prefill set: each measurement field pre-filled from
    the freshest COMMITTED log when newer than what the profile holds. For
    weight/waist/neck/hip the log is by definition newer-or-equal (the log is
    the ground truth that supersedes the baseline); for bf the profile has a
    stamp (bfAbsWeek) and only a NEWER log supersedes it. Pure. */
export function reviewPrefill(p: Profile, weekly: Record<string, WeeklyEntry>, absWeek: number): Prefill {
  const out: Prefill = {};
  const w = freshest(weekly, absWeek, "weight");
  if (w) out.weightKg = { value: w.value, week: w.week };
  const ws = freshest(weekly, absWeek, "waist");
  if (ws) out.waistCm = { value: ws.value, week: ws.week };
  const n = freshest(weekly, absWeek, "neck");
  if (n) out.neckCm = { value: n.value, week: n.week };
  const h = freshest(weekly, absWeek, "hip");
  if (h) out.hipCm = { value: h.value, week: h.week };
  const bf = freshest(weekly, absWeek, "bf");
  if (bf && (p.bodyFatPct == null || p.bfAbsWeek == null || bf.week > p.bfAbsWeek)) {
    out.bodyFatPct = { value: bf.value, week: bf.week };
  }
  return out;
}
