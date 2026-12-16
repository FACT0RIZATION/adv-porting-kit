/**
 * 《雨恋》ADV 引擎 .s 脚本解析器（XOR 0xFF 混淆 + 定长/带长度前缀指令流）。
 *
 * 字节序：全部小端 u16 / u32。
 * 指令表（op 为 XOR 还原后的 u16）：
 *   字符串类（头 4 字节 = [op][flag u8][len u8]，随后 len 字节文本，步长 4+len）
 *     0x0400 正文           0x040F 事件 CG / アイキャッチ   0x0410 背景
 *     0x0412 立绘           0x0421 0x0423 0x0429 0x0401   0x04B6 0x04BA
 *     0x043F 独白/标题长文本  0x049C 系统贴图               0x0402 跳转剧本文件
 *   8 字节头字符串（[op][flag u8][u32][len u8] + name，name 后无 NUL，步长 8+len）
 *     0x0822 BGM   0x0827 语音   0x0828 SE
 *   12+len 字符串（[op][u8][u8][u32][len u32] + name）
 *     0x0C2D SE    0x0C25 BGM
 *   0x081D = [op][len u16][ptr u32] + len 字节文本（选项标签 / 带回退指针的正文）
 *   0x0804 = [op][labelId u16] 跳转到标签
 *   0x1006 = [op][00 00][labelId u32][01 00 00 00][target u32] 标签定义
 *   0x080C / 0x0814 / 0x0816 / 0x080E 等 = 8 字节固定
 *   0x0440 0x044C 0x0474 0x0475 0x041E 0x041C 0x042A 0x04B3 0x041B = 4 字节固定
 *   0x00CD = 1 字节
 */
import fs from 'node:fs';

const decoders = new Map();
function decoderFor(enc) {
  const key = enc === 'cn' ? 'gbk' : 'shift_jis';
  if (!decoders.has(key)) decoders.set(key, new TextDecoder(key));
  return decoders.get(key);
}

/** 4 字节头 + len 字节文本 的 op */
const TEXT_OPS = {
  0x0400: 'text',
  0x040f: 'cg',
  0x0410: 'bg',
  0x0412: 'chara',
  0x0421: 'misc',
  0x0423: 'misc',
  0x0429: 'misc',
  0x0401: 'misc',
  0x04b6: 'misc',
  0x04ba: 'misc',
  0x043f: 'caption',
  0x049c: 'sys',
  0x0402: 'jump',
};

/** 8 字节头 + len 字节名字 的 op */
const NAMED8_OPS = { 0x0822: 'bgm', 0x0827: 'voice', 0x0828: 'se' };

/** 12 字节头 + len(u32) 字节名字 的 op */
const NAMED12_OPS = { 0x0c2d: 'se', 0x0c25: 'bgm' };

const FIXED4_OPS = new Set([0x0440, 0x044c, 0x0474, 0x0475, 0x041e, 0x041c, 0x042a, 0x04b3, 0x041b]);
const FIXED8_OPS = new Set([
  0x080c, 0x080e, 0x0813, 0x0814, 0x0816, 0x0811, 0x0824, 0x082c, 0x084d, 0x08b2, 0x083b, 0x080d, 0x0c62, 0x0804,
]);

/**
 * 解析一个 .s 文件。
 * @param {Buffer} raw 原始文件内容
 * @param {'jp'|'cn'} enc 文本编码（jp=Shift_JIS/CP932，cn=GBK）
 * @returns {{records: Array<object>, at: number}}
 */
