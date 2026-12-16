import fs from 'node:fs';
import path from 'node:path';

const SRC = process.argv[2] ?? 'build/frif2';
const OUT = process.argv[3] ?? 'adv-porting-kit/src/data/frif2';

const jpDoc = JSON.parse(fs.readFileSync(path.join(SRC, 'jp.json'), 'utf8'));
const cnDoc = JSON.parse(fs.readFileSync(path.join(SRC, 'cn.json'), 'utf8'));
const jpFiles = jpDoc.files;
const cnFiles = cnDoc.files;
const jpMap = new Map(jpFiles.map((f) => [f.file.replace(/\.s$/, ''), f]));
const cnMap = new Map(cnFiles.map((f) => [f.file.replace(/\.s$/, ''), f]));

// ---------- 0. 校验 JP/CN 指令序列一致 ----------
const problems = [];
for (const [id, jf] of jpMap) {
  const cf = cnMap.get(id);
  if (!cf) { problems.push(`${id}: missing in CN`); continue; }
  if (jf.ins.length !== cf.ins.length) problems.push(`${id}: ins ${jf.ins.length} vs ${cf.ins.length}`);
  const n = Math.min(jf.ins.length, cf.ins.length);
  for (let i = 0; i < n; i++) {
    if (jf.ins[i].op !== cf.ins[i].op) { problems.push(`${id}: op mismatch at #${i} ${jf.ins[i].op.toString(16)}/${cf.ins[i].op.toString(16)}`); break; }
  }
}
console.log(`align check: ${jpMap.size} files, ${problems.length} problems`);
for (const p of problems.slice(0, 20)) console.log('  !', p);

// ---------- helpers ----------
const SAY_PREFIX_JP = '＃';
const SAY_PREFIX_CN = '仈';
const isNameLine = (t) => t.startsWith(SAY_PREFIX_JP);

function toAsset(base, kind) {
  const name = path.basename(String(base).trim()).replace(/\x00.*$/, '');
  if (!name) return '';
  if (kind === 'bg') return `bg/${name.replace(/\.bmp$/i, '.png')}`;
  if (kind === 'chara') return `chara/${name.replace(/\.bmp$/i, '.png')}`;
  if (kind === 'voice') return `voice/${name.replace(/\.(ogg|wav)$/i, '')}.ogg`;
  if (kind === 'bgm') return `bgm/${name.replace(/\.(ogg|wav|mp3)$/i, '')}.ogg`;
  if (kind === 'se') return `se/${name.replace(/\.(ogg|wav)$/i, '')}.ogg`;
  return name;
}

