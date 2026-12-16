// 生成 adv-porting-kit 可用的 NeXAS (真剣で私に恋しなさい！A-5 中文) 数据包
//   scenes/*.json + index/chapters/flowchart/gallery/meta.json
// 用法: node tools/nexas-gen.mjs [scriptDir] [outDir]
import fs from 'fs';
import path from 'path';
import { Converter } from 'opencc-js';
import { parseFile } from './nexas-bin.mjs';
// 补丁漏翻的整句日文（按命令 id 覆盖为中文译文）
const JP_ID_MAP = JSON.parse(fs.readFileSync(new URL('../_probe/jp-id-map.json', import.meta.url), 'utf8'));
// UIF 字符替换表：补丁运行时由 UIF 注入器做「SJIS 替身字 → 真正的中文」替换，
// A-5/uif_config.json 里的 source/target 逐字符一一对应（1017 条）。
const UIF_MAP = (() => {
  try {
    const j = JSON.parse(fs.readFileSync('D:/8_Temp/测试用文件夹/A-5/uif_config.json', 'utf8'));
    const cs = j.character_substitution ?? {};
    const S = [...(cs.source_characters ?? '')];
    const T = [...(cs.target_characters ?? '')];
    const m = new Map();
    for (let i = 0; i < Math.min(S.length, T.length); i++) m.set(S[i], T[i]);
    return m;
  } catch {
    return new Map();
  }
})();
const uifApply = (s) => (UIF_MAP.size ? [...s].map((c) => UIF_MAP.get(c) ?? c).join('') : s);

// 中文补丁是「日文新字体 + 繁体 + 简体」三合一的混排文本：
// 先 jp→t 归一日文新字体（経/対/覚…），再 t→cn 转简体；假名与非汉字原样保留。
const jpToT = Converter({ from: 'jp', to: 't' });
const tToCn = Converter({ from: 't', to: 'cn' });
// SJIS 码页里缺汉字时，补丁作者用日文汉字顶替；这些字是「音近/形近替代」，
// 只能靠上下文与出现频率人工归纳（样例来自 132 个场景的全量抽样）。
const RESIDUAL_MAP = {
  擧: '举',
  値: '值',
  歓: '欢',
  髪: '发',
  鼇: '厉',
  幇: '帮',
  躱: '躲',
  皷: '懂',
  鵺: '跟',
  铇: '跑',
  鰰: '了',
  啮: '哪',
  鶫: '喂',
  狢: '喂',
  麭: '碰',
  鼡: '你',
  鹡: '？',
  槇: '嘛',
  // 2026-12-14 第二轮抽样补充（用户 m02186 截图：这好龟/可以龟/陷餔/聡明/再见冬）
  龟: '吗',
  冬: '呢',
  餔: '阱',
  聡: '聪',
  锆: '铠',
  鋺: '哈',
  饐: '准',
  齿: '体',
  喉龙: '喉咙',
  鰡橹: '咕噜',
  鰡鰡: '咕咕',
  橹: '噜',
  鰡: '咕',
  凫: '谎',
  // 2026-12-14 第三轮补充（用户 m02450-54 截图：鼈子/鵙盐/晄动/鲻/盐延等）
  鼈子: '桌子',
  鼈: '桌',
  鵙盐: '撒盐',
  鵙: '扔',
  晄: '晃',
  鲻: '喂',
  盐延: '拖延',
  盐后腿: '拖后腿',
  盐把: '扫把',
  盐个: '拖个',
  盐着轮胎: '粘着轮胎',
  盐着回家: '跟着回家',
  纽动: '扭动',
  鯆: '趴',
  // 2026-12-14 第四轮（龄公/颞/髱/静嗤/甸甸 等）
  咸咸: '喂喂',
  颞: '嗯',
  龄公: '办公',
  髱: '烫',
  静嗤: '噗嗤',
  静汳: '剧烈',
  出甸甸: '沉甸甸',
  裃: '克'
};
const END_SWAP = [
  [/遥(?=[。！？…\n]|$)/g, '？'],
  [/遥(?=[^，。！？…\n]{0,2}，)/g, '啊'],
  [/尧(?=[。！？…\n]|$)/g, '！'],
  [/尧(?=[^，。！？…\n]{0,2}，)/g, '啊'],
  [/尧(?=[ー～~])/g, '啦'],
  [/咸(?=[，！？～…。\n]|$)/g, '喂']
];
function toCN(input) {
  // 顺序很重要：UIF 表必须作用在「原始 SJIS 解码文本」上——补丁的替身字在
  // opencc 的 jp→t 归一会变成别的繁体字（如 髪→髮、声→聲），而 髮/聲 在
  // UIF 表里又对应别的目标字（咚/忪），先做 opencc 会误伤。
  let out = uifApply(input);
  out = tToCn(jpToT(out));
  for (const [a, b] of Object.entries(RESIDUAL_MAP)) {
    // 单字若已由 UIF 表权威定义，则以 UIF 为准（早期人工归纳的同字映射作废）
    if (a.length === 1 && UIF_MAP.has(a)) continue;
    out = out.split(a).join(b);
  }
  for (const [re, to] of END_SWAP) out = out.replace(re, to);
  // 补丁原文里混着半角标点（如「早上??。」），中文语境统一成全角
  out = out.replace(/\?/g, '？').replace(/!/g, '！');
  return out;
}

