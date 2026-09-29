/** GET /api/dict?w=word — meaning + usage example, cached locally (offline after first lookup). */
import { NextResponse } from "next/server";
import { formatMean, isWordShape, lookup } from "@/lib/server/dict";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const w = (new URL(req.url).searchParams.get("w") ?? "").trim().toLowerCase();
  if (!isWordShape(w)) return NextResponse.json({ error: "bad_word" }, { status: 400 });
  const { entry, reason } = await lookup(w);
  if (!entry) return NextResponse.json({ error: "offline_no_cache", reason }, { status: 502 });
  return NextResponse.json({ ...entry, mean: formatMean(entry) });
}
