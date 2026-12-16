#!/usr/bin/env node
// stage-assets.mjs — 把「剧本真正引用到的素材」从解包目录搬进引擎的 public/assets。
//
// 原版素材散在多个 .iga 里（bgimage / fgimage / system），同一个逻辑类别可能跨包：
//   bg/*.png   里既有 bgimage 的 bg01a，也有 fgimage 的 ev19d / cut02，还有系统的 eye*/lgc*
//   chara/*.png 全部来自 fgimage（立绘是「裁切到内容的 PNG，高度 600，自带 alpha」）
// 所以不能「一个包一个目录」地搬，必须先建全局名字索引，再按引用名解析。
//
// 用法:
//   node tools/stage-assets.mjs --asset build/cure/asset --scenes build/cure/json/merged --dest public/assets
//   node tools/stage-assets.mjs ... --dry     # 只报告不落盘
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? argv[i + 1] : dflt;
};
const DRY = argv.includes('--dry');
const ASSET = path.resolve(arg('asset', 'build/cure/asset'));
const SCENES = path.resolve(arg('scenes', 'build/cure/json/merged'));
const DEST = path.resolve(arg('dest', 'public/assets'));

// ---- 1. 全局图片索引：name → { dir, file } ，按类别优先级排序 ----
const IMAGE_DIRS = ['bgimage', 'fgimage', 'system'];
const imgIndex = new Map(); // name -> [{dir, file}]
for (const d of IMAGE_DIRS) {
  const dir = path.join(ASSET, d);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (!/\.png$/i.test(f)) continue;
    const name = f.replace(/\.png$/i, '');
    if (!imgIndex.has(name)) imgIndex.set(name, []);
    imgIndex.get(name).push({ dir: d, file: f });
  }
}
const PREF_BG = { bgimage: 0, fgimage: 1, system: 2 };
const PREF_CHARA = { fgimage: 0, system: 1, bgimage: 2 };
const resolveImg = (name, pref) => {
  const cands = imgIndex.get(name);
  if (!cands) return null;
  return [...cands].sort((a, b) => (pref[a.dir] ?? 9) - (pref[b.dir] ?? 9))[0];
};

// ---- 2. 扫剧本，收集引用 ----
const used = { bg: new Set(), chara: new Set(), bgm: new Set(), se: new Set(), voice: new Set() };
let sceneCount = 0;
for (const f of fs.readdirSync(SCENES).filter((x) => x.endsWith('.json'))) {
  const scene = JSON.parse(fs.readFileSync(path.join(SCENES, f), 'utf8'));
  sceneCount++;
  for (const c of scene.commands || []) {
    if (c.type === 'bg' && c.asset) used.bg.add(c.asset.replace(/^bg\//, '').replace(/\.png$/, ''));
    if (c.type === 'chara' && c.sprite) used.chara.add(c.sprite.replace(/^chara\//, '').replace(/\.png$/, ''));
    if (c.type === 'bgm' && c.asset) used.bgm.add(c.asset.replace(/^bgm\//, '').replace(/\.ogg$/, ''));
    if (c.type === 'se' && c.asset) used.se.add(c.asset.replace(/^se\//, '').replace(/\.ogg$/, ''));
    if (c.type === 'dialogue' && c.voice) used.voice.add(c.voice.replace(/^voice\//, '').replace(/\.ogg$/, ''));
  }
}

// ---- 3. 落盘 ----
const stats = { copied: 0, skipped: 0, bytes: 0 };
const missing = { bg: [], chara: [], bgm: [], se: [], voice: [] };

const ensure = (p) => {
  if (!DRY) fs.mkdirSync(p, { recursive: true });
};
const copy = (src, dst) => {
  if (fs.existsSync(dst) && fs.statSync(dst).size === fs.statSync(src).size) {
    stats.skipped++;
    return;
  }
  stats.bytes += fs.statSync(src).size;
  stats.copied++;
  if (!DRY) fs.copyFileSync(src, dst);
};

ensure(DEST);
// 背景
for (const name of used.bg) {
  const hit = resolveImg(name, PREF_BG);
  if (!hit) { missing.bg.push(name); continue; }
  ensure(path.join(DEST, 'bg'));
  copy(path.join(ASSET, hit.dir, hit.file), path.join(DEST, 'bg', hit.file));
}
// 立绘
for (const name of used.chara) {
  const hit = resolveImg(name, PREF_CHARA);
  if (!hit) { missing.chara.push(name); continue; }
  ensure(path.join(DEST, 'chara'));
  copy(path.join(ASSET, hit.dir, hit.file), path.join(DEST, 'chara', hit.file));
}
// 音频
const aud = [
  ['bgm', 'bgm'],
  ['se', 'se'],
  ['voice', 'voice'],
];
for (const [kind, d] of aud) {
  const srcDir = path.join(ASSET, d);
  ensure(path.join(DEST, kind));
  for (const name of used[kind]) {
    const src = path.join(srcDir, name + '.ogg');
    if (!fs.existsSync(src)) { missing[kind].push(name); continue; }
    copy(src, path.join(DEST, kind, name + '.ogg'));
  }
}
// 鉴赏 CG：系统的 cg* 全量（原版 CG 鉴赏用同一批图）
const sysDir = path.join(ASSET, 'system');
if (fs.existsSync(sysDir)) {
  ensure(path.join(DEST, 'cg'));
  for (const f of fs.readdirSync(sysDir)) {
    if (!/^cg.*\.png$/i.test(f)) continue;
    copy(path.join(sysDir, f), path.join(DEST, 'cg', f));
  }
}

const pct = (n, t) => (t ? ((100 * n) / t).toFixed(1) + '%' : '-');
console.log(`scenes scanned: ${sceneCount}  (dry=${DRY})`);
for (const k of ['bg', 'chara', 'bgm', 'se', 'voice']) {
  console.log(
    `  ${k.padEnd(6)} need ${String(used[k].size).padStart(5)}  missing ${missing[k].length}  (${pct(missing[k].length, used[k].size)})` +
      (missing[k].length ? '  → ' + missing[k].slice(0, 12).join(', ') : ''),
  );
}
console.log(`copied ${stats.copied} files, ${(stats.bytes / 1048576).toFixed(1)} MiB (skipped ${stats.skipped} unchanged)`);
