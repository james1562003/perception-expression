/** GET /api/packs/[id] — full pack + effective shape (clamped I1-safe) + per-scenario history stats. */
import { NextResponse } from "next/server";
import { readHistory, summarize } from "@/lib/server/history";
import { clampShape, listPacks, readConfig } from "@/lib/server/packs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cfg = await readConfig();
  const packs = await listPacks(cfg.allowMaturePacks === true);
  const pack = packs.find((p) => p.id === id);
  if (!pack) return NextResponse.json({ error: "pack_not_found" }, { status: 404 });
  const hist = await readHistory();
  const { scenarios } = summarize(hist, Date.now(), pack.id);
  return NextResponse.json({ pack, config: clampShape({ ...cfg, ...pack.shape }), scenarioStats: scenarios });
}
