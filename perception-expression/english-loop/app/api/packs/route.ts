/**
 * GET /api/packs — visible pack metadata + clamped talk shape.
 * Pack choice is session-scoped client state (startup = none/free talk);
 * nothing is persisted here anymore.
 */
import { NextResponse } from "next/server";
import { clampShape, listPacks, packMeta, readConfig } from "@/lib/server/packs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const cfg = await readConfig();
    const packs = await listPacks(cfg.allowMaturePacks === true);
    return NextResponse.json({ packs: packs.map(packMeta), config: clampShape(cfg) });
  } catch (err) {
    return NextResponse.json({ packs: [], config: clampShape(null), error: (err as Error).message });
  }
}
