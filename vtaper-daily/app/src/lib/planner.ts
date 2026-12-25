
import raw from "@/planner.json";
import { templateWeek, programPosition, seasonOf, type ProgramPosition } from "./cycles";

export type Exercise = {
  ex: string;
  target: string;
  sr: string; // "3×10–12" | "2×20 s/side" | "8 min"
  rir: string;
  tempo: string;
  rest: number | string;
};

export type Phase = {
  id: "M1" | "M4" | "M8" | "M12";
  name: string;
  shortName: string;
  weeksLabel: string;
  weeks: number[]; // [from, to] within the repeating 52-week season
  setsPerDay: Record<string, number>;
  intro: string[];
  deloadHead: string;
  deloadExtra: string;
  days: Record<string, Exercise[]>;
};

export type Planner = {
  dayHeaders: { day: string; title: string; focus: string; duration: string }[];
  phases: Phase[];
  deloadRules: string[];
  progression: string[];
  nutrition: {
    phase: string;
    train: { kcal: number; p: number; c: number; f: number; fiber: string };
    rest: { kcal: number; p: number; c: number; f: number; fiber: string };
    weeklyAvg: string;
    balance: string;
  }[];
  /* Rope was intentionally removed from the weekly planner (it lives in the
     daily warm-up now). Optional so old data dumps still typecheck. */
  rope?: { phase: string; freq: string; duration: string; protocol: string; intensity: string }[];
  ropeRules?: string[];
  /* Legacy optional fields from the retired v4.5–v4.10 neural edition
     (paradigm + isometric rules). Absent from the v5.0+ growth plan —
     kept optional so legacy data dumps still typecheck. */
  paradigm?: string[];
  isometricRules?: string[];
  routine: string[];
  rate: string[];
  nutritionNotes: string[];
  honesty: string[];
  deloadNotes: Record<string, string>;
  weekNotes: Record<string, string>;
};

export const P = raw as unknown as Planner;

export const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;
export type DayKey = (typeof DAYS)[number];

export const DAY_LABEL: Record<DayKey, string> = {
  MON: "Monday", TUE: "Tuesday", WED: "Wednesday",
  THU: "Thursday", FRI: "Friday", SAT: "Saturday", SUN: "Sunday",
};

/* Deload weeks are TEMPLATE-relative: they repeat every macrocycle. */
export const DELOAD_WEEKS = [4, 8, 12, 19, 25, 30, 36, 42, 48];

export type WeekType = "Loading" | "Deload" | "Transition" | "Taper";

/* ---- infinite clock (re-exports) ---- */
export {
  programPosition, templateWeek, seasonOf, cycleOf, weekLabel, seasonLabel,
  isCycleStart, effectiveTrainingAge, SEASON_WEEKS, CYCLE_WEEKS,
} from "./cycles";
export type { ProgramPosition } from "./cycles";

/* ---- Block display metadata ------------------------------------------------
   Internally the four phases keep their historical ids (M1/M4/M8/M12) so
   every saved log and backup stays valid. Externally they are BLOCKS inside a
   repeating SEASON — there is no month-based end date. */
export type BlockId = Phase["id"];

export const BLOCKS: {
  id: BlockId;
  index: number;
  label: string;
  short: string;
  weeks: string;
  intent: string;
}[] = [
  { id: "M1", index: 1, label: "Block 1 · Growth Foundation", short: "B1 · Foundation", weeks: "W1–13", intent: "Technique under load; ramp into the high-efficiency volume tier" },
  { id: "M4", index: 2, label: "Block 2 · Accumulation", short: "B2 · Accumulation", weeks: "W14–30", intent: "Full high-efficiency volume tier; double progression" },
  { id: "M8", index: 3, label: "Block 3 · Intensification", short: "B3 · Intensification", weeks: "W31–48", intent: "Same volume, tighter proximity: compounds RIR 1, isolations RIR 0–1" },
  { id: "M12", index: 4, label: "Block 4 · Reveal", short: "B4 · Reveal", weeks: "W49–52", intent: "Minimum-effective dose through the deficit; reveal the taper" },
];

export function blockFor(id: BlockId) {
  return BLOCKS.find((b) => b.id === id) ?? BLOCKS[0];
}

