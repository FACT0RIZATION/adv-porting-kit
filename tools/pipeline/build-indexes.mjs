#!/usr/bin/env node
/**
 * 通用后处理 3：由标准 SceneScript JSON + meta.json 自动生成 index.json / flowchart.json / gallery.json
 * 引擎无关，零作品硬编码。
 *
 * 用法：
 *   node tools/pipeline/build-indexes.mjs [--dir src/data/real]
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dirIdx = args.indexOf('--dir');
const dataDir = path.resolve(dirIdx >= 0 && args[dirIdx + 1] ? args[dirIdx + 1] : 'src/data/real');
const scenesDir = path.join(dataDir, 'scenes');
const metaPath = path.join(dataDir, 'meta.json');
const chaptersPath = path.join(dataDir, 'chapters.json');

if (!fs.existsSync(scenesDir)) {
  console.error(`[indexes] 未找到场景目录: ${scenesDir}`);
  process.exit(1);
}

const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
const chapters = fs.existsSync(chaptersPath) ? JSON.parse(fs.readFileSync(chaptersPath, 'utf8')) : {};
const cgRegex = new RegExp(meta.cgPattern || '^((?:e\\d{3}|ev_[0-9a-z_]+|cg_[0-9a-z_]+))', 'i');

const files = fs.readdirSync(scenesDir).filter((f) => f.endsWith('.json')).sort();
const scenes = files.map((f) => JSON.parse(fs.readFileSync(path.join(scenesDir, f), 'utf8')));
const sceneIds = new Set(scenes.map((s) => s.id));
const startId = meta.startSceneId && sceneIds.has(meta.startSceneId) ? meta.startSceneId : scenes[0]?.id ?? '0000';

const nodes = [];
const edges = [];
const endings = [];
const cgMap = new Map();
const bgmMap = new Map();

for (const sc of scenes) {
  const ch = chapters[sc.id] ?? {};
  const outs = [];
  let dialogueCount = 0;
  let firstBg;
  let firstSummaryZh = '';
  let hasExplicitEnd = false;

  for (const cmd of sc.commands ?? []) {
    if (cmd.type === 'bg' && cmd.asset && !cmd.asset.startsWith('mock://')) {
      if (!firstBg) firstBg = cmd.asset;
      const base = cmd.asset.split('/').pop() ?? '';
      const m = cgRegex.exec(base);
      if (m) {
        const cgId = (m[1] ?? m[0]).toLowerCase();
        if (!cgMap.has(cgId)) cgMap.set(cgId, new Set());
        cgMap.get(cgId).add(cmd.asset);
      }
    } else if (cmd.type === 'bgm' && cmd.asset && !cmd.asset.startsWith('mock://')) {
      const id = cmd.asset.split('/').pop().replace(/\.[^.]+$/, '');
      const loopMeta = meta.bgmLoops?.[id] ?? meta.bgmLoops?.[id.toLowerCase()];
      if (!bgmMap.has(id)) {
        bgmMap.set(id, {
          id,
          title: id,
          asset: cmd.asset,
          ...(cmd.loopStart !== undefined ? { loopStart: cmd.loopStart } : loopMeta?.loopStart !== undefined ? { loopStart: loopMeta.loopStart } : {}),
          ...(cmd.loopEnd !== undefined ? { loopEnd: cmd.loopEnd } : loopMeta?.loopEnd !== undefined ? { loopEnd: loopMeta.loopEnd } : {})
        });
      }
    } else if (cmd.type === 'dialogue') {
      dialogueCount++;
      if (!firstSummaryZh && cmd.text_zh) firstSummaryZh = String(cmd.text_zh).slice(0, 60);
    } else if (cmd.type === 'jump' && cmd.targetSceneId && sceneIds.has(cmd.targetSceneId)) {
      if (!outs.includes(cmd.targetSceneId)) outs.push(cmd.targetSceneId);
    } else if (cmd.type === 'choice' && Array.isArray(cmd.options)) {
      for (const opt of cmd.options) {
        if (opt.nextSceneId && sceneIds.has(opt.nextSceneId) && !outs.includes(opt.nextSceneId)) {
          outs.push(opt.nextSceneId);
        }
      }
    } else if (cmd.type === 'scene_end') {
      hasExplicitEnd = true;
    }
  }

  const isEnding = hasExplicitEnd || outs.length === 0;
  if (isEnding) endings.push(sc.id);

  const nodeType =
    sc.id === startId ? 'start' : outs.length >= 2 ? 'branch' : isEnding ? 'ending' : 'scene';

  nodes.push({
    id: sc.id,
    sceneId: sc.id,
    title_zh: ch.title_zh ?? sc.title_zh ?? sc.id,
    title_jp: ch.title_jp ?? sc.title_jp ?? sc.id,
    summary_zh: ch.summary_zh ?? sc.summary_zh ?? firstSummaryZh,
    summary_jp: ch.summary_jp ?? sc.summary_jp ?? '',
    route: ch.route ?? sc.route ?? 'common',
    nodeType,
    position: { x: 0, y: 0 },
    ...(firstBg ? { thumbnail: firstBg } : {}),
    dialogues: dialogueCount
  });

  for (const tgt of outs) {
    edges.push({ id: `${sc.id}->${tgt}`, source: sc.id, target: tgt });
  }
}

const cgs = Array.from(cgMap.entries())
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(([id, set], idx) => ({
    id,
    title: `事件 CG ${String(idx + 1).padStart(2, '0')} (${id})`,
    category: '事件 CG',
    variants: Array.from(set).sort()
  }));

const bgm = Array.from(bgmMap.values()).sort((a, b) => a.id.localeCompare(b.id));

fs.writeFileSync(
  path.join(dataDir, 'index.json'),
  JSON.stringify({ start: startId, scenes: scenes.map((s) => s.id), endings }, null, 2) + '\n',
  'utf8'
);
fs.writeFileSync(
  path.join(dataDir, 'flowchart.json'),
  JSON.stringify({ nodes, edges }, null, 2) + '\n',
  'utf8'
);
fs.writeFileSync(
  path.join(dataDir, 'gallery.json'),
  JSON.stringify({ cgs, bgm }, null, 2) + '\n',
  'utf8'
);

console.log(
  `[indexes] 已生成 index/flowchart/gallery | 场景 ${scenes.length} | 边 ${edges.length} | 结局 ${endings.length} | CG组 ${cgs.length} | BGM ${bgm.length}`
);
