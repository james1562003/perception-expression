
"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { Profile, WeeklyEntry, Units } from "./profile";
import { LIMITS, BF_FLOOR } from "./profile";
import { programPosition } from "./cycles";
import { resolveMode, currentWeight, latestWaist, type NutriMode } from "./nutrition";
import type { SetEntry } from "./progression";
import {
  sanitizeEquipmentOverrides,
  sanitizeSubstitute,
  type EquipmentOverrides,
} from "./equipment"; // v5.1.0 · the equipment substitution system (pure labels — see equipment.ts)

export type { Profile, WeeklyEntry, Units } from "./profile";
export type { SetEntry } from "./progression";
export type { EquipmentOverrides } from "./equipment";

/* v5.1.0 · the set-log stamp: a logged set records the canonical equipment
   and the substitute actually used (alongside kg × reps @ RIR), so the JSON
   backup and the set-log CSV reflect what the user actually did. Optional
   fields — pre-v5.1 logs and old backups round-trip unchanged. */
export type LoggedSet = SetEntry & { eq?: string; sub?: string };

export type Store = {
  schema: 3;
  profile: Profile | null;
  units: Units;
  startDate: string | null;
  pausedDays: number;
  modeSince: { mode: NutriMode; absWeek: number } | null;
  checks: Record<string, boolean>;   // key: `${absWeek}|${day}|${idx}` — absolute weeks, unique across years
  notes: Record<string, string>;
  sets: Record<string, LoggedSet[]>;  // key: `${absWeek}|${day}|${idx}` — structured set log
  weekly: Record<string, WeeklyEntry>; // key: `${absWeek}`
  profileSync?: { lastReviewWeek: number } | null; // v4.8 · Job G — the profile-review stamp (absent → week 1; never renamed/repurposed)
  lastBackupAt: string | null;       // ISO timestamp of last JSON export
  dark: boolean;
  installDismissed: boolean;
  equipmentOverrides?: EquipmentOverrides; // v5.1.0 · sparse — only UNAVAILABLE whitelist items carry an entry; absent/{} = the full v2.1 whitelist available (the default)
};

const KEY = "vtaper_v3";
const LEGACY_V2 = "vtaper_v2";
const LEGACY_V1 = "vtaper_v1";

const EMPTY: Store = {
  schema: 3,
  profile: null,
  units: "metric",
  startDate: null,
  pausedDays: 0,
  modeSince: null,
  checks: {},
  notes: {},
  sets: {},
  weekly: {},
  profileSync: null,
  lastBackupAt: null,
  dark: false,
  installDismissed: false,
  equipmentOverrides: {}, // v5.1.0 — default: every whitelist item available
};

/* v1/v2 keys were already absolute weeks → migration is a 1:1 copy (passed
   through the same sanitizer as imports). Profile stays null → onboarding
   runs once; existing progress is preserved. */
function migrateLegacy(raw: string): Store | null {
  try {
    const old = JSON.parse(raw) as Partial<Store> & { schema?: number };
    return sanitize({
      startDate: old.startDate ?? null,
      checks: old.checks,
      notes: old.notes,
      sets: old.sets,
      weekly: old.weekly,
      profileSync: old.profileSync,
      profile: old.profile,
      units: old.units,
      pausedDays: old.pausedDays,
      modeSince: old.modeSince,
      lastBackupAt: old.lastBackupAt,
      dark: old.dark,
      installDismissed: old.installDismissed,
    });
  } catch {
    return null;
  }
}

/* ---- import hardening: a backup file is untrusted input ----
   Exported so the engine test bundle can verify the import contract:
   old AND new field values survive the sanitizer (§0 frozen). The TARGET
   body-fat is validated sex-specifically: a sub-essential-fat goal in an
   imported backup is CLAMPED to the floor (5% ♂ / 12% ♀) — an import cannot
   show a rejection banner, so the nearest safe value is kept and the plan
   itself re-validates at runtime. Everything else follows LIMITS. */

const inRange = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

/** Sex-specific essential-fat floor clamp for imported targets (§2.2).
    Raw values outside a sane numeric envelope are dropped; a sub-essential-fat
    goal clamps UP to the floor, an above-range goal caps at 60. */
export function clampGoalBfPct(sex: "male" | "female", v: number | undefined): number | undefined {
  if (v == null || !Number.isFinite(v) || v <= 0 || v > 100) return undefined;
  return Math.min(LIMITS.goalBfPct[1], Math.max(BF_FLOOR[sex], v));
}

