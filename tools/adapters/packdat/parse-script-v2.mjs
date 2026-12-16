#!/usr/bin/env node
/**
 * フリフレ / Noesis ADV script (.s) -> structured scene JSON
 *
 * 逆向自原版二进制：
 *  - 记录以小端 u16 opcode 开头
 *  - 文本/文件名是 GBK 字节串，文件名有长度前缀
 *  - 说话人通过一条以全角「＃」开头的 0x0400 文本记录设置
 *  - 语音通过 0x0827 记录（"yui1803" -> voice/yui1803.ogg）
 *  - 背景 0x040F、立绘 0x0412（配合 0x0813=x, 0x0814=y）
 *  - BGM 0x0822、SE 0x0828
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
const IN_DIR = argv.in || './unpacked/script';
const OUT_DIR = argv.out || './src/data/real/scenes';
const ENCODING = argv.encoding || 'gbk';
const REPORT = argv.report || '';
/** 图片扩展名：原版是 .bmp，本工程统一转成 .png 后引用 */
const EXT = (argv.ext || 'png').replace(/^\./, '');

const dec = new TextDecoder(ENCODING);

function readCStr(buf, start, limit = 4096) {
  let end = start;
  while (end < buf.length && buf[end] !== 0 && end - start < limit) end++;
  return { text: dec.decode(buf.subarray(start, end)), next: end + 1 };
}
function readLenStr(buf, start, len) {
  return { text: dec.decode(buf.subarray(start, start + len)), next: start + len };
}
function u32(buf, o) {
  return buf.readUInt32LE(o);
}

const stats = { files: 0, commands: {}, unknown: new Map(), bytes: 0 };

