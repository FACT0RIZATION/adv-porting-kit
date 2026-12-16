#!/usr/bin/env node
/**
 * parse-igscript.mjs — Innocent Grey / Noesis "IG script" (.s) 反汇编器 + 场景 JSON 生成器
 *
 * 格式（已用本作实测校验）：
 *   指令 = [opcode u8][length u8][固定头 payload = length-2 字节][可选尾随文本]
 *   ★ length 是「含 op/len 自身」的固定头长度；尾随文本不计入，长度由固定头里的 strlen 字节给出。
 *     实测：`00 04 00 0c` + 12 字节「＃ツクヨミ」 → len=4 只是头。
 *   ★ 只要某个 opcode 的字段表把「消费的字节数 + strlen」算不平 length，就退回不透明定长处理，
 *     仍按 length 推进（绝不漂移），只记一条 spec-mismatch 待查。
 *
 * 用法：
 *   node tools/parse-igscript.mjs --in build/cure/plain/jp --out build/cure/dis/jp --encoding cp932 --raw --stats
 *   node tools/parse-igscript.mjs --in build/cure/plain/jp --out build/cure/json/jp --encoding cp932
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const argv = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) argv[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
}
const IN = argv.in;
const OUT = argv.out || 'build/cure/json/jp';
const ENC = String(argv.encoding || 'cp932').toLowerCase();
const RAW = !!argv.raw;
const STATS = !!argv.stats;
const EXT = String(argv.ext || 'png').replace(/^\./, '');
const SIDE = String(argv.side || 'jp').toLowerCase();
const L = SIDE === 'cn' ? 'zh' : 'jp';
if (!IN) {
  console.error('usage: node tools/parse-igscript.mjs --in DIR --out DIR [--encoding cp932|gbk] [--raw] [--stats]');
  process.exit(2);
}

/* ---------- 文本解码（离线码表，绕开 Node small-icu 不支持 cp932 的问题） ---------- */
const isGbk = /^(gbk|gb2312|gb18030|cp936|936)$/.test(ENC);
const TABLE_FILE = argv.table || (isGbk ? 'tools/gbk.json' : 'tools/cp932.json');
const TABLE = new Map(Object.entries(JSON.parse(fs.readFileSync(TABLE_FILE, 'utf8'))).map(([k, v]) => [parseInt(k, 16), v]));
function decodeStr(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      continue;
    }
    if (!isGbk && b >= 0xa1 && b <= 0xdf) {
      out += String.fromCharCode(0xff61 + (b - 0xa1));
      continue;
    }
    if (isGbk && b === 0x80) {
      out += '\u20ac';
      continue;
    }
    const t = bytes[i + 1];
    if (t === undefined) {
      out += '\ufffd';
      break;
    }
    const hit = TABLE.get((b << 8) | t);
    if (hit) {
      out += hit;
      i++;
    } else out += '\ufffd';
  }
  return out;
}

/* ---------- opcode 表 ---------- */
const OPST = JSON.parse(fs.readFileSync(argv.ops || 'tools/ops-table.json', 'utf8'));
const OPS = new Map(Object.entries(OPST).filter(([k]) => k.startsWith('0x')).map(([k, v]) => [parseInt(k, 16), v]));

const isOpStart = (buf, p) => p + 1 < buf.length && buf[p + 1] >= 2 && OPS.has(buf[p]);

/**
 * 未知 / 字段表不齐时的两种「文本尾随」通用布局，按证据强弱择优：
 *   规则A：[op][len][...定长头...][strlen] + text   总长 = len + k
 *   规则B：[op][strlen] + text                      总长 = 2 + k
 * 判定：strlen 声明的 k 个字节必须全部「像文本」。
 */