function sanitizeProfile(raw: unknown): Profile | null {
  if (typeof raw !== "object" || raw == null) return null;
  const p = raw as Record<string, unknown>;
  if (p.sex !== "male" && p.sex !== "female") return null;
  if (
    !inRange(p.age, LIMITS.age[0], LIMITS.age[1]) ||
    !inRange(p.heightCm, LIMITS.heightCm[0], LIMITS.heightCm[1]) ||
    !inRange(p.weightKg, LIMITS.weightKg[0], LIMITS.weightKg[1])
  ) return null;
  if (!inRange(p.activity, LIMITS.activity[0], LIMITS.activity[1])) return null;
  if (p.trainingAge !== "novice" && p.trainingAge !== "intermediate" && p.trainingAge !== "advanced") return null;
  return {
    sex: p.sex,
    age: Math.round(p.age),
    heightCm: p.heightCm,
    weightKg: p.weightKg,
    bodyFatPct: inRange(p.bodyFatPct, LIMITS.bodyFatPct[0], LIMITS.bodyFatPct[1]) ? p.bodyFatPct : undefined,
    bfAbsWeek: inRange(p.bfAbsWeek, 1, 10000) ? Math.round(p.bfAbsWeek) : undefined,
    waistCm: inRange(p.waistCm, LIMITS.waistCm[0], LIMITS.waistCm[1]) ? p.waistCm : undefined,
    neckCm: inRange(p.neckCm, LIMITS.neckCm[0], LIMITS.neckCm[1]) ? p.neckCm : undefined,
    hipCm: inRange(p.hipCm, LIMITS.hipCm[0], LIMITS.hipCm[1]) ? p.hipCm : undefined,
    // TARGET: sex-specific floor clamp on import (5% ♂ / 12% ♀); the plan
    // re-validates and surfaces rejection — the sanitizer only guarantees a
    // storable value survives round-trips of old AND new backups.
    goalBfPct: clampGoalBfPct(p.sex, p.goalBfPct as number | undefined),
    // v4.7 OPT-IN aggressive-cut toggle: survives imports only as an explicit
    // boolean (absent/anything else → off; it can never be smuggled in).
    // THE ONLY OPT-IN FEATURE IN THE PRODUCT — nutrition-exclusive, default
    // OFF, never touches a workout (THE WALL, asserted in tests).
    aggressiveCut: p.aggressiveCut === true,
    // v4.8 · Job H — the accepted-muscle-loss tier: a three-value enum;
    // anything else (or absent) falls back to the DEFAULT tier at runtime
    // (“protective”, the most protective — the sanitizer/import fallback).
    acceptedMuscleLoss:
      p.acceptedMuscleLoss === "balanced" || p.acceptedMuscleLoss === "maximal"
        ? p.acceptedMuscleLoss
        : undefined,
    bfIntervalWeeks: (p.bfIntervalWeeks === 1 || p.bfIntervalWeeks === 2 || p.bfIntervalWeeks === 4)
      ? p.bfIntervalWeeks
      : undefined,
    mealsPerDay: inRange(p.mealsPerDay, LIMITS.mealsPerDay[0], LIMITS.mealsPerDay[1]) ? Math.round(p.mealsPerDay) : undefined,
    activity: p.activity,
    trainingAge: p.trainingAge,
    pregnant: p.pregnant === true,
    medicalSupervision: p.medicalSupervision === true,
    disorderedEating: p.disorderedEating === true,
  };
}

export { sanitizeProfile };

function sanitizeWeekly(raw: unknown): Store["weekly"] {
  if (typeof raw !== "object" || raw == null) return {};
  const out: Store["weekly"] = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const week = Number(k);
    if (!Number.isFinite(week) || week < 1 || week > 10000 || typeof v !== "object" || v == null) continue;
    const e = v as Record<string, unknown>;
    const clean: WeeklyEntry = {};
    if (inRange(e.weight, 20, 400)) clean.weight = e.weight;
    if (inRange(e.waist, 30, 300)) clean.waist = e.waist;
    if (inRange(e.shoulders, 30, 300)) clean.shoulders = e.shoulders;
    if (inRange(e.chest, 30, 300)) clean.chest = e.chest;
    if (inRange(e.arm, 10, 100)) clean.arm = e.arm;
    if (inRange(e.thigh, 20, 150)) clean.thigh = e.thigh;
    if (inRange(e.bf, 3, 60)) clean.bf = e.bf;
    if (inRange(e.neck, LIMITS.neckCm[0], LIMITS.neckCm[1])) clean.neck = e.neck;
    if (inRange(e.hip, LIMITS.hipCm[0], LIMITS.hipCm[1])) clean.hip = e.hip;
    if (inRange(e.kcal, 0, 10000)) clean.kcal = e.kcal;
    if (Object.keys(clean).length) out[String(Math.round(week))] = clean;
  }
  return out;
}