const SCRIPT_DIR = process.argv[2] ?? 'D:/8_Temp/测试用文件夹/_unpack/Script5';
const OUT_DIR = process.argv[3] ?? path.join(process.cwd(), 'src/data/nexas');
// 立绘映射（tools/nexas-sprites.mjs --write 生成）；不存在时跳过立绘
const SPRITES = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src/data/nexas/_sprites.json'), 'utf8'));
  } catch {
    return {};
  }
})();

// BGM 表（tools/nexas-bgm-emotes.mjs 生成）："1".."64" → "bgm/bgm_XX.ogg"
const BGM_TABLE = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src/data/nexas/_bgm.json'), 'utf8'));
  } catch {
    return {};
  }
})();
const BGM_KEYS = Object.keys(BGM_TABLE).sort((a, b) => Number(a) - Number(b));

// 立绘表情表（同上）：s### → { pose, emotes: { "000": "chara/xxx.png", ... } }
const EMOTES = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src/data/nexas/_emotes.json'), 'utf8'));
  } catch {
    return {};
  }
})();

// 字符串稳定哈希：同一章节用同一首 BGM，避免场景间反复切歌
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0);
}

const POSITION_CYCLE = ['center', 'left', 'right'];

const ROUTE_OF = (id) => {
  const c = (id[0] || '').toLowerCase();
  if (c === 'm') return 'a';
  if (c === 'l') return 'b';
  if (c === 'n') return 'c';
  return 'common';
};

function isStr(op) {
  return op && op.op === 0; // VAL，后续紧跟 PARAM 1
}

// 从文本里剥离 @v<id>「…」 包装，并把引擎控制码转成可读文本
//   @n → 换行；@t<ms> 停顿、@k、@s<id> 语音/音效标记 → 去掉
function splitLine(raw) {
  let voice;
  let text = raw;
  const m = /^@v([A-Za-z0-9_]+)/.exec(text);
  if (m) {
    voice = m[1];
    text = text.slice(m[0].length);
  } else if (text.startsWith('@')) {
    text = text.replace(/^@[A-Za-z0-9_]*/, '');
  }
  text = text
    .replace(/@t\d+/g, '')
    .replace(/@[ksKQ]\d*/g, '')
    .replace(/@v[A-Za-z0-9_]+/g, '')
    .replace(/@s\d+/g, '')
    .replace(/@n/g, '\n')
    .replace(/\r/g, '');
  text = text.trim();
  if (text.startsWith('「')) {
    const end = text.lastIndexOf('」');
    if (end > 0) text = text.slice(1, end);
  }
  return { voice, text };
}

