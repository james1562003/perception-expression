/** GET /api/book-audio/[slug]/[hash] — stream one cached assist MP3 (Range-aware). */
import { existsSync } from "fs";
import { NextResponse } from "next/server";
import { fileResponse, storePath } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string; hash: string }> },
) {
  const { slug, hash: raw } = await params;
  const hash = raw.replace(/\.mp3$/i, ""); // tolerate the extension in URLs
  if (!/^[A-Za-z0-9_.-]+$/.test(slug) || slug === "." || slug === ".." || slug.includes("..")) {
    return NextResponse.json({ error: "bad_slug" }, { status: 400 });
  }
  if (!/^[0-9a-f]{40}$/.test(hash)) {
    return NextResponse.json({ error: "bad_hash" }, { status: 400 });
  }
  try {
    const abs = storePath("book-audio", slug, `${hash}.mp3`);
    if (!existsSync(abs)) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return fileResponse(abs, req, "audio/mpeg");
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
