// NeXAS (.bin) 脚本解析器 —— 《まじこいＡ－５》
// 布局（据 m1_1118_0 等实测）：
//   [u32 头(0x0e)][8B×(op,arg)]*n [u32 串数][SJIS\0串]×n [u32 属性数][SJIS\0串]×p [u32 表数][68B×t][12B 尾]
import fs from 'fs';
import path from 'path';

const TD_SJIS = new TextDecoder('shift_jis', { fatal: false });

export function sjisDecode(buf) {
  return TD_SJIS.decode(buf);
}

const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

// ---- 尾部链：[u32 表数][表数×68B][12B 尾] ----
// 记录 = 17 个 dword：[id, -1×8, 0×8]
function validRec(b, p) {
  if (p + 68 > b.length) return false;
  if (u32(b, p) > 0x100000) return false;
  for (let k = 1; k <= 8; k++) if (u32(b, p + k * 4) !== 0xffffffff) return false;
  for (let k = 9; k <= 16; k++) if (u32(b, p + k * 4) !== 0) return false;
  return true;
}
function tryTables(b, c) {
  const t = u32(b, c);
  if (t > 512) return null;
  if (c + 4 + t * 68 + 12 !== b.length) return null;
  const recs = [];
  for (let i = 0; i < t; i++) {
    const p = c + 4 + i * 68;
    if (!validRec(b, p)) return null;
    recs.push(b.subarray(p, p + 68));
  }
  return { tableCountPos: c, tableCount: t, recs, tail: b.subarray(c + 4 + t * 68) };
}

function readStringBlock(b, start, count) {
  const out = [];
  let p = start;
  for (let i = 0; i < count; i++) {
    const e = b.indexOf(0, p);
    if (e < 0) return null;
    const raw = b.subarray(p, e);
    if (raw.includes(0xff)) return null;
    const s = sjisDecode(raw);
    if (s.includes('\uFFFD')) return null;
    out.push({ s, raw: Buffer.from(raw) });
    p = e + 1;
  }
  return { list: out, end: p };
}

// 快速串块扫描（不解码，只找 \0 边界）
function fastStringsEnd(b, p, count, limit) {
  let pos = p;
  for (let i = 0; i < count; i++) {
    const e = b.indexOf(0, pos);
    if (e < 0 || e >= limit) return -1;
    pos = e + 1;
  }
  return pos;
}

// 从文件尾部反推表区起点：[u32 表数][表数×68B][12B 尾]（尾长不固定时尝试 8..16）
function findTables(b) {
  const N = b.length;
  const hits = [];
  for (let tailLen = 8; tailLen <= 16; tailLen++) {
    for (let t = 0; t <= 512; t++) {
      const c = N - tailLen - t * 68 - 4;
      if (c < 4) break;
      if (u32(b, c) !== t) continue;
      const recs = [];
      let ok = true;
      for (let i = 0; i < t; i++) {
        const p = c + 4 + i * 68;
        if (!validRec(b, p)) { ok = false; break; }
        recs.push(b.subarray(p, p + 68));
      }
      if (ok) hits.push({ tableCountPos: c, tableCount: t, recs, tail: b.subarray(c + 4 + t * 68), tailLen });
    }
  }
  if (!hits.length) return null;
  // 取记录数最多者（t=0 的伪命中通常是尾部的 0 字节）
  hits.sort((a, b2) => b2.tableCount - a.tableCount || (a.tailLen === 12 ? -1 : 1));
  return hits[0];
}

