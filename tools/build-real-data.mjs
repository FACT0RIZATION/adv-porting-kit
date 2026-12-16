#!/usr/bin/env node
/**
 * 由 src/data/real/scenes/*.json + chapters.json 生成：
 *  - src/data/real/flowchart.json （流程图节点与边）
 *  - src/data/real/gallery.json   （CG 分组 + BGM 曲目）
 *  - src/data/real/index.json     （场景 id 顺序与结局 id）
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('.');
const SCENES_DIR = path.join(ROOT, 'src/data/real/scenes');
const CHAPTERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/real/chapters.json'), 'utf8'));

const sceneIds = fs
  .readdirSync(SCENES_DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''))
  .filter((id) => id !== 'start' && CHAPTERS[id]);

const scenes = new Map();
for (const id of sceneIds) {
  scenes.set(id, JSON.parse(fs.readFileSync(path.join(SCENES_DIR, id + '.json'), 'utf8')));
}

// 检查章节元数据完整性
const missing = sceneIds.filter((id) => !CHAPTERS[id]);
if (missing.length) console.warn('missing chapters meta:', missing);

const routeOf = (id) => CHAPTERS[id]?.route || 'common';
const ROUTE_ORDER = ['common', 'a', 'b', 'c', 'd'];
const ROUTE_X = { common: 0, a: 1, b: 2, c: 3, d: 4 };
const SPACING_Y = 158;
const SPACING_X = 430;

// 每个 route 内按剧情顺序（scene id 数字）排序决定纵向次序
const sorted = [...sceneIds].sort((a, b) => {
  const ra = ROUTE_ORDER.indexOf(routeOf(a));
  const rb = ROUTE_ORDER.indexOf(routeOf(b));
  if (ra !== rb) return ra - rb;
  return a.localeCompare(b, undefined, { numeric: true });
});
const laneIndex = new Map();
const laneCount = new Map();
for (const id of sorted) {
  const r = routeOf(id);
  const i = laneCount.get(r) || 0;
  laneIndex.set(id, i);
  laneCount.set(r, i + 1);
}

const edges = [];
const nodes = [];
for (const id of sorted) {
  const scene = scenes.get(id);
  const meta = CHAPTERS[id];
  const jumps = scene.commands.filter((c) => c.type === 'jump').map((c) => c.targetSceneId);
  const validJumps = [...new Set(jumps)].filter((t) => scenes.has(t));
  const firstBg = scene.commands.find((c) => c.type === 'bg' && !/eye/i.test(c.asset));
  const dialogues = scene.commands.filter((c) => c.type === 'dialogue').length;

  nodes.push({
    id,
    sceneId: id,
    title_zh: meta.title_zh,
    title_jp: meta.title_jp,
    summary_zh: meta.summary_zh,
    summary_jp: meta.summary_jp,
    route: meta.route,
    nodeType: id === '0000' ? 'start' : validJumps.length > 1 ? 'branch' : validJumps.length === 0 ? 'ending' : 'scene',
    position: {
      x: 80 + (ROUTE_X[meta.route] ?? 0) * SPACING_X,
      y: 80 + laneIndex.get(id) * SPACING_Y,
    },
    thumbnail: firstBg?.asset,
    dialogues,
  });

  for (const t of validJumps) {
    edges.push({ id: `${id}->${t}`, source: id, target: t });
  }
  // 序章/章节之间的选项跳转也画成连线
  for (const cmd of scene.commands) {
    if (cmd.type !== 'choice') continue;
    for (const opt of cmd.options ?? []) {
      if (opt.nextSceneId && scenes.has(opt.nextSceneId)) {
        edges.push({ id: `${id}->${opt.nextSceneId}`, source: id, target: opt.nextSceneId, label_zh: opt.label_zh });
      }
    }
  }
}

fs.writeFileSync(
  path.join(ROOT, 'src/data/real/flowchart.json'),
  JSON.stringify({ nodes, edges }, null, 2),
  'utf8',
);

// ---- gallery ----
const BG_DIR = path.join(ROOT, 'public/assets/bg');
const BGM_DIR = path.join(ROOT, 'public/assets/bgm');
const cgGroups = new Map();
for (const file of fs.readdirSync(BG_DIR).filter((f) => /^e[0-9a-z]{3}.*\.png$/i.test(f))) {
  const base = file.slice(0, 4); // e001
  if (!cgGroups.has(base)) cgGroups.set(base, []);
  cgGroups.get(base).push(file);
}
const cgs = [...cgGroups.entries()]
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(([base, files], i) => ({
    id: base,
    title: `事件 CG ${String(i + 1).padStart(2, '0')}`,
    category: '事件 CG',
    variants: files.sort().map((f) => `bg/${f}`),
  }));

const bgm = fs
  .readdirSync(BGM_DIR)
  .filter((f) => /\.ogg$/i.test(f))
  .sort()
  .map((f, i) => ({
    id: f.replace(/\.ogg$/, ''),
    title: `BGM ${String(i + 1).padStart(2, '0')}`,
    asset: `bgm/${f}`,
  }));

fs.writeFileSync(
  path.join(ROOT, 'src/data/real/gallery.json'),
  JSON.stringify({ cgs, bgm }, null, 2),
  'utf8',
);

fs.writeFileSync(
  path.join(ROOT, 'src/data/real/index.json'),
  JSON.stringify({ start: '0000', scenes: sceneIds, endings: nodes.filter((n) => n.nodeType === 'ending').map((n) => n.id) }, null, 2),
  'utf8',
);

console.log(`scenes: ${sceneIds.length}, nodes: ${nodes.length}, edges: ${edges.length}`);
console.log(`cgs: ${cgs.length}, bgm: ${bgm.length}`);
console.log('branch nodes:', nodes.filter((n) => n.nodeType === 'branch').map((n) => n.id).join(', '));
console.log('endings:', nodes.filter((n) => n.nodeType === 'ending').map((n) => n.id).join(', '));
