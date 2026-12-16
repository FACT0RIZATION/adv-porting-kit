#!/usr/bin/env node
/**
 * build-cure-data.mjs — 把 build/cure/json/merged 的场景（含 VM 控制流的字节偏移）
 * 转成引擎可直接执行的 src/data/real/*。
 *
 * 核心工作：
 *   1. 文件内跳转链接：`.s` 里的跳转目标是「字节偏移」，这里解析成「命令下标」，
 *      并把 0x04/0x05/0x06/0x08/0x09 统一成 set_flag / add_flag / jmp(+condition)。
 *   2. 选项：sel_add 的偏移 → ChoiceOption.nextCommandIndex（同一场景内继续跑）。
 *   3. chapters / flowchart / gallery / index / meta 落盘。
 *
 * 用法：node tools/build-cure-data.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'build/cure/json/merged');
const OUT = path.join(ROOT, 'src/data/real');
const ASSETS = path.join(ROOT, 'public/assets');

const START = '0000_00';

/* ---------- 读场景 ---------- */
const scenes = new Map();
for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith('.json'))) {
  const s = JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8'));
  scenes.set(s.id, s);
}
const ids = [...scenes.keys()].sort();

/* ---------- 单场景转换 ---------- */
const flagName = (v) => `v${Number(v) || 0}`;
let unresolved = 0;

function convert(scene) {
  const cmds = scene.commands;
  const offToIdx = new Map();
  cmds.forEach((c, i) => {
    if (typeof c.off === 'number' && !offToIdx.has(c.off)) offToIdx.set(c.off, i);
  });
  const resolve = (target) => {
    if (typeof target !== 'number' || target < 0) return -1;
    if (offToIdx.has(target)) return offToIdx.get(target);
    for (let i = 0; i < cmds.length; i++) if ((cmds[i].off ?? -1) > target) return i;
    unresolved++;
    return cmds.length; // 跳到文件末尾 = 场景结束
  };

  const out = [];
  for (const c of cmds) {
    switch (c.type) {
      case 'var_set':
        out.push({ type: 'flag_set', flag: flagName(c._var), value: c.value ?? 0 });
        break;
      case 'var_add':
        out.push({ type: 'flag_add', flag: flagName(c._var), value: c.value ?? 0 });
        break;
      case 'jmp_off':
        out.push({ type: 'jmp', to: resolve(c._off) });
        break;
      case 'jmp_off_cond':
        out.push({
          type: 'jmp',
          to: resolve(c._off),
          condition: { flag: flagName(c._var), cmp: c._cmp || 'eq', value: c._value ?? 0 },
        });
        break;
      case 'nogop':
        break;
      case 'choice': {
        const options = (c.options || []).map((o, k) => ({
          id: o.id || `o${k + 1}`,
          label_jp: o.label_jp || '',
          label_zh: o.label_zh || '',
          nextCommandIndex: resolve(o._target),
        }));
        out.push({ type: 'choice', prompt_jp: c.prompt_jp || '', prompt_zh: c.prompt_zh || '', options });
        break;
      }
      default: {
        const base = { ...c };
        delete base.off;
        delete base._off;
        delete base._var;
        delete base._value;
        delete base._cmp;
        delete base._target;
        out.push(base);
      }
    }
  }
  return out;
}

/* ---------- 兜底顺序推进目标：同前缀、同后缀、编号更大的最近场景 ---------- */
const fallbackNext = new Map();
for (const id of ids) {
  const m = id.match(/^(.*?)(\d+)([a-z]*)$/);
  if (!m) continue;
  const cands = ids
    .map((other) => {
      const mm = other.match(/^(.*?)(\d+)([a-z]*)$/);
      return mm && mm[1] === m[1] && mm[3] === m[3] ? [other, +mm[2]] : null;
    })
    .filter(Boolean)
    .filter(([, n]) => n > +m[2])
    .sort((a, b) => a[1] - b[1]);
  if (cands.length) fallbackNext.set(id, cands[0][0]);
}

/* ---------- 写场景 ---------- */
const scenesDir = path.join(OUT, 'scenes');
fs.rmSync(scenesDir, { recursive: true, force: true });
fs.mkdirSync(scenesDir, { recursive: true });