// ---- 主解析：先由尾部定表区，再在其前定位 [串块][属性块][符号块] ----
export function parseBin(bufShape) {
  const b = Buffer.isBuffer(bufShape) ? bufShape : Buffer.from(bufShape);
  const N = b.length;
  const cands = [];
  const tb0 = findTables(b);
  if (!tb0) return { ok: false, error: 'no tail table layout' };
  const tableCountPos = tb0.tableCountPos;
  // 指令区起点必须是 4 且 (s-4)%8==0；串块 + 属性块 + 符号块都在 s 与表区之间
  // 大脚本（2~4MB）的串块/属性/符号块总长可到几十 KB，这里放到整段文件范围扫描
  const lo = Math.max(8, tableCountPos - 3_500_000);
  for (let s = lo; s <= tableCountPos - 8; s++) {
    if ((s - 4) % 8 !== 0) continue;
    const k = u32(b, s);
    if (k < 1 || k > 20000) continue;
    // 廉价预检：串块/属性块/符号块必须刚好接到表区计数处
    const e1 = fastStringsEnd(b, s + 4, k, tableCountPos);
    if (e1 < 0) continue;
    const pc = u32(b, e1);
    if (pc > 20000) continue;
    const e2 = fastStringsEnd(b, e1 + 4, pc, tableCountPos);
    if (e2 < 0) continue;
    const sc = u32(b, e2);
    if (sc > 20000) continue;
    const e3 = fastStringsEnd(b, e2 + 4, sc, tableCountPos);
    if (e3 !== tableCountPos) continue;
    // 完整解码校验
    const sb = readStringBlock(b, s + 4, k);
    if (!sb) continue;
    const pb = pc === 0 ? { list: [], end: sb.end + 4 } : readStringBlock(b, sb.end + 4, pc);
    if (!pb) continue;
    const sym = sc === 0 ? { list: [], end: pb.end + 4 } : readStringBlock(b, pb.end + 4, sc);
    if (!sym) continue;
    cands.push({
      strCountPos: s, strCount: k, strings: sb.list.map((x) => x.s), rawStrings: sb.list.map((x) => x.raw),
      propCountPos: sb.end, props: pb.list.map((x) => x.s), rawProps: pb.list.map((x) => x.raw),
      symCountPos: pb.end, syms: sym.list.map((x) => x.s), rawSyms: sym.list.map((x) => x.raw),
      tableCountPos, tables: tb0.recs, tail: tb0.tail,
      instrStart: 4, instrEnd: s, instrCount: (s - 4) / 8,
    });
  }
  if (!cands.length) return { ok: false, error: 'no valid layout candidate' };
  // 取最靠后（尾部链最长）的候选
  cands.sort((a, b2) => b2.strCountPos - a.strCountPos);
  const c = cands[0];
  // 读指令对
  const ops = [];
  for (let p = c.instrStart; p < c.instrEnd; p += 8) {
    ops.push({ off: p, op: u32(b, p), arg: u32(b, p + 4) });
  }
  c.ops = ops;
  c.header = Array.from(b.subarray(0, 4));
  c.raw = b;
  c.candidates = cands.length;
  c.ok = true;
  return c;
}

// 回写：验证 tailDirty=0
export function rebuildBin(c) {
  const parts = [];
  parts.push(Buffer.from(c.header));
  for (const o of c.ops) {
    const t = Buffer.alloc(8);
    t.writeUInt32LE(o.op >>> 0, 0);
    t.writeUInt32LE(o.arg >>> 0, 4);
    parts.push(t);
  }
  const w32 = (v) => { const t = Buffer.alloc(4); t.writeUInt32LE(v >>> 0, 0); return t; };
  parts.push(w32(c.strings.length));
  for (const r of c.rawStrings) parts.push(Buffer.concat([Buffer.from(r), Buffer.from([0])]));
  parts.push(w32(c.props.length));
  for (const r of c.rawProps) parts.push(Buffer.concat([Buffer.from(r), Buffer.from([0])]));
  parts.push(w32(c.syms.length));
  for (const r of c.rawSyms) parts.push(Buffer.concat([Buffer.from(r), Buffer.from([0])]));
  parts.push(w32(c.tables.length));
  for (const t of c.tables) parts.push(Buffer.from(t));
  parts.push(Buffer.from(c.tail));
  return Buffer.concat(parts);
}

export function verifyRoundtrip(c) {
  const out = rebuildBin(c);
  const src = c.raw;
  if (out.length !== src.length) return { clean: false, reason: `len ${out.length} != ${src.length}` };
  for (let i = 0; i < out.length; i++) if (out[i] !== src[i]) return { clean: false, reason: `byte mismatch @ ${i}: ${out[i]} != ${src[i]}`, at: i };
  return { clean: true };
}

export function parseFile(p) {
  const b = fs.readFileSync(p);
  const r = parseBin(b);
  r.file = p;
  r.name = path.basename(p);
  return r;
}

// 便捷：把 arg 当串下标的候选
export function asString(c, arg) {
  return arg < c.strings.length ? c.strings[arg] : null;
}

export const isTextLike = (s) =>
  /[\u3000-\u30ff\u3400-\u9fff\uff01-\uff60「」『』\u3040-\u309f]/.test(s);