function sanitizeStringMap(raw: unknown, maxLen: number): Record<string, string> {
  if (typeof raw !== "object" || raw == null) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && v.length <= maxLen) out[k] = v;
  }
  return out;
}

function sanitizeChecks(raw: unknown): Record<string, boolean> {
  if (typeof raw !== "object" || raw == null) return {};
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === true) out[k] = true;
  }
  return out;
}

function sanitizeSets(raw: unknown): Store["sets"] {
  if (typeof raw !== "object" || raw == null) return {};
  const out: Store["sets"] = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^(G\|)?\d+\|(MON|TUE|WED|THU|FRI|SAT|SUN)\|\d{1,3}$/.test(k)) continue; // v5.0.0: the optional G| prefix = LEGACY v4.10 D2-mode namespaced slot keys — they MUST survive imports (backup compatibility; dropping them would corrupt old backups). No new G| keys are ever written: the ONE method renders under base keys only.
    if (!Array.isArray(v) || v.length > 15) continue;
    const clean: LoggedSet[] = [];
    for (const s of v) {
      if (typeof s !== "object" || s == null) continue;
      const e = s as Record<string, unknown>;
      if (!inRange(e.kg, 0, 600) || !inRange(e.reps, 0, 100) || !inRange(e.rir, 0, 10)) continue;
      // v5.1.0 · the equipment stamp survives imports when it is a sane,
      // sanitized, length-capped string (old backups without it round-trip).
      const stamp: LoggedSet = { kg: e.kg, reps: Math.round(e.reps), rir: e.rir };
      // a stamp that sanitizes to the empty string is dropped (never stored as "")
      if (typeof e.eq === "string" && e.eq.length <= 64) { const v = sanitizeSubstitute(e.eq); if (v) stamp.eq = v; }
      if (typeof e.sub === "string" && e.sub.length <= 64) { const v = sanitizeSubstitute(e.sub); if (v) stamp.sub = v; }
      clean.push(stamp);
    }
    if (clean.length) out[k] = clean;
  }
  return out;
}

function sanitize(parsed: Partial<Store>): Store {
  const ms = parsed.modeSince;
  return {
    schema: 3,
    profile: sanitizeProfile(parsed.profile),
    units: parsed.units === "imperial" ? "imperial" : "metric",
    startDate: typeof parsed.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.startDate) ? parsed.startDate : null,
    pausedDays: typeof parsed.pausedDays === "number" && parsed.pausedDays >= 0 ? Math.round(parsed.pausedDays) : 0,
    modeSince:
      ms && (ms.mode === "standard" || ms.mode === "recomp-deficit" || ms.mode === "lean-gain" || ms.mode === "aggressive-cut") && inRange(ms.absWeek, 1, 10000)
        ? { mode: ms.mode, absWeek: Math.round(ms.absWeek) }
        : null,
    checks: sanitizeChecks(parsed.checks),
    notes: sanitizeStringMap(parsed.notes, 2000),
    sets: sanitizeSets(parsed.sets),
    weekly: sanitizeWeekly(parsed.weekly),
    // v4.8 · Job G — the profile-review stamp survives imports when valid;
    // absent (every pre-v4.8 backup) → undefined, and the runtime default is
    // program week 1. Old backups import unchanged (asserted in tests).
    profileSync:
      parsed.profileSync && typeof (parsed.profileSync as { lastReviewWeek?: unknown }).lastReviewWeek === "number" &&
        (parsed.profileSync.lastReviewWeek as number) >= 1 && (parsed.profileSync.lastReviewWeek as number) <= 10000
        ? { lastReviewWeek: Math.round(parsed.profileSync.lastReviewWeek as number) }
        : null,
    lastBackupAt: typeof parsed.lastBackupAt === "string" && /^\d{4}-\d{2}-\d{2}/.test(parsed.lastBackupAt) ? parsed.lastBackupAt : null,
    dark: parsed.dark === true,
    installDismissed: parsed.installDismissed === true,
    // v5.1.0 · the equipment substitution overrides survive imports only
    // through the whitelist-hardened sanitizer (unknown keys dropped, sparse
    // normalization, substitute strings tag-stripped + capped at 64).
    equipmentOverrides: sanitizeEquipmentOverrides(parsed.equipmentOverrides),
  };
}

