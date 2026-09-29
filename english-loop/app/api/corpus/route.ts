/**
 * /api/corpus — the drill playlist: today's slice of the cleaned corpus.
 *
 * GET                 → {config, sentences (today's K-line prefix), index, n,
 *                        plan, week, cursor, planner, measurement}
 * GET ?date=YYYY-MM-DD → the same for another day of the cycle
 * DELETE ?index=N     → remove the line from the master deck, adjust saved
 *                       progress AND re-flow today's slice from the new N
 *                       (K may shrink). The sentence's MP3 in the store is
 *                       never touched — source audio survives a Del by design.
 *
 * The full deck is never served: the day's slice is a cumulative prefix from
 * rank 0, so a served position === its rank === its JSONL line index, and L = 7−d
 * loops over K = floor(N/L) lines is the whole playlist. N is the live master
 * line count, re-read on every request — nothing is hardcoded.
 */
import { promises as fs } from "fs";
import { NextResponse } from "next/server";
import { clampCursor, dayPlan, isoDate, weekPlan, PLAN_VERSION } from "@/lib/shared/plan";
import type { DrillCursor } from "@/lib/shared/types";
import {
  CORPUS_FILE,
  durationsForRank,
  parseCorpusLine,
  readAudioDurations,
  readCorpus,
  readCorpusLines,
  readDrillConfig,
  readPlannerStatus,
  readProgress,
  writeProgress,
} from "@/lib/server/corpus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseLocalDate(s: string | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const anchor = parseLocalDate(url.searchParams.get("date")) ?? new Date();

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
    const plan = week.days.find((d) => d.date === isoDate(anchor)) ?? dayPlan(n, anchor, inputs);
    const cursor = clampCursor(progress.drill, plan.date, plan.loops, plan.slice);

    // Legacy index contract: the cursor inside today's slice.
    let index = cursor.pos;
    if (!Number.isInteger(index) || index < 0 || index >= Math.max(1, plan.slice)) index = 0;

    return NextResponse.json({
      planVersion: PLAN_VERSION,
      config,
      sentences: records.slice(0, plan.slice),
      index,
      n,
      plan,
      week,
      cursor,
      planner: await readPlannerStatus(n, week.monday),
      measurement: week.measurement,
    });
  } catch (err) {
    console.error("[corpus]", err);
    return NextResponse.json(
      { error: "corpus_unavailable — run: python3 tools/import_corpus.py" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  const idx = Number(new URL(req.url).searchParams.get("index"));
  try {
    const lines = await readCorpusLines();
    if (!Number.isInteger(idx) || idx < 0 || idx >= lines.length) {
      return NextResponse.json({ error: "bad_index" }, { status: 400 });
    }
    const text = parseCorpusLine(lines[idx]);
    lines.splice(idx, 1);
    await fs.writeFile(CORPUS_FILE(), lines.length ? lines.join("\n") + "\n" : "");

    // Deliberate: the sentence's MP3 under $STORE_PATH/audio is NOT deleted.
    // Del only removes the line from the deck; the source audio stays put.

    // ── Re-flow: N just shrank by one → today's K = floor(N/L) may shrink too.
    // Re-read the master (never the in-memory list) so the new N is the file's.
    const [records, config, durations, progress] = await Promise.all([
      readCorpus(),
      readDrillConfig(),
      readAudioDurations(),
      readProgress(),
    ]);
    const newN = records.length;
    const now = new Date();
    const plan = dayPlan(newN, now, {
      words: records.map((r) => r.words),
      durations: durationsForRank(records, durations),
      measurement: durations?.measurement ?? null,
      delaySecondsPerWord: config.delaySecondsPerWord,
      sessionMinutes: config.sessionMinutes,
      breakMinutes: config.breakMinutes,
    });
    const prev: DrillCursor = progress.drill;
    const prevPos = Number(prev.pos ?? prev.index ?? 0) || 0;
    const shifted = idx < prevPos ? prevPos - 1 : prevPos; // ranks below the cut slide down
    const cursor = clampCursor(
      { ...prev, pos: shifted, index: shifted },
      plan.date,
      plan.loops,
      plan.slice,
    );
    // A shrink can strand the cursor past the new slice end → back inside it.
    if (plan.slice > 0 && cursor.pos >= plan.slice) cursor.pos = plan.slice - 1;
    if (cursor.pos < plan.slice - 1 || cursor.loop < plan.loops - 1) cursor.dayComplete = false;
    cursor.index = cursor.pos;

    try {
      await writeProgress({ ...progress, drill: cursor });
    } catch { /* progress not initialized */ }

    return NextResponse.json({ ok: true, count: newN, deleted: text, plan, cursor });
  } catch (err) {
    console.error("[corpus] delete failed:", err);
    return NextResponse.json({ error: "delete_failed" }, { status: 500 });
  }
}
