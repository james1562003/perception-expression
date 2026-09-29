/**
 * /api/progress — single JSON progress file for the drill cursor + per-book pages.
 * GET  → {drill:{index,date?,d?,loop?,pos?,dayComplete?}, books:{[name]:page}}
 *        (initialized from drill_config on first run)
 * POST → shallow-merge {drill?, books?} and persist.
 *
 * The drill cursor is the plan's position inside *today's* slice × loops:
 * `pos` = rank inside the K-line prefix, `loop` = which of the L passes. The
 * legacy linear `index` is kept in step with `pos` so pre-plan files still load.
 */
import { promises as fs } from "fs";
import { NextResponse } from "next/server";
import type { DrillCursor } from "@/lib/shared/types";
import { PROGRESS_FILE, readProgress, writeProgress } from "@/lib/server/corpus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const p = await readProgress();
  try {
    await fs.access(PROGRESS_FILE());
  } catch {
    await writeProgress(p); // first run: persist the seeded cursor
  }
  return NextResponse.json(p);
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const p = await readProgress();

  const d = body.drill as Partial<DrillCursor> | undefined;
  if (d) {
    const int = (v: unknown, min: number) => (Number.isInteger(v) && (v as number) >= min ? (v as number) : null);
    const index = int(d.index, 0);
    const pos = int(d.pos, 0);
    const loop = int(d.loop, 0);
    const day = int(d.d, 1);
    if (index !== null) p.drill.index = index;
    if (pos !== null) p.drill.pos = pos;
    if (loop !== null) p.drill.loop = loop;
    if (day !== null) p.drill.d = day;
    if (typeof d.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.date)) p.drill.date = d.date;
    if (typeof d.dayComplete === "boolean") p.drill.dayComplete = d.dayComplete;
    // Keep the legacy cursor meaningful for anything still reading `index`.
    if (index === null && pos !== null) p.drill.index = pos;
  }

  if (body.books) {
    for (const [k, v] of Object.entries(body.books as Record<string, unknown>)) {
      if (Number.isInteger(v)) p.books[k] = v as number;
    }
  }
  await writeProgress(p);
  return NextResponse.json({ ok: true });
}
