# 实机资源与双语文本接入指南（阶段四）

面向「把解包后的《フリフレ》真实资源灌进工程」的操作手册。当前工程里的 50 个脚本、228 张图、
BGM/SE/语音已经按本文路径接通，可照着核对。

---

## 1. 解包原版封包

```bash
npm run unpack        # tools/unpack-packdat.mjs，读 ../free_friend_Chs/*.dat → ./unpacked/
```

产出目录：

```text
unpacked/
├── script/*.s        # 50 个二进制剧本（GBK 编码，不是文本文件，别用记事本直接看）
├── bgm/*.ogg  se/*.ogg  voice/*.ogg
├── bmp/ 或 bg/       # 背景与事件 CG
└── chara/            # 立绘与表情差分
```

注意两点：
- `.s` 里的字符串是 **GBK**，本工程统一用 `new TextDecoder('gbk')` 解码。用 UTF-8 打开会全是乱码。
- 图片原版是 **BMP**，PixiJS 8 不解析 BMP，必须转 PNG（第 3 步）。

## 2. 剧本转换

```bash
npm run convert       # tools/parse-script-v2.mjs，默认输出 src/data/real/scenes/*.json
```

可选参数：

```bash
node tools/parse-script-v2.mjs --in ./unpacked/script --out ./src/data/real/scenes --ext png
```

`--ext png` 会把脚本里的 `bg05a.bmp` / `yui0204a.bmp` 改写成 `.png`，与第 3 步后的文件对得上。
转换结果可复现：在原始解包数据上重跑，与仓库内 `src/data/real/scenes/*.json` 逐字节一致。

单条对话的标准结构：

```json
{
  "type": "dialogue",
  "speaker_zh": "結依",
  "speaker_jp": "",
  "text_zh": "「…………」",
  "text_jp": "",
  "voice": "voice/yui0001.ogg",
  "id": "0010_0004"
}
```

`id` 的规则是 `<场景id>_<四位序号>`，**它就是双语对齐的锚点**，不要改。

## 3. 素材格式转换

```bash
npm run assets:png     # BMP → PNG（bg/ 与 chara/ 两个目录）
npm run assets:alpha   # 立绘黑底 → alpha 透明（阈值 12，默认）
```

- 原版立绘是**黑底不透明**的，原引擎用纯黑当透明键；`MakeTransparent(Color.Black)` 只对纯 `#000000` 生效，
  而实际像素里有 1~12 级的近黑边，所以必须按阈值抠（`tools/alpha-key.ps1`）。
- 抠完的 PNG 体积从 ~1.2MB 降到 ~210KB，舞台合成时才不会出现黑色方块。
- 若你的解包图本来就是透明 PNG，跳过 `assets:alpha` 即可。

## 4. 资源放置路径

引擎按**相对路径**直接加载，最终必须落在：

```text
public/assets/
├── bg/       # 背景 + 事件 CG：bg01a.png、e013a.png…（事件 CG 以 e0xx 开头，鉴赏按此前缀分组）
├── chara/    # 立绘：yui0204a.png、kur0101h.png…（前 3 位是角色 id）
├── bgm/      # bgm01.ogg … bgm08.ogg
├── se/       # se01.ogg …
└── voice/    # yui0001.ogg、yui1803.ogg…（前 3 位同样作为 charaId，用于单角色语音静音）
```

改完 `public/` 之后：
- `npm run dev` 立刻生效；
- `npm run build && npm run preview` 才生效（preview 服务的是 `dist/`，这是本地最容易踩的坑）。

## 5. 日文原文 / 译文叠加层（已由管线自动生成）

日文原文来自 `フリフレ原版/フリフレ/script.dat`（原版日文脚本，另一个 580KB 的 PACKDAT.2，与汉化版的 `script.dat` 是同一结构、只换了字符串编码：日文 Shift_JIS / 汉化 GBK）。

