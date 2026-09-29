/**
 * THE LEARNER'S PLAN (owner-fixed) — the single source of truth for the DRILL
 * schedule. Mon–Sat cycle, Sunday recovery.
 *
 *   N = live master line count (data/corpus/spoken_chunks.jsonl), re-read every
 *       morning. NOTHING here hardcodes a list size.
 *   d = day of cycle, Mon = 1 … Sat = 6 (Sun = 7 → recovery, no slice)
 *   L = 7 − d           loops that day
 *   K = floor(N / L)    lines, always a cumulative prefix from rank 0
 *
 * Consequences the owner is buying, stated plainly:
 *  · K × L ≈ N, so every day is one full pass of the deck *in plays* (the floor
 *    residue is < L plays).
 *  · The prefix is cumulative from rank 0 and the deck is frequency-ordered, so
 *    the head sits inside all six daily slices and the tail half inside
 *    Saturday's only (see coverageBands). "Passes" counts days; a head line is
 *    *played* 6+5+4+3+2+1 = 21 times a week — intended.
 *  · Del (mastered/malformed) or an owner re-import changes N → the whole week
 *    re-flows on the next morning's read. No schedule is ever stored as ranks.
 *  · Because the head of a frequency-ordered deck is *short* sentences, a
 *    line-balanced slice is play-balanced but NOT minute-balanced: the minutes
 *    climb across the week. That is the owner-fixed behaviour.
 *
 * Time estimates are never modelled from a constant: they sum the **measured**
 * per-file MP3 durations produced by tools/measure_audio.py
 * (data/corpus/audio_durations.json). No measurement → the estimate fields are
 * null and every surface prints "—" rather than inventing minutes. The schedule
 * itself does not depend on them at all.
 *
 * tools/week_plan.py mirrors this module (same formula, same rounding, same
 * PLAN_VERSION handshake) for the morning CLI + offline artifacts.
 */
import {
  BREAK_MINUTES,
  DELAY_SECONDS_PER_WORD,
  MS_PER_DAY,
  SECONDS_PER_HOUR,
  SECONDS_PER_MINUTE,
  SESSION_MINUTES,
} from "./defaults";

/** Bump when the formula, rounding or artifact shape changes (planner ↔ app). */
export const PLAN_VERSION = 2;

/** Mon…Sat run; Sunday is recovery. */
const CYCLE_DAYS = 6;
/** Calendar fact, not a tunable. */
const DAYS_PER_WEEK = 7;
export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Provenance of the duration measurement (all of it derived, none of it assumed). */
export type Measurement = {
  measuredAt: string;
  method: string;
  store: string;
  files: number;
  totalSeconds: number;
  missing: number;
};

export type DayPlan = {
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  weekday: (typeof WEEKDAY_LABELS)[number];
  /** 1…7 (Mon…Sun). */
  d: number;
  /** L = 7 − d; 0 on Sunday. */
  loops: number;
  /** K = floor(N / L); 0 on Sunday. The slice is always ranks 0…K−1. */
  slice: number;
  /** Last rank of the slice (K − 1); −1 on Sunday. */
  toRank: number;
  /** K × L plays scheduled that day. */
  plays: number;
  /** N − K×L: the floor residue that day (always < L). */
  shortfall: number;
  /** Words inside the slice — prices the echo gap (from the corpus, not assumed). */
  words: number;
  /** Measured MP3 seconds in the slice × L. null when nothing is measured. */
  estAudioSec: number | null;
  /** Audio + echo delay (delaySecondsPerWord × words × L). Excludes breaks. */
  estWorkSec: number | null;
  /** ceil(estWork / sessionMinutes) — rings needed to finish the day. */
  sessions: number | null;
  /** Slice lines whose MP3 was missing/unmeasured — the estimate's honest gap. */
  missingAudio: number;
  /** True on Sunday: no slice, no audio. */
  recovery: boolean;
};

export type CoverageBand = {
  fromRank: number;
  toRank: number;
  lines: number;
  /**
   * Passes/week = how many of the six daily slices contain this band — the
   * owner's "up to 6 passes/week and the tail 1". Head = 6 (Mon…Sat), tail = 1
   * (Saturday only).
   */
  passes: number;
  /**
   * Plays/week for one line of this band = Σ over the days that contain it of
   * that day's L. A rank-0 line is played 6+5+4+3+2+1 = 21 times a week; the
   * tail once. `passes` counts days, this counts loops — both are reported
   * because they are not the same number.
   */
  loopsPerWeek: number;
  pct: number;
};

