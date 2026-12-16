# 老式 Galgame 现代引擎移植手册

> 架构说明：播放层（`src/` + `electron/`）与原版引擎完全解耦，仅消费标准 `SceneScript` JSON 与 PNG/OGG 素材，适用于任意老式 Galgame 引擎；解包与字节码章节以已跑通的 6 部作品（Noesis / IG Studio / F&C / Innocent Grey）为实战蓝本。
> 技术栈：React 19 + TypeScript + PixiJS 8 + Zustand 5 + `@xyflow/react` 12 + Electron 33。

---

## 0. 这本手册怎么用

| 你是谁 | 怎么用 |
| --- | --- |
| 接手的新 AI | 从头读一遍 §1–§3，然后按 §9 的 checklist 逐项执行；遇到症状先查 §10 的坑表 |
| 人类开发者 | §2 解包、§3 素材、§4 脚本格式是硬知识；§5–§7 是工程实现，可以直接改 |
| 只想跑起来 | §9.1 三条命令 |

**不要跳过 §4。** 那 20 行 opcode 表是整条流水线的地基，写错了后面全是玄学。

---

## 1. 战前情报：先确认你在跟什么东西打交道

### 1.1 原版目录长什么样

```text
free_friend_Chs/            ← 解压后的游戏根目录（中文译版）
├── フリフレ.exe            ← 原版引擎（32 位，不要动）
├── script.dat              ← 全部 .s 剧本，XOR 0xFF
├── bmp.dat                 ← 背景 + CG，ROL keystream
├── chara.dat               ← 立绘，ROL keystream
├── bgm.dat / se.dat / voice.dat   ← 音频，XOR 0xFF
└── ...（其余为原版运行时 dll）
```

### 1.2 三个必须先测出来的参数

```powershell
# ① 舞台分辨率（决定 letterbox 与立绘坐标换算）
#    用任意图片工具看 bg 尺寸 → 本作 800×600

# ② 文本编码（决定 TextDecoder 用哪个 label）
#    中文译版 = GBK / JP 原版 = Shift-JIS(cp932)
node -e "const b=require('fs').readFileSync('unpacked/script/0000.s');new TextDecoder('gbk').decode(b.subarray(0,400))" 

# ③ 立绘是否自带 alpha（决定要不要 keying）
node -e "const s=require('fs').statSync('unpacked/chara/yui0207a.bmp');console.log(s.size)" 
# 本作：BMP 24bit 无 alpha，黑底 800×600 画布 → 必须 keying（§3.2）
```

**Node 的坑**：`new TextDecoder('cp932')` 在 Node 20 会抛 `Unsupported decoder`，要写 `'shift_jis'`；再不行用 `iconv-lite`。

---

## 2. 解包：PACKDAT.2 格式与 `unpack-packdat.mjs`

### 2.1 归档结构（实测）

```text
header: "PACKDAT.2\0" + u32 entryCount + index table
entry:  name(cstr) + u32 offset + u32 size + u32 flags
```

两种加密，按 `flags` 分派：

| flags | 算法 | 出现在 |
| --- | --- | --- |
| `0x20000000` | 每字节 `^ 0xFF` | script.dat / bgm.dat / se.dat / voice.dat |
| `flags & 0x00010000` | 32 位 ROL keystream | bmp.dat / chara.dat |

ROL 流密码的还原（这是整条管线最容易写错的一段，已验证正确）：

```js
const dwordCount = data.length >>> 2;
let key = (((dwordCount << ((dwordCount & 7) + 8)) >>> 0) ^ dwordCount) >>> 0;
for (let i = 0; i < dwordCount; i++) {
  const enc = data.readUInt32LE(i * 4);
  const dec = (enc ^ key) >>> 0;
  data.writeUInt32LE(dec, i * 4);
  const rot = dec % 24;                       // 注意：用解密后的值决定旋转位数
  key = rot === 0 ? key : (((key << rot) | (key >>> (32 - rot))) >>> 0);
}
// 尾部不足 4 字节的部分原样保留
```

### 2.2 执行

```bash
cd free-friend-remake
npm run unpack -- --input ../free_friend_Chs --out ./unpacked
# 只解剧本（调试 parser 时更快）
npm run unpack -- --input ../free_friend_Chs --out ./unpacked --only script.dat
```

产出 `unpacked/{script,bg,chara,bgm,se,voice}/…`。本作 49 个 `.s`、背景 40+、立绘 200+、语音 5000+。

---

## 3. 素材管线：BMP → PNG → 去黑底

### 3.1 批量转 PNG（`tools/convert-bmp.ps1`）

```bash
npm run assets:png        # → public/assets/{bg,chara,cg}/*.png
```

要点：

- 用 `System.Drawing.Bitmap` 直接 `Save(..., ImageFormat.Png)`，**不做任何缩放**（原版规格是硬约束，AI 超分会毁掉画风一致性）。
- 文件名保留原样（`bg03c.png` / `yui0207a.png`），因为剧本里引用的就是这个名字，改名会让 §4 的解析结果对不上。
- 背景本来就该是不透明的，不要 keying。

### 3.2 立绘去黑底（`tools/alpha-key.ps1`）

原版立绘是 24bit BMP，黑底 + 无 alpha，直接贴到背景上会有一圈黑框。处理策略：

1. 从**四条边缘向内泛洪**，把「与边缘连通的近黑像素」判为背景（用连通性而不是纯阈值，避免把角色头发/阴影里的深色掏空）。
2. 阈值取 `R,G,B` 都 < 24（本作实测安全线；换游戏先拿一张最深的立绘试）。
3. 泛洪边界做 1px 羽化，否则边缘会有锯齿。
4. **透明像素把 RGB 保留、只把 A 置 0**，这样后续缩放的边缘不会出现白边。

脚本里有一处 PowerShell 特有的坑，务必保留现在的写法：

```powershell
# ❌ 会报 "A parameter cannot be found that matches parameter name 'ref'"
$bmp.GetPixel($x, $y, [ref]$c)
# ✅ 用 [void] 调方法，再用 $c 读
[void]$bmp.GetPixel($x, $y, [ref]$c)
```

### 3.3 目录规范（后续所有代码都依赖它）

```text
public/assets/
├── bg/bgNNx.png            # 背景，800×600
├── chara/<id><nnnn><expr>.png  # 立绘；前 3 字符是角色 id（yui/kur/nis）
├── cg/ev_NN[_vM].png       # 事件 CG 与差分；_v 后缀代表差分
├── bgm/bgmNN.ogg
├── se/seNN.ogg
└── voice/<id><nnnn>.ogg    # 命名与剧本里的 voice 标记一一对应
```

---

## 4. 剧本格式：`.s` 的字节结构与 opcode 表

### 4.1 记录格式

- 小端 `u16 opcode` 开头，绝大多数记录是定长 8 字节（`0x08xx` 控制类）。
- 字符串记录为 `op(u16) + mode(u8) + len(u8) + payload`（`len` 定长）或 `op + mode + len + NUL 结尾`（`0x0400` 文本）。
- 文本里的换行是**全角 `＄`**，不是 `\n`。

### 4.2 opcode 映射（这是本作实测表，换游戏先用 `--report` 复核）

