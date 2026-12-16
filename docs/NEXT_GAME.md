# 接入下一部作品：7 步清单

前提：工程已经跑过一遍完整流程（《フリフレ》），所以这里只列「换数据」的动作，不再是搭建教程。
机制与踩坑的完整说明在 [`PORTING_GUIDE.md`](PORTING_GUIDE.md)，卡住时回去查对应章节；
第三部作品（放課後の先パイ）新踩的 20 条在 [`PITFALLS.md`](PITFALLS.md)（PACKDAT 解码、u16 字节码、
分支线性化、中文补丁修字形、打包验证）。

当前状态：`src/data/real/` 是占位数据（一个「占位场景」），`public/assets/` 为空，
`npm run build` 能过、`npm start` 能起，但没有内容 —— 这是正常起点。

---

## 0. 先确认这四类东西还在

| 保留项 | 作用 | 删了会怎样 |
| --- | --- | --- |
| `src/`（components / stage / store / types / data） | 引擎本体 | 全部重写 |
| `tools/` | 解包、解析、素材、对齐、打包、验证 | 重做管线 |
| `electron/` + `tools/package-win.mjs` | 桌面运行时与打包 | 重新摸索打包 |
| `node_modules/` | 依赖（含 electron 二进制 180MB） | `npm install` 重来，且要能联网 |

`docs/` 一定要留（手册本体）。`shots/` 已随上一作清空，新作调完后自己截图当基准。

---

## 1. 解包

```bash
node tools/unpack-packdat.mjs --input "<新作解包目录>" --out unpacked
```

产物：`unpacked/script/*.s`（剧本）、`unpacked/asset/bg|chara|se|bgm|voice/`（原始 BMP/OGG）。

如果新作的索引结构不是 `PACKDAT.2`，看 `PORTING_GUIDE.md` §2 的索引布局再改
`unpack-packdat.mjs` —— 需要改的通常只有头部字段偏移和两种加密是否启用。

---

## 2. 先跑「只报告不落地」的解析

```bash
node tools/parse-script-v2.mjs --input unpacked/script --out src/data/real/scenes --report
```

`--report` 会打印**未识别 opcode 的直方图**。这一步是整条链上最关键的自检：

- 未识别项应该只剩零星几条（本作是 `0x080C` 之类的行号/调试指令）。
- 如果某个 `0x04xx` / `0x08xx` 反复出现几十上百次，说明新作多了一条指令 →
  在 `parse-script-v2.mjs` 的 `switch` 里加一个 case（照 `PORTING_GUIDE.md` §4.2 的表），
  再跑一次，直到报告干净。**别跳过这一步**：漏一条指令会导致某条线在某个场景静默断掉，
  而不是报错。

确认没问题后去掉 `--report`，正式写 `src/data/real/scenes/*.json`。

---

## 3. 素材落地

```bash
pwsh -File tools/convert-bmp.ps1 -In <解包目录>\asset -Out public/assets   # BMP → PNG
```

立绘要去黑底（原版立绘是不带 alpha 的黑底 BMP）：

```bash
pwsh -File tools/alpha-key.ps1 -Dir public/assets/chara
```

关键点（血泪）：立绘的透明区**不是纯黑**，不能只做阈值。用泛洪（从边缘往里扩）
再配合 alpha 阈值，见 `PORTING_GUIDE.md` §3.2。做完抽查一张：四角 alpha=0、脸中心 alpha=255。

素材命名规则如果和新作不同，只改这两个脚本里的路径映射，别动引擎。

---

## 4. 作品配置与章节元数据（`src/` 零改动）

换任何引擎的新作都不需要改 `src/` 下的代码，全部配置收拢在 `src/data/real/meta.json`：

