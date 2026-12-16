#!/usr/bin/env node
// parse-frif2.mjs — strict instruction walker for フリフレ２ / Cure Girl / IG
// engine scripts (after the 0xFF XOR layer is removed by flf2-prep.mjs).
//
// Rule table reverse-engineered from 7k's igscript.cpp v2.3 (Innocent Grey
// tools, "Furifure 2" supported with the -x option). Instruction sizes per
// opcode:
//   opcode>>8 == 0x08 : 8 bytes header (op,u16 opnum,u16 a,u16 b) + extra
//       0x080D              extra 0
//       0x0817/0x081D       extra = opnum & 0xff  (option text)
//       0x081E..0x0830 ogg  extra = b>>8          (file name)
//       default             extra 0
//   opcode>>8 == 0x04 : 4 bytes header (op,u16 opnum) + extra
//       0x0400/0x043F       extra = opnum>>8      (subtitle text)
//       0x0402              extra = opnum>>8 if >=4
//       bmp/png ops         extra = opnum>>8 if >=6
//       default             extra 0
//   0x054A/0x0551           5           (4 + 1 zero byte)
//   0x1006/0x1008           16          (4 + 3 u16 pairs)
//   0x0C49/0x0C50           8           (4 + 1 u16 pair)
//   0x0C2B/0x0C2D/0x0C25    12 + len2   (2 u16 pairs, len2 = 2nd pair a)
//   0x203D/0x2042           12          (2 u16 pairs)
//   0x0A37/0x0A3E           10 + len1   (1 pair + u16 len1 + payload)
//   0x1472/0x1473           20          (4 u16 pairs)
//   default                 4
//
// Usage:
//   node tools/parse-frif2.mjs --in build/frif2/plain/jp --encoding shift_jis --report build/frif2/jp.json
//   node tools/parse-frif2.mjs --in build/frif2/plain/cn --encoding gbk --report build/frif2/cn.json
// Options: --txt <file>   write human-readable disassembly
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = {};
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('--')) {
    const k = argv[i].slice(2);
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    opt[k] = v;
  }
}
const IN_DIR = path.resolve(opt.in || 'build/frif2/plain/jp');
const ENCODING = opt.encoding || 'shift_jis';
const REPORT = opt.report || '';
const TXT = opt.txt || '';

const dec = new TextDecoder(ENCODING);
const BMP_OPS = new Set([0x040d, 0x040f, 0x0410, 0x0412, 0x0418, 0x0425, 0x0430, 0x0435, 0x043c, 0x047b, 0x0499, 0x049c, 0x04ad, 0x04b4]);
const OGG_OPS = new Set([0x081e, 0x081f, 0x0820, 0x0822, 0x0827, 0x0828, 0x082e, 0x0830]);
const OPTION_OPS = new Set([0x0817, 0x081d]);

function cstr(buf, start, len) {
  const slice = buf.subarray(start, start + len);
  const z = slice.indexOf(0);
  return dec.decode(z >= 0 ? slice.subarray(0, z) : slice);
}

function parseFile(file) {
  const buf = fs.readFileSync(file);
  const ins = [];
  let o = 0;
  let steps = 0;
  while (o < buf.length) {
    if (o + 4 > buf.length) {
      ins.push({ at: o, op: -1, partial: buf.subarray(o).toString('hex') });
      break;
    }
    const op = buf.readUInt16LE(o);
    const opnum = buf.readUInt16LE(o + 2);
    const at = o;
    let size; let text = null; let a = 0; let b = 0; let data = null;

    if (op >> 8 === 0x08) {
      a = buf.readUInt16LE(o + 4);
      b = buf.readUInt16LE(o + 6);
      let extra = 0;
      if (OPTION_OPS.has(op)) extra = opnum & 0xff;
      else if (OGG_OPS.has(op)) extra = b >> 8;
      size = 8 + extra;
      if (extra) {
        data = buf.subarray(at + 8, at + 8 + extra);
        text = cstr(buf, at + 8, extra);
      }
    } else if (op >> 8 === 0x04) {
      let extra = 0;
      if (op === 0x0400 || op === 0x043f) extra = opnum >> 8;
      else if (op === 0x0402) extra = opnum >> 8 >= 4 ? opnum >> 8 : 0;
      else if (BMP_OPS.has(op)) extra = opnum >> 8 >= 6 ? opnum >> 8 : 0;
      size = 4 + extra;
      if (extra) {
        data = buf.subarray(at + 4, at + 4 + extra);
        text = cstr(buf, at + 4, extra);
      }
    } else if (op === 0x054a || op === 0x0551) {
      size = 5;
    } else if (op === 0x1006 || op === 0x1008) {
      size = 16;
    } else if (op === 0x0c49 || op === 0x0c50) {
      size = 8;
    } else if (op === 0x0c2b || op === 0x0c2d || op === 0x0c25) {
      const len2 = buf.readUInt16LE(o + 8);
      size = 12 + len2;
      data = buf.subarray(at + 12, at + size);
      text = cstr(buf, at + 12, len2);
    } else if (op === 0x203d || op === 0x2042) {
      size = 12;
    } else if (op === 0x0a37 || op === 0x0a3e) {
      const len1 = buf.readUInt16LE(o + 8);
      size = 10 + len1;
      data = buf.subarray(at + 10, at + size);
      text = cstr(buf, at + 10, len1);
    } else if (op === 0x1472 || op === 0x1473) {
      size = 20;
    } else {
      size = 4;
    }

    if (at + size > buf.length) {
      ins.push({ at, op, opnum, a, b, overrun: true, want: size, have: buf.length - at });
      break;
    }
    ins.push({ at, op, opnum, a, b, size, ...(text !== null ? { text } : {}) });
    o += size;
    if (++steps > 5_000_000) throw new Error('runaway walk');
  }
  return { file: path.basename(file), size: buf.length, ins, end: o };
}