| opcode | 含义 | 解析要点 |
| --- | --- | --- |
| `0x0400` | 文本（对话 / 说话人） | 以全角 `＃` 开头的是**说话人**，设置到后续对话；正文里 `＄` → `\n` |
| `0x040F` | 背景 | `op+mode+len+filename` → `bg/<name>.png` |
| `0x0412` | 立绘 | `op+mode+len+filename`；**前 3 字符是角色 id**，坐标由 `0x0813/0x0814` 给出 |
| `0x0813` / `0x0814` | 立绘 x / y | `u32`，用来把像素坐标映射成 `left/center/right` |
| `0x080E` | 转场时长 | `u32` 毫秒，回填给上一条 bg/chara |
| `0x0822` | BGM | `op+flag+u32+len+name` → `bgm/<name>.ogg` |
| `0x0827` | 语音 | 记下 id，**挂到下一条 dialogue 上**（同一条文本前的 voice 才是它的） |
| `0x0828` | SE | → `se/<name>.ogg` |
| `0x0402` | 跳转 | payload 以 `.s` 结尾 → `jump` 到该场景 |
| `0x080C` | 行号/事件号 | 跳过 8 字节 |
| `0x0816` `0x0811` `0x0429` `0x0423` `0x0401` | 其他控制 | 按长度跳过（4 或 8 字节） |
| `0x00CD` | 等待点击 | 跳过 1 字节 |
| 其他 `0x08xx` | 未知控制 | **一律跳 8 字节**，不要报警 |
| 其他未知 | — | 记进 `--report`，跳 1 字节重同步 |

### 4.3 分支从哪来

本作的「选项」不是独立的 opcode，而是**一个场景里出现多条 `jump`**。所以：

- parser 只负责输出 `jump` 列表（`jumps: string[]`）。
- 选项 UI 在**运行时层**合成（`src/data/realData.ts`）：某个场景 `jumps.length > 1` 时，把 `jumps` 改写成一条 `choice` 命令，选项文案取目标场景的章节标题。

```ts
// src/data/realData.ts —— 多目标 jump → choice
const options: ChoiceOption[] = targets.map((t, i) => ({
  id: `${sceneId}_opt${i}`,
  label_zh: chapterOf(t).title_zh,
  label_jp: chapterOf(t).title_jp,
  next: t,
}));
```

这样做的好处：换游戏时分支逻辑零改动，只要章节标题表对得上。

### 4.4 输出与自检

```bash
npm run convert -- --in ./unpacked/script --out ./src/data/real/scenes --report ./parse-report.txt
```

`parse-report.txt` 里 `unknown` 段落应为空或只有个位数；**出现几十条未知 opcode 就说明换游戏的格式变了**，先补 §4.2 的表再往下走。

### 4.5 ⚠ §4.1 / §4.2 只对「上一部游戏」有效——先重推格式（Cure Girl 实测流程）

§4.1 与 §4.2 是 **frifure 那一作的实测结论**，不是引擎通律。Cure Girl（Innocent Grey）的 `.s` 完全是另一套字节结构：**u8 opcode + u8 长度**，不是 u16。照抄 §4.2 会得到「每条记录都错位、满屏未知 op」的死局。

换作时先花 45 分钟重推记录格式，顺序不要跳：

```bash
# ① 先摸字节：找一条能肉眼认出的文本记录
node tools/probe-ops.mjs --file build/<game>/plain/jp/0619.s --from 0 --to 400
# ② 全量频次：谁出现最多、长度是否恒定
node tools/parse-igscript.mjs --in build/<game>/plain/jp --encoding cp932 --stats --out build/<game>/json/jp
# ③ 未知 op 的候选布局（内容判据：后面那串字节像不像文本）
node tools/learn-ops.mjs --in build/<game>/plain/jp --encoding cp932
# ④ 剥洋葱式自动修复（默认只打印不写盘，满意了再加 --apply）
node tools/repair-ops.mjs --in build/<game>/plain/jp --encoding cp932 --epochs 20
```

判定标准只有一个：**`tailDirty = 0`**（413 个文件全部恰好走到 EOF）。指令总数、op 频次、对白条数都只是辅助锚点，可以被「看起来合理」的错误解析伪造；只有「每个文件都精确贴合到文件末尾」骗不了人。

### 4.6 文本记录有两种合法布局，两种都要认

这是 Cure Girl 上花时间最多的一处，下一个作大概率也会遇到：

| 布局 | 形态 | 总长 | 例子 |
| --- | --- | --- | --- |
| **A** | `[op][len][…定长头…][strlen]` + 文本 | `len + strlen` | `00 04 00 24` + 36 字节对白（`len`=4，strlen 在 payload[1]） |
| **B** | `[op][strlen]` + 文本 | `2 + strlen` | `78 82` + 130 字节（`0x78` 的**第二个字节就是长度**，没有定长头） |

铁律：

- **`len` 只覆盖定长头，不含尾随文本。** 误以为「len 含文本」→ 每条字符串记录少跳 strlen 字节 → 级联漂移，且往往仍能凑巧走到 EOF，看起来「解析成功」。
- strlen 的位置随 op 变：多数在定长头**最后一个字节**（`0x00` 是 payload[1]，`0x28` 是 payload[5]），少数走布局 B。
- 判据：strlen 声明的 k 个字节必须**全部像文本**（ASCII 可见字符 / 合法双字节字），允许 k 之后是 `0x00` 补齐。
- 布局 A 与 B 冲突时，让「文本恰好填满 strlen」和「落点像一条已知指令」两个信号投票（见 `tryGenericText()`），别用单一条件硬判。

### 4.7 说话人标记必须按字节判，不能按解码后的字符判

同一字节对 `0x81 0x94` 在两种编码下解出完全不同的字符：

| 字节 | CP932 解出 | GBK 解出 |
| --- | --- | --- |
| `81 94` | `＃`（全角井号） | `仈` |
| `81 95` | `＆` | `仌` |

所以「文本以 `＃` 开头就是说话人」只对日文版成立。中文版里说话人记录会被当成一句正文，直接污染对白（Cure Girl 实测：中文侧凭空多出 13 条/文件，中日对白配对率从 99% 掉到 65%）。

正确写法：**在解析层保留原始字节**（`rec.raw`），判定用 `raw[0] === 0x81 && raw[1] === 0x94`，再 `decodeStr(raw)` 出名字。同理，任何「标记字符」（换行、分页、注音）都要按字节定义。

### 4.8 两个语言版本互为结构真值（最强的对拍工具）

同一部游戏的日文原版与汉化版，是**同一份剧本的两种编码**，逻辑指令序列必须逐条同构。这给了一个免费的、客观的解析正确性预言机：

```bash
node tools/parse-igscript.mjs --in build/cure/plain/jp --encoding cp932 --side jp --raw --out build/cure/raw/jp
node tools/parse-igscript.mjs --in build/cure/plain/cn --encoding gbk  --side cn --raw --out build/cure/raw/cn
node tools/align-check.mjs
```

输出的「对齐文件数 / 指令级一致率」就是**解析正确率的下界**，比任何肉眼看几段文本都可靠。Cure Girl 实测：409/413 文件逐条一致、98.42% 指令级一致；剩下的 4 个文件（`0000_00` `k03` `0620_99` `i08`）各有专属记录类型（`0x78` / `0x5c` / `0xb5`）未解，且都只出现在少数特殊脚本里——这比「所有文件都报了 unknown」更容易分清主次。

用法要点：

- 两边**都要**先解析成 raw（`--raw`），比较 `(op, len, off)` 三元组，任一项不同即失配。
- 失配点在文件里的位置就是 bug 的位置：分歧越靠后，说明前面的解析越对。
- 修完之后**必须重跑**这个检查，一致率不升就是改错了。

### 4.9 VM 控制流：跳转、条件和「选项其实指向文件内偏移」

§4.3 只说「分支从哪来」，这一节是 **Cure Girl 实测的控制流全貌**，换作时按同样的方法重新推一遍。

**1）这不是「一条一条播到底」的线性脚本，而是一台小虚拟机。**

- `0x04` / `0x05` = 变量写/加（`flag_set` / `flag_add`），带 `value`；
- `0x0d` = 无条件跳转（`jmp`），payload 6 字节，目标偏移在 `+2`；
- `0x06` / `0x08` / `0x09` = 条件跳转，payload 14 字节，目标偏移在 `+10`；
- `0x1b/0x1c/0x1d` = 选项段落 begin/end/add（`sel_beg` / `sel_end` / `sel_add`）；
- `0x21` = `mark_end`，**多数出现在文件第一条**，语义是「本文件是结局」，不是「执行到这里就结局」；
- `0x02` = 跳到别的脚本（`jmp_script`），这才是跨文件边。