function parseOne(file) {
  const buf = fs.readFileSync(file);
  stats.bytes += buf.length;
  const commands = [];
  let o = 0;
  let speaker = '';
  let pendingVoice = null;
  let lastCharaX = 400;
  let lastCharaY = 500;
  let dialogueCount = 0;

  const emit = (cmd) => {
    cmd.id = `${path.basename(file, '.s')}_${String(commands.length + 1).padStart(4, '0')}`;
    commands.push(cmd);
    stats.commands[cmd.type] = (stats.commands[cmd.type] || 0) + 1;
  };
  const unknown = (op, at) => {
    const key = '0x' + op.toString(16).padStart(4, '0');
    if (!stats.unknown.has(key)) stats.unknown.set(key, { count: 0, at: [] });
    const e = stats.unknown.get(key);
    e.count++;
    if (e.at.length < 3) e.at.push(`${path.basename(file)}@${at}`);
  };

  while (o + 1 < buf.length) {
    if (buf[o] === 0xcd) {
      o += 1;
      continue;
    }
    const op = buf.readUInt16LE(o);
    const at = o;
    switch (op) {
      case 0x080c: {
        // line / event index (used by the original for voice syncing)
        o += 8;
        break;
      }
      case 0x0400: {
        // text: op + mode(u8) + len(u8) + NUL terminated string（原文换行标记 ＄）
        const raw = readCStr(buf, o + 4);
        const text = raw.text.replace(/＄/g, '\n');
        const next = raw.next;
        o = next;
        if (text.startsWith('\uFF03') || text.startsWith('#')) {
          speaker = text.slice(1).trim();
        } else if (text.length) {
          const cmd = {
            type: 'dialogue',
            speaker_jp: '',
            speaker_zh: speaker,
            text_jp: '',
            text_zh: text,
          };
          if (pendingVoice) cmd.voice = `voice/${pendingVoice}.ogg`;
          emit(cmd);
          dialogueCount++;
          pendingVoice = null;
        }
        break;
      }
      case 0x040f: {
        // background: op + mode + len + filename
        const len = buf[o + 3];
        const { text, next } = readLenStr(buf, o + 4, len);
        o = next;
        emit({ type: 'bg', asset: `bg/${swapExt(text)}`, transition: 'fade', durationMs: 500 });
        break;
      }
      case 0x0412: {
        // sprite: op + mode + len + filename
        const len = buf[o + 3];
        const { text, next } = readLenStr(buf, o + 4, len);
        o = next;
        const charaId = text.slice(0, 3).toLowerCase();
        emit({
          type: 'chara',
          charaId,
          sprite: `chara/${swapExt(text)}`,
          position: xToPosition(lastCharaX),
          transition: 'fade',
          durationMs: 260,
        });
        break;
      }
      case 0x080e: {
        // transition duration
        const ms = u32(buf, o + 2);
        const last = [...commands].reverse().find((c) => c.type === 'bg' || c.type === 'chara');
        if (last) last.durationMs = Math.max(120, Math.min(3000, ms));
        o += 8;
        break;
      }
      case 0x0813: {
        lastCharaX = u32(buf, o + 2);
        o += 8;
        break;
      }
      case 0x0814: {
        lastCharaY = u32(buf, o + 2);
        o += 8;
        break;
      }
      case 0x0816:
      case 0x0811:
        o += 8;
        break;
      case 0x0822: {
        // BGM: op + flag + u32 + len + name
        const len = buf[o + 7];
        const { text, next } = readLenStr(buf, o + 8, len);
        o = next;
        emit({ type: 'bgm', asset: `bgm/${text}.ogg`, loop: true, fadeInMs: 600 });
        break;
      }
      case 0x0827: {
        // voice: op + flag + u32 + len + voice id
        const len = buf[o + 7];
        const { text, next } = readLenStr(buf, o + 8, len);
        o = next;
        if (/^[a-z]{3}\d+$/i.test(text)) pendingVoice = text;
        break;
      }
      case 0x0828: {
        // SE
        const len = buf[o + 7];
        const { text, next } = readLenStr(buf, o + 8, len);
        o = next;
        emit({ type: 'se', asset: `se/${text}.ogg` });
        break;
      }
      case 0x0429:
        o += 4;
        break;
      case 0x0423:
        o += 4;
        break;
      case 0x0401:
        o += 4;
        break;
      case 0x0402: {
        const len = buf[o + 3];
        const { text, next } = readLenStr(buf, o + 4, len);
        o = next;
        if (/\.s$/i.test(text)) {
          emit({ type: 'jump', targetSceneId: text.replace(/\.s$/i, '') });
        }
        break;
      }
      case 0x00cd:
        // original "wait for click"
        o += 1;
        break;
      default: {
        // most 0x08xx opcodes are 8-byte control records
        if ((op & 0xff00) === 0x0800) {
          o += 8;
          break;
        }
        unknown(op, at);
        // unknown instruction: skip one byte and try to resync
        o += 1;
        break;
      }
    }
  }

  return {
    id: path.basename(file, '.s'),
    title_jp: path.basename(file, '.s'),
    title_zh: path.basename(file, '.s'),
    route: 'common',
    commands,
    _stats: { dialogues: dialogueCount },
  };
}

function swapExt(name) {
  return EXT ? name.replace(/\.(bmp|png|jpe?g)$/i, `.${EXT}`) : name;
}

function xToPosition(x) {
  if (x < 200) return 'far_left';
  if (x < 320) return 'left';
  if (x < 480) return 'center';
  if (x < 620) return 'right';
  return 'far_right';
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const files = fs
  .readdirSync(IN_DIR)
  .filter((f) => f.endsWith('.s'))
  .sort();

const report = [];
for (const f of files) {
  const full = path.join(IN_DIR, f);
  const scene = parseOne(full);
  fs.writeFileSync(path.join(OUT_DIR, scene.id + '.json'), JSON.stringify(scene, null, 2), 'utf8');
  stats.files++;
  report.push({
    id: scene.id,
    dialogues: scene.commands.filter((c) => c.type === 'dialogue').length,
    bg: scene.commands.filter((c) => c.type === 'bg').length,
    chara: scene.commands.filter((c) => c.type === 'chara').length,
    bgm: scene.commands.filter((c) => c.type === 'bgm').length,
    voice: scene.commands.filter((c) => c.voice).length,
  });
}

console.log(`parsed ${stats.files} files -> ${OUT_DIR}`);
console.log('commands:', stats.commands);
const unknownList = [...stats.unknown.entries()];
console.log(`unknown opcodes (${unknownList.length}):`);
for (const [k, v] of unknownList.slice(0, 40)) console.log(`  ${k} x${v.count} (${v.at.join(',')})`);
if (REPORT) fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