// ---------- 1. 逐文件转成命令 ----------
function buildScene(id) {
  const jf = jpMap.get(id);
  const cf = cnMap.get(id);
  const jpIns = jf.ins;
  const cnIns = cf?.ins ?? [];

  const out = [];            // 输出命令
  const atList = [];         // 与 out 对齐的原始字节偏移
  const cmdAt = new Map();   // 字节偏移 -> 命令下标（输出命令自身的 at）
  const pendingJumps = [];   // { cmdIdx, targetAt }
  const pendingChoice = [];  // { cmdIdx, opts: [{at, labelJp, labelZh}] }
  const pendingSceneJumpUnused = [];

  let pendingSpeakerJp = '';
  let pendingSpeakerZh = '';
  let pendingVoice = '';
  let pendingDuration = 0;
  let lastDialogue = null;

  const emit = (at, cmd) => {
    out.push(cmd);
    atList.push(at);
    if (!cmdAt.has(at)) cmdAt.set(at, out.length - 1);
    return out.length - 1;
  };

  for (let i = 0; i < jpIns.length; i++) {
    const ins = jpIns[i];
    const cins = cnIns[i] ?? null;
    const at = ins.at;
    switch (ins.op) {
      case 0x0400: {
        const jpRaw = String(ins.text ?? '');
        const cnRaw = String(cins?.text ?? '');
        if (isNameLine(jpRaw)) {
          pendingSpeakerJp = jpRaw.slice(1).trim();
          pendingSpeakerZh = cnRaw.startsWith(SAY_PREFIX_CN) ? cnRaw.slice(1).trim() : pendingSpeakerJp;
          continue;
        }
        const text_jp = jpRaw.replace(/[\u0000]+$/g, '').trim();
        const text_zh = cnRaw.replace(/[\u0000-\u001f]+/g, '').trim().replace(/^\s+/, '');
        const cmd = {
          id: '', type: 'dialogue',
          speaker_jp: pendingSpeakerJp || undefined,
          speaker_zh: pendingSpeakerZh || undefined,
          text_jp, text_zh: text_zh || undefined,
          voice: pendingVoice || undefined,
        };
        pendingSpeakerJp = ''; pendingSpeakerZh = ''; pendingVoice = '';
        lastDialogue = cmd;
        emit(at, cmd);
        continue;
      }
      case 0x080c: continue; // 行号
      case 0x0827: { // voice（原版恒定位于台词之前、行号之后）
        pendingVoice = toAsset(ins.text, 'voice');
        continue;
      }
      case 0x0828: emit(at, { id: '', type: 'se', asset: toAsset(ins.text, 'se') }); continue;
      case 0x0822: emit(at, { id: '', type: 'bgm', asset: toAsset(ins.text, 'bgm') }); continue;
      case 0x0410: emit(at, { id: '', type: 'bg', asset: toAsset(ins.text, 'bg'), transition: 'fade' }); continue;
      case 0x040d: case 0x040f: case 0x0430: case 0x0435: case 0x043c: case 0x047b: case 0x0499: case 0x049c: case 0x04ad: case 0x04b4:
        emit(at, { id: '', type: 'bg', asset: toAsset(ins.text, 'bg'), transition: 'fade' });
        continue;
      case 0x0412: emit(at, { id: '', type: 'chara', charaId: 'sumire', sprite: toAsset(ins.text, 'chara'), position: 'center', transition: 'fade' }); continue;
      case 0x0813: continue; // 立绘 X
      case 0x0814: { // 过渡时长，作用于上一条 bg/chara
        const prev = out[out.length - 1];
        if (prev && (prev.type === 'bg' || prev.type === 'chara') && prev.durationMs === undefined) prev.durationMs = ins.a;
        continue;
      }
      case 0x080d: {
        const idx = emit(at, { id: '', type: 'jmp', to: -1 });
        pendingJumps.push({ cmdIdx: idx, targetAt: ins.a });
        continue;
      }
      case 0x0402: {
        const target = String(ins.text ?? '').replace(/\x00/g, '').replace(/\.s$/i, '').trim();
        if (target) emit(at, { id: '', type: 'jump', targetSceneId: target });
        else emit(at, { id: '', type: 'scene_end' });
        continue;
      }
      case 0x041c: { // choice 开始
        const opts = [];
        let j = i + 1;
        for (; j < jpIns.length; j++) {
          if (jpIns[j].op === 0x081d) {
            const copts = cnIns[j];
            opts.push({
              at: jpIns[j].a,
              labelJp: String(jpIns[j].text ?? '').trim(),
              labelZh: String(copts?.text ?? '').trim(),
            });
          } else if (jpIns[j].op === 0x041b) break;
        }
        const idx = emit(at, {
          id: '', type: 'choice', prompt_jp: '', prompt_zh: '',
          options: opts.map((o, k) => ({ id: `o${k + 1}`, label_jp: o.labelJp, label_zh: o.labelZh, nextCommandIndex: -1 })),
        });
        pendingChoice.push({ cmdIdx: idx, opts });
        i = j;
        continue;
      }
      case 0x0423: continue; // 场景结束标记
      case 0x0429: continue;
      case 0x041e: continue;
      case 0x04b2: continue;
      case 0x0421: continue;
      case 0x0811: continue;
      case 0x0816: continue;
      case 0x0817: continue;
      case 0x041b: continue;
      case 0x080e: continue;
      case 0x0824: continue;
      case 0x082c: continue;
      case 0x0880: continue;
      case 0x0440: continue;
      case 0x04ae: continue;
      case 0x0c2d: continue;
      default: continue;
    }
  }

  // ---------- 2. 解析跳转目标 ----------
  const ats = atList; // 升序
  const findIndexForAt = (target) => {
    let lo = 0, hi = ats.length - 1, ans = ats.length; // 默认 > 末尾 → 场景末尾（=scene_end 前）
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (ats[mid] >= target) { ans = mid; hi = mid - 1; } else lo = mid + 1;
    }
    return ans; // ats.length 表示没有命令 ≥ target → 末尾
  };
  for (const j of pendingJumps) {
    const idx = findIndexForAt(j.targetAt);
    const cmd = out[j.cmdIdx];
    if (idx >= out.length) {
      // 跳到末尾 → 移除该 jmp
      out[j.cmdIdx] = null;
    } else {
      cmd.to = idx;
    }
  }
  for (const c of pendingChoice) {
    const cmd = out[c.cmdIdx];
    c.opts.forEach((o, k) => {
      const idx = findIndexForAt(o.at);
      cmd.options[k].nextCommandIndex = idx >= out.length ? -1 : idx;
    });
  }

  // 过滤被移除的 jmp
  const cleanOut = [];
  for (let k = 0; k < out.length; k++) {
    if (out[k] === null) continue;
    cleanOut.push(out[k]);
  }

  // 若 jmp 被移除导致下标变化，重建映射
  if (cleanOut.length !== out.length) {
    const remap = new Map();
    let c = 0;
    for (let k = 0; k < out.length; k++) { if (out[k] !== null) remap.set(k, c++); }
    for (const cmd of cleanOut) {
      if (cmd.type === 'jmp' && cmd.to >= 0) cmd.to = remap.get(cmd.to) ?? cmd.to;
      if (cmd.type === 'choice') for (const o of cmd.options) if (o.nextCommandIndex >= 0) o.nextCommandIndex = remap.get(o.nextCommandIndex) ?? o.nextCommandIndex;
    }
    // 修正 atList 不需要了
  }

  // ---------- 3. 结尾兜底 ----------
  const last = cleanOut[cleanOut.length - 1];
  if (!last || (last.type !== 'jump' && last.type !== 'scene_end')) cleanOut.push({ id: '', type: 'scene_end' });

  // ---------- 4. id 与清理 ----------
  cleanOut.forEach((cmd, k) => { cmd.id = `${id}_${String(k).padStart(4, '0')}`; });

  return { id, cmds: cleanOut, atCount: atList.length };
}