export type WeekTotals = {
  plays: number;
  /** plays / N — 6.00 minus floor residue. */
  passesPerLine: number;
  estAudioSec: number | null;
  estWorkSec: number | null;
  sessions: number | null;
  breakSec: number | null;
  elapsedSec: number | null;
};

export type WeekPlan = {
  planVersion: number;
  /** N this plan was derived from — the whole week re-flows when it changes. */
  n: number;
  /** Monday of the cycle, YYYY-MM-DD. */
  monday: string;
  isoWeek: string;
  days: DayPlan[];
  coverage: CoverageBand[];
  totals: WeekTotals;
  /** null until tools/measure_audio.py has run — then estimates are exact sums. */
  measurement: Measurement | null;
};

type PlanInputs = {
  /** Per-rank word counts (index === rank), from the corpus records. */
  words?: number[];
  /** Per-rank measured MP3 seconds (null entry = that file is missing);
   * null/absent = nothing measured at all → every estimate stays null. */
  durations?: (number | null)[] | null;
  /** Provenance for the durations above. */
  measurement?: Measurement | null;
  delaySecondsPerWord?: number;
  sessionMinutes?: number;
  breakMinutes?: number;
};

/** Seconds → "H:MM:SS"; null (nothing measured) → "—", never a fabricated time. */
export function fmtHms(totalSeconds: number | null): string {
  if (totalSeconds == null) return "—";
  const s = Math.max(0, Math.round(totalSeconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / SECONDS_PER_HOUR)}:${pad(Math.floor(s / SECONDS_PER_MINUTE) % 60)}:${pad(s % 60)}`;
}

/** Local YYYY-MM-DD (never toISOString — that would shift the day on UTC). */
export function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Mon = 1 … Sun = 7, in the machine's local time (local-first app). */
function dayOfCycle(date: Date): number {
  return ((date.getDay() + 6) % 7) + 1;
}

/** Monday 00:00 local of the cycle containing `date`. */
function mondayOf(date: Date): Date {
  const m = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  m.setDate(m.getDate() - (dayOfCycle(m) - 1));
  return m;
}

/** ISO week label, e.g. "2026-W39" (Thursday-in-week rule, computed locally). */
function isoWeekOf(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = dayOfCycle(d); // Mon=1…Sun=7
  d.setDate(d.getDate() + 4 - day); // nearest Thursday
  const yearStart = new Date(d.getFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / MS_PER_DAY + 1) / DAYS_PER_WEEK);
  return `${d.getFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** The plan in two lines: L = 7 − d, K = floor(N / L). Sunday → 0/0. */
function sliceFor(n: number, d: number): { loops: number; slice: number } {
  if (d < 1 || d > CYCLE_DAYS || !Number.isFinite(n) || n <= 0) return { loops: 0, slice: 0 };
  const loops = DAYS_PER_WEEK - d; // L = 7 − d
  return { loops, slice: Math.floor(n / loops) };
}

function prefixSum(
  values: (number | null)[] | null | undefined,
  k: number,
): { sum: number; missing: number } {
  let sum = 0;
  let missing = 0;
  if (!values) return { sum, missing };
  for (let i = 0; i < k && i < values.length; i += 1) {
    const v = values[i];
    if (v == null) missing += 1;
    else sum += v;
  }
  return { sum, missing };
}

/** One day's slice, priced from measured audio when a measurement exists. */
export function dayPlan(n: number, date: Date, inputs: PlanInputs = {}): DayPlan {
  const d = dayOfCycle(date);
  const { loops: L, slice: K } = sliceFor(n, d);
  const recovery = d > CYCLE_DAYS || K <= 0;
  const delay = inputs.delaySecondsPerWord ?? DELAY_SECONDS_PER_WORD;
  const sessionMinutes = inputs.sessionMinutes ?? SESSION_MINUTES;
  const words = recovery ? 0 : prefixSum(inputs.words, K).sum;
  // "Measured" means at least one real duration exists. An all-null list (no
  // cache, or a cache stale against a re-import) must yield null estimates —
  // never 0 minutes, which would be an invented number.
  const measured = inputs.durations != null && inputs.durations.some((v) => v != null);
  const audio = recovery || !measured ? { sum: 0, missing: 0 } : prefixSum(inputs.durations, K);

  const estAudioSec = recovery || !measured ? null : Math.round(audio.sum * L);
  const estWorkSec =
    recovery || !measured ? null : Math.round(audio.sum * L + words * delay * L);
  const sessions =
    estWorkSec == null ? null : Math.max(1, Math.ceil(estWorkSec / SECONDS_PER_MINUTE / sessionMinutes));

  return {
    date: isoDate(date),
    weekday: WEEKDAY_LABELS[d - 1],
    d,
    loops: recovery ? 0 : L,
    slice: recovery ? 0 : K,
    toRank: recovery ? -1 : K - 1,
    plays: recovery ? 0 : K * L,
    shortfall: recovery ? 0 : Math.max(0, n - K * L),
    words,
    estAudioSec,
    estWorkSec,
    sessions,
    missingAudio: audio.missing,
    recovery,
  };
}

/**
 * Coverage per rank across the Mon–Sat week, collapsed into bands.
 * rank r is inside day d's slice iff r < K_d, so passes(r) = #{d : K_d > r} and
 * loopsPerWeek(r) = Σ_{d : K_d > r} L_d — both monotonically non-increasing in
 * r: head 6 days / 21 loops, tail 1 day / 1 loop. Band edges are exactly the
 * distinct K values, so every rank in a band shares both numbers.
 */
function coverageBands(n: number): CoverageBand[] {
  if (n <= 0) return [];
  const days: { slice: number; loops: number }[] = [];
  for (let d = 1; d <= CYCLE_DAYS; d += 1) {
    const { loops, slice } = sliceFor(n, d);
    days.push({ slice, loops });
  }
  const edges = [...new Set(days.map((x) => x.slice))].sort((a, b) => a - b);
  const bands: CoverageBand[] = [];
  let from = 0;
  for (const edge of [...edges, n]) {
    if (edge <= from) continue;
    const to = Math.min(edge, n) - 1;
    const inside = days.filter((x) => x.slice > from);
    const lines = to - from + 1;
    bands.push({
      fromRank: from,
      toRank: to,
      lines,
      passes: inside.length,
      loopsPerWeek: inside.reduce((a, x) => a + x.loops, 0),
      pct: Math.round((lines / n) * 1000) / 10,
    });
    from = to + 1;
  }
  return bands;
}

/** The whole Mon–Sun cycle for a given N, anchored on the week containing `anchor`. */
export function weekPlan(n: number, anchor: Date = new Date(), inputs: PlanInputs = {}): WeekPlan {
  const monday = mondayOf(anchor);
  const days: DayPlan[] = [];
  for (let i = 0; i < 7; i += 1) {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    days.push(dayPlan(n, date, inputs));
  }
  const breakMinutes = inputs.breakMinutes ?? BREAK_MINUTES;
  const measured = days.some((d) => d.estWorkSec != null);
  const sum = (f: (d: DayPlan) => number | null) =>
    measured ? days.reduce((a, d) => a + (f(d) ?? 0), 0) : null;
  const estAudioSec = sum((d) => d.estAudioSec);
  const estWorkSec = sum((d) => d.estWorkSec);
  const sessions = sum((d) => d.sessions);
  // A break follows every session except the week's last one.
  const breakSec = sessions == null ? null : Math.max(0, sessions - 1) * breakMinutes * SECONDS_PER_MINUTE;
  const plays = days.reduce((a, d) => a + d.plays, 0);
  return {
    planVersion: PLAN_VERSION,
    n,
    monday: isoDate(monday),
    isoWeek: isoWeekOf(anchor),
    days,
    coverage: coverageBands(n),
    totals: {
      plays,
      passesPerLine: n > 0 ? Math.round((plays / n) * 100) / 100 : 0,
      estAudioSec,
      estWorkSec,
      sessions,
      breakSec,
      elapsedSec: estWorkSec == null || breakSec == null ? null : estWorkSec + breakSec,
    },
    measurement: inputs.measurement ?? null,
  };
}

/**
 * Clamp a persisted cursor into a day's slice. A new cycle date always restarts
 * at loop 0 (each day is its own slice × loops); pre-plan progress files carry
 * only the legacy linear `index`, which maps onto `pos` inside today's prefix.
 */
export function clampCursor(
  cursor: { index?: number; date?: string; loop?: number; pos?: number; dayComplete?: boolean },
  date: string,
  loops: number,
  slice: number,
): { index: number; date: string; loop: number; pos: number; dayComplete: boolean } {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
  const fresh = cursor.date !== date;
  const pos = fresh || slice <= 0 ? 0 : clamp(Number(cursor.pos ?? cursor.index ?? 0) || 0, 0, slice - 1);
  const loop = fresh || loops <= 0 ? 0 : clamp(Number(cursor.loop ?? 0) || 0, 0, loops - 1);
  const dayComplete =
    !fresh && loops > 0 && slice > 0 && cursor.dayComplete === true && loop >= loops - 1 && pos >= slice - 1;
  return { index: pos, date, loop, pos, dayComplete };
}