function load(): Store {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return sanitize(JSON.parse(raw) as Partial<Store>);
    const v2 = window.localStorage.getItem(LEGACY_V2);
    if (v2) return migrateLegacy(v2) ?? EMPTY;
    const v1 = window.localStorage.getItem(LEGACY_V1);
    if (v1) return migrateLegacy(v1) ?? EMPTY;
    return EMPTY;
  } catch {
    return EMPTY;
  }
}

/* ---- backup: full JSON export / import (production-grade data safety) ---- */

export function exportJson(store: Store): void {
  const blob = new Blob([JSON.stringify(store, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `vtaper-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function parseImport(text: string): Store | null {
  try {
    const parsed = JSON.parse(text) as Partial<Store>;
    if (typeof parsed !== "object" || parsed == null) return null;
    if (!("checks" in parsed) && !("weekly" in parsed) && !("profile" in parsed) && !("sets" in parsed)) return null;
    return sanitize(parsed);
  } catch {
    return null;
  }
}

export type Platform = "ios" | "android" | "other";

export function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  const ios =
    /iPad|iPhone|iPod/.test(ua) ||
    (ua.includes("Macintosh") && "ontouchend" in document);
  if (ios) return "ios";
  if (/Android/.test(ua)) return "android";
  return "other";
}

/* "Launched like an installed app" — moved v5.0.2 to the reactive viewport
   leaf (src/lib/viewport.ts) so the REACTIVE module owns display-mode
   detection; re-exported here so every existing importer is untouched. */
export { isStandalone } from "./viewport";

type Ctx = {
  store: Store;
  set: (patch: Partial<Store>) => void;
  replace: (s: Store) => void;
  toggleCheck: (key: string) => void;
  setNote: (key: string, value: string) => void;
  setWeekly: (week: number, patch: WeeklyEntry) => void;
  setSets: (key: string, sets: SetEntry[]) => void;
  addSet: (key: string, set?: Partial<SetEntry>, stamp?: { eq?: string; sub?: string }) => void;
  updateSet: (key: string, index: number, patch: Partial<SetEntry>) => void;
  removeSet: (key: string, index: number) => void;
  canInstall: boolean;
  install: () => Promise<boolean>;
};

const StoreCtx = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [store, setStore] = useState<Store>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  useEffect(() => {
    setStore(load());
    // v4.8.1 · Job 1.5 — the theme effect stays gated until the real store is
    // loaded: mounting with the EMPTY store (dark:false) would flip the html
    // to light in the window before load() applies the stored preference — a
    // measured white flash on every dark-preference boot. The pre-paint boot
    // script (layout) holds the theme until this point.
    setLoaded(true);
    // Ask the browser not to evict localStorage under storage pressure.
    // Supported in Chromium; a no-op elsewhere. Best-effort, never blocks UI.
    try {
      (navigator as unknown as { storage?: { persist?: () => Promise<boolean> } }).storage?.persist?.().catch(() => {});
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    /* v5.0.2 · Job 1 — NEVER persist the EMPTY placeholder. React StrictMode
       (App Router default in dev) double-invokes effects: this effect ran with
       the placeholder store BEFORE the second load() pass, clobbering the
       user's saved store on every dev mount (instrumented: fresh context +
       seeded localStorage ended with profile:null — the dev "wipe"). Gating
       on `loaded` makes every persist write a REAL store. Production mounts
       once, so the transient placeholder write never shipped — but the gate
       is correct in both worlds. */
    if (!loaded) return;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(store));
    } catch {
      /* storage full / private mode — ignore */
    }
  }, [store, loaded]);

  useEffect(() => {
    // never overwrite the boot script's theme with the empty store's (see above)
    if (!loaded) return;
    document.documentElement.dataset.theme = store.dark ? "dark" : "light";
  }, [store.dark, loaded]);

  /* v5.1.1 · Job 1.2 — CROSS-TAB SYNC. A `storage` event fires ONLY in the
     tabs that did NOT perform the write. When another tab updates the
     program (start date, paused days, logs, checks…), this tab's in-memory
     store would otherwise keep serving the stale copy until a manual reload
     — the multi-tab flavor of the Zombie State. Re-parse + re-sanitize the
     incoming value and replace the state atomically. Foreign or corrupt
     writes are ignored (the same hardened gate every JSON import passes);
     null (a deletion) keeps the local copy. */
  useEffect(() => {
    if (typeof window === "undefined" || !loaded) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY || e.newValue == null) return;
      try {
        setStore(sanitize(JSON.parse(e.newValue) as Partial<Store>));
      } catch {
        /* a foreign write — keep the local store */
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [loaded]);

  /* Keep the nutrition mode (with hysteresis) in sync. Deterministic from
     profile + latest measurements; only writes when the mode actually
     changes, recording the absolute week the mode started (diet-break clock). */
  useEffect(() => {
    if (!store.profile) return;
    const pos = programPosition(store.startDate, store.pausedDays);
    const w = currentWeight(store.profile, store.weekly, pos.absWeek);
    const waist = latestWaist(store.profile, store.weekly, pos.absWeek);
    const mode = resolveMode(store.profile, w, waist, store.modeSince, pos.absWeek, store.weekly);
    if (store.modeSince?.mode !== mode) {
      setStore((s) => ({ ...s, modeSince: { mode, absWeek: pos.absWeek } }));
    }
  }, [store.profile, store.weekly, store.startDate, store.pausedDays, store.modeSince]);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    deferredPrompt.prompt();
    try {
      const choice = await deferredPrompt.userChoice;
      if (choice?.outcome === "accepted") setDeferredPrompt(null);
    } catch {
      setDeferredPrompt(null);
    }
    return true;
  };

  const value: Ctx = {
    store,
    set: (patch) => setStore((s) => ({ ...s, ...patch })),
    replace: (s) => setStore(s),
    toggleCheck: (key) =>
      setStore((s) => ({ ...s, checks: { ...s.checks, [key]: !s.checks[key] } })),
    setNote: (key, v) =>
      setStore((s) => ({ ...s, notes: { ...s.notes, [key]: v } })),
    setWeekly: (week, patch) =>
      setStore((s) => ({
        ...s,
        weekly: { ...s.weekly, [week]: { ...(s.weekly[week] ?? {}), ...patch } },
      })),
    setSets: (key, sets) =>
      setStore((s) => ({ ...s, sets: { ...s.sets, [key]: sets } })),
    addSet: (key, set, stamp) =>
      setStore((s) => {
        const cur = s.sets[key] ?? [];
        if (cur.length >= 15) return s;
        const last = cur[cur.length - 1];
        const next: LoggedSet = {
          kg: set?.kg ?? last?.kg ?? 0,
          reps: set?.reps ?? last?.reps ?? 0,
          rir: set?.rir ?? last?.rir ?? 2,
        };
        /* v5.1.0 · stamp the logged set with the canonical equipment and the
           substitute actually used (sanitized + capped at the write). */
        if (stamp?.eq) { const v = sanitizeSubstitute(stamp.eq).slice(0, 64); if (v) next.eq = v; }
        if (stamp?.sub) { const v = sanitizeSubstitute(stamp.sub).slice(0, 64); if (v) next.sub = v; }
        return { ...s, sets: { ...s.sets, [key]: [...cur, next] } };
      }),
    updateSet: (key, index, patch) =>
      setStore((s) => {
        const cur = s.sets[key] ?? [];
        if (index < 0 || index >= cur.length) return s;
        const next = cur.map((x, i) => (i === index ? { ...x, ...patch } : x));
        return { ...s, sets: { ...s.sets, [key]: next } };
      }),
    removeSet: (key, index) =>
      setStore((s) => {
        const cur = s.sets[key] ?? [];
        const next = cur.filter((_, i) => i !== index);
        const sets = { ...s.sets };
        if (next.length) sets[key] = next;
        else delete sets[key];
        return { ...s, sets };
      }),
    canInstall: !!deferredPrompt,
    install,
  };

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore(): Ctx {
  const ctx = useContext(StoreCtx);
  if (!ctx) throw new Error("useStore outside provider");
  return ctx;
}

/**
 * False during prerender and the first client render (matches server HTML),
 * true after mount. Gate "today"-dependent values on it so a statically
 * exported page never hits hydration mismatches when it is viewed on a
 * different day than it was built.
 */
export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}