export function blockLabel(id: BlockId): string {
  return blockFor(id).label;
}

export function blockShort(id: BlockId): string {
  return blockFor(id).short;
}

export function phaseIndexForWeek(absWeek: number): number {
  const w = templateWeek(absWeek);
  if (w <= 13) return 0;
  if (w <= 30) return 1;
  if (w <= 48) return 2;
  return 3;
}

export function phaseForWeek(absWeek: number): Phase {
  return P.phases[phaseIndexForWeek(absWeek)];
}

export function weekTypeFor(absWeek: number): WeekType {
  const w = templateWeek(absWeek);
  if (DELOAD_WEEKS.includes(w)) return "Deload";
  if (w === 13) return "Transition";
  if (w === 52) return "Taper";
  return "Loading";
}

export function weekNoteFor(absWeek: number): string {
  const w = String(templateWeek(absWeek));
  return P.deloadNotes[w] || P.weekNotes[w] || "";
}

/** Halve set counts (round down, min 1) or hold durations on deload weeks. */
export function deloadSr(sr: string): string {
  const m = sr.match(/^(\d+)\s*×\s*(.+)$/);
  if (m) {
    const n = parseInt(m[1], 10);
    const rest = m[2];
    const tm = rest.match(/^([\d–\-]+)\s*(s\b|min\b)/);
    if (tm) {
      const halves = tm[1]
        .split(/[–-]/)
        .map((x) => Math.round(parseInt(x, 10) / 2))
        .join("–");
      return `${n}×${halves} ${tm[2]}${rest.slice(tm[0].length)}`;
    }
    if (/^\d/.test(rest)) {
      return `${Math.max(1, Math.floor(n / 2))}×${rest}`;
    }
    return sr;
  }
  const mm = sr.match(/^(\d+)\s*min$/);
  if (mm) return `${Math.max(1, Math.round(parseInt(mm[1], 10) / 2))} min`;
  return sr;
}

export function setsInSr(sr: string): number {
  const m = sr.match(/^(\d+)\s*×/);
  if (m) return parseInt(m[1], 10);
  /* "10 min" mobility flows are NOT working sets — counting them inflated
     Saturday's session total by 1 vs the declared setsPerDay. */
  return 0;
}

export function sessionSets(day: Exercise[], deload: boolean): number {
  const total = day.reduce((acc, e) => acc + setsInSr(e.sr), 0);
  if (!deload) return total;
  return day.reduce((acc, e) => {
    const n = setsInSr(e.sr);
    return acc + (n === 0 ? 0 : Math.max(1, Math.floor(n / 2)));
  }, 0);
}

/* ---- Rope: the separate weekly rope cycles were REMOVED. Jump rope now
   lives only in the daily warm-up (lib/warmup.ts, 3–5 min, same for every
   body). The workout planner stays a pure function of the week. ---- */

/* ---- measurement checkpoints: template-relative, repeat every season ---- */
export function isMeasurementWeek(absWeek: number): boolean {
  const w = templateWeek(absWeek);
  return w % 4 === 0 || w === 13 || w === 26 || w === 52;
}

export function dayHeaderFor(day: DayKey) {
  return P.dayHeaders.find((d) => d.day === day);
}

/** Current ABSOLUTE program week from the stored start date (no 52 clamp).
    Null if no start date. Use programPosition() for cycle/week display. */
export function computedWeek(startDate: string | null, pausedDays = 0): number | null {
  if (!startDate) return null;
  return programPosition(startDate, pausedDays).absWeek;
}

export function todayKey(): DayKey {
  const d = new Date().getDay(); // 0 = Sun
  return DAYS[(d + 6) % 7];
}

const WD_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Deterministic short date label, e.g. "Wed 16 Dec".
 * Hand-formatted (never toLocaleDateString) so the prerendered HTML always
 * matches the client regardless of the viewer's locale — hydration-safe.
 */
export function todayLabel(d: Date = new Date()): string {
  return `${WD_SHORT[d.getDay()]} ${d.getDate()} ${MO_SHORT[d.getMonth()]}`;
}

export function ratioOf(e: { shoulders?: number; waist?: number }): number | null {
  if (e.shoulders && e.waist) return e.shoulders / e.waist;
  return null;
}





