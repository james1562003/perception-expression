/**
 * /api/plan — the learner's plan (owner-fixed), derived from LIVE N.
 *
 * GET            → {planVersion, n, today, week, config, cursor, planner, measurement}
 * GET ?date=YYYY-MM-DD → same, anchored on that day's cycle week
 *
 * Nothing is stored as a rank list: N = current master line count, day d
 * (Mon=1…Sat=6) runs L = 7−d loops over K = floor(N/L) lines — a cumulative
 * prefix from rank 0 — and Sunday is recovery. The formula lives in
 * lib/shared/plan.ts; tools/week_plan.py mirrors it for the morning CLI.
 * Time estimates sum measured MP3 durations (tools/measure_audio.py); with no
 * measurement they are null and the UI prints "—".
 */
import { NextResponse } from "next/server";
import { clampCursor, dayPlan, isoDate, weekPlan, PLAN_VERSION } from "@/lib/shared/plan";
import {
  durationsForRank,
  readAudioDurations,
  readCorpus,
  readDrillConfig,
  readPlannerStatus,
  readProgress,
} from "@/lib/server/corpus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Parse YYYY-MM-DD as a *local* date (never UTC — that would shift the day). */
function parseLocalDate(s: string | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const now = new Date();
    const anchor = parseLocalDate(url.searchParams.get("date")) ?? now;

    const [records, config, durations, progress] = await Promise.all([
      readCorpus(),
      readDrillConfig(),
      readAudioDurations(),
      readProgress(),
    ]);
    const n = records.length;
    if (!n) {
      return NextResponse.json(
        { error: "corpus_unavailable — run: python3 tools/import_corpus.py" },
        { status: 500 },
      );
    }

    const inputs = {
      words: records.map((r) => r.words),
      durations: durationsForRank(records, durations),
      measurement: durations?.measurement ?? null,
      delaySecondsPerWord: config.delaySecondsPerWord,
      sessionMinutes: config.sessionMinutes,
      breakMinutes: config.breakMinutes,
    };
    const week = weekPlan(n, anchor, inputs);
    const today = week.days.find((d) => d.date === isoDate(anchor)) ?? dayPlan(n, anchor, inputs);
    const cursor = clampCursor(progress.drill, today.date, today.loops, today.slice);

    return NextResponse.json({
      planVersion: PLAN_VERSION,
      n,
      generatedAt: now.toISOString(),
      today,
      week,
      config,
      cursor,
      planner: await readPlannerStatus(n, week.monday),
      measurement: week.measurement,
    });
  } catch (err) {
    console.error("[plan]", err);
    return NextResponse.json({ error: "plan_unavailable" }, { status: 500 });
  }
}
