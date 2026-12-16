import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * 素材转换：BMP → PNG（无第三方依赖，自写 PNG 编码器）
 *   bmp/h*.bmp    → public/assets/bg/*.png
 *   bmp/e*.bmp    → public/assets/cg/*.png
 *   chara/*.bmp   → public/assets/chara/*.png（32bpp 自带 alpha）
 *   bgm|se|voice  → public/assets/<kind>/*.ogg（原样拷贝）
 *
 * 用法：node tools/convert-assets.mjs --raw <raw 目录> --out <public 目录> [--only bg|chara|audio]
 */

const args = (() => {
  const a = { raw: 'build/houkago/raw', out: 'public', only: 'all' };
  for (let i = 2; i < process.argv.length; i++) {
    const k = process.argv[i];
    if (k === '--raw') a.raw = process.argv[++i];
    else if (k === '--out') a.out = process.argv[++i];
    else if (k === '--only') a.only = process.argv[++i];
  }
  return a;
})();

// ---------- BMP ----------
function readBMP(buf) {
  if (buf.toString('latin1', 0, 2) !== 'BM') throw new Error('not a BMP');
  const dataOff = buf.readUInt32LE(10);
  const w = buf.readInt32LE(18);
  const hRaw = buf.readInt32LE(22);
  const bpp = buf.readUInt16LE(28);
  const compression = buf.readUInt32LE(30);
  if (compression !== 0) throw new Error(`unsupported compression ${compression}`);
  if (bpp !== 24 && bpp !== 32) throw new Error(`unsupported bpp ${bpp}`);
  const topDown = hRaw < 0;
  const h = Math.abs(hRaw);
  const bytes = bpp / 8;
  const stride = Math.ceil((w * bytes) / 4) * 4;
  // 统一输出 RGBA（顶行优先）
  const rgba = Buffer.allocUnsafe(w * h * 4);
  let alphaMin = 255;
  let alphaZero = 0;
  for (let y = 0; y < h; y++) {
    const srcRow = topDown ? y : h - 1 - y;
    const sOff = dataOff + srcRow * stride;
    const dOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      const s = sOff + x * bytes;
      const d = dOff + x * 4;
      rgba[d] = buf[s + 2]; // R
      rgba[d + 1] = buf[s + 1]; // G
      rgba[d + 2] = buf[s]; // B
      const a = bytes === 4 ? buf[s + 3] : 255;
      rgba[d + 3] = a;
      if (a < alphaMin) alphaMin = a;
      if (a === 0) alphaZero++;
    }
  }
  return { w, h, rgba, alphaMin, alphaZero };
}

// ---------- PNG ----------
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
  const len = Buffer.allocUnsafe(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'latin1');
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}
function encodePNG(w, h, rgba, { alpha = false } = {}) {
  const bpp = alpha ? 4 : 3;
  const stride = w * bpp;

  // 提取成连续通道数据
  const pix = Buffer.allocUnsafe(stride * h);
  for (let i = 0, n = w * h; i < n; i++) {
    pix[i * bpp] = rgba[i * 4];
    pix[i * bpp + 1] = rgba[i * 4 + 1];
    pix[i * bpp + 2] = rgba[i * 4 + 2];
    if (bpp === 4) pix[i * bpp + 3] = rgba[i * 4 + 3];
  }

  const raw = Buffer.allocUnsafe((stride + 1) * h);
  const zero = Buffer.alloc(stride);
  const line = Buffer.allocUnsafe(stride);
  const cand = [Buffer.allocUnsafe(stride), Buffer.allocUnsafe(stride), Buffer.allocUnsafe(stride), Buffer.allocUnsafe(stride)];
  const CAND_TYPES = [0, 1, 2, 4];
  // 逐行自适应选择过滤类型（0 none / 1 sub / 2 up / 4 paeth）
  for (let y = 0; y < h; y++) {
    const cur = pix.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? pix.subarray((y - 1) * stride, y * stride) : zero;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      cand[0][x] = cur[x];
      cand[1][x] = (cur[x] - a) & 0xff;
      cand[2][x] = (cur[x] - b) & 0xff;
      cand[3][x] = (cur[x] - paeth) & 0xff;
    }
    let best = 0;
    let bestScore = Infinity;
    for (let k = 0; k < 4; k++) {
      let score = 0;
      for (let x = 0; x < stride; x++) score += cand[k][x] < 128 ? cand[k][x] : 256 - cand[k][x];
      if (score < bestScore) {
        bestScore = score;
        best = k;
      }
    }
    line.set(cand[best]);
    const outStart = y * (stride + 1);
    raw[outStart] = CAND_TYPES[best];
    line.copy(raw, outStart + 1);
  }

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = alpha ? 6 : 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function toRGBA(buf) {
  const { w, h, rgba, alphaMin, alphaZero } = readBMP(buf);
  const opaque = alphaMin === 255;
  const png = encodePNG(w, h, rgba, { alpha: !opaque });
  return { png, w, h, opaque, alphaMin, alphaZero };
}