const files = fs.readdirSync(SCRIPT_DIR).filter((f) => f.toLowerCase().endsWith('.bin')).sort();
const scenes = [];
const failures = [];
const usedBg = new Map(); // bg 名（小写）→ 引用场景数
const usedVoice = new Map();
const usedSe = new Map();

for (const f of files) {
  const id = f.replace(/\.bin$/i, '');
  let c;
  try {
    c = parseFile(path.join(SCRIPT_DIR, f));
  } catch (e) {
    failures.push([id, e.message]);
    continue;
  }
  if (!c.ok) { failures.push([id, c.reason || 'parse failed']); continue; }

  const ops = c.ops;
  const strs = c.strings;
  const commands = [];
  let speaker = '';
  let seq = 0;
  const next = (type, extra) => {
    const cmdId = `${id}_${String(seq++).padStart(4, '0')}`;
    if (type === 'dialogue' && JP_ID_MAP[cmdId]) extra = { ...extra, text_zh: JP_ID_MAP[cmdId] };
    commands.push({ id: cmdId, type, ...extra });
  };

  // 场景开场：串池里第一个 BG_ → 背景
  const bgNames = strs.filter((s) => /^BG_\d+/i.test(s)).map((s) => s.toLowerCase());
  const bg = bgNames.find((n) => n) ?? null;
  if (bg) {
    next('bg', { asset: `bg/${bg}.png`, transition: 'fade', durationMs: 800 });
    usedBg.set(bg, (usedBg.get(bg) ?? 0) + 1);
  }

  // 开场 BGM：同章节（group）同一首，避免场景间乱切；曲目用稳定哈希在 64 首里选
  const gm = /^([a-z]+)(\d+)_(\d+)(?:_(\d+))?$/i.exec(id);
  const groupKey = gm ? `${gm[1].toUpperCase()}${gm[2]}` : id;
  if (BGM_KEYS.length) {
    const pick = BGM_KEYS[hashStr(groupKey) % BGM_KEYS.length];
    const asset = BGM_TABLE[pick];
    if (asset) next('bgm', { asset, loop: true, fadeInMs: 1200 });
  }

  // 表情事件：STORE(15)（属性表 15 = FACE），值取紧邻其前的 VAL 常量；-1/缺省 = 默认表情
  const FACE_PROP = 15;
  const faceEvents = [];
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    if (o.op !== 14 || o.arg !== FACE_PROP) continue;
    let v = null;
    for (let j = i - 1; j >= Math.max(0, i - 8); j--) {
      if (ops[j].op === 0) { v = ops[j].arg >>> 0; break; }
    }
    faceEvents.push({ opIdx: i, value: v === null || v === 0xffffffff ? null : v });
  }

  // 选项缓冲
  let optionLabels = [];

  // 先把全部 CALL 抽成线性表（带字符串实参），便于按「离本行最近的说话人调用」取名字
  const calls = [];
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    if (o.op !== 7) continue;
    const fn = o.arg & 0xffff;
    const arity = o.arg >>> 16;
    if (!arity) continue;
    const args = [];
    for (let j = i - 1; j >= 0 && args.length < arity; j--) {
      const q = ops[j];
      if (q.op === 5) {
        const v = ops[j - 1];
        args.push({ t: q.arg, v: v && v.op === 0 ? v.arg : NaN });
      }
    }
    args.reverse();
    calls.push({ fn, args, opIndex: i });
  }
  const sArgOf = (args, k) =>
    args[k] && args[k].t === 1 && Number.isFinite(args[k].v) ? strs[args[k].v] ?? '' : '';

  for (let ci = 0; ci < calls.length; ci++) {
    const { fn, args } = calls[ci];
    const sArg = (k) => sArgOf(args, k);

    if (fn === 448) {
      const raw = sArg(0);
      if (!raw) continue;
      if (raw.length > 400) continue;
      const { voice, text } = splitLine(raw);
      if (!text) continue;
      // 说话人：优先取本行前后 2 个调用内最近的 fn447（A-5 两种顺序都有）
      let sp = speaker;
      for (const d of [-1, -2, 1, 2]) {
        const c2 = calls[ci + d];
        if (c2 && c2.fn === 447) {
          const name = sArgOf(c2.args, 0);
          if (name) { sp = name; break; }
        }
      }
      const vAsset = voice ? `voice/${voice.toLowerCase()}.ogg` : undefined;
      if (vAsset) usedVoice.set(vAsset, (usedVoice.get(vAsset) ?? 0) + 1);
      // NeXAS 说话人写法「本名@显示名」：游戏只显示 @ 后面的部分（大和@敵 → 敵）
      const spDisp = sp ? sp.slice(sp.indexOf('@') + 1).trim() : '';
      next('dialogue', {
        speaker_zh: spDisp ? toCN(spDisp) : undefined,
        speaker_jp: '',
        text_zh: toCN(text),
        text_jp: '',
        voice: vAsset,
        charaId: voice ? voice.slice(0, 4).toLowerCase() : undefined,
        _opIndex: calls[ci].opIndex
      });
    } else if (fn === 447) {
      speaker = sArg(0);
    } else if (fn === 94) {
      const label = sArg(1);
      if (label) optionLabels.push(label);
    } else if (fn === 297) {
      if (optionLabels.length) {
        next('choice', {
          prompt_zh: '',
          prompt_jp: '',
          options: optionLabels.map((l, k) => ({
            id: `${id}_opt${commands.length}_${k}`,
            label_zh: toCN(l),
            label_jp: '',
            // 原版选项分支目标是文件内偏移，静态无法还原 → MVP 降级：选完都线性继续
            nextCommandIndex: commands.length + 1
          }))
        });
        optionLabels = [];
      }
    } else if (fn === 416) {
      const name = sArg(1);
      if (name && !/\.(png|bmp)$/i.test(name) && /^(SE_|MSE_)/i.test(name)) {
        const asset = `se/${name.toLowerCase()}.ogg`;
        usedSe.set(asset, (usedSe.get(asset) ?? 0) + 1);
        next('se', { asset });
      }
    }
  }

  // 场景结束：串池里的 *.bin 目标作为下一场
  const nextIds = [];
  for (const s of strs) {
    const m = /^([A-Za-z0-9_]+)$/.exec(s);
    if (!m) continue;
    // 串池里的名字是大写（L1_0615_0），场景 id 是小写，统一成小写再落盘
    if (`${m[1]}.bin` && fs.existsSync(path.join(SCRIPT_DIR, `${m[1]}.bin`)) && m[1] !== id)
      nextIds.push(m[1].toLowerCase());
  }
  const uniqNext = [...new Set(nextIds)];
  if (uniqNext.length) {
    next('jump', { targetSceneId: uniqNext[0] });
  } else {
    next('scene_end', {});
  }

  if (!commands.some((x) => x.type === 'dialogue')) continue; // 无对白场景丢弃

  // ---- 视听时间轴：立绘（说话人切换 + 表情差分）+ 换景锚点 ----
  const dlgCmds = commands.filter((c) => c.type === 'dialogue');

  // 1) FACE 事件 → 每条对白的 FACE 值（值是引擎内部表情编号，映射到立绘表情号用启发式：
  //    变化时机来自真实 STORE(FACE) 指令，具体号在角色可用表情里按值比例取）
  const faceOf = new Map();
  {
    let fe = 0;
    let curFace = null;
    for (const d of dlgCmds) {
      while (fe < faceEvents.length && faceEvents[fe].opIdx <= (d._opIndex ?? -1)) {
        curFace = faceEvents[fe].value;
        fe++;
      }
      if (curFace !== null) faceOf.set(d.id, curFace);
    }
  }

  // 2) 说话人 → 立绘位置（按台词量排序分配 center/left/right）
  const speakerCount = new Map();
  for (const d of dlgCmds) if (d.charaId) speakerCount.set(d.charaId, (speakerCount.get(d.charaId) ?? 0) + 1);
  const slotAssign = new Map();
  for (const [cid] of [...speakerCount].sort((a, b) => b[1] - a[1])) {
    slotAssign.set(cid, POSITION_CYCLE[slotAssign.size] ?? 'center');
  }

  // 立绘资源：A-5 是「身体图 + 脸部部件」分离体系，面部差分只有 65×61 部件图，
  // 需要 spm 合成表才能叠加（本轮未做），所以这里只用每角色的身体立绘。
  const emoteFor = (cid) => SPRITES[cid]?.file ?? null;

  // 3) 生成 chara 事件：换说话人 → 清场再上新人；同人换 FACE → 只换表情
  const charaFor = new Map(); // dialogue.id -> {cid, sprite, position}
  const clearBefore = new Map(); // dialogue.id -> true 表示此前要清场
  const shown = new Map(); // cid -> {sprite, position}
  let onStage = null;
  let lastFace = null;
  for (const d of dlgCmds) {
    const cid = d.charaId;
    if (!cid) continue;
    const faceVal = faceOf.get(d.id) ?? null;
    const want = emoteFor(cid);
    if (!want) continue;
    const position = slotAssign.get(cid) ?? 'center';
    if (onStage !== cid) {
      if (onStage) clearBefore.set(d.id, true);
      onStage = cid;
      lastFace = faceVal;
      shown.clear();
      shown.set(cid, { sprite: want, position });
      charaFor.set(d.id, { cid, sprite: want, position });
      continue;
    }
    const now = shown.get(cid);
    if (now && now.sprite === want && lastFace === faceVal) continue;
    lastFace = faceVal;
    shown.set(cid, { sprite: want, position });
    charaFor.set(d.id, { cid, sprite: want, position });
  }

  // 4) 换景锚点：串池里第 k 张 BG_ 按「对白进度比例」插到第 k 段（原版换景指令静态不可见）
  const bgSlots = bgNames.length > 1 ? new Map() : new Map();
  if (bgNames.length > 1 && dlgCmds.length > 0) {
    for (let k = 1; k < bgNames.length; k++) {
      const at = Math.min(dlgCmds.length - 1, Math.round((k * dlgCmds.length) / bgNames.length));
      bgSlots.set(dlgCmds[at].id, `bg/${bgNames[k]}.png`);
      usedBg.set(bgNames[k], (usedBg.get(bgNames[k]) ?? 0) + 1);
    }
  }

  // 5) 重建命令序列：在对应对白前插入 bg / chara 事件
  const rebuilt = [];
  for (const cmd of commands) {
    if (cmd.type === 'dialogue') {
      const sw = bgSlots.get(cmd.id);
      if (sw) rebuilt.push({ id: `${cmd.id}_bg`, type: 'bg', asset: sw, transition: 'fade', durationMs: 600 });
      const ch = charaFor.get(cmd.id);
      if (ch) {
        if (clearBefore.get(cmd.id)) {
          rebuilt.push({ id: `${cmd.id}_clr`, type: 'chara_clear', durationMs: 160 });
        }
        rebuilt.push({
          id: `${cmd.id}_chara`,
          type: 'chara',
          charaId: ch.cid,
          sprite: ch.sprite,
          position: ch.position,
          transition: 'fade',
          durationMs: 240
        });
      }
    }
    const { _opIndex, ...clean } = cmd;
    rebuilt.push(clean);
  }
  commands.length = 0;
  commands.push(...rebuilt);

  const m = /^([a-z]+)(\d+)_(\d+)(?:_(\d+))?$/i.exec(id);
  const group = m ? `${m[1].toUpperCase()}${m[2]}` : id;
  const title = m ? `${group} ${m[3]}` : id;
  const dialogues = commands.filter((x) => x.type === 'dialogue').length;

  scenes.push({
    id,
    title_jp: '',
    title_zh: toCN(title),
    summary_jp: '',
    summary_zh: (commands.find((x) => x.type === 'dialogue')?.text_zh ?? '').slice(0, 40),
    route: ROUTE_OF(id),
    commands,
    _dialogues: dialogues,
    _group: group
  });
}