**2）选项的目标 100% 是「同文件内的字节偏移」，不是场景名也不是指令序号。**

Cure Girl 实测 106 处 choice / 225 个选项，全部落在同文件内。所以：

```js
// 先建立 off → 命令下标 的映射，再把 target 换算成下标
const byOff = new Map(cmds.map((c, i) => [c.off, i]));
const resolve = (t) => { for (let i = 0; i < cmds.length; i++) if (cmds[i].off >= t) return i; return cmds.length; };
```

**3）炸场景 vs 升级引擎，选后者。**

把每个 choice 展开成独立场景听着简单，结果是把 106 处分支炸成 ~600 个场景：流程图不可读，而且**没法表达「选项之后还会跳回主线」**。正确做法是让播放器带指令指针：

- `1 个 .s = 1 个场景`（413 个），场景内用 `jmp { to, condition }` 表达文件内跳转；
- 选项用 `nextCommandIndex` 指向同场景的下标；
- 播放器 `selectChoice` 命中也走「同场景 + 起始下标」而不是换场景。

**4）没有跳转、也没有结局标记的场景要兜底。**

Cure Girl 有 12 个场景既无跨文件跳转也无结局标记（多半是给引擎顺序推进用的）。兜底规则：接「同前缀、同后缀、编号更大的下一个场景」，例如 `0000_00 → 0000_01`。

**5）纯跳转场景要链式跟随。**

`0000_00` 只有 VM 初始化 + 设说话人，没有任何文本命令；引擎顺序落到 `0000_01` 才有内容。所以 `jumpToScene` 不能只跳一次：

```ts
for (let hops = 0; hops < 32; hops++) {
  const result = executeUntilInteractive(scene, startIndex, flags);
  if (result.nextSceneJump && !result.dialogue && !result.choice && !result.ending) {
    // 纯跳转：继续跳，但保留视觉状态
    scene = sceneMap.get(result.nextSceneJump.sceneId)!;
    startIndex = 0; continue;
  }
  set(result); return;
}
```

---

## 5. 数据层：结构化剧本的长什么样

### 5.1 Scene

```jsonc
{
  "id": "0200",
  "chapter": { "id": "0200", "title_jp": "脅迫編・写真の後", "title_zh": "胁迫篇・照片之后", "route": "c" },
  "commands": [ /* ... */ ]
}
```

`route` 取值 `common | a | b | c | d`，本作分别对应 共通 / 教师篇 / 关系篇 / 胁迫篇 / 堕落篇（章节表在 `src/data/real/chapters.json`）。

### 5.2 Command 联合类型

```ts
type Command =
  | { type: 'dialogue'; speaker_jp: string; speaker_zh: string; text_jp: string; text_zh: string; voice?: string; id: string }
  | { type: 'bg'; asset: string; transition: 'fade' | 'cut'; durationMs: number }
  | { type: 'chara'; charaId: string; sprite: string; position: 'left'|'center'|'right'|'far_left'|'far_right'; transition: 'fade'; durationMs: number }
  | { type: 'bgm'; asset: string; loop: boolean; fadeInMs?: number }
  | { type: 'se'; asset: string }
  | { type: 'jump'; targetSceneId: string }
  | { type: 'choice'; options: ChoiceOption[] }   // 运行时合成
  | { type: 'end' };
```

**双语字段分离**是这套设计的关键：`text_jp` / `text_zh` 永远两条并存，显示层再决定渲染哪一条（§7.2）。

### 5.3 四张配套索引

| 文件 | 作用 | 生成者 |
| --- | --- | --- |
| `src/data/real/index.json` | 场景 id → 章节、jumps、结束标记 | `build-real-data.mjs` |
| `src/data/real/chapters.json` | 章节标题（中日）+ route | 手工维护（换游戏必改） |
| `src/data/real/flowchart.json` | 节点 + 边（点位在运行时算） | `build-real-data.mjs` |
| `src/data/real/gallery.json` | CG 分组、差分数量、BGM 列表 | `build-real-data.mjs` |

```bash
npm run data      # 依赖 scenes/ 已生成，重跑幂等（本作 49 场景 / 4 分支点 / 7 结局）
```

---

## 6. 中日双语对齐管线

### 6.1 为什么要单独一条管线

中文译版和 JP 原版的 `.s` **场景 id 完全一致、对话顺序也一致**，只有文本内容和编码不同。所以对齐不需要 AI 或模糊匹配，按 `(sceneId, dialogue 序号)` 直接配对即可。

```bash
npm run jp            # 解 JP 原始 pack（Shift-JIS）→ unpacked_jp/script/*.s
npm run translations  # unpacked_jp + unpacked 配对 → src/data/real/translations/<scene>.json
```

本作实测：**7867 条对话成功配对**，未匹配 0（出现未匹配通常是某版多了/少了一句「」空行，需要在 `build-translations.mjs` 里加容错跳过）。

### 6.2 translation 文件结构（也是后续翻译团队的输入格式）

```jsonc
{
  "scene": "0010",
  "lines": [
    { "id": "0010_0003", "speaker_jp": "結依", "speaker_zh": "结依", "text_jp": "……", "text_zh": "……", "voice": "voice/yui0001.ogg" }
  ]
}
```

- `id` 与场景内命令 id 一一对应，**不要重排、不要删行**，否则重建时会错位。
- 想替换成人工精翻：只改 `text_zh` 字段，然后 `npm run data` 重新合并即可，`scenes/*.json` 会被重写。

---

## 7. 播放器实现（React + Pixi 架构）

### 7.1 分层

```text
App.tsx                 屏幕路由：title ⇄ playing，全局键盘/滚轮
├── stage/AdvStage.tsx  Pixi 舞台：bg 层 + chara 层（每人一个 Sprite + ticker 做 crossfade/tween）
├── components/TextWindow.tsx   双语对话框、逐字打字机、说话人气泡
├── components/ChoicePanel.tsx  选项按钮（双语两行）
├── components/BacklogModal.tsx 历史回看 + 语音重播
├── components/SaveLoadModal.tsx 3 页 × 6 槽，缩略图取 canvas.toDataURL
├── components/FlowchartModal.tsx react-flow 节点树 + 拖拽缩放 + 解锁状态
├── components/GalleryModal.tsx  CG 差分循环 + BGM 播放器
└── components/ConfigModal.tsx   音量/字号速度/语言模式/一键解锁
```

状态全在 `src/store/useGameStore.ts`（Zustand），关键 action：`startNewGame` / `advance` / `applyCommand` / `jumpToScene` / `saveToSlot` / `loadFromSlot` / `setLanguageMode` / `toggleSkip` / `toggleAuto` / `updateConfig`。

### 7.2 双语渲染规则

```ts
// 三种模式，跑同一个 component
type LanguageMode = 'bilingual_zh_top' | 'bilingual_jp_top' | 'zh_only' | 'jp_only';
```

- 双语模式：中文 22px / 日文 18px，两行之间 2px 分隔细线，**总行数超过 4 行时整体降 1px 字号**（中文长句比日文宽 1.3 倍，这是溢出的主因）。
- `jp_only` 时说话人取 `speaker_jp`，其余取 `speaker_zh`。
- 语音永远播日文原声（译版没有语音），所以 `voice` 字段只从 JP 侧来。

### 7.3 舞台与缩放

- Pixi `Application` 固定 800×600，CSS 用 `object-fit: contain` 语义等比缩放到窗口，四周留 `letterbox`；**不做非等比拉伸**。
- 立绘切换：新 Sprite 从 `alpha=0` 淡入 260ms，旧的淡出后发现队列删掉；位移用 `position` 映射（`far_left`…`far_right` 五个档位，源自 `0x0813` 的像素 x）。
- 转场时长来自 `0x080E`，做 `clamp(120, 3000)`，避免原版个别 0 值导致瞬切。

### 7.4 Flowchart 布局（本作 49 节点）

