/**
 * Shelf-cover disk cache (data/covers/, gitignored + clean.sh-safe).
 * Covers are rendered once by the reader client (pdf.js page-1 over a Range
 * fetch) and POSTed here; from then on the shelf paints them as immutable
 * static images — zero pdf.js work on reload. The cache key folds in the
 * book's mtime+size version, so an edited book misses and re-generates
 * automatically; there is nothing to invalidate by hand.
 */
import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";

const DIR = path.join(process.cwd(), "data", "covers");
/** Generous cap for a ~320 px wide q0.72 thumbnail (typically 15–40 KB). */
export const COVER_MAX_BYTES = 512 * 1024;

/** The version string both sides must agree on: `<mtimeMs>-<size>`. */
export const coverVersion = (st: { mtimeMs: number; size: number }) =>
  `${Math.round(st.mtimeMs)}-${st.size}`;

/** Content-addressed cache file — sha1 hex, so no path can escape DIR. */
export const coverFile = (name: string, v: string) =>
  path.join(DIR, createHash("sha1").update(`${name}\u0000${v}`).digest("hex") + ".jpg");

export async function readCover(file: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(file);
  } catch {
    return null;
  }
}

/** Plausible complete JPEG: SOI magic + EOI trailer, within the size cap. */
export function isJpeg(bytes: Buffer): boolean {
  return (
    bytes.length >= 4 &&
    bytes.length <= COVER_MAX_BYTES &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9
  );
}

export async function writeCover(file: string, bytes: Buffer): Promise<void> {
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(file + ".tmp", bytes);
  await fs.rename(file + ".tmp", file); // atomic — no torn cache files
}
