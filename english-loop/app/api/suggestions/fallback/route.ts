/**
 * POST /api/suggestions/fallback
 * Fired by the client watchdog when the S2S model skipped or malformed the
 * show_suggestions tool call (target: <3% of turns). Strict JSON out.
 *
 * Body: { sessionId, level, userTurn, assistantTurn, topicTag? }
 */
import { NextResponse } from "next/server";
import { recordMetric, recordTurn } from "@/lib/server/journal";
import { generateFallbackSuggestions } from "@/lib/server/fallback";
import { DEFAULT_LEVEL } from "@/lib/shared/config";
import { CEFR_LEVELS, type CefrLevel } from "@/lib/shared/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body.sessionId !== "string") {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const level: CefrLevel = CEFR_LEVELS.includes(body.level) ? body.level : DEFAULT_LEVEL;
  const userTurn = String(body.userTurn ?? "").slice(0, 2000);
  const assistantTurn = String(body.assistantTurn ?? "").slice(0, 2000);

  const t0 = Date.now();
  const result = await generateFallbackSuggestions({
    level,
    userTurn,
    assistantTurn,
    topicTag: body.topicTag,
  });
  const latency = Date.now() - t0;

  await recordMetric({
    sessionId: body.sessionId,
    ts: Date.now(),
    kind: "fallback",
    valueMs: latency,
    detail: { ok: result !== null },
  }).catch(() => {});

  if (!result) {
    // Client will render canned chips — invariant preserved.
    return NextResponse.json({ suggestions: null }, { status: 200 });
  }

  await recordTurn({
    sessionId: body.sessionId,
    ts: Date.now(),
    role: "system",
    text: `[fallback-chips] ${result.suggestions.map((s) => s.text).join(" | ")}`,
  }).catch(() => {});

  return NextResponse.json(result);
}
