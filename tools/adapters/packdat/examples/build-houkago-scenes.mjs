/**
 * 把 build/houkago/parsed/*.json（日文/中文逐条对齐的原始记录）翻译成引擎的 SceneScript JSON。
 *
 * 原版脚本是「字节码 + 偏移跳转」：0x0400 文本、0x040f 背景、0x0412 立绘、0x0822 BGM、
 * 0x0828 SE、0x0827 语音、0x081d 选项、0x1006 派发表、0x0402 跳转。
 * 这里做三件事：
 *  1) 线性重排成命令序列（原版靠偏移跳来跳去的分支，按出现顺序保留全部文本）；
 *  2) 把「全部目标都在后方且互不重复」的选项块保留成 choice，其余（回跳 / 派发表）按顺序直落；
 *  3) 立绘位置按「单人居中 / 双人左右」自动分配。
 *
 * 输出：adv-porting-kit/src/data/real/scenes/<id>.json
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'D:/8_Temp/测试用文件夹';
const PARSED = path.join(ROOT, 'build/houkago/parsed');
const OUT = path.join(ROOT, 'adv-porting-kit/src/data/real/scenes');

const SCENES = [
  '0000', '0100', '0200', '0201', '0300', '0400', '0500', '0510', '0520',
  '0610', '0620', '0700', '0800', '0810', '0820', '0900', '1000',
  '1010', '1020', '1030', '9910', '9920', '9930'
];

const CHAPTERS = {
  '0000': { jp: '序章　放課後の先輩', zh: '序章　放课后的学姐', route: 'common', s_jp: '水泳部のエース・千歳真由美と幼馴染の三咲さよこ。憧れの先輩に告白する、いつもの放課後。', s_zh: '游泳部王牌千岁真由美，和青梅竹马三咲纱代子。向憧憬的学姐告白的那一天放课后。' },
  '0100': { jp: '第一章　保健室の誘い', zh: '第一章　保健室的邀约', route: 'common', s_jp: '保健室に呼び出され、さよこ先輩と二人きりに。', s_zh: '被叫到保健室，与纱代子学姐独处。' },
  '0200': { jp: '第二章　ふたりの秘密', zh: '第二章　两人的秘密', route: 'common', s_jp: '屋上で真由美とさよこが言葉を交わす。', s_zh: '天台上，真由美与纱代子在交谈。' },
  '0201': { jp: '第二章　屋上にて', zh: '第二章　天台上', route: 'common', s_jp: '昇降口から駆け上がってきたさよこ。', s_zh: '纱代子从楼梯下跑了上来。' },
  '0300': { jp: '第三章　先輩の部屋', zh: '第三章　学姐的房间', route: 'common', s_jp: '千歳先輩の部屋で、距離が縮まっていく。', s_zh: '在千岁学姐的房间里，两人的距离缩短。' },
  '0400': { jp: '第四章　翌朝', zh: '第四章　次日清晨', route: 'common', s_jp: '朝の教室。さよこの胸に澱のようなものが残る。', s_zh: '清晨的教室。纱代子心里留着沉淀般的东西。' },
  '0500': { jp: '第五章　放課後の選択', zh: '第五章　放课后的选择', route: 'common', s_jp: '授業が終わった。二人の先輩のどちらを捜す？', s_zh: '课都结束了。要去找哪一位学姐？' },
  '0510': { jp: '第五章　屋上で待つ先輩', zh: '第五章　在天台等待的学姐', route: 'a', s_jp: '屋上で見つけたさよこ先輩。', s_zh: '在天台找到了纱代子学姐。' },
  '0520': { jp: '第五章　プールサイドの先輩', zh: '第五章　泳池边的学姐', route: 'b', s_jp: 'プールへ続く扉の前に立つ千歳先輩。', s_zh: '千岁学姐站在通往泳池的门前。' },
  '0610': { jp: '第六章　教室の密会', zh: '第六章　教室的密会', route: 'a', s_jp: '一講目が終わり、教室にさよこ先輩が来た。', s_zh: '第一节课结束，纱代子学姐来到教室。' },
  '0620': { jp: '第六章　廊下の囁き', zh: '第六章　走廊的低语', route: 'b', s_jp: '休み時間、廊下で千歳先輩に声をかける。', s_zh: '课间休息，在走廊叫住了千岁学姐。' },
  '0700': { jp: '第七章　揺れる想い', zh: '第七章　动摇的心意', route: 'common', s_jp: 'さよこの前で、真由美は少し弾んだ声を出す。', s_zh: '在纱代子面前，真由美的声音有些雀跃。' },
  '0800': { jp: '第八章　再び放課後', zh: '第八章　再次放学后', route: 'common', s_jp: '今日も授業が終わった。', s_zh: '今天课也结束了。' },
  '0810': { jp: '第八章　廊下の先輩', zh: '第八章　走廊上的学姐', route: 'a', s_jp: '体操服姿のさよこ先輩を見つけた。', s_zh: '看到了穿体育服的纱代子学姐。' },
  '0820': { jp: '第八章　屋上の先輩', zh: '第八章　天台上的学姐', route: 'b', s_jp: '屋上に上がると見慣れた後ろ姿。', s_zh: '走上天台，看见熟悉的背影。' },
  '0900': { jp: '第九章　問い詰め', zh: '第九章　追问', route: 'common', s_jp: '真由美がさよこに問いかける。「どちらなのか、聞いてみよう」', s_zh: '真由美向纱代子开口：「去问问他喜欢的究竟是谁吧。」' },
  '1000': { jp: '第十章　決断', zh: '第十章　决断', route: 'common', s_jp: '保健室に呼び出され、二人の先輩が待っていた。', s_zh: '被叫到保健室，两位学姐都在等。' },
  '1010': { jp: '終章　さよこの選択', zh: '终章　纱代子的选择', route: 'a', s_jp: 'さよこ先輩の想いを受け止める。', s_zh: '接受纱代子学姐的心意。' },
  '1020': { jp: '終章　真由美の選択', zh: '终章　真由美的选择', route: 'b', s_jp: '千歳先輩の想いに応える。', s_zh: '回应千岁学姐的心意。' },
  '1030': { jp: '終章　ふたりの答え', zh: '终章　两人的答案', route: 'c', s_jp: '答えを選べないまま、三人でベッドの上に。', s_zh: '无法做出选择，三人一起倒在床上。' },
  '9910': { jp: 'エンディング　さよこ', zh: '结局　纱代子', route: 'a', s_jp: '俺とさよねーちゃんは付き合い始めた。', s_zh: '我和纱代姐开始交往了。' },
  '9920': { jp: 'エンディング　真由美', zh: '结局　真由美', route: 'b', s_jp: '俺と先輩の仲は今まで通り。', s_zh: '我和学姐的关系一如从前。' },
  '9930': { jp: 'エンディング　三人', zh: '结局　三人', route: 'c', s_jp: 'こういった日々がこれからも続いていく。', s_zh: '这样的日子今后也会继续下去。' }
};

/** 语音前缀 → 角色 id（syk=三咲さよこ→say、mym=千歳真由美→may） */
const CHARA_OF_SPRITE = { syk: 'say', mym: 'may' };
const CHARA_OF_VOICE = { say: 'say', may: 'may' };
/** 角色中文名（原版文本里的汉字写法 → 简体） */
const SPEAKER_ZH = {
  'さよこ': '纱代子', '雅哉': '雅哉', '真由美': '真由美', '千歳': '千岁',
  '千歳真由美': '千岁真由美', '？？？': '？？？', '三咲さよこ': '三咲纱代子'
};

