#!/usr/bin/env node
/**
 * merge-scenes.mjs — 把日文侧与中文侧的场景 JSON 合并成双语场景。
 * 两侧由同一份剧本结构生成（指令序列逐条同构，已由 compare-builds 验证），
 * 因此按 command.id（= 源指令序号）一一对齐；缺失字段只补不覆盖。
 *
 * 用法：node tools/merge-scenes.mjs --jp build/cure/json/jp --cn build/cure/json/cn --out build/cure/json/merged
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const argv = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) argv[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;

const JP = argv.jp || 'build/cure/json/jp';
const CN = argv.cn || 'build/cure/json/cn';
const OUT = argv.out || 'build/cure/json/merged';
fs.mkdirSync(OUT, { recursive: true });

const ids = fs.readdirSync(JP).filter((f) => f.endsWith('.json')).sort();
let nCmd = 0;
let nBoth = 0;
let nJpOnly = 0;
let nZhOnly = 0;
let nMissing = 0;
const problems = [];

for (const f of ids) {
  const jp = JSON.parse(fs.readFileSync(path.join(JP, f), 'utf8'));
  const cnPath = path.join(CN, f);
  const cn = fs.existsSync(cnPath) ? JSON.parse(fs.readFileSync(cnPath, 'utf8')) : null;
  if (!cn) {
    problems.push(`${f}: 中文侧缺失`);
    fs.writeFileSync(path.join(OUT, f), JSON.stringify(jp, null, 2), 'utf8');
    continue;
  }
  const byId = new Map(cn.commands.map((c) => [c.src ?? c.id, c]));
  const merged = [];
  for (const c of jp.commands) {
    const z = byId.get(c.src ?? c.id);
    const o = JSON.parse(JSON.stringify(c));
    if (z) {
      for (const k of Object.keys(z)) {
        if (!(k in o)) continue;
        if (o[k] === '' || o[k] === null || o[k] === undefined) o[k] = z[k];
      }
      if (Array.isArray(o.options) && Array.isArray(z.options)) {
        o.options.forEach((op, i) => {
          const zop = z.options[i];
          if (!zop) return;
          for (const k of ['label_jp', 'label_zh', 'nextSceneId']) if (!op[k] && zop[k]) op[k] = zop[k];
        });
      }
    }
    merged.push(o);
  }
  for (const c of merged) {
    nCmd++;
    const jpFilled = (c.text_jp || c.speaker_jp || c.prompt_jp || (c.options || []).some((o) => o.label_jp)) ? 1 : 0;
    const zhFilled = (c.text_zh || c.speaker_zh || c.prompt_zh || (c.options || []).some((o) => o.label_zh)) ? 1 : 0;
    if (jpFilled && zhFilled) nBoth++;
    else if (jpFilled) {
      nJpOnly++;
      if (nJpOnly <= 5) problems.push(`${f}#${c.id} 仅日文: ${(c.text_jp || '').slice(0, 24)}`);
    } else if (zhFilled) nZhOnly++;
    else nMissing++;
  }
  const out = { ...jp, commands: merged, _merged: { jp: jp.commands.length, cn: cn.commands.length } };
  fs.writeFileSync(path.join(OUT, f), JSON.stringify(out, null, 2), 'utf8');
}

console.log(`scenes=${ids.length} commands=${nCmd}`);
console.log(`双语齐全=${nBoth}  仅日文=${nJpOnly}  仅中文=${nZhOnly}  无文本=${nMissing}`);
if (problems.length) console.log('\n' + problems.slice(0, 12).join('\n'));