| 文件 | 改什么 |
| --- | --- |
| `src/data/real/meta.json` | `gameId`（存储前缀）、`title_zh/title_jp/subtitle/footer`、`resolution`（`{width,height}` 动态驱动 Pixi 与 CSS 比例）、`startSceneId`、`titleBg`、`flowchartTheme`（6 主题）、`cgPattern`、`routes`（任意路线表）、`characters`（语音静音表） |
| `tools/build-real-data.mjs` | `CHAPTERS`（每个 sceneId 的中日标题 + 简介 + 所属路线） |
| `src/data/real/chapters.json` | 由上一步生成，一般不用手改 |

选项分支不需要手工标注：解析器从「一个场景末尾有多条 jump」推断出 choice，
运行时按 `flowchart.json` 里 branch 节点的出边顺序配对文案（`PORTING_GUIDE.md` §4.3）。

---

## 5. 日文原文对齐（可跳过，但跳过就没有双语）

```bash
node tools/jp-pipeline.mjs
```

它做三件事：解日文原版 → 按 `sceneId + 序号` 配对 → 写 `src/data/real/translations/*.json`。
配对率应该接近 100%（本作 7867/7867）；掉到 90% 以下通常是章节切分点不同，
去 `PORTING_GUIDE.md` §6 看「按 commandId 配对 vs 按序号配对」的取舍。

译文里的换行用 `＄` 占位再转 `\n`，这是原版引擎的约定 —— 别在 JSON 里直接写 `\n`。

---

## 6. 自检（不点鼠标也能看完）

```bash
npm run build && npm start
```

浏览器/窗口里用深链逐项验：

| 目的 | URL 参数 |
| --- | --- |
| 直接进某场景 | `?scene=<sceneId>` |
| 推进 N 句（选项处停） | `&ff=400` |
| 打开某个界面 | `&modal=flowchart` / `gallery` / `config` / `save` / `backlog` |
| 全解锁 | `&unlock=1` |

批量截图（无头 Edge + CDP）：

```bash
node tools/cdp-shot.mjs "http://localhost:5173/?scene=<id>&ff=40" shots/x.png 4500
```

验收看四件事：背景在、立绘不透底且在框内、双语两行不溢出、流程图节点标题可读
（现已采用柚子社风自动树状排版 + 三态矢量节点，详见 `PORTING_GUIDE.md` §14；若列距或配色需微调，直接改 `src/components/FlowchartModal.tsx` 顶部的 `COL_GAP / ROW_STEP` 与 `src/styles/flow-edge.css`）。

---

## 7. 打包

```bash
node tools/package-win.mjs
```

两条硬约束（违反就双击闪退，且没有任何日志）：

1. **运行时不能叫 `electron.exe`** —— Electron 用可执行文件名判断默认 app，
   叫这个名字时 `app.isPackaged` 为 false，Chromium 初始化直接 abort。
   脚本里已经改成 `furifure-runtime.exe`，新作换个前缀即可。
2. **兼容开关必须由外层进程给** —— 进程内 `app.commandLine.appendSwitch` 在
   初始化 abort 时根本没机会执行。所以由 C# 启动器（`LAUNCHER_SRC`）带
   `--no-sandbox --disable-gpu-sandbox` 拉起运行时，并清掉继承来的
   `ELECTRON_RUN_AS_NODE`。

启动失败时看三个日志，顺序固定：`launcher.log` → `runtime.log` → `data\boot.log`。

---

## 附：要改的参数就这几个

`PORTING_GUIDE.md` §9 有完整表格。实际动手时最常改的是：

- 解包输入/输出路径（步骤 1）
- `parse-script-v2.mjs` 的 opcode 表（步骤 2，按 `--report` 补）
- `convert-bmp.mjs` 的文件名映射 + `alpha-key.ps1` 的阈值（步骤 3）
- `build-real-data.mjs` 的 `CHAPTERS` 与 `RouteId`（步骤 4）
- 打包脚本里的产物名（步骤 7）

其余（播放器、双语排版、柚子社多主题流程图、右键交互、Backlog 单句回跳、根目录 `save/` 存档、双立绘防重叠、SE 实时音量与停止、鉴赏、设置、启动器、验证脚本）都是通吃的。