初版把 49 个节点全展开成一棵树，`fitView` 后字号只有 4px，完全不可读。最终方案是**按 route 分栏 + route 内按场景 id 分列**：

```ts
// tools/build-real-data.mjs 与 realData.ts 共享的常量
const ROWS_PER_COL = 8;   // 每条路线一列最多 8 个节点，超出换下一列
const COL_W = 236;        // 列宽
const ROW_H = 104;        // 行距
const LANE_GAP = 56;      // 路线之间的间隔
```

两个 react-flow 具体坑：

1. **筛选后不重新 fitView**：给容器 `div` 加 `key={routeFilter}` 强制重挂载，`fitView` 才会按新节点集重算。
2. 边默认 `smoothstep` + `animated`，已解锁实线、未解锁虚线 + 半透明 + 节点显示 `?`。

**节点数上到三位数时（Cure Girl 413 个节点）上述布局会失效**：按 BFS 深度铺列会把所有节点压成一条几万像素宽的横带，`fitView` 把它缩到 0.07x，字全糊。实测可行的做法：

- **分列依据换成「场景 id 前缀族」**（`0618/0620… → 06`、`i01 → i`、`dk/dm/dr` 各自一列），族内按 id 顺序向下排；
- **一列最多 12 行**，排满就折到下一列 —— 最终约 42 列 × 12 行（14360×1620 画布），横向像路线图；
- **节点数 > 80 就不要 `fitView`**，改成 `fitView={nodes.length <= 80}` + `defaultViewport={{ x: 24, y: 24, zoom: 0.5 }}`，`minZoom` 放到 `0.08`，让用户用 MiniMap/滚轮自己看局部；
- 节点文案里的章节名用 `chapters[prefix]` 拼，未解锁一律显示 `???`（否则整张图等于剧透）。

### 7.5 大图渲染性能（413 节点 / 3614 边，实测）

Cure Girl 的流程图一打开就卡、拖拽只有 25fps。用无头 Edge + CDP 逐项 A/B 定位到四层成本，按收益从大到小：

| 措施 | 实测收益（无头 Edge，软件渲染） |
| --- | --- |
| **连线改画进一张 `<canvas>`**，放进 `<ViewportPortal>` 跟随视图 transform | 拖拽 29.2ms/帧 → **4.2ms/帧**；DOM 17422 → 2964；`<path>` 7232 → 4 |
| 模态框打开时 `app.ticker.stop()` 停 Pixi | 消除全屏 `backdrop-filter` 与 WebGL 画布的双层合成 |
| `.modal-backdrop:has(.flowchart-panel) { backdrop-filter: none }` | 去掉每帧全屏重模糊 |
| 节点组件 `memo` + 已读集合 Set 化（原来每个节点 `keys.some(k => k.startsWith(...))`） | 打开时长任务 256ms → 0 |

要点：

- **`onlyRenderVisibleElements` 是把双刃剑**：它让首帧只挂 80 个节点，但每帧都要重算可见集合，拖拽稳定多花约 25ms。除非节点上万，不要长期开着。
- **连线不要用 `<Edge>` 组件堆**：内置边会为每条边额外渲染一条 20px 透明命中路径（3614 边 = 7228 个 path）。自绘 canvas 后连线数量对帧率几乎无影响。
- **默认只画「走过的路」**：全量 3614 条边在 42 列宽图上必然糊成一团，默认过滤成「两端都已解锁 + 当前节点出口」，另给一个「显示全部连线」开关。
- **canvas 的坐标空间**：放进 `<ViewportPortal>` 后，canvas 用 flow 坐标定位（`left/top/width/height` 取自节点包围盒），分辨率取 0.5x 省显存，缩放由父层 CSS transform 承担，**拖拽不需要重绘**。
- **portal 里的 ref 首次 effect 拿不到**：`ViewportPortal` 子节点要等 React Flow 初始化后才挂载，绘制函数要用 `requestAnimationFrame` 重试若干次。
- 停/启 ticker 的判据：`activeModal !== 'none'`。`activeModal` 的「关闭」值是字符串 `'none'`，用 `Boolean(activeModal)` 会把舞台永久停在第一帧（表现为关掉模态框后背景全黑）。

### 7.6 存档

- `localStorage` 前缀 `furifure:save:<page>:<slot>`，`config` / `readMarks` / `endings` 各自独立键。
- 缩略图：`canvas → 320×240 临时 canvas → toDataURL('image/jpeg', 0.7)`，约 10KB/槽。
- 存档内容包含 `flags`（好感度/路线标记）与 `sceneId + commandIndex`，所以**从 Flowchart 点击任意已解锁节点跳转**时，直接 `startNewGame(sceneId, node.initialFlags)` 就能复现当时的分支状态。

---

## 8. 验证闭环（没有这一步的移植都不可信）

### 8.1 三层验证

| 层 | 手段 | 判据 |
| --- | --- | --- |
| 数据 | `parse-report.txt` + `npm run data` 的统计 | unknown 个位数；场景/分支/结局数与原版一致 |
| 画面 | Vite preview + 无头 Edge CDP 截图 | `shots/*.png` 里 bg/立绘/双语文本都在位 |
| 打包 | `npm run verify:package` | 10/10（index、bundle 中文字符串、bg/chara/bgm/voice、OGG Range 206、SPA 兜底） |

### 8.2 截图脚本与调试深链

```bash
npm run preview -- --port 5199           # 或 npm run build && npx vite preview --port 5199

# 普通截图
node tools/cdp-shot.mjs "http://localhost:5199/" shots/title.png 3500
# 直接进某场景第 N 句（ff = 同步推进次数）
node tools/cdp-shot.mjs "http://localhost:5199/?scene=0010&ff=12" shots/line.png 4000
# 打开某个模态框
node tools/cdp-shot.mjs "http://localhost:5199/?modal=flowchart" shots/flow.png 3000
# 在页面里先执行一段 JS 再截图（点按钮、派发事件）
node tools/cdp-shot.mjs "http://localhost:5199/" shots/x.png 3000 "document.querySelectorAll('.save-card')[0].click()"
```

App 里的调试深链（生产包也生效，方便远程排查）：

```ts
// src/App.tsx
?scene=<id>    立即 startNewGame(id)
?ff=<n>        同步 advance n 次（遇选项停）
?modal=<name>  flowchart | gallery | config | save | load | backlog
?skip=1        开快进（含未读）
```

`cdp-shot.mjs` 的要点：`--headless=new` 启动 Edge/Chrome，用 `--remote-debugging-port` 连 CDP，监听 `Runtime.consoleAPICalled` 与 `Network.responseReceived`（**404 一定要打出来**，本作曾因 favicon 之外的一个 404 导致贴图静默失败）。截图前 `Page.captureScreenshot` 要等 3–4 秒让 Pixi 首帧与字体就绪。

**PowerShell 调 native 的空参数坑**：`node tools/cdp-attach.mjs 9411 out.png "" "$js"` 里的 `""` 会被 PowerShell 丢掉，导致 js 被当成 urlFilter。传一个非空占位（如 `"127.0.0.1"`）。

---

## 9. 换一部游戏：执行清单

### 9.1 标准命令流

```bash
cd adv-porting-kit
npm install
# 1) 用对应引擎适配器解包并产出 src/data/real/scenes/*.json（见 tools/adapters/<engine>/）
# 2) 按 src/data/real/meta.json 的 assetPipeline 预处理素材：
npm run assets:prepare -- --in "<解包素材目录>" --out public/assets
# 3) 跑通用后处理（文本净化 → 双语统计 → 生成 index/flowchart/gallery → 素材 404 扫描）：
npm run post:all
# 4) 构建预览与打包：
npm run build && npm run preview -- --port 5199
npm run package -- --out "<目标目录>" --name "<游戏名>"
```

> ⚠ 换作解析二进制脚本前，务必先用 `probe-ops` / `--report` / `--stats` 核验字节格式，确保所有文件 `tailDirty = 0`，再跑 `npm run post:all`。

### 9.2 换作清单（`src/` 零改动）

