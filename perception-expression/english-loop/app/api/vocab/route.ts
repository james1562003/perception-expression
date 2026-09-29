/**
 * /api/vocab — READ word memory (data/vocab.json; replaces legacy /api/words).
 * GET  → { vocab }
 * POST → { word, act: "set" | "good" | "again" | "del", st?, ctx?, mean?, book?, page? }
 *        → { ok, word, rec } ("good"/"again" on an unknown word → 404)
 */
import { NextResponse } from "next/server";
import { isWordShape } from "@/lib/server/dict";
import { delWord, gradeWord, readVocab, setWord } from "@/lib/server/vocab";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ vocab: await readVocab() });
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const word = String(b?.word ?? "").trim().toLowerCase();
  if (!isWordShape(word)) return NextResponse.json({ error: "bad_word" }, { status: 400 });
  try {
    if (b.act === "del") {
      await delWord(word);
      return NextResponse.json({ ok: true, word, rec: null });
    }
    if (b.act === "good" || b.act === "again") {
      const rec = await gradeWord(word, b.act);
      if (!rec) return NextResponse.json({ error: "unknown_word" }, { status: 404 });
      return NextResponse.json({ ok: true, word, rec });
    }
    if (b.act === "set") {
      const rec = await setWord(word, {
        ctx: typeof b.ctx === "string" ? b.ctx.slice(0, 300) : undefined,
        mean: typeof b.mean === "string" ? b.mean.slice(0, 300) : undefined,
        book: typeof b.book === "string" ? b.book.slice(0, 120) : undefined,
        page: Number.isInteger(b.page) && b.page >= 0 ? Math.min(b.page, 1e6) : undefined,
      });
      return NextResponse.json({ ok: true, word, rec });
    }
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  } catch (err) {
    console.error("[vocab] failed:", err);
    return NextResponse.json({ error: "write_failed" }, { status: 500 });
  }
}