const edges = [];
const nodeInfo = new Map();
const endings = [];

/**
 * 路线归属：本作的场景 id 前缀即分支族。
 * 实测前缀：0600/0700 主线、m*（美夜）、k*（琴音）、r*（玲）、d[k/m/r]*（暗线）、i*（番外）。
 */
function routeFor(id) {
  const p = id.split('_')[0];
  if (p.startsWith('dk') || p.startsWith('dm') || p.startsWith('dr')) return 'd';
  if (p.startsWith('m')) return 'a';
  if (p.startsWith('k')) return 'b';
  if (p.startsWith('r')) return 'c';
  return 'common';
}

for (const id of ids) {
  const s = scenes.get(id);
  const commands = convert(s);
  // 兜底：没有跨文件跳转、也没有结局标记的场景，接同前缀的下一个场景
  const hasTail = commands.some((c) => c.type === 'jump' || c.type === 'scene_end');
  const fb = fallbackNext.get(id);
  if (!hasTail && fb && !/(_99|_end|_nor)/.test(id)) commands.push({ type: 'jump', targetSceneId: fb });
  const dlg = commands.filter((c) => c.type === 'dialogue').length;
  const jumps = [...new Set(commands.filter((c) => c.type === 'jump' && c.targetSceneId).map((c) => c.targetSceneId))].filter((t) => scenes.has(t));
  const hasChoice = commands.some((c) => c.type === 'choice' && (c.options || []).length > 1);
  const ends = /(_99|_end|_nor|_norhz)$/.test(id) || commands.some((c) => c.type === 'scene_end');

  fs.writeFileSync(
    path.join(scenesDir, `${id}.json`),
    JSON.stringify({ id, title_jp: s.title_jp || id, title_zh: s.title_zh || id, route: routeFor(id), commands }, null, 1),
    'utf8',
  );

  for (const t of jumps) edges.push({ id: `${id}->${t}`, source: id, target: t });
  nodeInfo.set(id, { id, sceneId: id, jumps, hasChoice, ends, dlg });
  if (ends) endings.push(id);
}

/* ---------- 兜底衔接：极少数场景没有任何跨文件跳转 ---------- */
const withJumps = new Set(ids.filter((i) => nodeInfo.get(i).jumps.length > 0));
for (const id of ids) {
  const info = nodeInfo.get(id);
  if (info.jumps.length) continue;
  // 同前缀、编号更大的最近一个场景（0000_00 → 0000_01 这类顺序推进）
  const m = id.match(/^(.*?)(\d+)([a-z]*)$/);
  if (!m) continue;
  const cands = ids
    .map((other) => {
      const mm = other.match(/^(.*?)(\d+)([a-z]*)$/);
      return mm && mm[1] === m[1] && mm[3] === m[3] ? [other, +mm[2]] : null;
    })
    .filter(Boolean)
    .filter(([other, n]) => n > +m[2])
    .sort((a, b) => a[1] - b[1]);
  if (cands.length && !info.ends) {
    const t = cands[0][0];
    edges.push({ id: `${id}->${t}`, source: id, target: t });
    info.jumps.push(t);
  }
}

/* ---------- chapters：按场景 id 前缀分组 ---------- */
const groups = new Map();
for (const id of ids) {
  const prefix = id.split('_')[0];
  if (!groups.has(prefix)) groups.set(prefix, []);
  groups.get(prefix).push(id);
}
const chapters = {};
let order = 0;
for (const [prefix, list] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const first = scenes.get(list[0]);
  const firstDlg = list.flatMap((id) => scenes.get(id).commands).find((c) => c.type === 'dialogue');
  chapters[prefix] = {
    title_zh: `第${String(++order).padStart(2, '0')}章　${prefix}`,
    title_jp: `第${String(order).padStart(2, '0')}章　${prefix}`,
    summary_zh: (firstDlg?.text_zh || '').slice(0, 60) || `${list.length} 个场景`,
    summary_jp: (firstDlg?.text_jp || '').slice(0, 60) || `${list.length} 场景`,
    route: routeFor(list[0]),
    scenes: list.length,
  };
}