| # | 位置 | 改什么 |
| --- | --- | --- |
| 1 | `tools/adapters/<engine>/` | 选对应引擎适配器（`packdat` / `ig-iga` / `nexas` 或新建目录），只负责解包与转标准 `SceneScript` JSON；IG/Noesis 系先重推 `ops-table.json` |
| 2 | `src/data/real/meta.json` | **单一配置入口**：填写 `gameId`（存储前缀）、`title_zh/title_jp/subtitle/footer`、`resolution`（自动驱动 Pixi 与 CSS 比例）、`startSceneId`、`titleBg`、`flowchartTheme`、`cgPattern`、`routes`、`characters`（自动驱动语音静音表）、`assetPipeline`、`bgmLoops` |
| 3 | `src/data/real/chapters.json` | 可选：覆盖各场景的中日标题、简介与 `route` 归属 |
| 4 | `npm run package` 参数 | 传 `--out "<目标目录>" --name "<游戏名>"` |

### 9.3 换作后绝对不需要改的部分（直接复用）

- **`src/` 全部源码**：`realData.ts`、`types/script.ts`、`store/useGameStore.ts`、`stage/AdvStage.tsx`、`engine/audioManager.ts`、`components/*`、`styles/*`（均已由 `meta.json` 驱动）
- `electron/main.cjs` + `electron/server.cjs`（固定本地端口 + `/api/storage/*` 根目录 `save/` 存档）
- `tools/pipeline/*`（通用后处理）、`tools/media/prepare-assets.mjs`、`tools/release/*`（打包、签名、截图、自检）

---

## 10. 坑表（按症状查）

| 症状 | 根因 | 修法 |
| --- | --- | --- |
| 启动后黑屏、只有字幕 | 开场几条命令本来就没有 bg（数据如此） | 加章节卡（SCENE 标题）+ 舞台深色渐变，让「无图」看起来是设计 |
| 立绘一圈黑边 | BMP 无 alpha | §3.2 泛洪 keying（不要用纯阈值） |
| 贴图 404 但控制台没红字 | 资源路径大小写/扩展名不匹配（`.bmp` vs `.png`） | parser 统一 `--ext png`；日志里打印每个 texture 的加载结果 |
| 中文变乱码 `锟斤拷` | 用 GBK 读 UTF-8 文件再写回 → 双重编码 | 读写文件一律显式 UTF-8（`UTF8Encoding($false)` 或编辑器工具），别用 `Get-Content`/`Set-Content` 默认编码 |
| PowerShell 报 `parameter name 'ref'` | `GetPixel(x,y,[ref]$c)` 绑定失败 | `[void]$bmp.GetPixel(...)` 再读 `$c` |
| `node ... ""` 参数丢失 | PowerShell 吞空字符串 | 传非空占位 |
| 从 shell 启动 exe 后卡住不返回 | 子进程继承了父进程的 stdout 管道句柄 | 启动器里重定向子进程 stdout/stderr 到文件 |
| 双击 exe 无任何反应（无日志） | ①运行时被命名成 `electron.exe` → `isPackaged=false` → Chromium abort（`exit -36861`）；②Chromium 子进程沙箱失败（`exit -2147483645` = `0x80000003`），发生在 `main.cjs` 之前；③继承了 `ELECTRON_RUN_AS_NODE=1` → 退化成纯 Node | ①运行时改名 `furifure-runtime.exe`；②外层启动器补 `--no-sandbox --disable-gpu-sandbox`；③启动器 `EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE")` |
| 打包脚本跑完存档没了 | 清旧产物时把 `data/` 删了 | 清理时 `if (entry.name === 'data') continue` |
| Flowchart 字小到看不清 | 全节点一次性 fitView | §7.4 分栏 + `ROWS_PER_COL` |
| Flowchart 筛选后缩放不重算 | react-flow 只在挂载时 fitView | 容器 `key={routeFilter}` |
| 音频不能拖动进度 | 静态服务器没实现 Range | `server.cjs` 返回 206 + `Content-Range`，`416` 处理越界 |
| 存档缩略图空白 | `toDataURL` 在 WebGL canvas 上返回空白（未 `preserveDrawingBuffer`） | 用 Pixi `renderer.extract` 或让 canvas 每帧后合成到 2D canvas 再截 |
| 汉化长句溢出框 | 中文比日文宽 | 双语模式降字号 + 最多 4 行 + `text-overflow` 兜底 |

### 10.1 剧本解析专项（Cure Girl 实测新增，换作时优先看这张）

| 症状 | 根因 | 修法 |
| --- | --- | --- |
| `RangeError [ERR_ENCODING_NOT_SUPPORTED]: The "cp932" encoding is not supported` | Node 22 是 **small-icu**，`TextDecoder` 只认 utf-8 | 用 `tools/gen-codepage.ps1` 预生成 `cp932.json` / `gbk.json`，解析器里自己查表解码（§1.2） |
| 日文全成 `���c�N���~`、每字退化成 3 个替换符 | ①没查表；②查表但 JSON 键是**十六进制字符串**，用数字下标变十进制键永远查不到 | `new Map(Object.entries(T).map(([k,v])=>[parseInt(k,16),v]))` 后 `TABLE.get((b<<8)\|t)` |
| `.mjs` 报 `SyntaxError: Invalid or unexpected token`，错误行首有隐形字符 | PowerShell 5.1 的 `Set-Content -Encoding UTF8` **写 BOM** | 改文件一律 `[System.IO.File]::WriteAllText($p,$c,(New-Object System.Text.UTF8Encoding($false)))`，改完 `node --check` |
| PS 报 `Cannot convert value "..." to type "System.Char"` | `.Replace('"','\"')` 命中了 `(char,char)` 重载 | 别在 PowerShell 里做「转义型」批量替换，改用 `edit` 工具或 node 脚本 |
| 指令数/对白数看着正常，但剧情内容对不上、跨文件乱序 | 误以为 `len` 含尾随文本 → 每条字符串记录少跳 strlen 字节，级联漂移；常常仍能凑巧走到 EOF | **总长 = len + strlen**；唯一验收是 `tailDirty = 0`（§4.6） |
| 中文版说话人变成一句正文，对白凭空多出十几条/文件 | 用解码后的 `＃` 判说话人；GBK 下同一字节对 `81 94` 解成 `仈` | 按**原始字节** `81 94` 判（§4.7） |
| 中文版与日文版对不齐，单独测又都「成功」 | 两侧解析各自漂移 | 跑 `tools/align-check.mjs`，一致率是解析正确率的下界（§4.8） |
| `spawnSync` / `exec` 抓子进程输出报 EPERM | Windows 沙箱禁止子进程走命名管道 | 拆成两条命令分别跑，或让脚本只读已生成的 JSON |
| `ReferenceError: i is not defined` | 在 `for (let i…)` 外面定义的闭包读不到 `i` | 用外层可变变量（`curSrc`）在每个循环体首行赋值 |
| 自动修复工具「修好了一批 op」但整体质量没变 | 打分把「把 op 注册进表」本身算作加分 → 假修复（把文本首字节当 op 收编） | 只信 `align-check` 与 `tailDirty`；`repair-ops.mjs` 默认不写盘，必须人工复核再加 `--apply` |
| 手工维护 opcode 表后整表错位、对白数腰斩 | 键写成十进制（`12` 当成了 0x12） | 键一律 `0xNN` 十六进制字符串；`parseInt(k,16)` 加载 |
| 未知 op 用「跳 1 字节重同步」硬试（§4.2 的老建议） | 一旦有一条布局猜错，后面全崩且无法自愈 | 现代做法：未知 op **按 length 不透明推进**（绝不漂移）+ 记报告 + 用 §4.8 对拍定位，不要盲目重同步 |

### 10.2 引擎 / 数据 / 打包专项（Cure Girl 换作时新增）