```bash
npm run jp        # = node tools/jp-pipeline.mjs
```

它做三步：
1. `unpack-packdat.mjs --only script.dat` → `unpacked_jp/script/*.s`（50 个）；
2. `parse-script-v2.mjs --encoding shift_jis` → `tmp/jp_scenes/*.json`；
3. `build-translations.mjs` 按 `场景id_序号` 与 `src/data/real/scenes/*.json` 严格配对，写出 `src/data/real/translations/<sceneId>.json`。

当前配对结果：**49 场景 / 7867 条台词，全部命中，0 缺失、0 空文本**。原版路径不同就用 `node tools/jp-pipeline.mjs --input "<…/フリフレ>"`。

叠加层文件格式（外层键 = 场景 id，内层键 = 台词 id）：

```json
{
  "0010": {
    "0010_0004": {
      "speaker_jp": "結依",
      "text_jp": "「…………」"
    },
    "0010_0005": {
      "speaker_jp": "結依",
      "text_jp": "（こんな時に限って、誰も私の力になってくれない）"
    }
  }
}
```

- 一个场景一个文件，会被 `realData.ts` 全量合并；手工微调「中文译法」时只写 `text_zh`。
- 想替换某句日文，直接改对应 id 的 `text_jp` 即可，重跑 `npm run jp` 会覆盖——要长期保留的改动请另建一个 `custom_*.json`（后加载者优先，靠文件名排序）。
- 加载时 `realData.ts` 会把叠加层按 id 合并进对话，缺项保持原值。填完刷新页面，双语档与「仅日文」档立刻有内容。

## 6. 章节元数据与分支

`src/data/real/chapters.json` 是人工整理的一层，决定流程图和鉴赏的显示：

```json
{
  "0010": {
    "title_zh": "序章・雨中的少女",
    "title_jp": "序章・雨の中の少女",
    "summary_zh": "……",
    "summary_jp": "……",
    "route": "common"
  }
}
```

- `route` 取 `common | a | b | c | d`，对应 共通线 / 教师篇 / 关系篇 / 胁迫篇 / 堕落篇，决定流程图分道与配色。
- 流程图节点/边、CG 分组、场景顺序都由 `npm run data` 从 `chapters.json` + `scenes/*.json` 自动生成，
  **不要手改 `flowchart.json` / `gallery.json` / `index.json`**，重跑会被覆盖。
- 分支判定：某场景在脚本里有多条 `jump`，或在流程图里是 `branch` 节点（出边 ≥2），运行时会变成选项。
  选项文案默认取目标章节的 `title_zh`；想换成原版选项原句，改 `src/data/realData.ts` 的 `normalizeCommands()`
  里 `label_zh/label_jp` 的来源，或在 `chapters.json` 里为目标章节加一句自定义标题。

## 7. 联调排查

| 现象 | 原因 / 处理 |
| --- | --- |
| 控制台 `could not be loaded as we don't know how to parse it` | 还在引用 `.bmp`，跑 `npm run assets:png` 并把脚本里扩展名改成 `.png` |
| 立绘周围一圈黑块 | 没跑 `npm run assets:alpha`，或阈值太低（`-Threshold 18` 试点） |
| 文字是乱码 | 用了 UTF-8 打开原始 `.s`；解析器内部已按 GBK 解码 |
| 背景永远不出现 | 曾出现过：Pixi `app.init()` 是异步的，首帧 effect 早于 init 就 return。`AdvStage.tsx` 已用 `readyTick` 修好；若改代码请保留这个依赖 |
| 改了素材但页面没变 | `preview` 模式读 `dist/`，需重新 `npm run build` |
| 存档缩略图空白 | 缩略图从舞台 canvas 抓，需在该画面渲染完成后存；标题画面存档为空是正常的 |

## 8. 一条命令重跑全流程

```bash
npm run pipeline
```

= `unpack` → `convert` → `data` → `assets:png` → `assets:alpha`。