// ---- 输出 ----
fs.mkdirSync(path.join(OUT_DIR, 'scenes'), { recursive: true });
for (const s of scenes) {
  const { _dialogues, _group, ...scene } = s;
  fs.writeFileSync(path.join(OUT_DIR, 'scenes', `${s.id}.json`), JSON.stringify(scene));
}

// index
const start = scenes.find((s) => s.id === 'm1_1007_0')?.id ?? scenes[0]?.id;
fs.writeFileSync(
  path.join(OUT_DIR, 'index.json'),
  JSON.stringify({ start, scenes: scenes.map((s) => s.id), endings: [] }, null, 1)
);

// chapters
const chapters = {};
for (const s of scenes) {
  chapters[s.id] = {
    title_zh: s.title_zh,
    title_jp: '',
    summary_zh: s.summary_zh,
    summary_jp: '',
    route: s.route
  };
}
function whatTitleJp(t) {
  return t;
}
fs.writeFileSync(path.join(OUT_DIR, 'chapters.json'), JSON.stringify(chapters, null, 1));

// flowchart：按 group 分列，列内顺序排列
const groupOrder = [];
const byGroup = new Map();
for (const s of scenes) {
  if (!byGroup.has(s._group)) { byGroup.set(s._group, []); groupOrder.push(s._group); }
  byGroup.get(s._group).push(s);
}
const nodes = [];
const edges = [];
let col = 0;
for (const g of groupOrder) {
  const list = byGroup.get(g);
  list.forEach((s, row) => {
    nodes.push({
      id: s.id,
      sceneId: s.id,
      title_jp: '',
      title_zh: s.title_zh,
      summary_zh: s.summary_zh,
      summary_jp: '',
      route: s.route,
      nodeType: s.id === start ? 'start' : 'scene',
      position: { x: col * 360, y: row * 150 },
      initialFlags: {},
      dialogues: s._dialogues
    });
    const j = s.commands.find((c) => c.type === 'jump');
    if (j) edges.push({ id: `${s.id}->${j.targetSceneId}`, source: s.id, target: j.targetSceneId });
  });
  col++;
}
fs.writeFileSync(path.join(OUT_DIR, 'flowchart.json'), JSON.stringify({ nodes, edges }, null, 0));

