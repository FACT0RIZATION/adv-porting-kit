#!/usr/bin/env node
/**
 * learn-ops.mjs — 推断未知/失配 opcode 的真实布局。
 *
 * 判据（不依赖上下文是否已对齐，所以不会被上游漂移污染）：
 *   假设 payload 第 i 字节是 strlen=k，则：
 *     ① [off+len, off+len+k) 必须全部是「文本样」字节：ASCII 可见字符，或合法的双字节字（CP932/GBK），无 NUL
 *     ② off+len+k 处必须是一条**已知且自洽**的 opcode
 *   满足即 +1 分；对同一 opcode 汇总所有出现，最高分且唯一者胜出。
 *
 * 用法：node tools/learn-ops.mjs --in build/cure/plain/jp [--encoding cp932] [--show 60]
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const argv = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) argv[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;

const IN = argv.in || 'build/cure/plain/jp';
const ENC = String(argv.encoding || 'cp932').toLowerCase();
const SHOW = Number(argv.show || 80);
const isGbk = /^(gbk|gb2312|gb18030|cp936|936)$/.test(ENC);
const TABLE = new Map(Object.entries(JSON.parse(fs.readFileSync(isGbk ? 'tools/gbk.json' : 'tools/cp932.json', 'utf8'))).map(([k, v]) => [parseInt(k, 16), v]));
const OPST = JSON.parse(fs.readFileSync('tools/ops-table.json', 'utf8'));
const OPS = new Map(Object.entries(OPST).filter(([k]) => k.startsWith('0x')).map(([k, v]) => [parseInt(k, 16), v]));

/** 已知 op 且字段表自洽 → 返回总长；否则 null */
function knownStep(buf, off) {
  if (off + 2 > buf.length) return null;
  const op = buf[off];
  const len = buf[off + 1];
  if (len < 2 || off + len > buf.length) return null;
  const spec = OPS.get(op);
  if (!spec) return null;
  if (!spec.fields || !spec.fields.length) return len;
  let p = off + 2;
  let slen = 0;
  for (const [size, kind] of spec.fields) {
    if (kind === 'strlen') slen = size === 1 ? buf[p] : buf.readUInt16LE(p);
    p += size;
  }
  if (p !== off + len) return null;
  if (off + len + slen > buf.length) return null;
  return len + slen;
}

/** 这段字节像不像文本 */
function textLikely(buf, from, k) {
  if (k <= 0) return false;
  let i = from;
  const end = from + k;
  while (i < end) {
    const b = buf[i];
    if (b === 0) return false;
    if (b < 0x80) {
      if (b < 0x20 || b === 0x7f) return false;
      i++;
      continue;
    }
    if (!isGbk && b >= 0xa1 && b <= 0xdf) {
      i++;
      continue;
    }
    const t = buf[i + 1];
    if (t === undefined || !TABLE.get((b << 8) | t)) return false;
    i += 2;
  }
  return true;
}

const occ = new Map();
const files = fs.readdirSync(IN).filter((f) => f.endsWith('.s')).sort();
const bufs = new Map(files.map((f) => [f, fs.readFileSync(path.join(IN, f))]));

// 定位所有「未知 op」与「字段表失配 op」（按当前表走一遍）
for (const f of files) {
  const buf = bufs.get(f);
  let o = 0;
  while (o + 2 <= buf.length) {
    const op = buf[o];
    const len = buf[o + 1];
    const known = knownStep(buf, o);
    if (len >= 2 && (known === null)) {
      if (!occ.has(op)) occ.set(op, []);
      const arr = occ.get(op);
      if (arr.length < 500) arr.push({ f, off: o, len });
    }
    o += known ?? Math.max(2, len);
  }
}

console.log(`待推断 opcode: ${occ.size} 种\n`);
const report = [];
for (const [op, list] of occ) {
  const hyp = new Map();
  for (const { f, off, len } of list) {
    const buf = bufs.get(f);
    for (let i = 0; i < len - 2; i++) {
      const k = buf[off + 2 + i];
      const t0 = off + len;
      if (!textLikely(buf, t0, k)) continue;
      const nxt = knownStep(buf, t0 + k);
      if (nxt === null) continue;
      const key = `strlen@payload[${i}]`;
      hyp.set(key, (hyp.get(key) || 0) + 1);
    }
    // 无尾随文本假设：紧随其后就是已知 op
    if (knownStep(buf, off + len) !== null) hyp.set('no-text', (hyp.get('no-text') || 0) + 1);
  }
  const sorted = [...hyp.entries()].sort((a, b) => b[1] - a[1]);
  report.push({ op, n: list.length, hyps: sorted, sample: list.slice(0, 2).map((x) => `${x.f}@${x.off} len=${x.len}`) });
}

report.sort((a, b) => b.n - a.n);
for (const r of report.slice(0, SHOW)) {
  const top = r.hyps[0];
  const second = r.hyps[1];
  const conf = top && top[1] > 0 && (!second || top[1] >= second[1] * 2 || top[1] === r.n);
  console.log(
    `0x${r.op.toString(16).padStart(2, '0')} n=${String(r.n).padStart(4)} ${conf ? '★' : ' '} ${r.hyps.slice(0, 3).map(([k, v]) => `${k}=${v}`).join('  ')}   ${r.sample.join(' ')}`,
  );
}
fs.writeFileSync('build/cure/learn-ops.json', JSON.stringify(report, null, 2), 'utf8');
console.log('\n-> build/cure/learn-ops.json');
