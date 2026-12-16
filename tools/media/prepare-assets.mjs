#!/usr/bin/env node
/**
 * 通用素材预处理管线（由 src/data/real/meta.json 的 assetPipeline 驱动）
 *
 * 行为：
 *   1) 图片（bg / chara / cg / system）：PNG / WebP / JPG 原样直通（保留原有 Alpha），BMP 自动转 PNG；
 *      仅当 meta.assetPipeline.alphaKey === true 时对 chara/ 执行泛洪去黑底。
 *   2) 音频（bgm / se / voice）：默认直通 OGG / OPUS / MP3 / WAV（Chromium/Electron 原生播放）；
 *      当 meta.assetPipeline.audioTranscodeToOgg === true（或传 --to-ogg）时，调用 ffmpeg 统一转码为 OGG
 *      并保留 Loop Tag 元数据（-map_metadata 0）。
 *
 * 用法：
 *   node tools/media/prepare-assets.mjs --in <解包素材目录> [--out public/assets] [--meta src/data/real/meta.json] [--to-ogg] [--alpha-key] [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flagVal = (flag, fb) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fb;
};

const inDir = flagVal('--in', '');
const outDir = path.resolve(flagVal('--out', 'public/assets'));
const metaPath = path.resolve(flagVal('--meta', 'src/data/real/meta.json'));
const dryRun = args.includes('--dry-run');

const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
const pipeCfg = meta.assetPipeline ?? {};
const alphaKey = args.includes('--alpha-key')
  ? true
  : args.includes('--no-alpha-key')
    ? false
    : Boolean(pipeCfg.alphaKey);
const toOgg = args.includes('--to-ogg')
  ? true
  : args.includes('--no-to-ogg')
    ? false
    : Boolean(pipeCfg.audioTranscodeToOgg);
const bitrate = pipeCfg.audioBitrate || '128k';

if (!inDir) {
  console.log(
    `[prepare-assets] 配置预览 (meta=${path.relative(process.cwd(), metaPath)}): alphaKey=${alphaKey}, audioTranscodeToOgg=${toOgg}, bitrate=${bitrate}`
  );
  console.log('用法: node tools/media/prepare-assets.mjs --in <解包素材目录> [--out public/assets] [--dry-run]');
  process.exit(0);
}

const srcRoot = path.resolve(inDir);
if (!fs.existsSync(srcRoot)) {
  console.error(`[prepare-assets] 输入目录不存在: ${srcRoot}`);
  process.exit(1);
}

const IMG_DIRECT = new Set(['.png', '.webp', '.jpg', '.jpeg', '.gif', '.svg']);
const AUDIO_EXTS = new Set(['.ogg', '.opus', '.mp3', '.wav', '.flac', '.m4a']);

function checkFfmpeg() {
  const r = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  return r.status === 0;
}

const hasFfmpeg = toOgg ? checkFfmpeg() : false;
if (toOgg && !hasFfmpeg) {
  console.warn('[prepare-assets] 未检测到 ffmpeg，音频将降级为原样复制（安装 ffmpeg 加入 PATH 后即可自动转 OGG）');
}

let copied = 0;
let bmpCount = 0;
let transcoded = 0;

function walk(dir, relBase = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = relBase ? path.join(relBase, entry.name) : entry.name;
    if (entry.isDirectory()) {
      walk(abs, rel);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    const dst = path.join(outDir, rel);

    if (ext === '.bmp') {
      bmpCount++;
      continue; // BMP 批量走 convert-bmp.ps1
    }

    if (IMG_DIRECT.has(ext)) {
      if (!dryRun) {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(abs, dst);
      }
      copied++;
      continue;
    }

    if (AUDIO_EXTS.has(ext)) {
      if (toOgg && ext !== '.ogg' && hasFfmpeg) {
        const oggDst = dst.replace(/\.[^.]+$/, '.ogg');
        if (!dryRun) {
          fs.mkdirSync(path.dirname(oggDst), { recursive: true });
          const r = spawnSync(
            'ffmpeg',
            ['-y', '-loglevel', 'error', '-i', abs, '-map_metadata', '0', '-c:a', 'libvorbis', '-b:a', bitrate, oggDst],
            { stdio: 'inherit' }
          );
          if (r.status !== 0) {
            console.warn(`[prepare-assets] ffmpeg 转码失败，回退复制原文件: ${rel}`);
            fs.copyFileSync(abs, dst);
          } else {
            transcoded++;
          }
        } else {
          transcoded++;
        }
      } else {
        if (!dryRun) {
          fs.mkdirSync(path.dirname(dst), { recursive: true });
          fs.copyFileSync(abs, dst);
        }
        copied++;
      }
    }
  }
}

walk(srcRoot);

if (bmpCount > 0 && !dryRun) {
  const ps = path.join(HERE, 'convert-bmp.ps1');
  if (fs.existsSync(ps)) {
    spawnSync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', ps, '-In', srcRoot, '-Out', outDir], {
      stdio: 'inherit'
    });
  }
}

if (alphaKey && !dryRun) {
  const charaDir = path.join(outDir, 'chara');
  const ps = path.join(HERE, 'alpha-key.ps1');
  if (fs.existsSync(charaDir) && fs.existsSync(ps)) {
    spawnSync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', ps, '-Dir', charaDir], {
      stdio: 'inherit'
    });
  }
}

console.log(
  `[prepare-assets] ${dryRun ? '(dry-run) ' : ''}完成 | 直通复制 ${copied} | BMP→PNG ${bmpCount} | 音频转 OGG ${transcoded} | alphaKey=${alphaKey}`
);