function tryGenericText(buf, off, len) {
  const cands = [];
  const consider = (rule, k, pos, textAt, hdrEnd) => {
    if (!(k > 0 && k <= 4096)) return;
    const next = textAt + k;
    if (next > buf.length) return;
    const run = textRunLen(buf, textAt, k + 1);
    let pad = false;
    if (run < k) {
      // 允许 NUL 补齐：strlen 声明的长度内，文本之后的剩余字节必须全是 0
      for (let i = textAt + run; i < textAt + k; i++) if (buf[i] !== 0) return;
      pad = true;
    }
    let score = 0;
    if (run === k) score += 2;                    // 文本正好到 strlen 指定长度（强证据）
    if (isOpStart(buf, next)) score += 1;         // 落点像一条已知指令
    if (k >= 6) score += 1;                       // 极短字符串不像剧本文本
    if (pad) score -= 1;                          // 需要补零解释，证据弱一档
    cands.push({ rule, k, pos, next, str: decodeStr(buf.subarray(textAt, textAt + run)), score });
  };
  // 规则A：strlen 在定长头最后字节，文本紧随
  if (len >= 3) consider('A', buf[off + len - 1], off + len - 1, off + len, off + len);
  // 规则B：[op][strlen] + text
  consider('B', buf[off + 1], off + 1, off + 2, off + 2);
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score || (a.rule === 'A' ? -1 : 1));
  return cands[0];
}

/**
 * 返回从 p 开始「看起来像文本」的连续字节数（遇 NUL 或非法字节即停）。
 * 最多扫 limit 个字节，用于和 strlen 做等值比对。
 */
function textRunLen(buf, p, limit) {
  let i = 0;
  while (i < limit && p + i < buf.length) {
    const b = buf[p + i];
    if (b === 0) break;
    if (b < 0x20 || b === 0x7f) break;
    if (b < 0x80) {
      i++;
      continue;
    }
    if (!isGbk && b >= 0xa1 && b <= 0xdf) {
      i++;
      continue;
    }
    const t = buf[p + i + 1];
    if (t === undefined) break;
    if (!TABLE.get((b << 8) | t)) break;
    i += 2;
  }
  return i;
}

const readU = (buf, o, size, signed) => {
  if (o + size > buf.length) return 0;
  if (size === 1) return signed ? buf.readInt8(o) : buf[o];
  if (size === 2) return signed ? buf.readInt16LE(o) : buf.readUInt16LE(o);
  if (size === 4) return signed ? buf.readInt32LE(o) : buf.readUInt32LE(o);
  let v = 0;
  for (let i = 0; i < size; i++) v += buf[o + i] << (i * 8);
  return v;
};

/* ---------- 单条解码 ---------- */
function decodeOne(buf, off) {
  const op = buf[off];
  const len = buf[off + 1];
  const spec = OPS.get(op);
  const rec = {
    off,
    op,
    len,
    name: spec ? spec.name : `unk_0x${op.toString(16).padStart(2, '0')}`,
    args: {},
  };
  if (len < 2) {
    rec.ok = false;
    rec.err = 'bad length';
    rec.next = off + 2;
    return rec;
  }
  if (off + len > buf.length) {
    rec.ok = false;
    rec.err = 'overrun';
    rec.next = buf.length;
    return rec;
  }
  if (!spec || !spec.fields || spec.fields.length === 0) {
    const hit = tryGenericText(buf, off, len);
    if (hit) {
      rec.str = hit.str;
      rec.strBytes = hit.k;
      rec.strLenPos = hit.pos;
      rec.genericText = hit.rule;
      rec.ok = true;
      rec.opaque = buf.subarray(off + 2, off + len);
      rec.next = hit.next;
      return rec;
    }
    // 兜底：payload 原样保留
    rec.ok = true;
    rec.opaque = buf.subarray(off + 2, off + Math.min(off + len, buf.length));
    rec.next = off + len;
    return rec;
  }
  let p = off + 2;
  let slen = null;
  let strLenPos = -1;
  const a = [];
  for (const [size, kind] of spec.fields) {
    if (kind === 'strlen') {
      slen = readU(buf, p, size, false);
      strLenPos = p;
      p += size;
      continue;
    }
    if (kind === 'bytes') {
      a.push(buf.subarray(p, p + size));
      p += size;
      continue;
    }
    const v = readU(buf, p, size, kind === 'sdec');
    a.push(v);
    if (kind === 'off') rec.target = readU(buf, p, size, false);
    p += size;
  }
  const total = len + (slen || 0);
  if (p !== off + len || total > buf.length) {
    // 字段表和实测长度不符 → 退回不透明，绝不漂移
    rec.ok = false;
    rec.err = `spec says ${p - off} + text(${slen || 0}) vs len ${len}`;
    rec.specFail = true;
    rec.next = off + len;
    rec.opaque = buf.subarray(off + 2, off + Math.min(off + len, buf.length));
    return rec;
  }
  if (slen !== null) {
    const raw = buf.subarray(p, p + slen);
    const z = raw.indexOf(0);
    const t = raw.subarray(0, z === -1 ? raw.length : z);
    rec.str = decodeStr(t);
    rec.strBytes = t.length;
    rec.raw = t;
    if (strLenPos >= 0) rec.strLenPos = strLenPos;
    p += slen;
  }
  rec.args = a;
  rec.payload = buf.subarray(off + 2, off + len);
  rec.ok = p === off + total;
  if (!rec.ok) rec.err = `tail ${p - off} != ${total}`;
  rec.next = off + total;
  return rec;
}

