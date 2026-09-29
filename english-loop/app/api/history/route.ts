/**
 * /api/history — TALK memory layer (append-only JSONL, data/talk_history.jsonl).
 * POST {kind:"chat", …}   → append one completed-chat record (rebuilt server-side
 *                           with caps; ts is server clock, never client).
 * POST {kind:"rating", value:1..5} → bound server-side to the last chat record.
 * GET  → { count, summary } (band EMA / 7d count / avg rating for strip + draw).
 */
import { NextResponse } from "next/server";
import { appendHistory, readHistory, summarize } from "@/lib/server/history";
import { CEFR_LEVELS, type ChatEndedBy, type ChatRecord, type CefrLevel } from "@/lib/shared/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ENDED_BY: ChatEndedBy[] = ["timer", "drop", "user"];

export async function GET() {
  const lines = await readHistory();
  const { summary } = summarize(lines, Date.now(), "");
  return NextResponse.json({ count: lines.length, summary });
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  if (!b) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    if (b.kind === "rating") {
      const value = Number(b.value);
      if (!Number.isInteger(value) || value < 1 || value > 5) {
        return NextResponse.json({ error: "bad_request" }, { status: 400 });
      }
      let chatTs = 0;
      for (const r of await readHistory()) if (r.kind === "chat") chatTs = r.ts; // file order → latest
      if (!chatTs) return NextResponse.json({ error: "no_chat" }, { status: 400 });
      await appendHistory({ kind: "rating", ts: Date.now(), chatTs, value });
      return NextResponse.json({ ok: true });
    }
    if (b.kind !== "chat" || !ENDED_BY.includes(b.endedBy)) {
      return NextResponse.json({ error: "bad_request" }, { status: 400 });
    }
    const uint = (v: unknown, max: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 0), max) : 0;
    };
    const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
    const rec: ChatRecord = {
      kind: "chat",
      ts: Date.now(),
      packId: str(b.packId, 64),
      slot: uint(b.slot, 99),
      role: str(b.role, 40),
      scenarioId: str(b.scenarioId, 32),
      level: (CEFR_LEVELS.includes(b.level) ? b.level : "B1") as CefrLevel,
      voice: str(b.voice, 32),
      minutes: Math.min(Math.max(Number(b.minutes) || 0, 0), 600),
      endedBy: b.endedBy as ChatEndedBy,
      metrics: {
        tool: uint(b.metrics?.tool, 1e6),
        fallback: uint(b.metrics?.fallback, 1e6),
        canned: uint(b.metrics?.canned, 1e6),
        interrupts: uint(b.metrics?.interrupts, 1e6),
      },
    };
    if (Number.isFinite(Number(b.tier))) rec.tier = uint(b.tier, 4);
    await appendHistory(rec);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[history] append failed:", err);
    return NextResponse.json({ error: "write_failed" }, { status: 500 });
  }
}
