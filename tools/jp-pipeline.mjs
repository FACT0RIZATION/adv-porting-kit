import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 日文原文链路：解包 フリフレ原版 的 script.dat → 按 Shift_JIS 解析 → 生成双语叠加层。
 *
 * 用 spawnSync 传参数数组，避免 npm(cmd) 把含日文/空格的路径拼坏。
 *
 * Usage:
 *   node tools/jp-pipeline.mjs [--input "../フリフレ原版/フリフレ"] [--work ./unpacked_jp] [--scenes ./tmp/jp_scenes]
 */

function parseArgs(argv) {
  const args = {
    input: '../フリフレ原版/フリフレ',
    work: './unpacked_jp',
    scenes: './tmp/jp_scenes',
  };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--input' && argv[i + 1]) args.input = argv[++i];
    else if (argv[i] === '--work' && argv[i + 1]) args.work = argv[++i];
    else if (argv[i] === '--scenes' && argv[i + 1]) args.scenes = argv[++i];
  }
  return args;
}

const args = parseArgs(process.argv);
const dat = path.join(args.input, 'script.dat');

if (!fs.existsSync(dat)) {
  console.error(`[jp] 找不到日文原版脚本：${dat}`);
  console.error('[jp] 用 --input <フリフレ原版/フリフレ 目录> 指定，或跳过本步（日文档会为空）');
  process.exit(1);
}

const run = (script, extra) => {
  const r = spawnSync(process.execPath, [script, ...extra], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`[jp] 失败：${script} ${extra.join(' ')}`);
    process.exit(r.status ?? 1);
  }
};

run('tools/unpack-packdat.mjs', ['--input', args.input, '--out', args.work, '--only', 'script.dat']);
run('tools/parse-script-v2.mjs', ['--in', path.join(args.work, 'script'), '--out', args.scenes, '--encoding', 'shift_jis']);
run('tools/build-translations.mjs', ['--jp', args.scenes]);

console.log('[jp] 日文原文已并入 src/data/real/translations/');