| 症状 | 根因 | 修法 |
| --- | --- | --- |
| 每条命令的偏移全是 `0`，选项怎么都链不上 | 把「当前指令偏移」写成了循环外的常量，或读了不存在的字段（`r._off` 真实名字是 `r.off`） | 循环里 `curOff = r.off ?? 0`，emit 时写 `c.off = curOff`；先 `console.log(raw[0])` 确认字段名 |
| `jmp` / `flag_set` 的 `to`、`value` 全是 `0` 或 `NaN` | `ops-table.json` 的字段表和实测长度不符，`decodeOne` 走了 `specFail` 分支提前返回，`rec.args` 是 `undefined` | `decodeOne` 成功路径先把固定头存成 `rec.payload = buf.subarray(off + 2, off + len)`，VM 指令一律**从 payload 手解**（`readUInt16LE(0)` / `readInt32LE(2)` / `readUInt32LE(10)`）并加长度守卫，不要信字段表 |
| 一进某个章节就立刻「结局」 | `0x21 mark_end` 被当成执行到即结局，但它多数出现在**文件第一条**，是「本文件是结局」的声明 | `0x21` 在播放器里当 no-op 丢弃 |
| 进入某场景是黑屏、也没有下一句 | 场景只有 VM 指令/设说话人，没有文本命令，内容在下一个文件里 | `jumpToScene` 支持**跳转链**（无 dialogue/choice/ending 且有 `nextSceneJump` 时继续跳，上限 32 跳）；无跳转无结局的场景补「同前缀下一个场景」的兜底 `jump` |
| 选项点下去画面变了但剧情没往下走 | 选项目标被当成场景名，实际是**同文件内字节偏移** | 建 `off → 下标` 映射再换算；`selectChoice` 用 `jumpToScene(当前场景, flags, { startCommandIndex, keepVisual: true })` |
| 流程图 413 个节点挤成一条横带，字都看不清 | 按 BFS 深度铺列 + `fitView` 一次性缩到 0.07x | 按场景 id 前缀族分列（每列最多 12 行），并给 `defaultViewport={{ zoom: 0.5 }}`；节点数 > 80 时不要 `fitView` |
| 路线过滤标签是上一部游戏的（教师篇/关系篇…），点开全是空 | `ROUTE_LABELS` 和「场景 route 全写 `common`」都是上个作品留下的 | 用场景 id 前缀判路线（`m*/k*/r*/d*`），标签同步改成本作实际分支，并在 `build-*.mjs` 里统一 `routeFor(id)` |
| `npm run build` 报 `spawn EPERM`，或 `remove ...\Temp\esbuild-xxx: Access is denied` | 沙箱禁止子进程走命名管道；esbuild 又要写 `%TEMP%` | 用**提权执行**（`danger-full-access`）并把 `TEMP`/`TMP` 指到工作区内（`$env:TEMP=<repo>\.tmp`） |
| `verify-package.mjs` 报「立绘/BGM/中文脚本」失败，但产物明明是好的 | 自检脚本里写死了上一部游戏的文件名和一句台词 | 探针要**从打包目录实际存在的文件取样**（扫 `dist/assets/bg`、`chara`、`bgm` 取第一个），中文探针用界面稳定文案（如「开始游戏」） |
| 打包脚本把产物打进了上一部游戏的目录 | `package-win.mjs` 的默认 `--out` / `--name` 是上个作品 | 显式传参：`node tools/package-win.mjs --out "<新目录>" --name "<新名字>"` |
| 流程图一进就卡、拖拽只有 25fps | 每个场景都走 `<Edge>` 组件（3614 条边 = 3614 个 `<path>` + 3614 条命中路径），外加全屏 `backdrop-filter` 与后台仍在 60fps 重绘的 Pixi | 连线自绘到一张 `<canvas>`（放进 `ViewportPortal`），模态框打开时 `ticker.stop()`，`.modal-backdrop:has(.flowchart-panel)` 关掉模糊，节点 `memo`、已读集合 Set 化 —— 详见 §7.5 |
| 关掉流程图/CG 模态框后舞台变全黑 | 用 `Boolean(activeModal)` 判「模态框是否打开」，而关闭值是字符串 `'none'`（真值），结果 ticker 永远停着 | 判据写成 `activeModal !== 'none'` |
| 每次双击 exe 都弹「Windows 已保护你的电脑」或关掉 SmartScreen 后又弹「打开文件 - 安全警告（来自 Internet 的文件）」 | 1) 文件带 `Zone.Identifier`（MOTW）；2) 更隐蔽的坑：**所在目录被 AI 沙箱/工具打了 `Mandatory Label\Low Mandatory Level:(OI)(CI)(NW)`（低完整性标签）**，Windows `MapUrlToZone` 会把所有低完整性文件强制判成 Zone 3（Internet），哪怕清了 MOTW 且本机签名 `Valid` 也照弹 | 先用 `icacls "<目录>"` 排查是否有 `Low Mandatory Level`：把游戏文件夹**复制**（不要同盘剪切，避免带走旧 ACL）到普通目录（如 `D:\Games\`），或对游戏目录执行 `icacls "<游戏目录>" /setintegritylevel "(OI)(CI)M" /T` 恢复标准完整性；再清 MOTW（`Unblock-File`）与按需自签名 |
| 自写的 `.ps1` 一跑就 `ParserError: The string is missing the terminator` / 中文全变乱码 | PowerShell 5.1 按 **ANSI(GBK)** 读无 BOM 的 `.ps1`，UTF-8 中文被拆成非法字节 | 用 `write` 写完后补 BOM：`node -e "fs.writeFileSync(p,'\uFEFF'+s,'utf8')"`；或 `[System.IO.File]::WriteAllText(p, s, (New-Object System.Text.UTF8Encoding($true)))` |
| 每次重开游戏，设置 / 存档 / 已读 / CG 解锁全部清空 | `main.cjs` 调 `startServer(ROOT)` 绑定了随机端口 `port: 0`，每次重启 Origin 变化导致 `localStorage` 为空 | 现已改为双保险：`main.cjs` 按目录名哈希固定本地端口 + `server.cjs` 提供 `/api/storage/{saves,config,progress}` 把明文 JSON 原子落盘到游戏根目录 `save/`（见 §15） |
| 长音效（如手机铃声）音量调不动，且推进剧情/回标题也不停 | `audioManager.playSe()` 直接 `new Audio()` 播完即丢，未追踪实例也无 `stopSe()` | `audioManager` 用 `seEls` 追踪全部播放中 SE，`setVolumes()` 实时同步音量；新增 `stopSe()` 并在 `advance / jumpToScene / returnToTitle` 同时调用 `stopVoice()` + `stopSe()` |
| 两位角色立绘完全叠在同一位置，或快进后残留「幽灵立绘」 | 解析器常把同场多位角色标成同一槽位（如两个 `center` 或两个 `right`）；异步 `resolveTexture().then()` 缺少取消标志 | `AdvStage` 渲染前按 `position` 分组，同槽 2 人自动展开到舞台 `30% / 70%`（3 人+ 均分 `20%–80%`）；异步加载加 `cancelled` 清理标志 |
| 按 `Ctrl` 开关快进时反复弹出「本章标题」卡 | `sceneIntro` 的 `useEffect` 依赖数组带了 `isSkip`，关快进（`true → false`）重跑触发了标题卡；`keydown` 未防 `e.repeat` | 依赖收窄为 `[screen, currentSceneId]`，另拆独立 `useEffect` 在 `isSkip` 为真时清标题卡；`Ctrl/S/A` 加 `!e.repeat` |
| 「允许跳过未读文本」设置无效；Skip 很慢或在「瞬间显示」下卡死 | `executeUntilInteractive` 先把 `readCommands[id] = true` 才查已读，导致 `isCurrentCommandRead()` 恒为真；Skip 写死 `65ms` 且依赖缺 `dialogue.id`，每句还同步序列化全量已读表 | 写入 `readCommands` 前先记 `currentCommandWasRead`；Skip 提速至 `16ms/句`、跳过打字动画、把 `dialogue.id` 纳入依赖、遇未读自动停 Skip，且 `persistRead` 做 350ms 节流 |

---

## 11. 交给下一个 AI 的起手式

把下面这段原样贴给接手的 AI，它就能自己跑起来：

```text
你在做 Noesis 系 galgame 的现代引擎重制。工程在 free-friend-remake/，流程手册是
free-friend-remake/docs/PORTING_GUIDE.md —— 先完整读它，再动手。

