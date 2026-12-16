// NeXAS 剧本 .bin 结构探测 + 文本抽取
// 依据 zbspac/ScriptUnpacker.c:
//   [0..8)  u64 n  —— 头部之后跟着 (n) 条 8 字节指针，文本区起点 = (n+1)*8
//   文本区可能以若干 0x00 开头；文本段为 Shift-JIS 字符串，以 0x00 结尾（可能多个）
//   遇到 <32 或 0xFF 的字节即视为进入"结尾区"（tail）
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function parseScript(buf) {
  const n = Number(buf.readBigUInt64LE(0));
  const textOffset = (n + 1) * 8;
  if (textOffset > buf.length) throw new Error(`textOffset ${textOffset} > size ${buf.length}`);
  let i = textOffset;
  while (buf[i] === 0) i++;
  const textStart = i;
  const segs = [];
  while (i < buf.length) {
    const t = buf[i];
    if (t < 32 || t === 0xff) break;
    let k = i;
    while (k < buf.length && buf[k] >= 32 && buf[k] !== 0xff) k++;
    segs.push({ off: i, raw: buf.subarray(i, k), text: buf.subarray(i, k).toString('latin1') });
    i = k;
    let nulls = 0;
    while (buf[i] === 0) { nulls++; i++; }
    segs[segs.length - 1].nulls = nulls;
  }
  const tailStart = i;
  return {
    n,
    size: buf.length,
    textOffset,
    textStart,
    headLen: textStart,
    segs,
    tailStart,
    tailLen: buf.length - tailStart,
    header: buf.subarray(0, 1024),
  };
}

export function dumpScript(file, { show = 0 } = {}) {
  const buf = fs.readFileSync(file);
  const s = parseScript(buf);
  console.log(`${path.basename(file)}  size=${s.size} n=${s.n} head=${s.headLen} tail=${s.tailLen} segs=${s.segs.length}`);
  return { buf, s };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const [, , file, showArg] = process.argv;
  if (!file) { console.log('用法: node tools/nexas-script.mjs <xxx.bin> [显示段数]'); process.exit(1); }
  const { buf, s } = dumpScript(file);
  // 打印头部 u32 与前 8 条指针
  const ptrs = [];
  for (let k = 0; k < Math.min(s.n, 8); k++) ptrs.push(buf.readUInt32LE(8 + k * 8) + ':' + buf.readUInt32LE(12 + k * 8));
  console.log('前 8 条 8 字节条目:', ptrs.join('  '));
  const show = Number(showArg || 30);
  for (const seg of s.segs.slice(0, show)) {
    const bytes = [...seg.raw];
    console.log(`  @${seg.off} nulls=${seg.nulls}  ${JSON.stringify(seg.text)}`);
  }
  console.log('尾部前 64 字节:', buf.subarray(s.tailStart, s.tailStart + 64).toString('hex').replace(/(..)/g, '$1 '));
}
