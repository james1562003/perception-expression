/** POST /api/turns — append a turn/metric record to the session journal. */
import { NextResponse } from "next/server";
import { recordMetric, recordTurn } from "@/lib/server/journal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body.sessionId !== "string") {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  try {
    if (body.kind) {
      await recordMetric({
        sessionId: body.sessionId,
        ts: body.ts ?? Date.now(),
        kind: body.kind,
        valueMs: body.valueMs,
        detail: body.detail,
      });
    } else {
      await recordTurn({
        sessionId: body.sessionId,
        ts: body.ts ?? Date.now(),
        role: body.role === "assistant" ? "assistant" : body.role === "system" ? "system" : "user",
        text: String(body.text ?? "").slice(0, 4000),
        meta: body.meta,
      });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[turns] write failed:", err);
    return NextResponse.json({ error: "write_failed" }, { status: 500 });
  }
}
