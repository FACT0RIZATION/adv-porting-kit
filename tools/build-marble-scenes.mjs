#!/usr/bin/env node
/**
 * 由《マーブル★ブルマ》日文原始脚本 + 汉化补丁脚本生成播放器数据：
 *   src/data/real/scenes/<sceneId>.json
 *   src/data/real/chapters.json
 *   src/data/real/meta.json
 *
 * 用法：
 *   node tools/build-marble-scenes.mjs [--jp <dir>] [--cn <dir>] [--out <dir>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseScript } from './lib/marble-script.mjs';

// 汉化补丁把中文写成了「日文汉字 + 错位替换」，这里修正高频错字（见 tools/marble-char-map.json）
const CHAR_MAP = JSON.parse(fs.readFileSync(path.resolve('tools/marble-char-map.json'), 'utf8'));
const CHAR_RE = new RegExp(`[${Object.keys(CHAR_MAP).join('')}]`, 'g');
const fixChars = (s) => (s ? s.replace(CHAR_RE, (c) => CHAR_MAP[c] ?? c) : s);

const args = {
  jp: 'build/marble/plain/jp/script',
  cn: 'build/marble/plain/cn/script',
  out: 'src/data/real',
};
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i];
  if (k === '--jp') args.jp = process.argv[++i];
  else if (k === '--cn') args.cn = process.argv[++i];
  else if (k === '--out') args.out = process.argv[++i];
}

const SPEAKERS = {
  ヒロキ: { jp: 'ヒロキ', zh: '弘樹', charaId: 'h' },
  ルナ: { jp: 'ルナ', zh: '露娜', charaId: 'lun' },
  サキ: { jp: 'サキ', zh: '沙希', charaId: 'sak' },
};

const ROUTE_OF = (id) => (id.startsWith('a') ? 'a' : id.startsWith('b') ? 'b' : id === 'c00_00' ? 'c' : 'common');
const ROUTE_LABEL = {
  a: { jp: 'ルナ編', zh: '露娜篇' },
  b: { jp: 'サキ編', zh: '沙希篇' },
};
const ENDINGS = {
  a10_01: { id: 'luna_end', jp: 'ルナEND', zh: '露娜线结局' },
  b10_01: { id: 'saki_end', jp: 'サキEND', zh: '沙希线结局' },
  c00_00: { id: 'bad_end', jp: '罰ゲームEND', zh: '惩罚结局' },
};

const asset = {
  bg: (name) => `bg/${name.replace(/\.bmp$/i, '')}.png`,
  chara: (name) => `chara/${name.replace(/\.bmp$/i, '')}.png`,
  bgm: (name) => `bgm/${name}.ogg`,
  voice: (name) => `voice/${name}.ogg`,
  se: (name) => `se/${name}.ogg`,
};

const charaIdOf = (name) => name.match(/^([a-z]+)/i)?.[1] ?? name.split('_')[0];

function cleanText(s) {
  return s.replace(/\u3000+$/g, '').trim();
}

/** 说话人标记：＃ヒロキ */
function speakerOf(line) {
  const m = line.match(/^[＃#]\s*(.+)$/);
  if (!m) return null;
  return SPEAKERS[m[1].trim()] ?? { jp: m[1].trim(), zh: m[1].trim(), charaId: 'h' };
}

function convertScene(sceneId, jpRecs, cnRecs) {
  const jpTexts = jpRecs.filter((r) => r.kind === 'text');
  const cnTexts = cnRecs.filter((r) => r.kind === 'text');
  const cnOptions = cnRecs.filter((r) => r.kind === 'choice_option');
  const zhAt = (i) => {
    const t = fixChars(cleanText(cnTexts[i]?.text ?? ''));
    return t || cleanText(jpTexts[i]?.text ?? '');
  };

  const commands = [];
  const offsets = [];
  let textIdx = 0;
  let currentSpeaker = null;
  let pendingVoice = null;
  const charaPositions = new Map();
  let seq = 0;
  let cnOptionCursor = 0;
  const push = (cmd, at) => {
    commands.push({ id: `${sceneId}_${String(seq++).padStart(4, '0')}`, ...cmd });
    offsets.push(at);
  };

  for (let i = 0; i < jpRecs.length; i++) {
    const r = jpRecs[i];
    switch (r.kind) {
      case 'text': {
        const jpRaw = cleanText(r.text);
        const zhRaw = zhAt(textIdx++);
        const sp = speakerOf(jpRaw);
        if (sp) {
          currentSpeaker = sp;
          break;
        }
        const spoken = /^[「（(]/.test(jpRaw);
        const cmd = { type: 'dialogue', text_jp: jpRaw, text_zh: zhRaw };
        if (spoken && currentSpeaker) {
          cmd.speaker_jp = currentSpeaker.jp;
          cmd.speaker_zh = currentSpeaker.zh;
        }
        if (pendingVoice) {
          cmd.voice = asset.voice(pendingVoice);
          cmd.charaId = charaIdOf(pendingVoice);
          pendingVoice = null;
        }
        push(cmd, r.at);
        break;
      }
      case 'voice':
        pendingVoice = r.name;
        break;
      case 'bg':
        charaPositions.clear();
        push({ type: 'bg', asset: asset.bg(r.name), transition: 'fade' }, r.at);
        break;
      case 'chara': {
        const cid = charaIdOf(r.name);
        if (!charaPositions.has(cid)) {
          const order = ['left', 'center', 'right'];
          charaPositions.set(cid, order[charaPositions.size] ?? 'center');
        }
        const position = charaPositions.get(cid);
        push({ type: 'chara', charaId: cid, sprite: asset.chara(r.name), position, transition: 'fade' }, r.at);
        break;
      }
      case 'chara_clear':
        charaPositions.clear();
        push({ type: 'chara_clear' }, r.at);
        break;
      case 'bgm':
        push({ type: 'bgm', asset: asset.bgm(r.name) }, r.at);
        break;
      case 'se':
        push({ type: 'se', asset: asset.se(r.name) }, r.at);
        break;
      case 'jump':
        push({ type: 'jump', targetSceneId: r.name.replace(/\.s$/i, '').toLowerCase() }, r.at);
        break;
      case 'choice_begin': {
        const options = [];
        while (i + 1 < jpRecs.length && jpRecs[i + 1].kind === 'choice_option') options.push(jpRecs[++i]);
        if (i + 1 < jpRecs.length && jpRecs[i + 1].kind === 'choice_end') i++;
        if (options.length) {
          push(
            {
              type: 'choice',
              options: options.map((o) => {
                const zh = fixChars(cleanText(cnOptions[cnOptionCursor++]?.text ?? ''));
                return { id: '', label_jp: cleanText(o.text), label_zh: zh || cleanText(o.text), _target: o.target };
              }),
            },
            r.at,
          );
        }
        break;
      }
      default:
        break; // op / wait / choice_* 其余忽略
    }
  }

  // 选项中文 & 目标偏移 -> 命令下标
  for (const cmd of commands) {
    if (cmd.type !== 'choice') continue;
    cmd.options = cmd.options.map((o, n) => {
      const idx = offsets.findIndex((at) => at >= o._target);
      const next = idx < 0 ? commands.length - 1 : idx;
      const out = { id: `${cmd.id}_o${n + 1}`, label_jp: o.label_jp, label_zh: o.label_zh, nextCommandIndex: next };
      return out;
    });
  }

  if (!commands.some((c) => c.type === 'jump' || c.type === 'scene_end')) {
    const ending = ENDINGS[sceneId];
    commands.push({
      id: `${sceneId}_${String(seq++).padStart(4, '0')}`,
      type: 'scene_end',
      ...(ending ? { endingId: ending.id, endingTitle_jp: ending.jp, endingTitle_zh: ending.zh } : {}),
    });
  }

  return commands;
}

// ---- 主流程 ----
const jpDir = path.resolve(args.jp);
const cnDir = path.resolve(args.cn);
const outDir = path.resolve(args.out);
const files = fs.readdirSync(jpDir).filter((f) => f.endsWith('.s')).sort();
const sceneIds = files.map((f) => f.replace(/\.s$/i, ''));

const chapters = {};
const sceneIndex = {};

// 按路线编号
let routeCounter = { a: 0, b: 0, c: 0 };
for (const id of sceneIds) {
  const idx = id.match(/^([abc])(\d{2})_(\d{2})$/);
  if (!idx) continue;
  const done = idx[3] === '00';
  routeCounter[idx[1]] = routeCounter[idx[1]] || 0;
  if (done) routeCounter[idx[1]] += 1;
  sceneIndex[id] = routeCounter[idx[1]];
}

let totalCmd = 0;
const sceneSummaries = {};
for (const file of files) {
  const sceneId = file.replace(/\.s$/i, '');
  const jpRecs = parseScript(fs.readFileSync(path.join(jpDir, file)));
  const cnPath = path.join(cnDir, file);
  const cnRecs = fs.existsSync(cnPath) ? parseScript(fs.readFileSync(cnPath)) : jpRecs;
  const commands = convertScene(sceneId, jpRecs, cnRecs);
  totalCmd += commands.length;

  const route = ROUTE_OF(sceneId);
  const n = sceneIndex[sceneId] ?? 1;
  const firstDialogue = commands.find((c) => c.type === 'dialogue');
  const summary_zh = (firstDialogue?.text_zh ?? '').slice(0, 56);
  const summary_jp = (firstDialogue?.text_jp ?? '').slice(0, 56);
  const ending = ENDINGS[sceneId];
  const label = ROUTE_LABEL[route];

  const scene = {
    id: sceneId,
    title_jp: ending ? ending.jp.replace(/END$/, 'エンド') : label ? `${label.jp} 第${n}話` : '罰ゲーム',
    title_zh: ending ? ending.zh : label ? `${label.zh} 第${n}话` : '惩罚游戏',
    summary_jp,
    summary_zh,
    route,
    commands,
  };
  fs.writeFileSync(path.join(outDir, 'scenes', `${sceneId}.json`), JSON.stringify(scene, null, 1), 'utf8');

  chapters[sceneId] = {
    title_zh: scene.title_zh,
    title_jp: scene.title_jp,
    summary_zh,
    summary_jp,
    route,
  };
  sceneSummaries[sceneId] = commands.filter((c) => c.type === 'dialogue').length;
}

// ---- 序章 0000 ----
const a01 = JSON.parse(fs.readFileSync(path.join(outDir, 'scenes', 'a01_00.json'), 'utf8'));
const opening = a01.commands.filter((c) => c.type === 'dialogue').slice(0, 2);
const prologue = {
  id: '0000',
  title_jp: '序章',
  title_zh: '序章',
  summary_jp: opening[0]?.text_jp ?? '',
  summary_zh: opening[0]?.text_zh ?? '',
  route: 'common',
  commands: [
    { id: '0000_0000', type: 'bg', asset: 'bg/h007a.png', transition: 'fade' },
    { id: '0000_0001', type: 'bgm', asset: 'bgm/bgm01.ogg' },
    ...opening.map((d, i) => ({
      id: `0000_${String(i + 2).padStart(4, '0')}`,
      type: 'dialogue',
      text_jp: d.text_jp,
      text_zh: d.text_zh,
    })),
    {
      id: '0000_0004',
      type: 'choice',
      prompt_jp: '今日は、誰に会いに行く？',
      prompt_zh: '今天，要去找谁？',
      options: [
        { id: '0000_0004_o1', label_jp: '朝霧ルナ', label_zh: '朝雾露娜', nextSceneId: 'a01_00' },
        { id: '0000_0004_o2', label_jp: '成川サキ', label_zh: '成川沙希', nextSceneId: 'b01_00' },
      ],
    },
  ],
};
fs.writeFileSync(path.join(outDir, 'scenes', '0000.json'), JSON.stringify(prologue, null, 1), 'utf8');
chapters['0000'] = {
  title_zh: prologue.title_zh,
  title_jp: prologue.title_jp,
  summary_zh: prologue.summary_zh,
  summary_jp: prologue.summary_jp,
  route: 'common',
};
sceneSummaries['0000'] = prologue.commands.filter((c) => c.type === 'dialogue').length;

fs.writeFileSync(path.join(outDir, 'chapters.json'), JSON.stringify(chapters, null, 2), 'utf8');

const totalDialogues = Object.values(sceneSummaries).reduce((a, b) => a + b, 0);
fs.writeFileSync(
  path.join(outDir, 'meta.json'),
  JSON.stringify(
    {
      title_zh: '弹珠★布鲁马',
      title_jp: 'マーブル★ブルマ',
      subtitle: 'Bilingual ADV Engine · Flowchart Edition',
      footer: `${Object.keys(chapters).length} 个场景 · ${totalDialogues} 句台词 · 3 个结局`,
    },
    null,
    2,
  ),
  'utf8',
);

console.log(`scenes: ${Object.keys(chapters).length}, commands: ${totalCmd + prologue.commands.length}, dialogues: ${totalDialogues}`);
console.log('route a:', sceneIds.filter((s) => s.startsWith('a')).length, 'route b:', sceneIds.filter((s) => s.startsWith('b')).length);
