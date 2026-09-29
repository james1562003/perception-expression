/**
 * /api/covers/[name] — disk-cached shelf covers (see lib/server/covers.ts).
 *
 * GET  ?v=<mtimeMs>-<size> → 200 image/jpeg, cached immutable by the browser
 *                            (the key contains the version, so this is safe),
 *                          | 404 no_cover, no-store → client renders + POSTs.
 * POST ?v=...  body=JPEG   → 201 persisted; v must match the book's live stat
 *                            (409 stale_version otherwise — the book changed
 *                            mid-render; the next shelf load re-versions).
 */
import { statSync } from "fs";
import { NextResponse } from "next/server";
import {
  COVER_MAX_BYTES,
  coverFile,
  coverVersion,
  isJpeg,
  readCover,
  writeCover,
} from "@/lib/server/covers";
import { storePath } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** Live stat of the book, or null (missing / escape attempt / no STORE_PATH). */
function bookStat(name: string) {
  try {
    return statSync(storePath("books", name));
  } catch {
    return null;
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const v = new URL(req.url).searchParams.get("v") ?? "";
  if (!v || !bookStat(name)) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  }
  const bytes = await readCover(coverFile(name, v));
  if (!bytes) {
    return NextResponse.json({ error: "no_cover" }, { status: 404, headers: NO_STORE });
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(bytes.length),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const v = new URL(req.url).searchParams.get("v") ?? "";
  const st = v ? bookStat(name) : null;
  if (!st) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (v !== coverVersion(st)) {
    return NextResponse.json({ error: "stale_version" }, { status: 409 });
  }
  const claimed = Number(req.headers.get("content-length") ?? 0);
  if (claimed > COVER_MAX_BYTES) {
    return NextResponse.json({ error: "too_large" }, { status: 413 });
  }
  const bytes = Buffer.from(await req.arrayBuffer());
  if (!isJpeg(bytes)) {
    return NextResponse.json({ error: "not_a_jpeg_or_too_large" }, { status: 415 });
  }
  await writeCover(coverFile(name, v), bytes);
  return NextResponse.json({ ok: true, bytes: bytes.length }, { status: 201 });
}
