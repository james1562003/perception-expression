
/* ============================================================================
   V-Taper Daily — TAPER GEOMETRY (pure, no imports)

   The protocol's aesthetic target is a shoulder : waist ratio. Skeletal width
   is fixed; the ratio is built from lateral-delt + lat width and a tight waist.
   This module turns measurements into an honest scoreboard:

     ratio        = shoulders ÷ waist
     shoulders    = 1.55 × waist   (milestone A)
     shoulders    = 1.618 × waist  (direction, not a deadline)
     target waist = shoulders ÷ 1.55 (or ÷ 1.618) at current shoulder width

   No projection is promised. The numbers update from the user's own tape
   measurements, so the same math works for every body type and every season.
   ========================================================================== */

import type { WeeklyEntry } from "./profile";

export type TaperPoint = {
  week: number;
  waistCm: number;
  shouldersCm: number;
  ratio: number;
};

export type TaperMath = {
  ratio: number;
  /** shoulders needed at the current waist */
  shouldersFor155: number;
  shouldersFor1618: number;
  /** waist needed at the current shoulder width */
  waistFor155: number;
  waistFor1618: number;
  /** signed gaps (positive = still to gain / lose) */
  deltaShoulders155: number;
  deltaShoulders1618: number;
  deltaWaist155: number;
  deltaWaist1618: number;
};

export type TaperBand = {
  id: "baseline" | "building" | "strong" | "elite" | "goal";
  label: string;
  note: string;
};

/** Every weekly entry that has both a waist and a shoulder measurement. */
export function taperSeries(
  weekly: Record<string, WeeklyEntry>,
  upToWeek: number
): TaperPoint[] {
  return Object.entries(weekly)
    .map(([w, e]) => ({ week: Number(w), waistCm: e?.waist, shouldersCm: e?.shoulders }))
    .filter(
      (p): p is { week: number; waistCm: number; shouldersCm: number } =>
        Number.isFinite(p.week) &&
        p.week >= 1 &&
        p.week <= upToWeek &&
        typeof p.waistCm === "number" &&
        typeof p.shouldersCm === "number" &&
        p.waistCm > 30 &&
        p.shouldersCm > 30
    )
    .map((p) => ({ ...p, ratio: p.shouldersCm / p.waistCm }))
    .sort((a, b) => a.week - b.week);
}

export function latestTaper(
  weekly: Record<string, WeeklyEntry>,
  upToWeek: number
): TaperPoint | null {
  const s = taperSeries(weekly, upToWeek);
  return s.length ? s[s.length - 1] : null;
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

export function taperMath(shouldersCm: number, waistCm: number): TaperMath {
  return {
    ratio: r2(shouldersCm / waistCm),
    shouldersFor155: r1(1.55 * waistCm),
    shouldersFor1618: r1(1.618 * waistCm),
    waistFor155: r1(shouldersCm / 1.55),
    waistFor1618: r1(shouldersCm / 1.618),
    deltaShoulders155: r1(1.55 * waistCm - shouldersCm),
    deltaShoulders1618: r1(1.618 * waistCm - shouldersCm),
    deltaWaist155: r1(waistCm - shouldersCm / 1.55),
    deltaWaist1618: r1(waistCm - shouldersCm / 1.618),
  };
}

/** Visual milestone bands. These are coaching labels, NOT measured health
    thresholds; the 1.55–1.618 zone is a direction, not a guarantee. */
export function taperBand(ratio: number): TaperBand {
  if (ratio >= 1.55)
    return { id: "goal", label: "Goal zone", note: "Strong visual V. Hold the waist and keep adding width slowly." };
  if (ratio >= 1.5)
    return { id: "elite", label: "Elite visual taper", note: "Top-tier natural proportions for most frames. Progress now comes from width, not waist loss." };
  if (ratio >= 1.4)
    return { id: "strong", label: "Strong taper", note: "The central multi-season outcome. Keep the waist tight while width accumulates." };
  if (ratio >= 1.3)
    return { id: "building", label: "Building", note: "Foundation zone. Delt/lat width and waist control both have room to move." };
  return { id: "baseline", label: "Baseline", note: "Start of the geometry. Measure monthly; the ratio moves slowly and honestly." };
}





