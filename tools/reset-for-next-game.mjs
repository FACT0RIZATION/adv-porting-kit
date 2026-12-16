#!/usr/bin/env node
/**
 * reset-for-next-game.mjs
 *
 * 把工程清成「可以接入下一部作品」的状态：删掉上一部作品的可再生中间产物
 * （解包目录、素材副本、构建产物、临时目录），并把 src/data/real 换成一份
 * 最小占位数据 —— 这样 `npm run build` 仍然能过，界面能起来，只是没有内容。
 *
 * 保留：引擎源码（src 的 components/store/stage/types）、tools 全部管线脚本、
 *       electron/、docs/、shots/、node_modules/（省一次重装）。
 *
 * 用法：
 *   node tools/reset-for-next-game.mjs            # 只打印计划
 *   node tools/reset-for-next-game.mjs --apply    # 真正执行
 *   node tools/reset-for-next-game.mjs --apply --keep-shots
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('.');
const apply = process.argv.includes('--apply');
const keepShots = process.argv.includes('--keep-shots');

/** 递归算目录体积（MB），不存在返回 0 */
function dirSizeMB(p) {
  let total = 0;
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else {
        try {
          total += fs.statSync(full).size;
        } catch {
          /* 占用中的文件忽略 */
        }
      }
    }
  };
  walk(p);
  return total / (1024 * 1024);
}

/** 上一部作品的可再生产物 */
const targets = [
  ['tmp', '构建临时目录（Windows TEMP 被指到工程内时会堆到 GB 级）'],
  ['.tmp', '打包/截图时重定向的 TEMP（同上）'],
  ['dist', '前端构建产物（npm run build 随时重建）'],
  ['build', 'electron-builder 输出（npm run package 重建）'],
  ['public/assets', '从原版解包出来的素材副本（tools/unpack-packdat.mjs 可重建）'],
  ['unpacked', '原版解包目录（.s 脚本 + BMP 素材）'],
  ['unpacked_jp', '日文原版解包目录'],
  ['node_modules/.vite', 'Vite 依赖预构建缓存'],
  ['tsconfig.tsbuildinfo', 'TS 增量构建信息'],
  ['shots', '截图（--keep-shots 可保留，作为下一部作品的效果参考）']
].filter(([p]) => !(keepShots && p === 'shots'));

const covered = targets.map(([p]) => path.join(root, p));
let freed = 0;

console.log('=== 待清理 ===');
for (const [rel, why] of targets) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) {
    console.log(`  跳过  ${rel}（不存在）`);
    continue;
  }
  const mb = fs.statSync(abs).isDirectory() ? dirSizeMB(abs) : fs.statSync(abs).size / (1024 * 1024);
  freed += mb;
  console.log(`  ${apply ? '删除' : '将删'}  ${rel.padEnd(20)} ${mb.toFixed(1).padStart(8)} MB  ${why}`);
}

// 清掉散落的日志/异常文件，但不动源码
for (const name of ['runtime.log', 'launcher.log', 'err.txt', 'out.txt', 'electron_test.exe']) {
  const abs = path.join(root, name);
  if (fs.existsSync(abs) && !covered.includes(abs)) {
    const mb = fs.statSync(abs).size / (1024 * 1024);
    freed += mb;
    console.log(`  ${apply ? '删除' : '将删'}  ${name.padEnd(20)} ${mb.toFixed(2).padStart(8)} MB  上次调试残留`);
  }
}