function disasm(buf) {
  const ins = [];
  let o = 0;
  let guard = 0;
  while (o + 2 <= buf.length) {
    const r = decodeOne(buf, o);
    ins.push(r);
    o = r.next > o ? r.next : o + 2;
    if (++guard > 5000000) throw new Error('guard');
  }
  return { ins, tail: buf.length - o };
}

/* ---------- 统计 ---------- */
const hist = new Map();
const specFail = new Map();
const unknownSamples = new Map();
const tailDirty = [];
function note(rec, file) {
  const key = rec.name;
  const e = hist.get(key) || { name: key, n: 0, op: rec.op, unknown: !OPS.get(rec.op), specFailN: 0 };
  e.n++;
  hist.set(key, e);
  const loc = `${path.basename(file)}@${rec.off}`;
  if (!OPS.get(rec.op)) {
    if (!unknownSamples.has(key)) unknownSamples.set(key, []);
    const arr = unknownSamples.get(key);
    if (arr.length < 3) arr.push(`${loc} len=${rec.len} ${[...(rec.opaque || [])].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join(' ')}`);
  } else if (rec.specFail) {
    if (!unknownSamples.has(key)) unknownSamples.set(key, []);
    const arr = unknownSamples.get(key);
    if (arr.length < 3) arr.push(`${loc} len=${rec.len} ${[...(rec.opaque || [])].slice(0, 14).map((b) => b.toString(16).padStart(2, '0')).join(' ')}`);
    specFail.set(key, (specFail.get(key) || 0) + 1);
  }
}

/* ---------- 场景映射 ---------- */
const swapExt = (n) => (EXT ? n.replace(/\.(bmp|png|jpe?g)$/i, `.${EXT}`) : n);
// 字段值可能是数字或 2 字节 Buffer（learn-ops 把某些字段标成 "bytes" 时），统一取 16 位小端
const u16 = (v) => (typeof v === 'number' ? v & 0xffff : v && v.length >= 2 ? (v[0] | (v[1] << 8)) : Number(v) & 0xffff);
const posFromX = (x) => (x < 200 ? 'far_left' : x < 320 ? 'left' : x < 480 ? 'center' : x < 620 ? 'right' : 'far_right');

