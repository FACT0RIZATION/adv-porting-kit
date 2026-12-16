#!/usr/bin/env node
/**
 * repair-ops.mjs — 逐条「剥洋葱」修复未知 opcode 布局：每次修好当前最靠前的失配点，级联塌陷。
 *
 * 对每个候选假设（payload 第 i 字节是 strlen），把该 op 的布局强制应用后再跑完整文件，
 * 用「贴合 EOF + 自洽指令数 − 垃圾指令数」给文件打分；取全局最优假设写入 ops-table.json。
 *
 * 用法：
 *   node tools/repair-ops.mjs --in build/cure/plain/jp [--apply] [--epochs 30] [--encoding cp932]
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const argv = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) argv[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;

const IN = argv.in || 'build/cure/plain/jp';
const ENC = String(argv.encoding || 'cp932').toLowerCase();
const APPLY = !!argv.apply;
const EPOCHS = Number(argv.epochs || 30);
const isGbk = /^(gbk|gb2312|gb18030|cp936|936)$/.test(ENC);
const TABLE = new Map(Object.entries(JSON.parse(fs.readFileSync(isGbk ? 'tools/gbk.json' : 'tools/cp932.json', 'utf8'))).map(([k, v]) => [parseInt(k, 16), v]));
const TABLE_PATH = 'tools/ops-table.json';
const OPST = JSON.parse(fs.readFileSync(TABLE_PATH, 'utf8'));
const OPS = new Map(Object.entries(OPST).filter(([k]) => k.startsWith('0x')).map(([k, v]) => [parseInt(k, 16), v]));

const files = fs.readdirSync(IN).filter((f) => f.endsWith('.s')).sort();
const bufs = new Map(files.map((f) => [f, fs.readFileSync(path.join(IN, f))]));

function stepInfo(buf, off, overlay, overlayOp) {
  const op = buf[off];
  const len = buf[off + 1];
  if (len < 2 || off + len > buf.length) return null;
  const spec = overlayOp === op && overlay ? overlay : OPS.get(op);
  if (!spec || !spec.fields || !spec.fields.length) return { total: len, known: false };
  let p = off + 2;
  let slen = 0;
  for (const [size, kind] of spec.fields) {
    if (kind === 'strlen') slen = size === 1 ? buf[p] : buf.readUInt16LE(p);
    p += size;
  }
  if (p !== off + len) return { total: len, known: false };
  return { total: len + slen, known: true };
}

/** 走完一个文件，返回 {clean, junk, endOk, firstBad} */
function walkScore(buf, overlay, overlayOp) {
  let o = 0;
  let clean = 0;
  let junk = 0;
  let firstBad = -1;
  let guard = 0;
  while (o + 2 <= buf.length) {
    const len = buf[off0(buf, o)];
    const s = stepInfo(buf, o, overlay, overlayOp);
    if (!s) {
      junk++;
      break;
    }
    if (len < 2) junk++;
    else if (s.known) clean++;
    else {
      junk += 0;
      if (firstBad < 0) firstBad = o;
    }
    o += s.total > 0 ? s.total : 2;
    if (++guard > 2000000) break;
  }
  return { clean, junk, endOk: o === buf.length, firstBad, end: o };
}
const off0 = (_b, o) => o;

function totalScore(overlay, overlayOp) {
  let sc = 0;
  for (const f of files) {
    const r = walkScore(bufs.get(f), overlay, overlayOp);
    sc += r.clean - r.junk * 5 + (r.endOk ? 500 : 0);
  }
  return sc;
}

/** 找出最靠前的未知 op（按文件名序，再按偏移） */
function firstUnknown() {
  for (const f of files) {
    const buf = bufs.get(f);
    let o = 0;
    let guard = 0;
    while (o + 2 <= buf.length) {
      const s = stepInfo(buf, o, null, -1);
      if (!s) break;
      if (!s.known) return { f, off: o, op: buf[o], len: buf[o + 1] };
      o += s.total;
      if (++guard > 2000000) break;
    }
  }
  return null;
}

function fieldsFor(i, len) {
  const fields = [];
  for (let j = 0; j < len - 2; j++) fields.push([1, j === i ? 'strlen' : 'bytes']);
  return fields;
}

for (let epoch = 1; epoch <= EPOCHS; epoch++) {
  const u = firstUnknown();
  if (!u) {
    console.log('✅ 已无未知 opcode');
    break;
  }
  if (u.len < 3) {
    console.log(`⚠ ${u.f}@${u.off} 0x${u.op.toString(16)} len=${u.len} 无法挂文本，跳过（可能是垃圾）`);
    // 强制标记为不透明后继续
    OPST[`0x${u.op.toString(16).padStart(2, '0')}`] = { name: `op${u.op.toString(16)}`, fields: [] };
    OPS.set(u.op, { name: `op${u.op.toString(16)}`, fields: [] });
    continue;
  }
  const buf = bufs.get(u.f);
  const base = totalScore(null, -1);
  let best = { sc: base, i: -1, k: 0 };
  for (let i = 0; i < u.len - 2; i++) {
    const spec = { name: 'x', fields: fieldsFor(i, u.len) };
    const sc = totalScore(spec, u.op);
    if (sc > best.sc) best = { sc, i, k: buf[u.off + 2 + i] };
  }
  const key = `0x${u.op.toString(16).padStart(2, '0')}`;
  if (best.i < 0) {
    console.log(`· ${u.f}@${u.off} ${key} len=${u.len} 所有假设都不优（${base}），标为不透明`);
    OPST[key] = { name: `op${u.op.toString(16)}`, fields: [] };
    OPS.set(u.op, OPST[key]);
    continue;
  }
  OPST[key] = { name: `op${u.op.toString(16)}_str`, fields: fieldsFor(best.i, u.len), doc: `自动推断：payload[${best.i}]=strlen(=0x${best.k.toString(16)})` };
  OPS.set(u.op, OPST[key]);
  console.log(`✔ ${u.f}@${u.off} ${key} len=${u.len} → strlen@payload[${best.i}]=0x${best.k.toString(16)}  score ${base} → ${best.sc}`);
}
if (APPLY) {
  fs.writeFileSync(TABLE_PATH, JSON.stringify(OPST, null, 2), 'utf8');
  console.log(`\n已写入 ${TABLE_PATH}`);
} else {
  console.log('\n（未写盘；加 --apply 生效）');
}
const nu = firstUnknown();
console.log(nu ? `\n剩余首个未知：${nu.f}@${nu.off} 0x${nu.op.toString(16)} len=${nu.len}` : '\n✅ 全文件已对齐');