/** 线性流向：每个非分支场景跑完跳到哪里 */
const NEXT = {
  '0000': '0100', '0100': '0200', '0200': '0201', '0201': '0300', '0300': '0400',
  '0400': '0500', '0510': '0610', '0520': '0620', '0610': '0700', '0620': '0700',
  '0700': '0800', '0810': '0900', '0820': '0900', '0900': '1000',
  '1010': '9910', '1020': '9920', '1030': '9930'
};
/** 选项直接指向「跳转指令」的场景：跳转必须留在原位当落点 */
const BRANCH = new Set(['0500', '0800', '1000']);

const clean = (s) =>
  s
    // 注音：<取手<とりで> → 取手
    .replace(/[<＜]([^<＜>＞]+)[<＜][^>＞]*[>＞]/g, '$1')
    // 汉化补丁残留的装饰符
    .replace(/＄/g, '')
    .replace(/[ \t]+$/gm, '');

/**
 * 汉化补丁是「把简体正文按 JIS 汉字编码」做出来的：常用字被换成了日文/旧字形
 * （她→瑤、传→伝、虽→雖、这→這…）。这里做 1:1 还原，只作用于中文行，
 * 让正文读起来是正常的简体中文。表来自全量字频统计，只收「一对一」的字。
 */
const CN_FIX = {
  // —— 机翻时被替换成「形近/生僻 JIS 汉字」的常用字（逐条对过 JP 原文）——
  堯: '啊', 鶺: '嗯', 凜: '你', 龜: '吧', 遙: '呢', 槇: '吗', 鼕: '呢', 瑤: '她',
  齧: '哪', 鷁: '裤', 鮓: '迷', 鰡: '咕', 倣: '仿', 唖: '哑', 幇: '帮', 亀: '龟',
  // —— 繁体 / 旧字体 → 简体（一对一）——
  伝: '传', 雖: '虽', 員: '员', 題: '题', 龍: '龙', 齒: '齿', 麗: '丽', 這: '这',
  麼: '么', 邊: '边', 説: '说', 說: '说', 頭: '头', 樣: '样', 対: '对', 開: '开',
  進: '进', 為: '为', 還: '还', 過: '过', 話: '话', 時: '时', 們: '们', 間: '间',
  愛: '爱', 讓: '让', 種: '种', 経: '经', 問: '问', 語: '语', 該: '该', 現: '现',
  給: '给', 門: '门', 東: '东', 長: '长', 見: '见', 馬: '马', 風: '风', 歳: '岁',
  変: '变', 覚: '觉', 軽: '轻', 転: '转', 総: '总', 関: '关', 両: '两', 揺: '摇',
  巻: '卷', 観: '观', 単: '单', 続: '续', 読: '读', 帰: '归', 気: '气', 広: '广',
  応: '应', 悪: '恶', 実: '实', 発: '发', 絵: '绘', 練: '练', 脳: '脑', 覧: '览',
  訳: '译', 証: '证', 鉄: '铁', 銀: '银', 銭: '钱', 険: '险', 隊: '队', 響: '响',
  顔: '颜', 場: '场', 傷: '伤', 戦: '战', 抜: '拔', 拠: '据', 挙: '举', 挟: '夹',
  挿: '插', 捜: '搜', 捨: '舍', 換: '换', 構: '构', 権: '权', 橋: '桥', 機: '机',
  歓: '欢', 歯: '齿', 殺: '杀', 毎: '每', 汚: '污', 沢: '泽', 涙: '泪', 満: '满',
  濃: '浓', 熱: '热', 節: '节', 範: '范', 簡: '简', 糸: '丝', 紀: '纪', 約: '约',
  紅: '红', 純: '纯', 紙: '纸', 細: '细', 終: '终', 組: '组', 結: '结', 絶: '绝',
  維: '维', 網: '网', 線: '线', 縁: '缘', 縮: '缩', 織: '织', 願: '愿', 髪: '发',
  // —— 仍残留的繁体 / JIS 字形（按上下文逐条确认过，都是同一个字）——
  頬: '颊', 溌: '泼', 鷏: '吓', 鎬: '搞', 餤: '绘', 麁: '蹲', 掻: '搔', 朶: '朵',
  湊: '凑', 痺: '痹', 囲: '围', 臉: '脸', 離: '离', 動: '动', 緊: '紧', 視: '视',
  頂: '顶', 導: '导', 鳴: '鸣', 陰: '阴', 閃: '闪', 顫: '颤', 緩: '缓', 難: '难',
  試: '试', 傳: '传', 達: '达', 陣: '阵', 積: '积', 興: '兴', 觸: '触', 錯: '错',
  帶: '带', 滿: '满', 弾: '弹', 悶: '闷', 撫: '抚', 奮: '奋', 驚: '惊', 復: '复',
  継: '继', 輪: '轮', 値: '值', 順: '顺', 規: '规', 談: '谈', 論: '论', 議: '议',
  護: '护',
  // —— 上下文相关的生僻替换（每个都对照过 JP 原文语义）——
  鞁: '舔', 蕋: '嗯', 髱: '棒', 鮠: '啪', 狢: '嗯', 麭: '碰', 鼇: '厉', 鵞: '撑',
  齣: '流',
  // —— 高频繁体字（能一对一对应，直接转简体）——
  輩: '辈', 紗: '纱', 嗚: '呜', 靜: '静', 処: '处', 別: '别', 紐: '纽', 軟: '软',
  夾: '夹', 漸: '渐', 貼: '贴', 潤: '润', 剛: '刚', 吶: '呐', 齡: '龄', 纏: '缠',
  圧: '压', 厭: '厌', 許: '许', 備: '备', 討: '讨', 嬌: '娇', 擺: '摆', 張: '张',
  連: '连', 劇: '剧', 謝: '谢', 強: '强', 側: '侧', 習: '习', 選: '选', 項: '项',
  準: '准', 層: '层', 燈: '灯', 處: '处', 誰: '谁', 誠: '诚', 誌: '志', 認: '认',
  誕: '诞', 誤: '误', 調: '调', 諭: '谕', 諸: '诸', 謡: '谣', 謹: '谨', 識: '识',
  譜: '谱',
  // —— 最后一轮高频残字 ——
  請: '请', 談: '谈', 論: '论', 議: '议', 帯: '带', 呑: '吞', 隠: '隐', 団: '团',
  並: '并', 確: '确', 勢: '势', 擾: '扰', 擠: '挤', 濺: '溅', 臓: '脏', 繃: '绷',
  顕: '显', 蹠: '搐', 鉋: '走', 餽: '掩', 痙: '痉', 攣: '挛'
};
const fixCn = (s) => s.replace(/[^\u0000-\u007f]/g, (ch) => CN_FIX[ch] ?? ch);

