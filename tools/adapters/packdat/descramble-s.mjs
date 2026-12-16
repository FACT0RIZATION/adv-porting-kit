#!/usr/bin/env node
/**
 * descramble-s.mjs — .s 剧本的「第二层」反混淆（整文件 XOR 0xFF）
 *
 * 背景：Cure Girl / フリフレ2 的 .s 在 iga/打包层（XOR i+2）之上还压了一层整文件 XOR 0xFF。
 * 这一层由 igscript.cpp（lennylxx/IG_tools）的 Crypt() 揭示：
 *     for (i…) buff[i] ^= 0xFF;
 * 用法：igscript -x -p input.s output.txt
 *
 * 本脚本只做「去掉这一层」，产出的 .s 才是 {u16 opcode; u16 opnum} 指令流，
 * 交给 tools/parse-script-v2.mjs 解析。
 *
 * 用法：
 *   node tools/descramble-s.mjs --in build/cure/script    --out build/cure/plain/jp
 *   node tools/descramble-s.mjs --in build/cure/script_cn --out build/cure/plain/cn
 *   node tools/descramble-s.mjs --in DIR --key 0xFF --ext .s --probing   # 只探测不写
 *
 * 探测模式会打印「原文/反混淆后」前 4 字节与判定结果，用来确认这一层是否真的存在
 * （不要凭猜测跑整条链）。
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const argv = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) {
    const k = args[i].slice(2);
    const v = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
    argv[k] = v;
  }
}
const IN = argv.in;
const OUT = argv.out || null;
const KEY = argv.key === undefined ? 0xff : Number(argv.key);
const EXT = (argv.ext || '.s').toLowerCase();
const PROBE = !!argv.probing;
if (!IN) {
  console.error('usage: node tools/descramble-s.mjs --in DIR [--out DIR] [--key 0xFF] [--probing]');
  process.exit(2);
}

/** 已知合法 opcode 的低字节（Cure Girl / フリフレ 家族），用来给探测打分 */
const KNOWN_LO = new Set([
  0x00, 0x02, 0x04, 0x08, 0x0a, 0x0c, 0x10, 0x14, 0x20, 0x05, 0xcd,
]);
/** 已知合法 opcode 的高字节组 */
const KNOWN_HI = new Set([0x04, 0x08, 0x0a, 0x0c, 0x10, 0x14, 0x20, 0x00, 0x05]);

function score(buf) {
  // 采样前 64 条记录的头，命中已知组的比例
  let hit = 0, tot = 0;
  for (let o = 0; o + 4 <= Math.min(buf.length, 4096); o += 4) {
    const op = buf.readUInt16LE(o);
    tot++;
    if (KNOWN_HI.has(op >> 8) && KNOWN_LO.has(op & 0xff)) hit++;
  }
  return tot ? hit / tot : 0;
}

const files = fs.readdirSync(IN).filter((f) => f.toLowerCase().endsWith(EXT)).sort();
if (!files.length) {
  console.error(`no ${EXT} in ${IN}`);
  process.exit(1);
}

let n = 0;
for (const f of files) {
  const src = fs.readFileSync(path.join(IN, f));
  const x = Buffer.from(src);
  for (let i = 0; i < x.length; i++) x[i] ^= KEY;
  if (PROBE) {
    if (n < 5) {
      console.log(
        `${f} len=${src.length}\n  raw   ${[...src.subarray(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join(' ')}  score=${score(src).toFixed(2)}\n  xor${KEY.toString(16)}  ${[...x.subarray(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join(' ')}  score=${score(x).toFixed(2)}`,
      );
    }
    n++;
    continue;
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, f), x);
  n++;
}
console.log(PROBE ? `probed ${n} files` : `descrambled ${n} files -> ${OUT}`);
