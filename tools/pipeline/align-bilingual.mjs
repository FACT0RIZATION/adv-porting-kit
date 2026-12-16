#!/usr/bin/env node
/**
 * 通用后处理 2：双语对齐检查与译文叠加层统计
 * 只认标准 SceneScript JSON（src/data/real/scenes/*.json）与可选 translations/*.json。
 *
 * 用法：
 *   node tools/pipeline/align-bilingual.mjs [--dir src/data/real]
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dirIdx = args.indexOf('--dir');
const dataDir = path.resolve(dirIdx >= 0 && args[dirIdx + 1] ? args[dirIdx + 1] : 'src/data/real');
const scenesDir = path.join(dataDir, 'scenes');
const transDir = path.join(dataDir, 'translations');

if (!fs.existsSync(scenesDir)) {
  console.error(`[bilingual] 未找到场景目录: ${scenesDir}`);
  process.exit(1);
}

const overlay = {};
if (fs.existsSync(transDir)) {
  for (const f of fs.readdirSync(transDir).filter((x) => x.endsWith('.json'))) {
    const raw = JSON.parse(fs.readFileSync(path.join(transDir, f), 'utf8'));
    for (const [sid, map] of Object.entries(raw)) {
      overlay[sid] = { ...(overlay[sid] ?? {}), ...map };
    }
  }
}

const files = fs.readdirSync(scenesDir).filter((f) => f.endsWith('.json')).sort();
let total = 0;
let hasZh = 0;
let hasJp = 0;
let both = 0;
let emptyBoth = 0;

for (const f of files) {
  const scene = JSON.parse(fs.readFileSync(path.join(scenesDir, f), 'utf8'));
  const ov = overlay[scene.id] ?? {};
  for (const cmd of scene.commands ?? []) {
    if (cmd.type !== 'dialogue') continue;
    total++;
    const zh = String(ov[cmd.id]?.text_zh ?? cmd.text_zh ?? '').trim();
    const jp = String(ov[cmd.id]?.text_jp ?? cmd.text_jp ?? '').trim();
    if (zh) hasZh++;
    if (jp) hasJp++;
    if (zh && jp) both++;
    if (!zh && !jp) emptyBoth++;
  }
}

const pct = (n) => (total ? ((n / total) * 100).toFixed(1) + '%' : '0.0%');
console.log(
  `[bilingual] ${files.length} 场景 | 总台词 ${total} | 双语齐全 ${both} (${pct(both)}) | 含中文 ${hasZh} (${pct(hasZh)}) | 含日文 ${hasJp} (${pct(hasJp)}) | 空句 ${emptyBoth}`
);
