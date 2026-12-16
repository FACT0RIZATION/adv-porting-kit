import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 《マーブル★ブルマ》剧本（*.s）二进制解析器。
 * 格式：u16 主操作码 + u8 mode + u8 len（0x0400 系列），或 u16 op + 固定/变长负载。
 * 文本编码：cp932（汉化补丁把中文也编成 cp932 双字节序列）。
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CP932 = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', 'tools', 'cp932.json'), 'utf8'));
// Node 自带 WHATWG shift_jis 解码器（CP932 超集），比手写映射表更准，优先使用。
const SJIS = new TextDecoder('shift_jis');

export function decodeCp932(buf) {
  const text = SJIS.decode(buf);
  if (!text.includes('\uFFFD')) return text;
  let s = '';
  for (let i = 0; i < buf.length; ) {
    const b = buf[i];
    if (b < 0x80) {
      s += String.fromCharCode(b);
      i++;
      continue;
    }
    if (i + 1 >= buf.length) break;
    const key = b.toString(16).padStart(2, '0') + buf[i + 1].toString(16).padStart(2, '0');
    s += CP932[key] ?? '?';
    i += 2;
  }
  return s;
}

const FIXED = new Map([
  // u16 负载
  ...[0x0800, 0x0801, 0x0802, 0x0803, 0x0804, 0x0805, 0x080c, 0x080d, 0x080e, 0x0811,
    0x0812, 0x0813, 0x0814, 0x0815, 0x0816, 0x0817, 0x0818, 0x0819, 0x0824, 0x0825,
    0x0826, 0x0829, 0x082a].map((op) => [op, 8]),
  ...[0x0401, 0x041b, 0x041c, 0x041e, 0x0421, 0x0423, 0x0429, 0x0435, 0x0441, 0x0442,
    0x044c, 0x046b, 0x046f, 0x0403, 0x0510, 0x0511].map((op) => [op, 4]),
  [0x0551, 5],
  [0x146e, 20],
  [0x106a, 16],
  [0x1006, 16],
  [0x0c50, 12],
]);

export function parseScript(buf) {
  const recs = [];
  let p = 0;
  while (p < buf.length) {
    const at = p;
    const op = buf.readUInt16LE(p);
    if (op === 0x0400) {
      const len = buf[p + 3];
      const raw = buf.subarray(p + 4, p + 4 + len);
      const nul = raw.indexOf(0);
      recs.push({ at, op, kind: 'text', text: decodeCp932(nul < 0 ? raw : raw.subarray(0, nul)) });
      p += 4 + len;
    } else if (op === 0x040f || op === 0x0412 || op === 0x0402) {
      const len = buf[p + 3];
      const name = buf.subarray(p + 4, p + 4 + len).toString('latin1').replace(/\0.*$/, '');
      recs.push({ at, op, kind: op === 0x040f ? 'bg' : op === 0x0412 ? 'chara' : 'jump', name });
      p += 4 + len;
    } else if (op === 0x0822 || op === 0x0827 || op === 0x0828) {
      const l2 = buf[p + 7];
      const name = buf.subarray(p + 8, p + 8 + l2).toString('latin1').replace(/\0.*$/, '');
      recs.push({ at, op, kind: op === 0x0822 ? 'bgm' : op === 0x0827 ? 'voice' : 'se', name });
      p += 8 + l2;
    } else if (op === 0x081d) {
      const l2 = buf.readUInt16LE(p + 2);
      const target = buf.readUInt32LE(p + 4);
      const text = decodeCp932(buf.subarray(p + 8, p + 8 + l2));
      recs.push({ at, op, kind: 'choice_option', text, target });
      p += 8 + l2;
    } else if (op === 0x041c) {
      recs.push({ at, op, kind: 'choice_begin' });
      p += 4;
    } else if (op === 0x041b) {
      recs.push({ at, op, kind: 'choice_end' });
      p += 4;
    } else if (op === 0x0421) {
      recs.push({ at, op, kind: 'chara_clear' });
      p += 4;
    } else if (op === 0x00cd) {
      recs.push({ at, op, kind: 'wait' });
      p += 1;
    } else if (FIXED.has(op)) {
      recs.push({ at, op, kind: 'op' });
      p += FIXED.get(op);
    } else {
      throw new Error(`unknown op 0x${op.toString(16)} @${p}`);
    }
  }
  return recs;
}