function toScene(id, ins) {
  const S = SIDE === 'cn' ? 'zh' : 'jp';
  const put = (o, k, v) => { o[k + (S === 'zh' ? '_zh' : '_jp')] = v; };
  const commands = [];
  let speaker = '';
  let pendingVoice = null;
  let curSrc = -1;
  let curOff = 0;
  const emit = (c) => {
    c.id = `${id}_${String(commands.length + 1).padStart(4, '0')}`;
    c.src = curSrc;
    c.off = curOff;
    commands.push(c);
    return c;
  };
  const lastOf = (...types) => {
    for (let i = commands.length - 1; i >= 0; i--) if (types.includes(commands[i].type)) return commands[i];
    return null;
  };

  for (let i = 0; i < ins.length; i++) {
    const r = ins[i];
    curSrc = i; curOff = r.off ?? 0;
    switch (r.op) {
      case 0x00: {
        const text = (r.str || '').replace(/\uff04/g, '\n').trim();
        if (!text) break;
        // 说话人标记：字节对 0x81 0x94（CP932 里是「＃」，GBK 里是「仈」——同一字节对，两种编码解码结果不同）
        const isSpeaker = (r.raw && r.raw[0] === 0x81 && r.raw[1] === 0x94) || text.startsWith('\uff03');
        if (isSpeaker) {
          speaker = text.slice(1).trim();
        } else {
          const c = { type: 'dialogue', speaker_jp: '', speaker_zh: '', text_jp: '', text_zh: '' };
          put(c, 'text', text);
          if (speaker) put(c, 'speaker', speaker);
          if (pendingVoice) c.voice = `voice/${pendingVoice}.ogg`;
          emit(c);
          pendingVoice = null;
        }
        break;
      }
      case 0x0f:
      case 0x10: {
        if (!r.str) break;
        emit({ type: 'bg', asset: `bg/${swapExt(r.str)}`, transition: 'fade', durationMs: 500 });
        break;
      }
      case 0x11:
        emit({ type: 'chara_clear' });
        break;
      case 0x12: {
        if (!r.str) break;
        emit({
          type: 'chara',
          charaId: r.str.slice(0, 2).toLowerCase(),
          sprite: `chara/${swapExt(r.str)}`,
          position: 'center',
          transition: 'fade',
          durationMs: 260,
        });
        break;
      }
      case 0x13: {
        const [layer, scale, x, y] = r.args;
        const last = lastOf('chara');
        if (last) {
          last.position = posFromX(x);
          last.scale = scale;
          last.x = x;
          last.y = y;
          last.layer = layer;
        }
        break;
      }
      case 0x14: {
        const ms = Math.abs(r.args[1] || 0);
        const last = lastOf('bg', 'chara');
        if (last && ms) last.durationMs = Math.max(60, Math.min(5000, ms));
        break;
      }
      case 0x22:
      case 0x25:
        if (r.str) emit({ type: 'bgm', asset: `bgm/${r.str}.ogg`, loop: true, fadeInMs: Math.abs(r.args[2] || 600) || 600 });
        break;
      case 0x23:
      case 0x24:
        emit({ type: 'bgm_stop', fadeOutMs: r.op === 0x24 ? Math.abs(r.args[1] || 600) : 300 });
        break;
      case 0x27:
        if (r.str) pendingVoice = r.str;
        break;
      case 0x28:
      case 0x2d:
        if (r.str) emit({ type: 'se', asset: `se/${r.str}.ogg` });
        break;
      case 0x02:
        if (r.str && /\.s$/i.test(r.str)) emit({ type: 'jump', targetSceneId: r.str.replace(/\.s$/i, '') });
        break;
      case 0x21:
        // 0x21 mark_end 是「本文件标记为结局」的声明指令（多数出现在文件开头），不是执行到就结局
        break;
      // ---- 脚本变量与文件内跳转（原版是字节码 VM）：直接从 payload 解字节，不依赖字段表是否命中 ----
      case 0x04:
      case 0x05: {
        const pw = r.payload;
        if (!pw || pw.length < 6) break;
        emit({ type: r.op === 0x04 ? 'var_set' : 'var_add', _var: pw.readUInt16LE(0), value: pw.readInt32LE(2) });
        break;
      }
      case 0x0d: {
        const pw = r.payload;
        if (!pw || pw.length < 6) break;
        emit({ type: 'jmp_off', _off: pw.readUInt32LE(2) });
        break;
      }
      case 0x3b: {
        // 二周目专用跳转：首周目原版不跳，这里只留标记，不生成跳转
        emit({ type: 'nogop' });
        break;
      }
      case 0x06:
      case 0x08:
      case 0x09: {
        const pw = r.payload;
        if (!pw || pw.length < 14) break;
        emit({
          type: 'jmp_off_cond',
          _off: pw.readUInt32LE(10),
          _cmp: r.op === 0x06 ? 'eq' : r.op === 0x08 ? 'ge' : 'le',
          _var: pw.readUInt16LE(0),
          _value: pw.readUInt16LE(4),
        });
        break;
      }
      case 0x1c: {
        const options = [];
        let j = i + 1;
        while (j < ins.length && ins[j].op === 0x1d) {
          const pw = ins[j].payload;
          options.push({ text: ins[j].str || '', target: pw && pw.length >= 6 ? pw.readUInt32LE(2) : -1 });
          j++;
        }
        if (j < ins.length && ins[j].op === 0x1b) {
          emit({
            type: 'choice',
            prompt_jp: '',
            prompt_zh: '',
            // 文本只落在本语言那一侧（jp 侧填 label_jp、cn 侧填 label_zh），合并阶段才配得成双语
            options: options.map((o, k) => ({
              id: 'o' + (k + 1),
              label_jp: '',
              label_zh: '',
              [S === 'zh' ? 'label_zh' : 'label_jp']: o.text,
              nextSceneId: '',
              _target: o.target,
            })),
          });
          i = j;
        }
        break;
      }
      default:
        break;
    }
  }
  return { id, title_jp: id, title_zh: id, route: 'common', commands, _stats: { ins: ins.length, dlg: commands.filter((c) => c.type === 'dialogue').length } };
}

