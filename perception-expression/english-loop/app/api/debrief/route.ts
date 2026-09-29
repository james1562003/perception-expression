/**
 * POST /api/debrief { sessionId } — opt-in coaching readout for the chat that
 * just ended (D key on break screens). Generates via Flash-Lite, appends a
 * debrief line bound to the last chat record (rating-style binding), returns
 * { debrief } or { debrief: null } on any failure (client shows ✗).
 */
import { NextResponse } from "next/server";
import { generateDebrief } from "@/lib/server/debrief";
import { appendHistory, readHistory } from "@/lib/server/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const sessionId = String(b?.sessionId ?? "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
  if (!sessionId) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const debrief = await generateDebrief(sessionId);
  if (!debrief) return NextResponse.json({ debrief: null });

  let chatTs = 0;
  for (const r of await readHistory()) if (r.kind === "chat") chatTs = r.ts; // latest chat
  if (chatTs) {
    await appendHistory({ kind: "debrief", ts: Date.now(), chatTs, ...debrief }).catch((err) =>
      console.error("[debrief] history append failed:", err),
    );
  }
  return NextResponse.json({ debrief });
}
