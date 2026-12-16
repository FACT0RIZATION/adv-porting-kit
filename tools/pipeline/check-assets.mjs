#!/usr/bin/env node
/**
 * 通用后处理 4：全量素材 404 扫描
 * 扫描 scenes/*.json（bg / chara.sprite / chara.layers / bgm / se / voice）、meta.json.titleBg 与 gallery.json，
 * 核对 public/assets/ 下对应文件是否存在（自动跳过 mock://）。
 *
 * 用法：
 *   node tools/pipeline/check-assets.mjs [--dir src/data/real] [--assets public/assets]
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dirIdx = args.indexOf('--dir');
const assetsIdx = args.indexOf('--assets');
const dataDir = path.resolve(dirIdx >= 0 && args[dirIdx + 1] ? args[dirIdx + 1] : 'src/data/real');
const assetsDir = path.resolve(assetsIdx >= 0 && args[assetsIdx + 1] ? args[assetsIdx + 1] : 'public/assets');

const refs = new Map(); // asset -> Set<source>
const addRef = (asset, from) => {
  if (!asset || typeof asset !== 'string' || asset.startsWith('mock://')) return;
  const norm = asset.replace(/^\/?assets\//i, '').replace(/\\/g, '/');
  if (!refs.has(norm)) refs.set(norm, new Set());
  refs.get(norm).add(from);
};

const metaPath = path.join(dataDir, 'meta.json');
if (fs.existsSync(metaPath)) {
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  if (meta.titleBg) addRef(meta.titleBg, 'meta.json:titleBg');
}

const galleryPath = path.join(dataDir, 'gallery.json');
if (fs.existsSync(galleryPath)) {
  const gal = JSON.parse(fs.readFileSync(galleryPath, 'utf8'));
  for (const cg of gal.cgs ?? []) {
    for (const v of cg.variants ?? []) addRef(typeof v === 'string' ? v : v.asset, `gallery.cg:${cg.id}`);
  }
  for (const b of gal.bgm ?? []) addRef(b.asset, `gallery.bgm:${b.id}`);
}

const scenesDir = path.join(dataDir, 'scenes');
if (fs.existsSync(scenesDir)) {
  for (const f of fs.readdirSync(scenesDir).filter((x) => x.endsWith('.json'))) {
    const sc = JSON.parse(fs.readFileSync(path.join(scenesDir, f), 'utf8'));
    for (const cmd of sc.commands ?? []) {
      if (cmd.type === 'bg' || cmd.type === 'bgm' || cmd.type === 'se') {
        addRef(cmd.asset, `${sc.id}:${cmd.id}`);
      } else if (cmd.type === 'chara') {
        if (cmd.sprite) addRef(cmd.sprite, `${sc.id}:${cmd.id}`);
        for (const l of cmd.layers ?? []) addRef(l.asset, `${sc.id}:${cmd.id}`);
      } else if (cmd.type === 'dialogue' && cmd.voice) {
        addRef(cmd.voice, `${sc.id}:${cmd.id}`);
      }
    }
  }
}

const missing = [];
for (const [asset, sources] of refs.entries()) {
  const diskPath = path.join(assetsDir, asset);
  if (!fs.existsSync(diskPath)) {
    missing.push({ asset, sample: Array.from(sources).slice(0, 3) });
  }
}

if (missing.length === 0) {
  console.log(`[check-assets] PASS — 共引用 ${refs.size} 个资源，缺失 0`);
  process.exit(0);
}

console.error(`[check-assets] FAIL — 共引用 ${refs.size} 个资源，缺失 ${missing.length} 个：`);
for (const m of missing.slice(0, 40)) {
  console.error(`  404: ${m.asset}  (引用自: ${m.sample.join(', ')})`);
}
if (missing.length > 40) console.error(`  ... 其余 ${missing.length - 40} 项省略`);
process.exit(1);
