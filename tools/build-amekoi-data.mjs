#!/usr/bin/env node
/**
 * 由《雨恋》日文原始脚本 + 汉化补丁脚本生成播放器数据：
 *   src/data/real/scenes/<sceneId>.json
 *   src/data/real/chapters.json / meta.json / index.json / flowchart.json / gallery.json
 *
 * 用法：
 *   node tools/build-amekoi-data.mjs [--jp <dir>] [--cn <dir>] [--out <dir>] [--assets <dir>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseScript } from './lib/amekoi-script.mjs';

const args = {
  jp: 'build/amekoi/jp/script',
  cn: 'build/amekoi/cn/script',
  out: 'src/data/real',
  assets: 'public/assets'
};
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i];
  if (k === '--jp') args.jp = process.argv[++i];
  else if (k === '--cn') args.cn = process.argv[++i];
  else if (k === '--out') args.out = process.argv[++i];
  else if (k === '--assets') args.assets = process.argv[++i];
}

/** 说话人：脚本里以「＃名字」独占一条记录表示 */
const SPEAKERS = {
  希: { jp: '希', zh: '希' },
  瑞希: { jp: '瑞希', zh: '瑞希' },
  少女: { jp: '少女', zh: '少女' },
  瑞穂: { jp: '瑞穂', zh: '瑞穗' },
  瀬野: { jp: '瀬野', zh: '濑野' },
  '？？？': { jp: '？？？', zh: '？？？' }
};

/** 终章（无出边跳转）的结局命名 */
const ENDINGS = {
  a0290z: { id: 'end_a_main', jp: 'AルートEND', zh: 'A 线结局' },
  a0480: { id: 'end_regret', jp: '後悔END', zh: '后悔结局' },
  a0490z: { id: 'end_festival', jp: '夏祭りEND', zh: '夏日祭结局' },
  b0470: { id: 'end_normal', jp: 'ノーマルEND', zh: '普通结局' },
  b0510z: { id: 'end_gameover', jp: 'ゲームオーバー', zh: '坏结局' },
  b0520: { id: 'end_shop', jp: '開店END', zh: '开店结局' }
};

const ROUTE_LABEL = {
  common: { jp: '共通編', zh: '共通线' },
  a: { jp: 'A編', zh: 'A 线' },
  b: { jp: 'B編', zh: 'B 线' }
};

const asset = {
  bg: (name) => `bg/${name.replace(/\.bmp$/i, '')}.png`,
  chara: (name) => `chara/${name.replace(/\.(bmp|png)$/i, '')}.png`,
  bgm: (name) => `bgm/${name}.ogg`,
  voice: (name) => `voice/${name}.ogg`,
  se: (name) => `se/${name}.ogg`
};

const clean = (s) => (s ?? '').replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');