// ---------- 5. 组装 ----------
const routeOf = (id) => {
  if (/^a\d/.test(id)) return 'a';
  if (/^b\d/.test(id)) return 'b';
  return 'common';
};
const chapterOf = (id) => {
  const m = /^([ab]?)(\d{2})/.exec(id);
  return m ? Number(m[2]) : 0;
};

const ids = [...jpMap.keys()].filter((id) => id !== 'start').sort();
const built = new Map(ids.map((id) => [id, buildScene(id)]));

// 统计每个场景的首个 bg 与首个 dialogue/choice
function needsBgInsert(id) {
  const cmds = built.get(id).cmds;
  let firstBg = -1, firstInter = -1;
  cmds.forEach((c, k) => {
    if (firstBg < 0 && c.type === 'bg') firstBg = k;
    if (firstInter < 0 && (c.type === 'dialogue' || c.type === 'choice')) firstInter = k;
  });
  if (firstBg < 0) return true;
  return firstInter >= 0 && firstBg > firstInter;
}

// 计算每个 jump 出边处「当前 bg」：来源场景里最后一个 bg
function bgAtExit(id) {
  const cmds = built.get(id).cmds;
  let bg = '';
  for (const c of cmds) { if (c.type === 'bg') bg = c.asset; if (c.type === 'jump') return bg; }
  return bg;
}

const incomingBgs = new Map(); // sceneId -> Map<bg, count>
for (const [id] of built) {
  const cmds = built.get(id).cmds;
  const bg = bgAtExit(id);
  if (!bg) continue;
  // 找该场景所有 jump 目标
  for (const c of cmds) {
    if (c.type !== 'jump') continue;
    const t = c.targetSceneId;
    if (!built.has(t)) continue;
    const m = incomingBgs.get(t) ?? new Map();
    m.set(bg, (m.get(bg) ?? 0) + 1);
    incomingBgs.set(t, m);
  }
}

let inserted = 0;
for (const [id, sc] of built) {
  if (!needsBgInsert(id)) continue;
  const m = incomingBgs.get(id);
  if (!m || !m.size) continue;
  const bg = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
  sc.cmds.unshift({ id: '', type: 'bg', asset: bg, transition: 'fade' });
  inserted++;
}
console.log(`bg inherited into ${inserted} scenes`);

// 重新编号
for (const [id, sc] of built) sc.cmds.forEach((c, k) => { c.id = `${id}_${String(k).padStart(4, '0')}`; });

// ---------- 6. 写场景 JSON ----------
const scenesDir = path.join(OUT, 'scenes');
fs.mkdirSync(scenesDir, { recursive: true });
const summaryOf = (cmds) => {
  const lines = cmds.filter((c) => c.type === 'dialogue' && c.text_zh).map((c) => c.text_zh);
  const first = lines[0] ?? '';
  const last = lines[lines.length - 1] ?? '';
  const s = (first + (last && last !== first ? ' ……' + last : '')).replace(/\s+/g, ' ').trim();
  return s.slice(0, 70);
};
const titleOf = (id) => {
  const suffix = id.endsWith('h') ? '・上' : id.endsWith('z') ? '・下' : id.endsWith('_') ? '・续' : '';
  const routeName = routeOf(id) === 'a' ? 'A線' : routeOf(id) === 'b' ? 'B線' : '共通線';
  return `${routeName} 第${chapterOf(id)}話${suffix}`;
};

const order = ['common', 'a', 'b'];
const sortedIds = [...ids].sort((x, y) => {
  const r = order.indexOf(routeOf(x)) - order.indexOf(routeOf(y));
  return r || x.localeCompare(y);
});