export function parseScript(raw, enc = 'jp') {
  const b = Buffer.from(raw);
  for (let i = 0; i < b.length; i++) b[i] ^= 0xff;
  const dec = decoderFor(enc);
  const records = [];
  // len 字段包含 NUL 填充，且部分记录在 NUL 之后残留上一条数据的脏字节，
  // 因此按「首个 0x00 之前」截断再解码（字符串内部不含 NUL）。
  const text = (start, len) => {
    const slice = b.subarray(start, start + len);
    const nul = slice.indexOf(0);
    return dec.decode(nul >= 0 ? slice.subarray(0, nul) : slice);
  };

  let o = 0;
  while (o < b.length) {
    const op = b[o] | (b[o + 1] << 8);
    const at = o;

    if (TEXT_OPS[op]) {
      const len = b[o + 3];
      const value = text(o + 4, len);
      records.push({ op: `0x${op.toString(16).padStart(4, '0')}`, kind: TEXT_OPS[op], value, at });
      o += 4 + len;
      continue;
    }

    if (NAMED8_OPS[op]) {
      const len = b[o + 7];
      const value = text(o + 8, len);
      records.push({ op: `0x${op.toString(16).padStart(4, '0')}`, kind: NAMED8_OPS[op], value, at });
      o += 8 + len;
      continue;
    }

    if (NAMED12_OPS[op]) {
      const len = b.readUInt32LE(o + 8);
      const value = text(o + 12, len);
      records.push({ op: `0x${op.toString(16).padStart(4, '0')}`, kind: NAMED12_OPS[op], value, at });
      o += 12 + len;
      continue;
    }

    if (op === 0x081d) {
      const len = b.readUInt16LE(o + 2);
      const target = b.readUInt32LE(o + 4);
      records.push({ op: '0x081d', kind: 'inline_text', value: text(o + 8, len), target, at });
      o += 8 + len;
      continue;
    }

    if (op === 0x1006) {
      const id = b.readUInt32LE(o + 4);
      const target = b.readUInt32LE(o + 12);
      records.push({ op: '0x1006', kind: 'label', id, target, at });
      o += 16;
      continue;
    }

    if (op === 0x041b) {
      records.push({ op: '0x041b', kind: 'choice_end', groupId: b.readUInt16LE(o + 2), at });
      o += 4;
      continue;
    }

    if (FIXED4_OPS.has(op)) {
      // 0x041C 标记选项块开始；0x041B 由上面的分支先行处理（选项块结束 + 组号）
      const kind = op === 0x041c ? 'choice_begin' : 'op';
      records.push({ op: `0x${op.toString(16).padStart(4, '0')}`, kind, n1: b.readUInt16LE(o + 2), at });
      o += 4;
      continue;
    }

    if (FIXED8_OPS.has(op)) {
      // 0x0804 = [op][labelId u16][pad u16]：跳到标签 labelId 指向的位置
      const isGoto = op === 0x0804;
      records.push({
        op: `0x${op.toString(16).padStart(4, '0')}`,
        kind: isGoto ? 'goto_label' : 'op',
        n1: b.readUInt16LE(o + 2),
        n2: b.readUInt32LE(o + 4),
        ...(isGoto ? { labelId: b.readUInt16LE(o + 2) } : {}),
        at,
      });
      o += 8;
      continue;
    }

    if (op === 0x1472 || op === 0x1473) {
      // [op][u16][u32 x4] —— 窗口/矩形参数（x, y, w, h），移植期无需呈现
      records.push({
        op: `0x${op.toString(16)}`,
        kind: 'rect',
        x: b.readUInt32LE(o + 4),
        y: b.readUInt32LE(o + 8),
        w: b.readUInt32LE(o + 12),
        h: b.readUInt32LE(o + 16),
        at,
      });
      o += 20;
      continue;
    }

    if (op === 0x00cd) {
      records.push({ op: '0x00cd', kind: 'op', at });
      o += 1;
      continue;
    }

    const dump = b
      .subarray(o, Math.min(b.length, o + 24))
      .toString('hex')
      .replace(/(..)/g, '$1 ')
      .trim();
    throw new Error(`未知 opcode 0x${op.toString(16).padStart(4, '0')} @ 0x${o.toString(16)}（${dump}）`);
  }

  return { records, at: o };
}

/** 便捷读取：按路径读取并解析 */
export function parseFile(file, enc = 'jp') {
  return parseScript(fs.readFileSync(file), enc);
}
