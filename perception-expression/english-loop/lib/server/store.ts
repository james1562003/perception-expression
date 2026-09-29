/**
 * Local store access (STORE_PATH from .env.local — external, server-only).
 * Layout: $STORE_PATH/books/*.pdf  ·  $STORE_PATH/audio/*.mp3
 */
import { createReadStream, statSync } from "fs";
import path from "path";
import { Readable } from "stream";

export function storePath(...parts: string[]): string {
  const root = process.env.STORE_PATH;
  if (!root) throw new Error("STORE_PATH is not set in .env.local");
  const abs = path.resolve(root, ...parts);
  const resolvedRoot = path.resolve(root);
  if (abs !== resolvedRoot && !abs.startsWith(resolvedRoot + path.sep)) {
    throw new Error("path escapes store");
  }
  return abs;
}

/** Stream a file as a Response, honoring Range requests (pdf.js + <audio> seek). */
export function fileResponse(abs: string, req: Request, contentType: string): Response {
  const { size } = statSync(abs);
  const range = req.headers.get("range");
  const headers = new Headers({ "Content-Type": contentType, "Accept-Ranges": "bytes" });

  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    const start = m?.[1] ? parseInt(m[1], 10) : 0;
    const end = Math.min(m?.[2] ? parseInt(m[2], 10) : size - 1, size - 1);
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(Readable.toWeb(createReadStream(abs, { start, end })) as ReadableStream, {
      status: 206,
      headers,
    });
  }
  headers.set("Content-Length", String(size));
  return new Response(Readable.toWeb(createReadStream(abs)) as ReadableStream, { headers });
}

/** pygame-compatible audio filename: slashes → dashes, + ".mp3". */
export function audioFileName(sentence: string): string {
  return sentence.replace(/\//g, "-").replace(/\\/g, "-") + ".mp3";
}
