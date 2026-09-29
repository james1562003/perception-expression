/**
 * GET /api/assist/[name]?page=N — merged voice-assist metadata for one page.
 *
 * Reads the book's manifest (tools/extract_book_text.mjs) and audio index
 * (tools/book_audio.py) from $STORE_PATH/book-audio/ and joins them per
 * sentence: sha1(text + \0 + voice) → { durMs, marks } so the client can pace
 * the word highlight on real audio. 404 no_manifest = assist not prepared
 * for this book yet (the reader degrades gracefully).
 */
import { createHash } from "crypto";
import { promises as fs } from "fs";
import { NextResponse } from "next/server";
import { storePath } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

type ManifestSentence = { text: string; words: number; from: number; to: number };
type ManifestPage = { page: number; sentences: ManifestSentence[]; furniture?: number[] };
type AudioIndex = {
  voice: string | null;
  sentences: Record<string, { durMs: number | null; marks: number[][] | null; marksV?: number | null }>;
};

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const page = Math.max(1, Math.trunc(Number(new URL(req.url).searchParams.get("page") ?? 1)) || 1);
  const slug = name.replace(/\.pdf$/i, "").replace(/[^\w.-]+/g, "_");
  const read = async (f: string) => {
    try {
      return JSON.parse(await fs.readFile(storePath("book-audio", slug, f), "utf8"));
    } catch {
      return null;
    }
  };
  try {
    const [manifest, audio] = (await Promise.all([
      read("manifest.json"),
      read("audio.json"),
    ])) as [
      { book: string; voice: string | null; pages: ManifestPage[] } | null,
      AudioIndex | null,
    ];
    if (!manifest) {
      return NextResponse.json({ error: "no_manifest" }, { status: 404, headers: NO_STORE });
    }
    const voice = audio?.voice ?? manifest.voice ?? null;
    const pg = (manifest.pages ?? []).find((p) => p.page === page);
    const sentences = (pg?.sentences ?? []).map((s) => {
      const hash = createHash("sha1").update(`${s.text}\u0000${voice ?? ""}`).digest("hex");
      const a = voice ? audio?.sentences?.[hash] : undefined;
      return {
        text: s.text,
        words: s.words,
        from: s.from,
        to: s.to,
        hash,
        durMs: a?.durMs ?? null,
        marks: a?.marks ?? null,
        marksV: a?.marksV ?? null,
        have: !!a,
      };
    });
    return NextResponse.json(
      { voice, page, numPages: manifest.pages?.length ?? 0, slug, furniture: pg?.furniture ?? [], sentences },
      { headers: NO_STORE },
    );
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
