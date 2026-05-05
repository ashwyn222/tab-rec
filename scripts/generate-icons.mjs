// Generates simple PNG icons for the extension at build time so the
// repository does not need to ship binary assets.
//
// Pure-Node PNG writer: no external dependencies. Each icon is a rounded
// brand-colored square with a centered white "REC" dot.

import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, "..", "public", "icons");
mkdirSync(outDir, { recursive: true });

const SIZES = [16, 32, 48, 128];

// Brand colors.
const BG = [115, 0, 57]; // Merlot (#730039)
const DOT = [255, 255, 255]; // white

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function buildPng(size) {
  // Pixel data: RGBA, with one filter byte (0) per scanline.
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const outerR = size / 2;
  const dotR = size * 0.28;
  const cornerR = size * 0.22;

  const stride = size * 4 + 1; // +1 filter byte
  const raw = Buffer.alloc(stride * size);

  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const offset = y * stride + 1 + x * 4;
      // Default: transparent
      let r = 0,
        g = 0,
        b = 0,
        a = 0;

      // Inside rounded square?
      const insideSquare = isInsideRoundedSquare(x, y, size, cornerR);
      if (insideSquare) {
        r = BG[0];
        g = BG[1];
        b = BG[2];
        a = 255;

        // Inside center dot?
        const dx = x - cx;
        const dy = y - cy;
        const distSq = dx * dx + dy * dy;
        if (distSq <= dotR * dotR) {
          r = DOT[0];
          g = DOT[1];
          b = DOT[2];
        }
      }

      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
    }
  }
  // Suppress unused warning — outerR documents the geometry.
  void outerR;

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function isInsideRoundedSquare(x, y, size, r) {
  // Treat icon edge as a rounded rect inset by 1px so the corners feel soft.
  const inset = 1;
  const minX = inset;
  const minY = inset;
  const maxX = size - 1 - inset;
  const maxY = size - 1 - inset;
  if (x < minX || x > maxX || y < minY || y > maxY) return false;

  // Corner tests
  const corners = [
    [minX + r, minY + r],
    [maxX - r, minY + r],
    [minX + r, maxY - r],
    [maxX - r, maxY - r],
  ];

  // If we are in a corner region, check distance to corner center.
  const inLeft = x < minX + r;
  const inRight = x > maxX - r;
  const inTop = y < minY + r;
  const inBottom = y > maxY - r;

  let cx = null;
  let cy = null;
  if (inLeft && inTop) [cx, cy] = corners[0];
  else if (inRight && inTop) [cx, cy] = corners[1];
  else if (inLeft && inBottom) [cx, cy] = corners[2];
  else if (inRight && inBottom) [cx, cy] = corners[3];

  if (cx !== null && cy !== null) {
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= r * r;
  }
  return true;
}

for (const size of SIZES) {
  const png = buildPng(size);
  const file = resolve(outDir, `icon-${size}.png`);
  writeFileSync(file, png);
  console.log(`generated ${file} (${png.length} bytes)`);
}
