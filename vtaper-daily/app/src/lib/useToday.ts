
"use client";

/* ============================================================================
   V-Taper Daily — v5.1.1 · useToday() — THE TEMPORAL REACTIVITY HOOK

   One reactive source for "what day is it": the local date + the derived
   program position, re-evaluated the instant the local calendar day changes
   (heartbeat / visibilitychange / storage / pageshow / focus — see
   lib/temporal.ts). Components replace their render-time new Date() calls and
   mount-time useState captures with this hook, so Today / Train / Log re-derive
   their data from the frozen engine the moment the day rolls over — the
   "Zombie Day" fix.

   HYDRATION CONTRACT (byte-identical prerender). useSyncExternalStore's
   server snapshot is the NEUTRAL clock — date:null, day "MON", label "···" —
   exactly the neutral-day values the components' `mounted ? … : "MON"`
   pattern used to produce. The prerendered HTML and the client hydration
   pass therefore render identically; the real date arrives one effect later.
   programPosition() still defaults to `new Date()` when the date is null —
   harmless: during prerender the store is the EMPTY placeholder (no start
   date), so the position is the deterministic neutral W01 either way.

   DERIVATION. pos/absWeek are recomputed on every render (pure + cheap) from
   the STORE's start date / paused days and the clock's tracked date — the
   frozen cycles.ts math is untouched, only re-run at the right moments.
   ========================================================================== */

import { useSyncExternalStore } from "react";
import { subscribeToday, todaySnapshot, NEUTRAL_SNAPSHOT } from "./temporal";
import { programPosition, type ProgramPosition } from "./cycles";
import { DAYS, todayLabel } from "./planner";
import type { DayKey } from "./planner";
import { useStore } from "./store";

export type TodayState = {
  /** false during prerender + the hydration pass (the deterministic neutral day). */
  ready: boolean;
  /** the tracked local Date (null while !ready). */
  date: Date | null;
  /** the tracked weekday key ("MON" while !ready — the prerendered neutral day). */
  dayKey: DayKey;
  /** local "YYYY-MM-DD" ("" while !ready). */
  iso: string;
  /** deterministic short human label, e.g. "Wed 16 Dec" ("···" while !ready). */
  label: string;
  /** program position derived from the store + the tracked date. */
  pos: ProgramPosition;
  /** programPosition().absWeek (1 without a start date — display neutral). */
  absWeek: number;
  /** the clock's sequence number — effects that must run per-rollover key on it. */
  seq: number;
  /** true only on the snapshot that follows a DETECTED rollover (never on init). */
  advanced: boolean;
};

const dayKeyOf = (d: Date): DayKey => DAYS[(d.getDay() + 6) % 7];

export function useToday(): TodayState {
  const { store } = useStore();
  const snap = useSyncExternalStore(subscribeToday, todaySnapshot, () => NEUTRAL_SNAPSHOT);
  const ready = snap.date != null;
  const pos = programPosition(store.startDate, store.pausedDays, snap.date ?? undefined);
  return {
    ready,
    date: snap.date,
    dayKey: ready ? dayKeyOf(snap.date as Date) : "MON",
    iso: snap.label,
    label: ready ? todayLabel(snap.date as Date) : "···",
    pos,
    absWeek: pos.absWeek,
    seq: snap.seq,
    advanced: snap.advanced,
  };
}
