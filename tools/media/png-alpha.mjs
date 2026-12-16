import { readFileSync } from 'node:fs';
import zlib from 'node:zlib';

const file = process.argv[2];
const buf = readFileSync(file);
let p = 8;
let w = 0, h = 0, bitDepth = 0, colorType = 0;
const idat = [];
while (p < buf.length) {
  const len = buf.readUInt32BE(p);
  const type = buf.toString('ascii', p + 4, p + 8);
  const data = buf.subarray(p + 8, p + 8 + len);
  if (type === 'IHDR') {
    w = data.readUInt32BE(0);
    h = data.readUInt32BE(4);
    bitDepth = data[8];
    colorType = data[9];
  } else if (type === 'IDAT') idat.push(data);
  else if (type === 'IEND') break;
  p += 12 + len;
}
const raw = zlib.inflateSync(Buffer.concat(idat));
const bpp = 4;
const stride = w * bpp;
const hist = new Array(256).fill(0);
const pix = Buffer.alloc(h * stride);
let prev = Buffer.alloc(stride);
for (let y = 0; y < h; y++) {
  const ft = raw[y * (stride + 1)];
  const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
  const out = Buffer.from(line);
  for (let i = 0; i < stride; i++) {
    const a = i >= bpp ? out[i - bpp] : 0;
    const b = prev[i];
    const c = i >= bpp ? prev[i - bpp] : 0;
    if (ft === 1) out[i] = (out[i] + a) & 255;
    else if (ft === 2) out[i] = (out[i] + b) & 255;
    else if (ft === 3) out[i] = (out[i] + ((a + b) >> 1)) & 255;
    else if (ft === 4) {
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      out[i] = (out[i] + pr) & 255;
    }
  }
  out.copy(pix, y * stride);
  prev = out;
}
let transparent = 0, opaque = 0, partial = 0;
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const al = pix[y * stride + x * 4 + 3];
    hist[al]++;
    if (al === 0) transparent++;
    else if (al === 255) opaque++;
    else partial++;
  }
}
console.log({ file, w, h, bitDepth, colorType, transparent, opaque, partial, total: w * h });
console.log('alpha sample values:', [0, 64, 128, 192, 255].map((v) => `${v}:${hist[v]}`).join(' '));
