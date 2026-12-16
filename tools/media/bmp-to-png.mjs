#!/usr/bin/env node
/**
 * 把解包出来的 BMP 转成 PNG（PixiJS 不认 BMP）。
 *  - 24bit BGR -> RGB 不透明
 *  - 32bit BGRA -> RGBA（保留自带 alpha；边缘平滑值原样保留）
 * 用法：
 *   node tools/bmp-to-png.mjs --src <dir> --out <dir> [--scale 1] [--only <regex>]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const args = { src: '', out: '', only: null };
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--src') args.src = process.argv[++i];
  else if (process.argv[i] === '--out') args.out = process.argv[++i];
  else if (process.argv[i] === '--only') args.only = new RegExp(process.argv[++i], 'i');
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function bmpToRgba(buf) {
  if (buf.toString('ascii', 0, 2) !== 'BM') throw new Error('not a BMP');
  const off = buf.readUInt32LE(10);
  const width = buf.readInt32LE(18);
  const rawHeight = buf.readInt32LE(22);
  const bpp = buf.readUInt16LE(28);
  const height = Math.abs(rawHeight);
  const topDown = rawHeight < 0;
  const bytes = bpp / 8;
  const stride = Math.floor((bpp * width + 31) / 32) * 4;
  const rgba = Buffer.alloc(width * height * 4, 0);
  for (let y = 0; y < height; y++) {
    const srcY = topDown ? y : height - 1 - y;
    const row = off + srcY * stride;
    const dstRow = y * width * 4;
    for (let x = 0; x < width; x++) {
      const p = row + x * bytes;
      const d = dstRow + x * 4;
      rgba[d] = buf[p + 2];
      rgba[d + 1] = buf[p + 1];
      rgba[d + 2] = buf[p];
      rgba[d + 3] = bpp === 32 ? buf[p + 3] : 255;
    }
  }
  return { width, height, rgba };
}

const src = path.resolve(args.src);
const out = path.resolve(args.out);
fs.mkdirSync(out, { recursive: true });

const files = fs
  .readdirSync(src)
  .filter((f) => /\.bmp$/i.test(f))
  .filter((f) => !args.only || args.only.test(f))
  .sort();

let done = 0;
let skipped = 0;
const t0 = Date.now();
for (const file of files) {
  const dest = path.join(out, file.replace(/\.bmp$/i, '.png'));
  if (fs.existsSync(dest) && fs.statSync(dest).mtimeMs >= fs.statSync(path.join(src, file)).mtimeMs) {
    skipped++;
    continue;
  }
  try {
    const { width, height, rgba } = bmpToRgba(fs.readFileSync(path.join(src, file)));
    fs.writeFileSync(dest, encodePng(width, height, rgba));
    done++;
  } catch (err) {
    console.error(`[bmp2png] ${file}: ${err.message}`);
  }
}
console.log(`[bmp2png] ${path.basename(src)} -> ${path.basename(out)}: written ${done}, skipped ${skipped}, ${files.length} total, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