/* ---------- 主流程 ---------- */
fs.mkdirSync(OUT, { recursive: true });
const files = fs.readdirSync(IN).filter((f) => f.toLowerCase().endsWith('.s')).sort();
let totalIns = 0;
let totalDlg = 0;
for (const f of files) {
  const full = path.join(IN, f);
  const buf = fs.readFileSync(full);
  const { ins, tail } = disasm(buf);
  totalIns += ins.length;
  if (tail) tailDirty.push(`${f} tail=${tail}`);
  for (const r of ins) note(r, full);
  const id = path.basename(f, '.s');
  if (RAW) {
    fs.writeFileSync(
      path.join(OUT, id + '.json'),
      JSON.stringify(
        ins.map((r) => {
          const o = { off: r.off, op: r.op, name: r.name, len: r.len };
          if (r.str) o.str = r.str;
          if (r.target !== undefined) o.target = r.target;
          // field values verbatim (Buffer -> array) for var/compare instructions
          if (r.args && r.args.some((a) => typeof a === 'number')) {
            o.args = r.args.map((a) => (typeof a === 'number' ? a : [...a]));
          }
          return o;
        }),
      ),
      'utf8',
    );
  } else {
    const sc = toScene(id, ins);
    totalDlg += sc._stats.dlg;
    fs.writeFileSync(path.join(OUT, id + '.json'), JSON.stringify(sc, null, 2), 'utf8');
  }
}

if (STATS) {
  console.log(`files=${files.length} instructions=${totalIns}${RAW ? '' : ` dialogues=${totalDlg}`} tailDirty=${tailDirty.length}`);
  const rows = [...hist.values()].sort((a, b) => b.n - a.n);
  console.log('\n== 已识别 opcode（按频次）==');
  console.log(
    rows
      .filter((e) => !e.unknown)
      .map((e) => `0x${e.op.toString(16).padStart(2, '0')} ${(OPS.get(e.op)?.name || '?').padEnd(14)} ${String(e.n).padStart(6)}${e.specFailN ? '  ⚠specFail' : ''}`)
      .join('\n'),
  );
  const unk = rows.filter((e) => e.unknown);
  if (unk.length) {
    console.log(`\n== 未知 opcode（${unk.length} 种）==`);
    for (const e of unk) {
      console.log(`0x${e.op.toString(16).padStart(2, '0')} n=${String(e.n).padStart(5)}  ${(unknownSamples.get(e.name) || []).join(' | ')}`);
    }
  }
  const fails = [...specFail.entries()];
  if (fails.length) {
    console.log('\n== 字段表与实测长度不符 ==');
    for (const [k, n] of fails.sort((a, b) => b[1] - a[1])) console.log(`${k}: ${n}×  ${(unknownSamples.get(k) || []).join(' | ')}`);
  }
  if (tailDirty.length) {
    console.log('\n== 未对齐到 EOF 的文件 ==');
    console.log(tailDirty.slice(0, 20).join('\n') + (tailDirty.length > 20 ? `\n... 共 ${tailDirty.length} 个` : ''));
  }
}
