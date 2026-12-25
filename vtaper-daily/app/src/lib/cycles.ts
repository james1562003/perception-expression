
/* ============================================================================
   V-Taper Daily — PROGRAM CLOCK v4 (pure, no imports)

   THE 12-MONTH CEILING IS GONE.
   There is no "end of plan". A SEASON is one 52-week pass through the proven
   template; week 53 is simply Season 2 · week 1. The app's clock is absolute
   and unbounded (week 1 … ∞), so logs, calibration and training age never
   reset at a year boundary.

   What repeats: the exercise menu, phase structure, deload cadence.
   What adapts: fuel (re-baselined every week), rate targets (training age),
   load (double progression), RIR/rest (year-of-training modifiers).

   Storage keys use ABSOLUTE week numbers, so every historical backup keeps
   working. `CYCLE_WEEKS` is kept as a backward-compatible alias.
   ========================================================================== */

export const SEASON_WEEKS = 52;
/** @deprecated use SEASON_WEEKS — kept so v1–v3 data/tests keep compiling. */
export const CYCLE_WEEKS = SEASON_WEEKS;

export type ProgramPosition = {
  absWeek: number;  // 1..∞ — absolute program week (storage key space)
  week: number;     // 1..52 — week within the repeating season template
  season: number;   // 1..∞ — completed passes through the template
  cycle: number;    // alias of season (backward compatibility)
  year: number;     // alias of season for display
};

/* DST-safe: count whole UTC days, never local-midnight ms division. */
function utcDay(d: Date | string): number {
  if (typeof d === "string") {
    const [y, m, day] = d.split("-").map(Number);
    return Date.UTC(y, m - 1, day) / 86400000;
  }
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
}

/** Template-relative week for phase / deload / note lookups. */
export function templateWeek(absWeek: number): number {
  return ((Math.max(1, Math.round(absWeek)) - 1) % SEASON_WEEKS) + 1;
}

export function seasonOf(absWeek: number): number {
  return Math.floor((Math.max(1, Math.round(absWeek)) - 1) / SEASON_WEEKS) + 1;
}

/** @deprecated alias of seasonOf (v1–v3 compatibility). */
export function cycleOf(absWeek: number): number {
  return seasonOf(absWeek);
}

/** Current position from the program start date. NO upper clamp — the
    program runs for as many seasons as the user keeps training. */
export function programPosition(
  startDate: string | null,
  pausedDays = 0,
  now: Date = new Date()
): ProgramPosition {
  if (!startDate) return { absWeek: 1, week: 1, season: 1, cycle: 1, year: 1 };
  const days = utcDay(now) - utcDay(startDate) - pausedDays;
  const absWeek = days < 0 ? 1 : Math.floor(days / 7) + 1;
  const week = templateWeek(absWeek);
  const season = seasonOf(absWeek);
  return { absWeek, week, season, cycle: season, year: season };
}

/** True during the first week of a new season (season ≥ 2) — the app
    shows a non-blocking "new season, re-test measurements" banner. */
export function isCycleStart(pos: ProgramPosition): boolean {
  return pos.season > 1 && pos.week === 1;
}

/** Training age auto-advances with completed seasons unless the user
    already set a higher level. Season-2 gains are ~half of season-1, so
    the nutrition rate targets tighten automatically (Iraki 2019 bands). */
export function effectiveTrainingAge(
  base: "novice" | "intermediate" | "advanced",
  season: number
): "novice" | "intermediate" | "advanced" {
  const rank = { novice: 0, intermediate: 1, advanced: 2 } as const;
  const fromSeasons = season >= 3 ? 2 : season >= 2 ? 1 : 0;
  const r = Math.max(rank[base], fromSeasons);
  return (["novice", "intermediate", "advanced"] as const)[r];
}

/** Display label: "W07 · S1" — season is explicit, never a deadline. */
export function weekLabel(pos: ProgramPosition): string {
  return `W${String(pos.week).padStart(2, "0")} · S${pos.season}`;
}

/** Human label for a season: "Season 1". */
export function seasonLabel(season: number): string {
  return `Season ${season}`;
}