const assetOf = (name) => {
  const base = name.replace(/\.(bmp|png|ogg|wav)$/i, '');
  return /^e\d/i.test(base) ? `cg/${base}.png` : `bg/${base}.png`;
};

function build(sceneId) {
  const src = JSON.parse(fs.readFileSync(path.join(PARSED, `${sceneId}.json`), 'utf8'));
  const jp = src.jp;
  const cn = src.cn;
  const items = [];            // { off, cmd } | { off, choice: { labels, targets } }
  const placed = new Map();    // charaId -> position
  let speaker = null;          // { jp, zh }
  let voice = null;

  const emit = (off, cmd) => items.push({ off, cmd });

  const charaCmd = (charaId, sprite, position) => ({
    id: '', type: 'chara', charaId, sprite, position, transition: 'fade', durationMs: 220
  });

  const placeChara = (charaId, sprite) => {
    const others = [...placed.keys()].filter((k) => k !== charaId);
    if (others.length === 0) {
      placed.set(charaId, 'center');
      return [charaCmd(charaId, sprite, 'center')];
    }
    const want = charaId === 'say' ? 'left' : 'right';
    const moved = [];
    // 双人同框：先到的角色挪到自己的固定侧
    for (const id of others) {
      const target = id === 'say' ? 'left' : 'right';
      if (placed.get(id) !== target) {
        placed.set(id, target);
        moved.push({ id, target });
      }
    }
    placed.set(charaId, want);
    return moved.map((m) => charaCmd(m.id, null, m.target)).concat([charaCmd(charaId, sprite, want)]);
  };

  for (let i = 0; i < jp.length; i++) {
    const r = jp[i];
    const c = cn[i] ?? r;

    switch (r.op) {
      case 0x0400: {
        const raw = r.text ?? '';
        if (raw.startsWith('＃')) {
          const name = clean(raw.slice(1)).trim();
          // 汉化补丁自己也可能给了中文名，优先用它，其次走手写映射
          const cnName = fixCn(clean(String(c.text ?? '').replace(/^＃/, ''))).trim();
          const zh = cnName && cnName !== name ? cnName : (SPEAKER_ZH[name] ?? name);
          speaker = { jp: name, zh };
          break;
        }
        const vName = voice ? `voice/${voice}` : undefined;
        const voicePrefix = vName ? /^voice\/([a-z]{3})/i.exec(vName)?.[1]?.toLowerCase() : undefined;
        emit(r.o, {
          id: '',
          type: 'dialogue',
          speaker_jp: speaker?.jp,
          speaker_zh: speaker?.zh,
          text_jp: clean(raw),
          text_zh: fixCn(clean(c.text ?? '')),
          voice: vName,
          charaId: voicePrefix ? CHARA_OF_VOICE[voicePrefix] : undefined
        });
        speaker = null;
        voice = null;
        break;
      }
      case 0x040f: {
        if (r.name) emit(r.o, { id: '', type: 'bg', asset: assetOf(r.name), transition: 'fade', durationMs: 320 });
        break;
      }
      case 0x0412: {
        if (r.name) {
          const base = r.name.replace(/\.(bmp|png)$/i, '').toLowerCase();
          const prefix = base.slice(0, 3);
          const charaId = CHARA_OF_SPRITE[prefix];
          if (charaId) for (const cmd of placeChara(charaId, `chara/${base}.png`)) emit(r.o, cmd);
        }
        break;
      }
      case 0x0822:
        if (r.name) emit(r.o, { id: '', type: 'bgm', asset: `bgm/${r.name.replace(/\.[^.]+$/, '')}.ogg`, loop: true, fadeInMs: 600 });
        break;
      case 0x0828:
        if (r.name) emit(r.o, { id: '', type: 'se', asset: `se/${r.name.replace(/\.[^.]+$/, '')}.ogg` });
        break;
      case 0x0827:
        if (r.name) voice = r.name.replace(/\.[^.]+$/, '') + '.ogg';
        break;
      case 0x081d: {
        // 连续的选项块 = 一个选择菜单
        // 日/中两份记录的 op 序列一一对应，所以下标 i 对两边都成立
        const group = [{ jp: r, cn: cn[i] ?? r }];
        while (jp[i + 1]?.op === 0x081d) {
          i++;
          group.push({ jp: jp[i], cn: cn[i] ?? jp[i] });
        }
        // 紧接着的下一个 0x081d 组如果文本完全相同，是同一菜单的重复渲染，跳过
        const nextGroup = [];
        let k = i;
        while (jp[k + 1]?.op === 0x081d) nextGroup.push(jp[++k]);
        const sameText =
          nextGroup.length === group.length &&
          nextGroup.every((g, idx) => g.text === group[idx].jp.text);
        const targets = group.map((g) => ({
          text: clean(g.jp.text ?? ''),
          textZh: fixCn(clean(g.cn.text ?? '')),
          target: g.jp.target
        }));
        const allForward = targets.every((t) => typeof t.target === 'number' && t.target > r.o);
        const distinct = new Set(targets.map((t) => t.target)).size === targets.length;
        if (targets.length >= 2 && allForward && distinct && targets.every((t) => t.text)) {
          items.push({ off: r.o, choice: targets });
          if (sameText && nextGroup.length) i = k; // 吃掉重复菜单
        }
        break;
      }
      case 0x0402: {
        // 跨文件跳转的载荷是文件名（"0200.s"），文件内偏移跳转不走这条指令
        const t = String(r.name ?? r.target ?? '').replace(/\.s$/i, '');
        if (/^\d{4}$/.test(t)) emit(r.o, { id: '', type: 'jump', targetSceneId: t });
        break;
      }
      default:
        break;
    }
  }

  // 跨文件跳转：非分支场景把「下一场」跳转挪到末尾。原版中途的跳转是分支出口，
  // 原地保留会把同一场景后面的文本截掉，所以统一挪到最后一句话之后。
  if (!BRANCH.has(sceneId)) {
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].cmd?.type === 'jump') items.splice(i, 1);
    }
    const next = NEXT[sceneId];
    const tail = CHAPTERS[sceneId];
    items.push({
      off: Number.MAX_SAFE_INTEGER,
      cmd: next
        ? { id: '', type: 'jump', targetSceneId: next }
        : { id: '', type: 'scene_end', endingId: sceneId, endingTitle_jp: tail.jp, endingTitle_zh: tail.zh }
    });
  }

  // 相邻的多个选项块是同一菜单在不同状态下的重复渲染（如 1000 的 4 组 2~3 项菜单），
  // 合并成一个菜单并按文案去重，否则玩家会被同一组选项连续拦四次。
  const merged = [];
  for (const it of items) {
    const last = merged[merged.length - 1];
    if (it.choice && last?.choice) {
      const seen = new Set(last.choice.map((t) => t.text));
      for (const t of it.choice) {
        if (!seen.has(t.text)) {
          seen.add(t.text);
          last.choice.push(t);
        }
      }
      continue;
    }
    merged.push(it);
  }
  items.length = 0;
  items.push(...merged);

  // 一个 item 占一个命令槽，槽号就是 items 下标，这样跳转下标不用二次修正
  const slotAtOrAfter = (target) => {
    for (let i = 0; i < items.length; i++) if (items[i].off >= target) return i;
    return items.length;
  };

  const commands = items.map((it, idx) => {
    if (it.cmd) return { ...it.cmd, id: `${sceneId}_c${idx + 1}` };
    const options = it.choice.map((t, n) => ({
      id: `${sceneId}_opt${idx + 1}_${n + 1}`,
      label_jp: t.text,
      label_zh: t.textZh || t.text,
      nextCommandIndex: slotAtOrAfter(t.target)
    }));
    return {
      id: `${sceneId}_c${idx + 1}`,
      type: 'choice',
      prompt_jp: 'どうする？',
      prompt_zh: '要怎么做？',
      options
    };
  });

  // 立绘 sprite 为 null 的「换位」命令需要上次的 sprite；回填
  const lastSprite = new Map();
  for (const cmd of commands) {
    if (cmd.type === 'chara') {
      if (cmd.sprite) lastSprite.set(cmd.charaId, cmd.sprite);
      else cmd.sprite = lastSprite.get(cmd.charaId) ?? '';
    }
  }

  const meta = CHAPTERS[sceneId];
  const firstBg = commands.find((c) => c.type === 'bg')?.asset ?? '';
  return {
    id: sceneId,
    title_jp: meta.jp,
    title_zh: meta.zh,
    summary_jp: meta.s_jp,
    summary_zh: meta.s_zh,
    route: meta.route,
    thumbnail: firstBg,
    initialFlags: {},
    commands
  };
}

fs.mkdirSync(OUT, { recursive: true });
for (const id of SCENES) {
  const scene = build(id);
  fs.writeFileSync(path.join(OUT, `${id}.json`), JSON.stringify(scene, null, 1) + '\n', 'utf8');
  const dlg = scene.commands.filter((c) => c.type === 'dialogue').length;
  const ch = scene.commands.filter((c) => c.type === 'choice').length;
  console.log(`${id}  命令 ${String(scene.commands.length).padStart(4)}  对话 ${String(dlg).padStart(4)}  选择 ${ch}  首图 ${scene.thumbnail || '-'}`);
}
