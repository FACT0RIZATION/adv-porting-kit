/**
 * 生成引擎需要的索引数据：index / chapters / flowchart / gallery / meta。
 * 输入是 build-houkago-scenes.mjs 产出的场景 JSON 与 public/assets 下的实际资源。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'D:/8_Temp/测试用文件夹';
const KIT = path.join(ROOT, 'adv-porting-kit');
const SCENES_DIR = path.join(KIT, 'src/data/real/scenes');
const REAL = path.join(KIT, 'src/data/real');
const ASSETS = path.join(KIT, 'public/assets');

const IDS = fs.readdirSync(SCENES_DIR).filter((f) => f.endsWith('.json')).sort().map((f) => f.replace('.json', ''));
const scenes = IDS.map((id) => JSON.parse(fs.readFileSync(path.join(SCENES_DIR, `${id}.json`), 'utf8')));
const byId = new Map(scenes.map((s) => [s.id, s]));

const ROUTE_ZH = { common: '共通线', a: '纱代子线', b: '真由美线', c: '三人结局', d: '其他' };

/* ---------- chapters ---------- */
const chapters = {};
for (const s of scenes) {
  chapters[s.id] = {
    title_zh: s.title_zh,
    title_jp: s.title_jp,
    summary_zh: s.summary_zh ?? '',
    summary_jp: s.summary_jp ?? '',
    route: s.route
  };
}
fs.writeFileSync(path.join(REAL, 'chapters.json'), JSON.stringify(chapters, null, 2) + '\n');

/* ---------- flowchart ---------- */
const endingIds = scenes.filter((s) => s.commands.some((c) => c.type === 'scene_end')).map((s) => s.id);
const branchIds = new Set(
  scenes.filter((s) => s.commands.some((c) => c.type === 'choice')).map((s) => s.id)
);

const nodes = scenes.map((s, i) => ({
  id: s.id,
  sceneId: s.id,
  title_zh: s.title_zh,
  title_jp: s.title_jp,
  summary_zh: s.summary_zh ?? '',
  summary_jp: s.summary_jp ?? '',
  route: s.route,
  nodeType: s.id === '0000' ? 'start' : endingIds.includes(s.id) ? 'ending' : branchIds.has(s.id) ? 'branch' : 'scene',
  position: { x: 0, y: i * 120 },
  thumbnail: s.thumbnail ?? '',
  dialogues: s.commands.filter((c) => c.type === 'dialogue').length
}));

const edges = [];
for (const s of scenes) {
  const targets = [...new Set(s.commands.filter((c) => c.type === 'jump').map((c) => c.targetSceneId))];
  for (const t of targets) {
    if (!byId.has(t)) continue;
    edges.push({ id: `${s.id}->${t}`, source: s.id, target: t });
  }
}
fs.writeFileSync(path.join(REAL, 'flowchart.json'), JSON.stringify({ nodes, edges }, null, 2) + '\n');

/* ---------- index ---------- */
fs.writeFileSync(
  path.join(REAL, 'index.json'),
  JSON.stringify({ start: '0000', scenes: IDS, endings: endingIds }, null, 2) + '\n'
);

/* ---------- gallery ---------- */
const cgFiles = fs.readdirSync(path.join(ASSETS, 'cg')).filter((f) => f.endsWith('.png')).sort();
const groups = new Map();
for (const f of cgFiles) {
  const id = f.slice(0, 4).toLowerCase();
  if (!groups.has(id)) groups.set(id, []);
  groups.get(id).push(`cg/${f}`);
}
/** 每张 CG 用在哪些场景 → 决定分类 */
const cgSceneRoute = new Map();
for (const s of scenes) {
  for (const c of s.commands) {
    if (c.type !== 'bg') continue;
    const m = /^cg\/(e\d{3})/i.exec(c.asset);
    if (!m) continue;
    const id = m[1].toLowerCase();
    if (!cgSceneRoute.has(id)) cgSceneRoute.set(id, new Set());
    cgSceneRoute.get(id).add(s.route);
  }
}
const CG_TITLES_ZH = {
  e001: '保健室・さよこ', e002: '保健室・体位変更', e003: '千歳先輩の部屋', e004: '同じ部屋・続き',
  e005: '翌朝の教室', e006: '屋上のさよこ', e007: '屋上のさよこ・続き', e008: 'プールサイド',
  e009: 'プールサイド・続き', e010: '教室の密会', e011: '教室の密会・続き', e012: '廊下の囁き',
  e013: '廊下の囁き・続き', e014: '揺れる想い', e015: '放課後の廊下', e016: '屋上の千歳',
  e017: '屋上の千歳・続き', e018: '問い詰め', e019: '保健室・選択', e020: '終章・さよこ',
  e021: '終章・真由美', e022: '終章・三人'
};
const cgs = [...groups.entries()].map(([id, variants]) => {
  const routes = [...(cgSceneRoute.get(id) ?? [])];
  const route = routes.includes('a') ? 'a' : routes.includes('b') ? 'b' : routes.includes('c') ? 'c' : 'common';
  return {
    id,
    title: CG_TITLES_ZH[id] ?? `イベントCG ${id.slice(1)}`,
    category: ROUTE_ZH[route] ?? '共通线',
    variants
  };
});

const bgmFiles = fs.readdirSync(path.join(ASSETS, 'bgm')).filter((f) => f.endsWith('.ogg')).sort();
const bgm = bgmFiles.map((f, i) => ({
  id: f.replace('.ogg', ''),
  title: `BGM ${String(i + 1).padStart(2, '0')}`,
  asset: `bgm/${f}`
}));

fs.writeFileSync(path.join(REAL, 'gallery.json'), JSON.stringify({ cgs, bgm }, null, 2) + '\n');

/* ---------- meta ---------- */
fs.writeFileSync(
  path.join(REAL, 'meta.json'),
  JSON.stringify(
    {
      title_zh: '放课后的学姐',
      title_jp: '放課後の先パイ',
      subtitle: 'Bilingual ADV Engine · Flowchart Edition',
      footer: `原版 800×600 美术 · ${IDS.length} 场景 · ${endingIds.length} 结局 · ${cgs.length} 组事件 CG`
    },
    null,
    2
  ) + '\n'
);

console.log(`场景 ${IDS.length}｜结局 ${endingIds.join('/')}｜分支 ${[...branchIds].join('/')}`);
console.log(`CG ${cgs.length} 组（${cgFiles.length} 张）｜BGM ${bgm.length} 首｜边 ${edges.length} 条`);
