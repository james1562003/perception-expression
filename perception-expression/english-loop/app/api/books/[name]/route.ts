/** GET /api/books/[name] — stream a PDF from the store (Range-aware for pdf.js). */
import { existsSync } from "fs";
import { NextResponse } from "next/server";
import { fileResponse, storePath } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  try {
    const abs = storePath("books", name);
    if (!existsSync(abs)) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return fileResponse(abs, req, "application/pdf");
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