/** 「＃希」这类说话人标记 */
function speakerLabel(text) {
  const m = /^[＃#]\s*(.+)$/.exec(text);
  if (!m) return null;
  const name = m[1].trim();
  return SPEAKERS[name] ?? { jp: name, zh: name };
}

const routeOf = (id) => (id.startsWith('a') ? 'a' : id.startsWith('b') ? 'b' : 'common');

function convertScene(sceneId, jpRecs, cnRecs) {
  const commands = [];
  const offsets = [];
  let seq = 0;
  let speaker = null;
  let pendingVoice = null;

  const push = (cmd, at) => {
    commands.push({ id: `${sceneId}_${String(seq++).padStart(4, '0')}`, ...cmd });
    offsets.push(at);
  };

  for (let i = 0; i < jpRecs.length; i++) {
    const r = jpRecs[i];
    const cn = cnRecs[i] && cnRecs[i].kind === r.kind ? cnRecs[i] : null;
    const zhOf = (fallbackJp) => clean(cn?.value) || clean(fallbackJp);

    switch (r.kind) {
      case 'text': {
        const jp = clean(r.value);
        if (!jp) break;
        const sp = speakerLabel(jp);
        if (sp) {
          speaker = sp;
          break;
        }
        const cmd = { type: 'dialogue', text_jp: jp, text_zh: zhOf(jp) };
        if (/^[「（(]/.test(jp) && speaker) {
          cmd.speaker_jp = speaker.jp;
          cmd.speaker_zh = speaker.zh;
        }
        if (pendingVoice) {
          cmd.voice = asset.voice(pendingVoice);
          pendingVoice = null;
        }
        push(cmd, r.at);
        break;
      }
      case 'caption': {
        const jp = clean(r.value);
        if (!jp) break;
        push({ type: 'dialogue', text_jp: jp, text_zh: zhOf(jp) }, r.at);
        break;
      }
      case 'bg':
        push({ type: 'bg', asset: asset.bg(r.value), transition: 'fade' }, r.at);
        break;
      case 'cg':
        // 事件 CG / アイキャッチ / 结局图：原版直接铺满画面，等价于换背景
        push({ type: 'bg', asset: asset.bg(r.value), transition: 'fade' }, r.at);
        break;
      case 'chara':
        push(
          { type: 'chara', charaId: 'mzk', sprite: asset.chara(r.value), position: 'center', transition: 'fade' },
          r.at
        );
        break;
      case 'bgm':
        push({ type: 'bgm', asset: asset.bgm(r.value) }, r.at);
        break;
      case 'se':
        push({ type: 'se', asset: asset.se(r.value) }, r.at);
        break;
      case 'voice':
        pendingVoice = r.value;
        break;
      case 'jump':
        push({ type: 'jump', targetSceneId: r.value.replace(/\.s$/i, '').toLowerCase() }, r.at);
        break;
      case 'choice_begin': {
        const options = [];
        let j = i + 1;
        while (j < jpRecs.length && jpRecs[j].kind === 'inline_text') {
          const copt = cnRecs[j] && cnRecs[j].kind === 'inline_text' ? cnRecs[j] : null;
          options.push({
            label_jp: clean(jpRecs[j].value),
            label_zh: clean(copt?.value) || clean(jpRecs[j].value),
            _target: jpRecs[j].target
          });
          j++;
        }
        if (options.length) {
          push({ type: 'choice', prompt_jp: '', prompt_zh: '', options }, r.at);
          i = j - 1;
          while (i + 1 < jpRecs.length && jpRecs[i + 1].kind === 'choice_end') i++;
        }
        break;
      }
      case 'goto_label':
        push({ type: 'jmp', _labelId: r.labelId, to: 0 }, r.at);
        break;
      default:
        // op / misc / label / choice_end / sys / rect：不产生播放指令
        break;
    }
  }

  // 标签定义：labelId -> 目标记录偏移 -> 命令下标
  const labelTarget = new Map();
  for (const rec of jpRecs) {
    if (rec.kind === 'label') labelTarget.set(rec.id, rec.target);
  }
  const indexOfOffset = (at) => {
    const idx = offsets.findIndex((o) => o >= at);
    return idx < 0 ? commands.length - 1 : idx;
  };

  // 补齐跳转目标
  for (const cmd of commands) {
    if (cmd.type === 'choice') {
      cmd.options = cmd.options.map((o, n) => ({
        id: `${cmd.id}_o${n + 1}`,
        label_jp: o.label_jp,
        label_zh: o.label_zh,
        nextCommandIndex: indexOfOffset(o._target)
      }));
    } else if (cmd.type === 'jmp') {
      const target = labelTarget.get(cmd._labelId);
      cmd.to = target === undefined ? commands.length - 1 : indexOfOffset(target);
      delete cmd._labelId;
    }
  }

  const ending = ENDINGS[sceneId];
  const last = commands[commands.length - 1];
  if (!last || (last.type !== 'jump' && last.type !== 'scene_end')) {
    commands.push({
      id: `${sceneId}_${String(seq++).padStart(4, '0')}`,
      type: 'scene_end',
      ...(ending ? { endingId: ending.id, endingTitle_jp: ending.jp, endingTitle_zh: ending.zh } : {})
    });
  }

  return commands;
}

// ---- 主流程 ----
const jpDir = path.resolve(args.jp);
const cnDir = path.resolve(args.cn);
const outDir = path.resolve(args.out);
const assetsDir = path.resolve(args.assets);

const files = fs.readdirSync(jpDir).filter((f) => f.endsWith('.s')).sort();
const sceneIds = files.map((f) => f.replace(/\.s$/i, '').toLowerCase());

fs.mkdirSync(path.join(outDir, 'scenes'), { recursive: true });
// 清掉上一次构建残留的场景文件（否则上一作/上一次的 scene json 会留在目录里，
// 被流程图与索引当成本作场景，见 docs/PITFALLS.md §I-11）
{
  const dir = path.join(outDir, 'scenes');
  const stale = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  for (const f of stale) fs.rmSync(path.join(dir, f));
  if (stale.length) console.log(`[amekoi] 清理残留场景 ${stale.length} 个`);
}

/** 章节编号：同路线内按「4 位数字前缀」首次出现的顺序递增（0010H/0010Z 归入同一话） */
const chapterNo = new Map();
const counters = { common: 0, a: 0, b: 0 };
const seenPrefix = new Set();
for (const id of sceneIds) {
  const route = routeOf(id);
  const prefix = `${route}:${(/\d{4}/.exec(id) ?? ['0'])[0]}`;
  if (!seenPrefix.has(prefix)) {
    seenPrefix.add(prefix);
    counters[route] += 1;
  }
  chapterNo.set(id, counters[route]);
}

const chapters = {};
const scenesById = new Map();
const sceneSummaries = {};
let totalCommands = 0;
let totalDialogues = 0;

for (const file of files) {
  const sceneId = file.replace(/\.s$/i, '').toLowerCase();
  const { records: jpRecs } = parseScript(fs.readFileSync(path.join(jpDir, file)), 'jp');
  const cnPath = path.join(cnDir, file);
  const cnRecs = fs.existsSync(cnPath) ? parseScript(fs.readFileSync(cnPath), 'cn').records : jpRecs;
  const commands = convertScene(sceneId, jpRecs, cnRecs);
  totalCommands += commands.length;

  const route = routeOf(sceneId);
  const ending = ENDINGS[sceneId];
  const label = ROUTE_LABEL[route];
  const n = chapterNo.get(sceneId) ?? 1;
  const firstDialogue = commands.find((c) => c.type === 'dialogue');
  const dialogues = commands.filter((c) => c.type === 'dialogue').length;
  totalDialogues += dialogues;

  const scene = {
    id: sceneId,
    title_jp: ending ? ending.jp : `${label.jp} 第${n}話`,
    title_zh: ending ? ending.zh : `${label.zh} 第${n}话`,
    summary_jp: (firstDialogue?.text_jp ?? '').slice(0, 56),
    summary_zh: (firstDialogue?.text_zh ?? '').slice(0, 56),
    route,
    commands
  };
  fs.writeFileSync(path.join(outDir, 'scenes', `${sceneId}.json`), JSON.stringify(scene, null, 1), 'utf8');
  scenesById.set(sceneId, scene);
  sceneSummaries[sceneId] = dialogues;

  chapters[sceneId] = {
    title_zh: scene.title_zh,
    title_jp: scene.title_jp,
    summary_zh: scene.summary_zh,
    summary_jp: scene.summary_jp,
    route
  };
}

// ---- 流程图：节点 + 由 0x0402 跳转推导的边 ----
const startScene = sceneIds.find((id) => id === '0010h') ?? sceneIds[0];
const nodes = [];
const edges = [];
const routeOrder = { common: 0, a: 0, b: 0 };
const endingIds = [];

for (const id of sceneIds) {
  const scene = scenesById.get(id);
  const route = scene.route;
  const orderInRoute = routeOrder[route]++;
  const jumps = scene.commands.filter((c) => c.type === 'jump').map((c) => c.targetSceneId);
  const firstBg = scene.commands.find((c) => c.type === 'bg');
  const hasChoice = scene.commands.some((c) => c.type === 'choice');
  const ending = ENDINGS[id];
  if (ending) endingIds.push(id);

  nodes.push({
    id,
    sceneId: id,
    title_zh: chapters[id].title_zh,
    title_jp: chapters[id].title_jp,
    summary_zh: chapters[id].summary_zh,
    summary_jp: chapters[id].summary_jp,
    route,
    nodeType: id === startScene ? 'start' : ending ? 'ending' : hasChoice ? 'branch' : 'scene',
    position: { x: orderInRoute * 240, y: 0 },
    thumbnail: firstBg?.asset,
    dialogues: sceneSummaries[id]
  });

  for (const target of jumps) {
    edges.push({
      id: `edge_${id}_${target}`,
      source: id,
      target,
      ...(hasChoice ? { label_jp: '選択肢', label_zh: '选项' } : {})
    });
  }
}

// 路线内按顺序落位（真实坐标由 realData.ts 的按路线分道重排接管，这里只保证顺序稳定）
for (const route of ['common', 'a', 'b']) {
  nodes
    .filter((n) => n.route === route)
    .forEach((n, i) => {
      n.position = { x: i * 240, y: 0 };
    });
}

fs.writeFileSync(path.join(outDir, 'flowchart.json'), JSON.stringify({ nodes, edges }, null, 2), 'utf8');

// ---- 画廊：CG 分组 + BGM 曲目 ----
const bgFiles = fs.existsSync(path.join(assetsDir, 'bg'))
  ? fs.readdirSync(path.join(assetsDir, 'bg')).filter((f) => f.endsWith('.png'))
  : [];
const bgSet = new Set(bgFiles);

/** CG 基名：ev026a → ev026，eye02 → eye02，gameover → gameover */
const cgBase = (name) => {
  const stem = name.replace(/\.png$/i, '');
  if (/^ev\d+[a-z]$/i.test(stem)) return stem.slice(0, -1);
  if (/^eye\d+[a-z]?$/i.test(stem)) return stem.replace(/[a-z]$/i, '');
  return stem;
};

const referenced = new Map(); // base -> { category, variants:Set }
const consider = (assetPath, category) => {
  const name = assetPath.split('/').pop() ?? '';
  if (!bgSet.has(name)) return;
  const base = cgBase(name);
  if (!referenced.has(base)) referenced.set(base, { category, variants: new Set() });
  referenced.get(base).variants.add(assetPath);
};

for (const scene of scenesById.values()) {
  for (const cmd of scene.commands) {
    if (cmd.type !== 'bg') continue;
    const name = (cmd.asset.split('/').pop() ?? '').toLowerCase();
    if (/^ev\d/.test(name)) consider(cmd.asset, 'イベントCG');
    else if (/^eye\d/.test(name)) consider(cmd.asset, 'アイキャッチ');
    else if (/^(gameover|normalend)/.test(name)) consider(cmd.asset, 'エンディング');
  }
}

// 同一基名的全部差分也纳入（例如 ev026a/ev026b）
for (const [base, info] of [...referenced]) {
  for (const f of bgFiles) {
    if (cgBase(f) === base) info.variants.add(`bg/${f}`);
  }
}

const cgEntries = [...referenced.entries()]
  .map(([base, info]) => ({
    id: base,
    title: `事件 CG · ${base.toUpperCase()}`,
    category: info.category,
    variants: [...info.variants].sort()
  }))
  .sort((a, b) => (a.category === b.category ? a.id.localeCompare(b.id) : a.category.localeCompare(b.category)));

const bgmAssets = [...new Set([...scenesById.values()].flatMap((s) => s.commands.filter((c) => c.type === 'bgm').map((c) => c.asset)))].sort();
const bgmEntries = bgmAssets.map((a, i) => ({
  id: (a.split('/').pop() ?? `bgm${i}`).replace(/\.ogg$/, ''),
  title: `BGM ${String(i + 1).padStart(2, '0')} · ${(a.split('/').pop() ?? '').replace(/\.ogg$/, '').toUpperCase()}`,
  asset: a
}));

fs.writeFileSync(path.join(outDir, 'gallery.json'), JSON.stringify({ cgs: cgEntries, bgm: bgmEntries }, null, 2), 'utf8');

// ---- 章节索引 / 索引 / meta ----
fs.writeFileSync(path.join(outDir, 'chapters.json'), JSON.stringify(chapters, null, 2), 'utf8');
fs.writeFileSync(
  path.join(outDir, 'index.json'),
  JSON.stringify({ start: startScene, scenes: sceneIds, endings: endingIds }, null, 2),
  'utf8'
);
fs.writeFileSync(
  path.join(outDir, 'meta.json'),
  JSON.stringify(
    {
      title_zh: '雨恋',
      title_jp: '雨恋',
      subtitle: 'Bilingual ADV Engine · Flowchart Edition',
      footer: `原版 1280×720 美术 · ${sceneIds.length} 场景 · ${totalDialogues} 句台词 · ${endingIds.length} 个结局`
    },
    null,
    2
  ),
  'utf8'
);

console.log(
  `[amekoi] scenes=${sceneIds.length} commands=${totalCommands} dialogues=${totalDialogues} endings=${endingIds.length} cgs=${cgEntries.length} bgm=${bgmEntries.length}`
);
console.log(
  `[amekoi] routes: common=${sceneIds.filter((s) => routeOf(s) === 'common').length} a=${sceneIds.filter((s) => routeOf(s) === 'a').length} b=${sceneIds.filter((s) => routeOf(s) === 'b').length}`
);
console.log(`[amekoi] start=${startScene} endings=${endingIds.join(',')}`);

// ---- 自检：索引/章节/流程图与「本作源 .s 文件」必须一一对应，别把上一作残留带进去 ----
{
  const idx = JSON.parse(fs.readFileSync(path.join(outDir, 'index.json'), 'utf8'));
  const flow = JSON.parse(fs.readFileSync(path.join(outDir, 'flowchart.json'), 'utf8'));
  const chap = JSON.parse(fs.readFileSync(path.join(outDir, 'chapters.json'), 'utf8'));
  const src = new Set(sceneIds);
  const extra = idx.scenes.filter((s) => !src.has(s));
  const flowExtra = flow.nodes.map((n) => n.id).filter((s) => !src.has(s));
  const chapExtra = Object.keys(chap).filter((s) => !src.has(s));
  if (idx.scenes.length !== sceneIds.length || extra.length || flowExtra.length || chapExtra.length) {
    console.error(
      `[amekoi] 自检失败：源 .s=${sceneIds.length}，index=${idx.scenes.length}（多出 ${extra.join(',') || '无'}），` +
        `flowchart 多出 ${flowExtra.join(',') || '无'}，chapters 多出 ${chapExtra.join(',') || '无'}`
    );
    process.exit(1);
  }
  console.log(`[amekoi] 自检通过：场景 ${src.size} 个，index/flowchart/chapters 一致`);
}
