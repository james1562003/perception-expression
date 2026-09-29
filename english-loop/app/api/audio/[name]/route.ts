/** GET /api/audio/[name] — stream an MP3 from the store (Range-aware for <audio>). */
import { existsSync } from "fs";
import { NextResponse } from "next/server";
import { fileResponse, storePath } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  try {
    const abs = storePath("audio", name);
    if (!existsSync(abs)) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return fileResponse(abs, req, "audio/mpeg");
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