const sceneList = [];
for (const id of sortedIds) {
  const sc = built.get(id);
  const title_zh = titleOf(id);
  const scene = {
    id,
    title_jp: title_zh.replace('線', '線').replace('話', '話'),
    title_zh,
    summary_jp: '',
    summary_zh: summaryOf(sc.cmds),
    route: routeOf(id),
    commands: sc.cmds,
  };
  fs.writeFileSync(path.join(scenesDir, `${id}.json`), JSON.stringify(scene));
  sceneList.push({ id, ...scene });
}
console.log(`wrote ${sceneList.length} scenes -> ${scenesDir}`);

// ---------- 7. index / chapters / flowchart / gallery / meta ----------
const endingIds = sortedIds.filter((id) => {
  const cmds = built.get(id).cmds;
  const last = cmds[cmds.length - 1];
  return last.type === 'scene_end' && !cmds.some((c) => c.type === 'jump');
});
// 只取真正的结局（b0600z / b0610z / a0900）
const endings = ['a0900', 'b0600z', 'b0610z'].filter((id) => built.has(id));

fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ start: '0000', scenes: sortedIds, endings }, null, 1));

const chapters = {};
for (const sc of sceneList) {
  chapters[sc.id] = { title_zh: sc.title_zh, title_jp: sc.title_jp, summary_zh: sc.summary_zh, summary_jp: '', route: sc.route };
}
fs.writeFileSync(path.join(OUT, 'chapters.json'), JSON.stringify(chapters, null, 1));

// flowchart
const nodes = [];
for (const sc of sceneList) {
  const dialogues = sc.commands.filter((c) => c.type === 'dialogue').length;
  const nodeType = sc.id === '0000' ? 'start' : endings.includes(sc.id) ? 'ending' : sc.commands.some((c) => c.type === 'choice') ? 'branch' : 'scene';
  nodes.push({ id: sc.id, sceneId: sc.id, title_zh: sc.title_zh, title_jp: sc.title_jp, summary_zh: sc.summary_zh, summary_jp: '', route: sc.route, nodeType, position: { x: 0, y: 0 }, dialogues });
}
const edges = [];
for (const sc of sceneList) {
  const seen = new Set();
  for (const c of sc.commands) {
    const targets = c.type === 'jump' ? [c.targetSceneId] : [];
    for (const t of targets) {
      if (!built.has(t) || seen.has(t)) continue;
      seen.add(t);
      edges.push({ id: `edge_${sc.id}_${t}`, source: sc.id, target: t });
    }
  }
}
fs.writeFileSync(path.join(OUT, 'flowchart.json'), JSON.stringify({ nodes, edges }, null, 1));

// gallery
const cgGroups = new Map();
const bgDir = path.join(SRC, 'bgimage');
if (fs.existsSync(bgDir)) {
  for (const f of fs.readdirSync(bgDir)) {
    if (!/\.(bmp|png)$/i.test(f)) continue;
    const base = f.replace(/\.[^.]+$/, '').toLowerCase();
    if (!base.startsWith('ev')) continue;
    const group = /^ev(\d+)/.exec(base)?.[1] ?? base;
    const arr = cgGroups.get(group) ?? [];
    arr.push(`bg/${f.replace(/\.[^.]+$/, '')}.png`);
    cgGroups.set(group, arr);
  }
}
const cgs = [...cgGroups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([group, variants]) => ({
  id: `ev${group}`,
  title: `事件CG · EV${group}`,
  category: 'イベントCG',
  variants,
}));
const bgmFiles = fs.existsSync(path.join(SRC, 'bgm')) ? fs.readdirSync(path.join(SRC, 'bgm')).filter((f) => /\.ogg$/i.test(f)).sort() : [];
const gallery = {
  cgs,
  bgm: bgmFiles.map((f, k) => ({
    id: f.replace(/\.ogg$/i, ''),
    title: `BGM ${String(k + 1).padStart(2, '0')} · ${f.replace(/\.ogg$/i, '').toUpperCase()}`,
    asset: `bgm/${f}`,
  })),
};
fs.writeFileSync(path.join(OUT, 'gallery.json'), JSON.stringify(gallery, null, 1));

fs.writeFileSync(
  path.join(OUT, 'meta.json'),
  JSON.stringify(
    {
      title_zh: 'Free Friends 2',
      title_jp: 'フリフレ２',
      subtitle: 'Bilingual ADV Engine · Flowchart Edition',
      footer: `原版 1280×720 美术 · ${sceneList.length} 场景 · ${endings.length} 结局 · ${cgs.reduce((n, g) => n + g.variants.length, 0)} 张事件CG`,
    },
    null,
    1
  )
);
console.log('endings:', endings.join(', '));
console.log('done');
