#!/usr/bin/env node
/**
 * probe-ops.mjs — 反汇编上下文探针：打印指定区间/指定 opcode 前后的原始指令字节，用于确定未知指令的真实长度布局。
 *
 *   node tools/probe-ops.mjs --file build/cure/plain/jp/0620_00.s --from 9700 --to 9950
 *   node tools/probe-ops.mjs --op 0xaa --dir build/cure/plain/jp --limit 3 --context 2
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const argv = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) argv[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;

// 复用 parse-igscript.mjs 的解码器：直接 import 太麻烦（它有副作用），这里内联一份最小实现
const TABLE_FILE = 'tools/cp932.json';
const TABLE = new Map(Object.entries(JSON.parse(fs.readFileSync(TABLE_FILE, 'utf8'))).map(([k, v]) => [parseInt(k, 16), v]));
function decodeStr(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b < 0x80) { out += String.fromCharCode(b); continue; }
    if (b >= 0xa1 && b <= 0xdf) { out += String.fromCharCode(0xff61 + (b - 0xa1)); continue; }
    const t = bytes[i + 1];
    if (t === undefined) { out += '\uFFFD'; break; }
    const hit = TABLE.get((b << 8) | t);
    if (hit) { out += hit; i++; } else out += '\uFFFD';
  }
  return out;
}
const OPS = new Map(Object.entries(JSON.parse(fs.readFileSync('tools/ops-table.json', 'utf8'))).filter(([k]) => k.startsWith('0x')).map(([k, v]) => [parseInt(k, 16), v]));

function walk(buf, cb, stopAt = Infinity) {
  let o = 0;
  while (o + 2 <= buf.length && o < stopAt) {
    const op = buf[o];
    const len = buf[o + 1];
    const spec = OPS.get(op);
    let slen = 0;
    if (spec) {
      let p = o + 2;
      for (const [size, kind] of spec.fields) {
        if (kind === 'strlen') { slen = size === 1 ? buf[p] : buf.readUInt16LE(p); }
        p += size;
      }
    }
    const total = len + (slen || 0);
    cb({ off: o, op, len, slen, total, spec, raw: buf.subarray(o, o + total) });
    if (total <= 0) break;
    o += total;
  }
}

function fmt(r) {
  const hex = [...r.raw].map((b) => b.toString(16).padStart(2, '0')).join(' ');
  const ascii = decodeStr(r.raw.subarray(2)).replace(/[\x00-\x1f]/g, '.');
  return `${String(r.off).padStart(6)}  0x${r.op.toString(16).padStart(2, '0')} len=${String(r.len).padStart(3)} ${r.slen ? 'slen=' + r.slen : '        '} | ${hex.padEnd(60)} | ${ascii.slice(0, 50)}`;
}

if (argv.file) {
  const buf = fs.readFileSync(argv.file);
  const from = Number(argv.from || 0);
  const to = Number(argv.to || from + 200);
  walk(buf, (r) => { if (r.off >= from - 40 && r.off <= to) console.log(fmt(r)); }, to + 400);
} else if (argv.op) {
  const want = typeof argv.op === 'string' && argv.op.startsWith('0x') ? parseInt(argv.op, 16) : Number(argv.op);
  const dir = argv.dir || 'build/cure/plain/jp';
  const limit = Number(argv.limit || 3);
  const ctx = Number(argv.context || 2);
  let shown = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.s')).sort()) {
    if (shown >= limit) break;
    const buf = fs.readFileSync(path.join(dir, f));
    const all = [];
    walk(buf, (r) => all.push(r));
    for (let i = 0; i < all.length && shown < limit; i++) {
      if (all[i].op !== want) continue;
      console.log(`\n=== ${f} @${all[i].off} ===`);
      for (let j = Math.max(0, i - ctx); j <= Math.min(all.length - 1, i + ctx); j++) console.log((j === i ? '>> ' : '   ') + fmt(all[j]));
      shown++;
    }
  }
} else {
  console.log('usage: --file F --from N [--to M]   |   --op 0xNN [--dir D] [--limit N] [--context N]');
}
