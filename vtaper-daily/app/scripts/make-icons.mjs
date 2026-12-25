
/* Regenerates the PWA icons + iOS splash images (white V on black).
   Zero dependencies: hand-rolled PNG encoder (zlib) + polygon rasterizer.
   Usage: node scripts/make-icons.mjs */
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
mkdirSync(OUT, { recursive: true });

/* ---------- minimal PNG encoder (RGB, 8-bit, filter 0) ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(w, h, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ---------- V rasterizer (two convex quads, 2×2 supersampling) ---------- */
const LEFT = [[0.1, 0.08], [0.3, 0.08], [0.56, 0.92], [0.44, 0.92]];
const RIGHT = [[0.7, 0.08], [0.9, 0.08], [0.56, 0.92], [0.44, 0.92]];
function inQuad(x, y, q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = q[i];
    const [x2, y2] = q[(i + 1) % 4];
    const c = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
    if (c !== 0) {
      const s = c > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
  }
  return true;
}
function drawV(w, h, boxX, boxY, boxW, boxH) {
  const rgb = Buffer.alloc(w * h * 3, 0); // black background
  const x0 = Math.max(0, Math.floor(boxX)), x1 = Math.min(w, Math.ceil(boxX + boxW));
  const y0 = Math.max(0, Math.floor(boxY)), y1 = Math.min(h, Math.ceil(boxY + boxH));
  const S = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      let cov = 0;
      for (const [sx, sy] of S) {
        const nx = (px + sx - boxX) / boxW;
        const ny = (py + sy - boxY) / boxH;
        if (nx < 0 || nx > 1 || ny < 0 || ny > 1) continue;
        if (inQuad(nx, ny, LEFT) || inQuad(nx, ny, RIGHT)) cov++;
      }
      if (cov) {
        const v = Math.round(255 * (cov / 4)); // white V coverage on black
        const o = (py * w + px) * 3;
        rgb[o] = rgb[o + 1] = rgb[o + 2] = v;
      }
    }
  }
  return rgb;
}
function icon(size, scale) {
  const s = size * scale;
  return encodePng(size, size, drawV(size, size, (size - s) / 2, (size - s) / 2, s, s));
}
function splash(w, h) {
  const s = Math.min(w, h) * 0.24;
  return encodePng(w, h, drawV(w, h, (w - s) / 2, (h - s) / 2, s, s));
}

const jobs = [
  ["icon-192.png", () => icon(192, 0.78)],
  ["icon-512.png", () => icon(512, 0.78)],
  ["maskable-512.png", () => icon(512, 0.6)],
  ["apple-touch-icon.png", () => icon(180, 0.72)],
  ...[
    [1125, 2436], [1170, 2532], [1179, 2556], [1206, 2622], [1242, 2688],
    [1284, 2778], [1290, 2778], [1290, 2796], [1320, 2868], [1488, 2266],
    [1640, 2360], [1668, 2388], [2048, 2732],
  ].map(([w, h]) => [`splash-${w}x${h}.png`, () => splash(w, h)]),
];
for (const [name, fn] of jobs) {
  writeFileSync(join(OUT, name), fn());
  console.log("wrote", name);
}