function convertDir(rawDir, outDir, pick) {
  if (!fs.existsSync(rawDir)) return [];
  fs.mkdirSync(outDir, { recursive: true });
  const rows = [];
  for (const name of fs.readdirSync(rawDir)) {
    if (!name.toLowerCase().endsWith('.bmp')) continue;
    if (pick && !pick(name)) continue;
    const buf = fs.readFileSync(path.join(rawDir, name));
    const base = path.basename(name, path.extname(name)) + '.png';
    try {
      const { png, w, h, opaque, alphaMin, alphaZero } = toRGBA(buf);
      fs.writeFileSync(path.join(outDir, base), png);
      rows.push({ name: base, w, h, out: png.length, opaque, alphaMin, alphaZero });
    } catch (e) {
      rows.push({ name: base, error: e.message });
    }
  }
  return rows;
}

function copyDir(rawDir, outDir, ext) {
  if (!fs.existsSync(rawDir)) return 0;
  fs.mkdirSync(outDir, { recursive: true });
  let n = 0;
  for (const name of fs.readdirSync(rawDir)) {
    if (ext && !name.toLowerCase().endsWith(ext)) continue;
    fs.copyFileSync(path.join(rawDir, name), path.join(outDir, name));
    n++;
  }
  return n;
}

const rawRoot = path.resolve(args.raw);
const outRoot = path.resolve(args.out);
const stats = [];
const t0 = Date.now();

if (args.only === 'all' || args.only === 'bg') {
  const bg = convertDir(path.join(rawRoot, 'bmp'), path.join(outRoot, 'assets/bg'), (n) => n.startsWith('h'));
  const cg = convertDir(path.join(rawRoot, 'bmp'), path.join(outRoot, 'assets/cg'), (n) => n.startsWith('e'));
  stats.push(['bg', bg.length, bg.reduce((s, r) => s + (r.out ?? 0), 0)]);
  stats.push(['cg', cg.length, cg.reduce((s, r) => s + (r.out ?? 0), 0)]);
  const errs = [...bg, ...cg].filter((r) => r.error);
  if (errs.length) console.log('errors:', errs.slice(0, 5));
  console.log('bg sample:', JSON.stringify(bg.slice(0, 2)));
}
if (args.only === 'all' || args.only === 'chara') {
  const ch = convertDir(path.join(rawRoot, 'chara'), path.join(outRoot, 'assets/chara'));
  stats.push(['chara', ch.length, ch.reduce((s, r) => s + (r.out ?? 0), 0)]);
  console.log('chara sample:', JSON.stringify(ch.slice(0, 3)));
  console.log(
    'chara alpha:',
    JSON.stringify(ch.map((r) => `${r.name}:${r.opaque ? 'opaque' : 'a' + r.alphaMin + '/z' + r.alphaZero}`).slice(0, 6))
  );
}
if (args.only === 'all' || args.only === 'audio') {
  stats.push(['bgm', copyDir(path.join(rawRoot, 'bgm'), path.join(outRoot, 'assets/bgm'), '.ogg')]);
  stats.push(['se', copyDir(path.join(rawRoot, 'se'), path.join(outRoot, 'assets/se'), '.ogg')]);
  stats.push(['voice', copyDir(path.join(rawRoot, 'voice'), path.join(outRoot, 'assets/voice'), '.ogg')]);
}

for (const [k, n, bytes] of stats) {
  console.log(`[convert] ${k}: ${n} files ${bytes ? (bytes / 1048576).toFixed(1) + ' MB' : ''}`);
}
console.log(`[convert] done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
