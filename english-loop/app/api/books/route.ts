/** GET /api/books — list PDFs in $STORE_PATH/books. */
import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { storePath } from "@/lib/server/store";
import { BREAK_MINUTES, FONT_SIZE, SESSION_MINUTES, ASSIST_RATE } from "@/lib/shared/defaults";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const files = await fs.readdir(storePath("books"));
    const books = files.filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
    // Per-book version meta for the cover cache (/api/covers): mtime+size key
    // the shelf's <img> URLs, so edited books re-generate and unchanged ones
    // stay browser-cached forever.
    const meta: Record<string, { size: number; mtimeMs: number }> = {};
    await Promise.all(
      books.map(async (f) => {
        try {
          const st = await fs.stat(storePath("books", f));
          meta[f] = { size: st.size, mtimeMs: Math.round(st.mtimeMs) };
        } catch {
          /* unreadable stat → no cover version → placeholder tile */
        }
      }),
    );
    // Defaults live in one place (lib/shared/defaults.ts), not per route.
    let sessionMinutes = SESSION_MINUTES;
    let breakMinutes = BREAK_MINUTES;
    let fontSize = FONT_SIZE;
    let assistRate = ASSIST_RATE;
    const RC = path.join(process.cwd(), "data", "corpus", "read_config.json");
    try {
      const cfg = JSON.parse(await fs.readFile(RC, "utf8"));
      sessionMinutes = cfg.sessionMinutes ?? SESSION_MINUTES;
      breakMinutes = cfg.breakMinutes ?? BREAK_MINUTES;
      fontSize = cfg.fontSize ?? FONT_SIZE;
      assistRate = cfg.assistRate ?? ASSIST_RATE;
    } catch {
      await fs
        .writeFile(
          RC,
          JSON.stringify(
            { sessionMinutes: SESSION_MINUTES, breakMinutes: BREAK_MINUTES, fontSize: FONT_SIZE, assistRate: ASSIST_RATE },
            null,
            2,
          ) + "\n",
        )
        .catch(() => {});
    }
    return NextResponse.json({
      books,
      meta,
      config: { sessionMinutes, breakMinutes, fontSize, assistRate },
    });
  } catch (err) {
    return NextResponse.json(
      { books: [], error: (err as Error).message },
      { status: (err as Error).message.includes("STORE_PATH") ? 500 : 200 },
    );
  }
}
