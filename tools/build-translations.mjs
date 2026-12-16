import fs from 'node:fs';
import path from 'node:path';

/**
 * 用原版日文脚本（フリフレ原版/フリフレ/script.dat 解包 + shift_jis 解析）生成双语叠加层。
 *
 * 日文脚本与汉化脚本的指令 id 是一一对应的（同一份脚本结构，只换了字符串），
 * 所以直接以 `场景id_序号` 作锚点配对，产出 src/data/real/translations/<sceneId>.json。
 *
 * Usage:
 *   node tools/build-translations.mjs [--jp ./tmp/jp_scenes] [--zh ./src/data/real/scenes] [--out ./src/data/real/translations]
 */

function parseArgs(argv) {
  const args = {
    jp: './tmp/jp_scenes',
    zh: './src/data/real/scenes',
    out: './src/data/real/translations',
  };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--jp' && argv[i + 1]) args.jp = argv[++i];
    else if (argv[i] === '--zh' && argv[i + 1]) args.zh = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

const args = parseArgs(process.argv);
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

const jpFiles = fs.readdirSync(args.jp).filter((f) => f.endsWith('.json'));
fs.mkdirSync(args.out, { recursive: true });

let sceneCount = 0;
let matched = 0;
let missing = 0;
let jpEmpty = 0;
const problems = [];

for (const file of jpFiles) {
  const sceneId = path.basename(file, '.json');
  const jpScene = readJson(path.join(args.jp, file));
  const zhPath = path.join(args.zh, file);
  const zhScene = fs.existsSync(zhPath) ? readJson(zhPath) : null;
  if (!zhScene) {
    problems.push(`${sceneId}: 汉化场景缺失，跳过`);
    continue;
  }

  const zhDialogueIds = new Map(
    zhScene.commands.filter((c) => c.type === 'dialogue').map((c) => [c.id, c])
  );
  const overlay = {};

  for (const cmd of jpScene.commands) {
    if (cmd.type !== 'dialogue') continue;
    const zhLine = zhDialogueIds.get(cmd.id);
    if (!zhLine) {
      missing++;
      continue;
    }
    // 日文解析器把文本放在 text_zh / speaker_zh 字段里，这里搬运成 *_jp
    const textJp = (cmd.text_zh ?? '').trim();
    const speakerJp = (cmd.speaker_zh ?? '').trim();
    if (!textJp) {
      jpEmpty++;
      continue;
    }
    const entry = { text_jp: textJp };
    if (speakerJp) entry.speaker_jp = speakerJp;
    overlay[cmd.id] = entry;
    matched++;
  }

  if (Object.keys(overlay).length) {
    fs.writeFileSync(path.join(args.out, file), `${JSON.stringify({ [sceneId]: overlay }, null, 0)}\n`, 'utf8');
    sceneCount++;
  }
}

console.log(`[translations] scenes written ${sceneCount}, lines matched ${matched}`);
console.log(`[translations] ids only in JP script ${missing}, JP text empty ${jpEmpty}`);
if (problems.length) {
  console.log('[translations] warnings:');
  for (const p of problems.slice(0, 10)) console.log('  -', p);
}