const files = fs.readdirSync(IN_DIR).filter((f) => /\.s$/i.test(f)).sort();
const out = [];
const hist = new Map();
let totalText = 0; let totalBytes = 0; let overruns = 0; let totalIns = 0;
const texts = [];

for (const f of files) {
  const r = parseFile(path.join(IN_DIR, f));
  out.push(r);
  totalBytes += r.size;
  totalIns += r.ins.length;
  if (r.end !== r.size) overruns++;
  for (const i of r.ins) {
    if (i.overrun || i.op < 0) { overruns++; continue; }
    const key = '0x' + i.op.toString(16).padStart(4, '0');
    const e = hist.get(key) || { count: 0, sizes: new Map(), texts: 0, sample: '' };
    e.count++;
    e.sizes.set(i.size, (e.sizes.get(i.size) || 0) + 1);
    if (i.text !== undefined && i.text !== null) {
      e.texts++;
      totalText++;
      if (!e.sample && i.text) e.sample = i.text.slice(0, 40);
      if (i.op === 0x0400 || i.op === 0x043f || OPTION_OPS.has(i.op) || i.op === 0x0a37 || i.op === 0x0a3e) {
        texts.push({ file: f, at: i.at, op: key, len: i.size - (i.op >> 8 === 0x08 ? 8 : 4), text: i.text });
      }
    }
    hist.set(key, e);
  }
}

const sorted = [...hist.entries()].sort((x, y) => y[1].count - x[1].count);
console.log(`files=${files.length} bytes=${totalBytes} instructions=${totalIns} overruns=${overruns}`);
console.log(`opcodes=${hist.size} textRecords=${totalText}`);
for (const [k, v] of sorted) {
  const sizes = [...v.sizes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([s, n]) => `${s}x${n}`).join(',');
  console.log(`  ${k} x${String(v.count).padStart(5)}  sizes[${sizes}]  text=${v.texts}  ${v.sample ? JSON.stringify(v.sample) : ''}`);
}
if (REPORT) {
  fs.mkdirSync(path.dirname(path.resolve(REPORT)), { recursive: true });
  fs.writeFileSync(path.resolve(REPORT), JSON.stringify({ files: out, hist: sorted.map(([k, v]) => ({ op: k, count: v.count, sizes: [...v.sizes.entries()] })), texts }, null, 1));
  console.log(`report -> ${REPORT}`);
}
if (TXT) {
  const lines = [];
  for (const r of out) {
    lines.push(`#### ${r.file} (${r.size}B)`);
    for (const i of r.ins) {
      const op = i.op >= 0 ? '0x' + i.op.toString(16).padStart(4, '0') : '??';
      const t = i.text !== undefined ? ` ${JSON.stringify(i.text)}` : '';
      lines.push(`${String(i.at).padStart(7)} ${op} n=${i.opnum} a=${i.a} b=${i.b} sz=${i.size ?? '-'}${t}`);
    }
  }
  fs.writeFileSync(path.resolve(TXT), lines.join('\n'), 'utf8');
  console.log(`disasm -> ${TXT}`);
}