/* ---------- flowchart：按「章节族」分列 + 每列最多 12 行的路线图布局 ---------- */
// 413 个节点若按 BFS 深度铺开会挤成一条横带；按场景 id 前缀族分列（06/07/i/k/m/r/dk…），
// 族内按 id 顺序向下排，一列排满 12 行就折到下一列，横向像一条路线图。
const ROWS_PER_COLUMN = 12;
function familyOf(id) {
  const p = id.split('_')[0];
  if (/^\d+$/.test(p)) return p.slice(0, 2); // 0618/0620… → 06，0719 → 07，0000 → 00
  return p.replace(/[0-9].*$/, '') || p; // i01 → i，dk/dm/dr 保持各自一列
}
const familyOrder = [...new Set(ids.map(familyOf))].sort();
const columns = [];
for (const fam of familyOrder) {
  const list = ids.filter((id) => familyOf(id) === fam).sort();
  for (let i = 0; i < list.length; i += ROWS_PER_COLUMN) columns.push({ fam, ids: list.slice(i, i + ROWS_PER_COLUMN) });
}
const posOf = new Map();
columns.forEach((col, ci) => {
  col.ids.forEach((id, row) => posOf.set(id, { x: 80 + ci * 340, y: 80 + row * 140 }));
});

const nodes = [];
for (const id of ids) {
  const info = nodeInfo.get(id);
  const chapter = chapters[id.split('_')[0]];
  nodes.push({
    id,
    sceneId: id,
    title_zh: chapter ? `${chapter.title_zh} · ${id}` : id,
    title_jp: id,
    summary_zh: `${info.dlg} 句对话${info.jumps.length ? ` · → ${info.jumps.join(' / ')}` : ' · 结束'}`,
    summary_jp: id,
    route: routeFor(id),
    nodeType: id === START ? 'start' : info.ends || !info.jumps.length ? 'ending' : info.hasChoice || info.jumps.length > 1 ? 'branch' : 'scene',
    position: posOf.get(id) ?? { x: 0, y: 0 },
    thumbnail: '',
    dialogues: info.dlg,
  });
}

/* ---------- gallery：CG + BGM ---------- */
const cgDir = path.join(ASSETS, 'cg');
const cgs = fs.existsSync(cgDir)
  ? fs
      .readdirSync(cgDir)
      .filter((f) => /\.png$/i.test(f))
      .sort()
      .map((f, i) => {
        const base = f.replace(/\.png$/i, '');
        return { id: base, title: `CG ${String(i + 1).padStart(3, '0')}`, category: 'event', variants: [{ asset: `cg/${f}` }] };
      })
  : [];
const bgmDir = path.join(ASSETS, 'bgm');
const bgm = fs.existsSync(bgmDir)
  ? fs
      .readdirSync(bgmDir)
      .filter((f) => /\.ogg$/i.test(f))
      .sort()
      .map((f, i) => ({ id: f.replace(/\.ogg$/i, ''), title: f.replace(/\.ogg$/i, ''), asset: `bgm/${f}` }))
  : [];

/* ---------- 落盘 ---------- */
const write = (name, data) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(data, null, 2), 'utf8');
write('chapters.json', chapters);
write('flowchart.json', { nodes, edges });
write('gallery.json', { cgs, bgm });
write('index.json', { start: START, scenes: ids, endings: [...new Set(endings)] });
write('meta.json', {
  title_zh: 'Cure Girl',
  title_jp: 'Cure Girl',
  subtitle: 'Innocent Grey · 星冈汉化组 简体中文补丁',
  footer: `${ids.length} 场景 · ${nodes.reduce((a, n) => a + n.dialogues, 0)} 句对话 · ${edges.length} 条流程边 · CG ${cgs.length} · BGM ${bgm.length}`,
});

console.log('scenes', ids.length, 'edges', edges.length, 'endings', endings.length, 'unresolved jumps', unresolved);
console.log('nodes', nodes.length, 'branch', nodes.filter((n) => n.nodeType === 'branch').length, 'ending', nodes.filter((n) => n.nodeType === 'ending').length);
console.log('cgs', cgs.length, 'bgm', bgm.length);