/** 最小占位数据：保证 build 过、界面能起 */
const PLACEHOLDER = {
  'index.json': { start: '0000', scenes: ['0000'], endings: [] },
  'chapters.json': {
    '0000': {
      title_zh: '占位场景（等待新作数据）',
      title_jp: 'プレースホルダー',
      summary_zh: '还没有接入新作品的剧本与素材。按 docs/NEXT_GAME.md 跑一遍管线后，这里会被真实章节替换。',
      summary_jp: '新しい作品のシナリオと素材はまだ入っていない。docs/NEXT_GAME.md の手順でパイプラインを実行すること。',
      route: 'common'
    }
  },
  'flowchart.json': {
    nodes: [
      {
        id: '0000',
        sceneId: '0000',
        title_zh: '占位场景（等待新作数据）',
        title_jp: 'プレースホルダー',
        summary_zh: '流程图为空，跑完管线后自动生成。',
        summary_jp: 'フローチャートは空。パイプライン実行後に生成される。',
        route: 'common',
        nodeType: 'start',
        position: { x: 80, y: 120 },
        thumbnail: '',
        dialogues: 2
      }
    ],
    edges: []
  },
  'gallery.json': { cgs: [], bgm: [] },
  'meta.json': {
    title_zh: 'ADV Porting Kit',
    title_jp: '移植工具包',
    subtitle: 'Bilingual ADV Engine · Flowchart Edition',
    footer: '占位数据 · 接入新作剧本与素材后，这一行会自动变成真实的场景/结局/CG 数量'
  }
};

const SCENE_PLACEHOLDER = {
  id: '0000',
  title_jp: 'プレースホルダー',
  title_zh: '占位场景（等待新作数据）',
  route: 'common',
  commands: [
    {
      type: 'dialogue',
      id: '0000_0001',
      speaker_jp: '',
      speaker_zh: '',
      text_jp: '新しい作品のデータを、まだ流し込んでいない。',
      text_zh: '新作品的数据还没有接入。'
    },
    {
      type: 'dialogue',
      id: '0000_0002',
      speaker_jp: '',
      speaker_zh: '提示',
      text_jp: 'docs/NEXT_GAME.md の手順で、素材とシナリオのパイプラインを実行してください。',
      text_zh: '按 docs/NEXT_GAME.md 的步骤，先跑素材与剧本管线。'
    }
  ],
  _stats: { dialogues: 2, choices: 0, endings: 0 }
};

const realDir = path.join(root, 'src/data/real');
console.log('\n=== 数据占位 ===');
console.log(`  ${apply ? '重建' : '将重建'}  src/data/real/*.json 与 scenes/0000.json（旧作品剧本/译文将被移除）`);

if (!apply) {
  console.log(`\n合计可释放约 ${freed.toFixed(1)} MB。加 --apply 执行。`);
  process.exit(0);
}

// --- 执行 ---
for (const [rel] of targets) {
  const abs = path.join(root, rel);
  if (fs.existsSync(abs)) {
    try {
      fs.rmSync(abs, { recursive: true, force: true });
    } catch (err) {
      console.log(`  ! 删除失败 ${rel}: ${err.message}`);
    }
  }
}
for (const name of ['runtime.log', 'launcher.log', 'err.txt', 'out.txt', 'electron_test.exe']) {
  const abs = path.join(root, name);
  if (fs.existsSync(abs)) fs.rmSync(abs, { force: true });
}

fs.rmSync(realDir, { recursive: true, force: true });
fs.mkdirSync(path.join(realDir, 'scenes'), { recursive: true });
fs.mkdirSync(path.join(realDir, 'translations'), { recursive: true });
for (const [name, data] of Object.entries(PLACEHOLDER)) {
  fs.writeFileSync(path.join(realDir, name), JSON.stringify(data, null, 2) + '\n', 'utf8');
}
fs.writeFileSync(
  path.join(realDir, 'scenes/0000.json'),
  JSON.stringify(SCENE_PLACEHOLDER, null, 2) + '\n',
  'utf8'
);

console.log(`\n完成，释放约 ${freed.toFixed(1)} MB。`);
console.log(`
接下来的顺序（详见 docs/NEXT_GAME.md）：
  1) 解包新作：      node tools/unpack-packdat.mjs --input <解包目录> --out unpacked
  2) 看指令集差异：  node tools/parse-script-v2.mjs --input unpacked/script --out src/data/real/scenes --report
  3) 素材转 PNG：    pwsh -File tools/convert-bmp.ps1（按新作文件名规则改路径映射）
  4) 立绘去黑底：    pwsh -File tools/alpha-key.ps1
  5) 路线/章节表：   改 src/data/real/chapters.json（管线会读 tools/build-real-data.mjs 的 CHAPTERS）
  6) 日文对齐：      node tools/jp-pipeline.mjs
  7) 构建：          npm run build && npm start
`);
