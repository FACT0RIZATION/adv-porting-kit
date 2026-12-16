#!/usr/bin/env node
/**
 * 通用后处理 1：中文文本净化（剥离汉化组声明/广告行 + 繁简统一）
 * 只处理 src/data/real/scenes/*.json 中的 text_zh / speaker_zh（绝不碰 text_jp / speaker_jp）。
 *
 * 用法：
 *   node tools/pipeline/sanitize-text.mjs [--dir src/data/real] [--dry-run] [--no-opencc]
 */
import fs from 'node:fs';
import path from 'node:path';
import * as OpenCC from 'opencc-js';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const noOpencc = args.includes('--no-opencc');
const dirIdx = args.indexOf('--dir');
const dataDir = path.resolve(dirIdx >= 0 && args[dirIdx + 1] ? args[dirIdx + 1] : 'src/data/real');
const scenesDir = path.join(dataDir, 'scenes');

if (!fs.existsSync(scenesDir)) {
  console.error(`[sanitize] 未找到场景目录: ${scenesDir}`);
  process.exit(1);
}

const converter = noOpencc ? (s) => s : OpenCC.Converter({ from: 'tw', to: 'cn' });

// 常见汉化组免责声明 / 广告行特征（只过滤整句声明，不误伤正常剧情）
const DISCLAIMER_RE =
  /(本补丁仅供学习交流|严禁用于商业用途|汉化组版权所有|禁止倒卖|24小时内删除|请支持正版|贴吧首发|免费发布.*切勿上当)/;

const files = fs.readdirSync(scenesDir).filter((f) => f.endsWith('.json')).sort();
let modifiedFiles = 0;
let convertedLines = 0;
let strippedLines = 0;

for (const file of files) {
  const fullPath = path.join(scenesDir, file);
  const scene = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  if (!Array.isArray(scene.commands)) continue;

  let changed = false;
  const nextCommands = [];
  for (const cmd of scene.commands) {
    if (cmd.type === 'dialogue') {
      const zh = typeof cmd.text_zh === 'string' ? cmd.text_zh : '';
      if (zh && DISCLAIMER_RE.test(zh) && (!cmd.text_jp || cmd.text_jp.trim() === '')) {
        strippedLines++;
        changed = true;
        continue;
      }
      if (zh) {
        const nextZh = converter(zh);
        if (nextZh !== zh) {
          cmd.text_zh = nextZh;
          convertedLines++;
          changed = true;
        }
      }
      if (typeof cmd.speaker_zh === 'string' && cmd.speaker_zh) {
        const nextSpk = converter(cmd.speaker_zh);
        if (nextSpk !== cmd.speaker_zh) {
          cmd.speaker_zh = nextSpk;
          changed = true;
        }
      }
    } else if (cmd.type === 'choice' && Array.isArray(cmd.options)) {
      for (const opt of cmd.options) {
        if (typeof opt.label_zh === 'string' && opt.label_zh) {
          const nextLbl = converter(opt.label_zh);
          if (nextLbl !== opt.label_zh) {
            opt.label_zh = nextLbl;
            changed = true;
          }
        }
      }
    }
    nextCommands.push(cmd);
  }

  if (changed) {
    scene.commands = nextCommands;
    modifiedFiles++;
    if (!dryRun) {
      fs.writeFileSync(fullPath, JSON.stringify(scene, null, 2) + '\n', 'utf8');
    }
  }
}

console.log(
  `[sanitize] ${dryRun ? '(dry-run) ' : ''}扫描 ${files.length} 个场景 | 修改 ${modifiedFiles} 文件 | 繁转简 ${convertedLines} 句 | 剥离声明 ${strippedLines} 句`
);