本次目标：把 <游戏名> 移植成同等效果（React+Pixi 前端 + Electron 便携 exe，
中日双语同屏、树状流程图、CG/BGM 鉴赏、多槽存档）。

执行顺序（不要跳步）：
1. 读 §1 确认分辨率/编码/立绘 alpha 三个参数；
2. §2 解包，§4.2 用 --report 复核 opcode 表，把新出现的 opcode 补进 parse-script-v2.mjs；
3. §3 跑 assets:png 与 assets:alpha，抽 3 张立绘/背景肉眼确认；
4. §5/§6 生成 scenes、index、flowchart、gallery、translations，核对场景数/分支点/结局数；
5. §8 用 cdp-shot 截图：标题、正文双语、选项、流程图、鉴赏、设置；
6. §9 打包，跑 verify:package，再在真实 exe 里截图一次。

硬约束：不改原版美术分辨率、不做 AI 超分、不重排 translations 的行序、
运行时 exe 不能叫 electron.exe。每完成一步把命令与结果贴出来，不要只说"已完成"。
```

---

## 12. 验收标准（Definition of Done）

- [ ] `parse-report.txt` 中 unknown opcode ≤ 5 条，且均已注释说明
- [ ] 场景 / 分支点 / 结局数与原版一致（本作 49 / 4 / 7）
- [ ] 截图证据齐全：标题、双语正文（中在上日在下 + 反向）、选项、Flowchart（全部路线可读）、CG 全解锁、BGM 列表、设置
- [ ] 双语切换四种模式都截图过，长句不溢出
- [ ] 存档：存 → 回标题 → 读 → 画面与文本完全一致（含缩略图）
- [ ] Flowchart 点击任意已解锁节点能跳到对应剧情且 flags 正确
- [ ] `npm run verify:package` 10/10
- [ ] 打包目录双击 `フリフレ.exe`（或新作 exe 名）能起窗口；`data/boot.log` 最后一行是 `ready-to-show`
- [ ] 便携性：整个文件夹拷到另一台机器，存档与设置仍在

---

## 13. 附录：本作实测数据（供换作时对比）

| 项 | 数值 |
| --- | --- |
| 舞台分辨率 | 800×600 |
| 场景数 / 分支点 / 结局 | 49 / 4 / 7 |
| 对话行数（中日配对成功） | 7867 |
| 事件 CG | 24 组（含 2–6 张差分） |
| BGM | 8 首 |
| 立绘尺寸 | 390×620（PNG，已 keying） |
| 素材体积 / 打包体积 | 292.9 MB / 561.0 MB |
| Electron / Chromium / Node | 33.4.11 / 130.0.6723.191 / 20.18.3 |

### 13.1 第二作实测数据：Cure Girl（Innocent Grey + 星冈汉化组补丁）

| 项 | 数值 |
| --- | --- |
| 舞台分辨率 | 800×600 |
| 剧本文件 | 413 个 `.s`（解混淆后），日文 148047 条指令 / 中文 148505 条 |
| 场景数（= .s 文件数）/ 分支点 / 结局 | 413 / 214 / 31 |
| 对话行数 | 中日配对成功 32696 句（仅日文 293 句） |
| 选项 | 106 处 / 225 个选项（目标全部是同文件字节偏移） |
| 跨文件流程边 | 3614 条（另有 11 条指向不存在的脚本，保留不跳） |
| 章节 | 55 组（`0000` / `0618–0719` / `i*` / `k*` / `m*` / `r*` / `d*` / `t01–t03`） |
| 事件 CG | 23 张 |
| BGM | 27 首（另有 495 个音效 / 语音 ogg） |
| 立绘 | 约 300 张 PNG（RGBA，362×600，自带透明通道，**不需要去黑底**） |
| 背景 | PNG，1024×768 为主 |
| 素材体积 / 打包体积 | 1074.3 MB / 1342.3 MB |
| 解析正确率（双版本对拍） | 409/413 文件逐条一致，指令级 98.42% |
| 引擎改造量 | 新增 `flag_set/flag_add/jmp` 三种命令 + 指令指针 + 跳转链 + 选项下标，约 150 行 |

---

## 14. 柚子社风流程图 UI 规范与定制指南

早期版本用普通圆角矩形卡片 + 8 行蛇形折列 + 贝塞尔曲线（`smoothstep` / `bezierCurveTo`），视觉上偏后台管理面板，分支一多就糊成一团。现已统一升级为**柚子社（DRACU-RIOT! / Riddle Joker 系）风格**，核心实现位于 `src/components/FlowchartModal.tsx` 与 `src/styles/flow-edge.css`。

### 14.1 视觉规范（三态矢量节点 + 扫描线暗红底）

| 元素 | 规格与视觉特征 | 源码位置 |
| --- | --- | --- |
| **背景氛围** | 暗红半透明遮罩（隐约透出游戏正文）+ 细密水平扫描线 + 顶部猩红高光分割线（`2px solid #bf151e`） | `src/styles/flow-edge.css` `.yuzu-flow-*` |
| **章节/场景节点 (`chapter`)** | `240×46` 斜切 45° 金属红板（左上/右下倒角），内层高光细框；`start` 带 `START` 标、`ending` 金边 + `END` 标、`current` 暖金外发光 + `NOW` 标；未解锁为暗枪灰 | `YuzuStoryNode` (`visualKind === 'chapter'`) |
| **选项枢纽 (`choice_hub`)** | `224×42` 拉长六边形，中部金属银灰渐变（`#46494f → #a0a4ac`），左右尖端猩红三角帽，居中文字 `(选项)` | `YuzuStoryNode` (`visualKind === 'choice_hub'`) |
| **选项胶囊 (`choice_option`)** | `220×44` 圆角胶囊（`rx=20.5`），光泽暗红底 + **左右对称银色 C 形内弧**；未解锁为黑灰底 + 暗灰内弧 | `YuzuStoryNode` (`visualKind === 'choice_option'`) |
| **直角折线与箭头** | 全直角 90° 折线 + 下指 V 形箭头；从 `(选项)` 左右尖端水平引出再折向选项胶囊顶部。已走路径 `#eab8ba`、未走 `#60636c`、当前出边 `#ffd480` | `buildOrthogonalPath` / `YuzuOrthogonalEdge` |
| **去水印** | `<ReactFlow proOptions={{ hideAttribution: true }} />` 隐藏右下角 `React Flow` 水印 | `FlowchartModal.tsx` |

### 14.2 自动树状排版与选项合成（`buildYuzuGraph`）

流程图不再依赖 `realData.ts` 里的蛇形坐标，而是运行时按有向图自动重排：

1. **自动合成选项层**：对每个出度 `>= 2` 的分支场景（且图规模 `<= 180` 节点），自动在场景板下方插入 `(选项)` 六边形，再为每条出边生成一个选项胶囊。选项文案优先从 `getScene(sceneId).commands` 中匹配 `type === 'choice'` 的 `label_zh` / `label_jp`，缺失时回退为目标场景标题。
2. **自底向上子树居中**：先构建无环生成树（防止环路死循环），自底向上统计每棵子树占用的列宽，再自顶向下把父节点 X 坐标置于最左与最右子节点的精确中点，保证 `(选项)` 始终居中、主干竖直贯通。
3. **孤立分支处理**：无入边的支线/隐藏场景自动排到右侧独立列，不与主树重叠。
4. **双模式性能分档（`CANVAS_EDGE_THRESHOLD = 180`）**：
   - 边数 `<= 180`（如《フリフレ》49 节点、《フリフレ２》63 节点）：走矢量 SVG 边 `YuzuOrthogonalEdge`，任意缩放保持锐利；
   - 边数 `> 180`（如 400+ 节点大型作品）：自动切到 `ViewportPortal` + `<canvas>` 批量绘制同款直角折线与箭头，避免数千条 SVG `<path>` 拖慢拖拽帧率。