// gallery：bg 图 + ev CG
const bgList = [...usedBg.keys()].sort();
const cgs = bgList.map((name) => ({
  id: name.replace(/\.png$/, ''),
  title: name.replace(/\.png$/, '').toUpperCase(),
  category: name.startsWith('ev_') ? 'イベントCG' : '背景',
  variants: [`bg/${name}`]
}));
const BGM_DIR = 'D:/8_Temp/测试用文件夹/_unpack/Bgm5';
const bgms = (fs.existsSync(BGM_DIR) ? fs.readdirSync(BGM_DIR).filter((x) => x.endsWith('.ogg')) : [])
  .sort().map((x) => ({ id: x.replace(/\.ogg$/, ''), title: x, asset: `bgm/${x}` }));
fs.writeFileSync(path.join(OUT_DIR, 'gallery.json'), JSON.stringify({ cgs, bgm: bgms }, null, 0));

// meta
fs.writeFileSync(
  path.join(OUT_DIR, 'meta.json'),
  JSON.stringify({
    title_zh: '真剣で私に恋しなさい！A-5',
    title_jp: '真剣で私に恋しなさい！A－５',
    subtitle: 'NeXAS ADV 移植 · Bilingual Engine',
    footer: `原版 840×630 美术 · ${scenes.length} 场景 · 127 个可解析脚本`
  }, null, 1)
);

console.log(`场景 ${scenes.length} 失败 ${failures.length}`);
if (failures.length) console.log('失败:', failures.map(([a, b]) => `${a}(${b})`).join(' '));
console.log(`bg 引用 ${usedBg.size} voice ${usedVoice.size} se ${usedSe.size}`);
fs.writeFileSync(path.join(OUT_DIR, '_stats.json'), JSON.stringify({
  failures, bg: [...usedBg], voice: [...usedVoice], se: [...usedSe]
}, null, 0));
