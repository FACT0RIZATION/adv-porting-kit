import fs from 'node:fs';
import path from 'node:path';

/**
 * Aggregates converted .s JSON scripts + unpacked assets into:
 *   - src/data/real_scenes.json
 *   - src/data/real_flowchart.json
 *   - src/data/real_gallery.json
 */

const convertedDir = path.resolve('src/data/converted');
const bgDir = path.resolve('public/assets/bg');
const bgmDir = path.resolve('public/assets/bgm');
const outDir = path.resolve('src/data');

const scriptFiles = fs
  .readdirSync(convertedDir)
  .filter((f) => f.endsWith('.json'))
  .sort();

const scenes = [];
const nodes = [];
const edges = [];

scriptFiles.forEach((file, idx) => {
  const scene = JSON.parse(fs.readFileSync(path.join(convertedDir, file), 'utf-8'));
  // Add scene_end at the end if not present so playback concludes cleanly
  if (scene.commands.length === 0 || scene.commands[scene.commands.length - 1].type !== 'scene_end') {
    const nextFile = scriptFiles[idx + 1];
    if (nextFile) {
      scene.commands.push({
        id: `${scene.id}_jump_next`,
        type: 'jump',
        targetSceneId: path.basename(nextFile, '.json')
      });
    } else {
      scene.commands.push({
        id: `${scene.id}_end`,
        type: 'scene_end',
        endingId: `end_${scene.id}`,
        endingTitle_jp: `${scene.id} 完`,
        endingTitle_zh: `${scene.id} 章节结束`
      });
    }
  }

  const firstDlg = scene.commands.find((c) => c.type === 'dialogue');
  const firstBg = scene.commands.find((c) => c.type === 'bg');
  scene.summary_zh = firstDlg ? firstDlg.text_zh.slice(0, 48) : `章节 ${scene.id}`;
  scene.summary_jp = firstDlg ? firstDlg.text_jp.slice(0, 48) : scene.id;
  if (firstBg) scene.thumbnail = firstBg.asset;

  scenes.push(scene);

  const col = idx % 5;
  const row = Math.floor(idx / 5);
  nodes.push({
    id: `real_${scene.id}`,
    sceneId: scene.id,
    title_jp: scene.id,
    title_zh: `章节 ${scene.id}`,
    summary_jp: scene.summary_jp,
    summary_zh: scene.summary_zh,
    route: scene.id.includes('h') ? 'yui' : 'common',
    nodeType: idx === 0 ? 'start' : idx === scriptFiles.length - 1 ? 'ending' : 'scene',
    position: { x: col * 240, y: row * 140 },
    thumbnail: scene.thumbnail,
    initialFlags: { chapterIndex: idx }
  });

  if (idx > 0) {
    edges.push({
      id: `edge_real_${idx - 1}_${idx}`,
      source: `real_${path.basename(scriptFiles[idx - 1], '.json')}`,
      target: `real_${scene.id}`
    });
  }
});

// Group real event CGs (e*.png) by base prefix (e.g. e017a.png, e017b.png -> group e017)
const bgFiles = fs.existsSync(bgDir) ? fs.readdirSync(bgDir).filter((f) => f.endsWith('.png')).sort() : [];
const cgGroups = new Map();
for (const f of bgFiles) {
  if (/^e\d+/i.test(f)) {
    const base = f.replace(/[a-z]?\.png$/i, '');
    if (!cgGroups.has(base)) cgGroups.set(base, []);
    cgGroups.get(base).push(`bg/${f}`);
  }
}

const cgs = Array.from(cgGroups.entries()).map(([base, variants]) => ({
  id: base,
  title_zh: `事件 CG · ${base.toUpperCase()}`,
  category: 'common',
  variants: variants.map((asset, i) => ({
    label: `差分 ${String.fromCharCode(65 + i)}`,
    asset
  }))
}));

const bgmFiles = fs.existsSync(bgmDir) ? fs.readdirSync(bgmDir).filter((f) => f.endsWith('.ogg')).sort() : [];
const bgms = bgmFiles.map((f) => ({
  id: path.basename(f, '.ogg'),
  title: `原版曲目 · ${path.basename(f, '.ogg').toUpperCase()}`,
  asset: `bgm/${f}`
}));

fs.writeFileSync(path.join(outDir, 'real_scenes.json'), JSON.stringify(scenes), 'utf-8');
fs.writeFileSync(path.join(outDir, 'real_flowchart.json'), JSON.stringify({ nodes, edges }, null, 2), 'utf-8');
fs.writeFileSync(path.join(outDir, 'real_gallery.json'), JSON.stringify({ cgs, bgms }, null, 2), 'utf-8');

console.log(`[real-index] ${scenes.length} scenes, ${nodes.length} flowchart nodes, ${cgs.length} CG groups, ${bgms.length} BGMs`);