### 14.3 换作多主题配色与排布参数

柚子社不同作品会按氛围切换主题色。现已内置 6 套完整主题（通过 `data-yuzu-theme` CSS 变量 + SVG 渐变表 `YUZU_THEMES` 驱动），**换作只需在 `meta.json` 加一行 `"flowchartTheme": "<主题名>"`**（默认 `crimson`）：

| `flowchartTheme` | 色系 | 适用氛围 / 已实装作品 |
| --- | --- | --- |
| `crimson` | 猩红（DRACU-RIOT! 系） | 暗黑 / 禁忌 / 吸血鬼（《フリフレ》） |
| `plum` | 绛紫樱红（魔女的夜宴系） | 魅惑 / 夜间校园（《フリフレ２》） |
| `azure` | 深海钴蓝（RIDDLE JOKER 系） | 雨夜 / 都市 / 悬疑恋爱（《雨恋》） |
| `sunset` | 黄昏琥珀橙 | 放学后 / 怀旧校园（《放課後の先パイ》） |
| `emerald` | 翡翠薄荷绿 | 运动 / 活力校园（《マーブル★ブルマ》） |
| `amethyst` | 冷冽紫罗兰 | 医院 / 哥特悬疑（《CureGirl》） |

- **自定义新主题**：在 `FlowchartModal.tsx` 的 `YUZU_THEMES` 与 `src/styles/flow-edge.css` 中按相同结构新增一个主题块即可。
- **间距**：改 `FlowchartModal.tsx` 顶部常量 `COL_GAP`（列宽，默认 `272`）、`ROW_STEP`（垂直步长，默认 `86`）、`HUB_TO_OPT_STEP`（选项枢纽到胶囊距离，默认 `88`）。
- **初屏缩放**：`onInit` 中默认聚焦到当前场景节点，顶部工具栏提供「定位当前」按钮随时回中。

### 14.4 已交付便携包的流程图 UI 原地升级

若某部作品已打包交付（如 `フリフレ\resources\app\dist\`），而源工程 `adv-porting-kit` 已切换到下一部作品，**不要强行用当前源工程整包覆盖旧作**（会串掉旧作的剧本、立绘偏移、语音静音名单与 `localStorage` 存档键）。正确做法：

1. 备份旧包 `dist/assets/index-*.js` 与 `index-*.css`；
2. 定位旧 bundle 中的 `FlowchartModal` 函数块与其引用的 React / `@xyflow/react` / `useGameStore` / `realFlowchart` / `SCENE_MAP` 压缩符号；
3. 用工程自带的 `esbuild` 将新版 `FlowchartModal` 编译为同签名工厂函数（设置 `minifyIdentifiers: false` 避免入口名被混淆）并原地替换；
4. 将 `src/styles/flow-edge.css` 追加进旧包 `index-*.css`，随后用无头 Edge + 本地静态服务打开 `?scene=<分支场景>&modal=flowchart&unlock=1` 实机截图验收，确认零控制台异常。

### 14.5 超大图日历 / 分线整理范式（以《CureGirl》413 节点 / 3614 边为例）

遇到日历地图选择型作品（每天 `_00 → _10/_20/_30 → _99`，且每个事件带 10–31 条旗标跨跳边）时，**不要把数千条原始跨跳边直接交给通用 DFS**，否则会拉出几十列交叉蜘蛛网。正确做法：

1. **按业务结构分页**：把「共通日程（按日期排序）」「各女主个人线」「暗线 / 独立支线」「日常/调教重复事件」拆成独立页签，打开流程图时自动定位到当前剧情所在页签；
2. **日历页签用对称脊柱排版**：每天 `晨 → [行动选择] 六边形 → 左/中/右胶囊分支及后续 → 底部直角合流回 夜 → 次日晨`，彻底隐藏冗余的旗标跨跳边；
3. **个人线主干竖直、同章支线右挂**：主章节竖直贯通，同章的 `h / hz / s / bad / end` 节点以右指箭头侧挂在主章节右侧。

---

## 15. 已内置的现代 ADV 交互与根目录 `save/` 存档规范

以下交互与存储能力现已固化进 `adv-porting-kit` 引擎本体，接新作品时**开箱即用，无需重复造轮子**：

### 15.1 右键行为与全局弹窗返回
- 「系统设置 → 文本与语言显示」内置 **「剧情中右键操作」** 下拉选项：`打开系统设置`（默认）/ `打开剧情流程图` / `隐藏对话框`（`config.rightClickAction`）。
- `.stage-frame` 使用捕获阶段 `onContextMenuCapture`：**在任意弹窗（存档 / 读档 / 历史记录 / 鉴赏 / 设置 / 流程图）内按右键均直接关闭弹窗返回剧情**。

### 15.2 历史对话（Backlog）单句回跳
- `BacklogModal` 每条记录右上角均带 **「跳转此处」** 按钮（`useGameStore.jumpToBacklog`）。
- 跳转时从目标场景第 0 条命令重放到目标台词前一条，完整还原该句时的背景、立绘与 BGM，停掉残留 SE/语音并播放该句语音，同时把 `backlog` 裁剪回目标句位置。

### 15.3 根目录 `save/` 明文 JSON 存档体系
为方便玩家重置存档、备份或直接发给别人分享存档，打包运行时不再依赖 Chromium 隐藏的 LevelDB `localStorage`，而是由 `electron/server.cjs` 提供本地回环接口 `/api/storage/{saves,config,progress}`，直接读写可执行文件旁的 `save/` 目录：

```text
<游戏根目录>/
├── <游戏>.exe
├── save/
│   ├── saves.json      ← 全部存档槽（删除即清空存档，拷走即分享存档）
│   ├── config.json     ← 音量 / 语言 / 语速 / 右键操作 / Skip 设置
│   └── progress.json   ← 已读台词 / 流程图与 CG 解锁进度
└── resources/app/
```

- **原子写入**：先写 `*.json.tmp` 再 `fs.renameSync`，防止中途崩溃损坏存档。
- **零闪烁同步加载 + 干净重置**：`useGameStore.ts` 启动时对 `127.0.0.1` 做同步 `GET /api/storage/*`（耗时 < 1ms）；当接口返回 `{ exists: false }`（即玩家删掉了 `save/`）时直接返回干净初始值，不回落旧 `localStorage`；仅在 `vite dev` 无 `/api/storage` 时自动回落 `localStorage`。

### 15.4 SceneScript 扩展演出协议（跨引擎通用）

| 指令 | 关键字段 | 说明 |
| --- | --- | --- |
| `chara`（单图 / 多层） | `sprite` 或 `layers: [{ asset, dx?, dy?, alpha? }]`；`position` 或精确 `(x, y)`、`scale`、`transition: 'fade'\|'slide'\|'cut'` | `layers` 以第 0 层底图底部居中为原点拼接；指定 `x` 时跳过槽位自动避让 |
| `chara_clear` | `charaId?`、`durationMs?` | 退场指定角色或全部立绘 |
| `bgm` | `asset`、`fadeInMs?`、`loopStart?`、`loopEnd?`（秒） | 支持跳过前奏的无缝循环；脚本未写时自动回退读 `meta.json.bgmLoops[id]` |
| `bgm_stop` | `fadeOutMs?` | BGM 淡出停止 |
| `wait` | `durationMs` | 定时停顿；Skip 模式下自动跳过，玩家提前点击立即取消 |
| `effect` | `kind: 'shake'\|'flash'\|'hop'\|string`、`target?`、`durationMs?`、`intensity?`、`color?` | 震屏 / 闪屏 / 角色轻跳；未实现的 `kind` 自动静默降级，不报错不卡死 |
