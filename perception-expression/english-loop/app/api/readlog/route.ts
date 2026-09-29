/**
 * /api/readlog — READ analytics (data/reading_log.jsonl, append-only).
 * POST → append one flushed reading interval (rebuilt server-side with caps;
 *        ts is server clock; wpm recomputed — client values never trusted).
 * GET  → { summary } for the shelf: streak · week totals · per-book latest
 *        coverage.
 */
import { NextResponse } from "next/server";
import { appendReadLog, summarizeReadLog } from "@/lib/server/readlog";
import type { ReadLogLine } from "@/lib/shared/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ summary: await summarizeReadLog(Date.now()) });
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b.book !== "string" || !b.book.trim()) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const num = (v: unknown, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0;
  };
  const words = Math.trunc(num(b.words, 1e7));
  const minutes = Math.round(num(b.minutes, 1440) * 10) / 10;
  const a = b.assist as Record<string, unknown> | undefined;
  const assist =
    a && typeof a === "object"
      ? {
          words: Math.trunc(num(a.words, 1e6)),
          minutes: Math.round(num(a.minutes, 1440) * 10) / 10,
          wpm: Math.trunc(num(a.wpm, 600)),
        }
      : undefined;
  const line: ReadLogLine = {
    ts: Date.now(),
    book: b.book.slice(0, 200),
    minutes,
    pages: Math.trunc(num(b.pages, 1e5)),
    words,
    newSeen: Math.trunc(num(b.newSeen, 1e6)),
    learned: Math.trunc(num(b.learned, 1e6)),
    wpm: words > 0 && minutes > 0 ? Math.round(words / minutes) : 0,
    coverage: Math.round(num(b.coverage, 100) * 10) / 10,
    ...(assist && assist.words > 0 ? { assist } : {}),
  };
  try {
    await appendReadLog(line);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[readlog] append failed:", err);
    return NextResponse.json({ error: "write_failed" }, { status: 500 });
  }
}
