# 《フリフレ》现代 ADV 引擎重制工程（Free Friends · Remake）

把 2009 年 Noesis 的《フリフレ》原版素材（800×600 背景 / 390×620 立绘 / 事件 CG / BGM / SE / 语音 / 二进制脚本）
接进一套现代 Web 桌面端 ADV 播放框架，重点做了两件原版没有的事：**中日双语同屏对照**与**可拖拽缩放的树状剧情流程图**。

当前状态：**《フリフレ》已交付打包版（561MB，`フリフレ\フリフレ.exe`），本目录只留引擎与管线。**

> **要接下一部作品？只读 [`docs/NEXT_GAME.md`](docs/NEXT_GAME.md)（7 步清单）。**
> 机制与踩坑查 [`docs/PORTING_GUIDE.md`](docs/PORTING_GUIDE.md)。
> 现在 `src/data/real/` 是占位数据、`public/assets/` 为空 —— `npm run build` 能过、界面能起，只是没有内容，属于正常起点。
> 清空上一部作品的中间产物：`node tools/reset-for-next-game.mjs --apply --keep-shots`。

---

## 1. 技术选型与理由

| 方案 | 结论 | 理由 |
| --- | --- | --- |
| **React 19 + TypeScript + PixiJS 8 + Zustand + @xyflow/react**（本项目采用） | ✅ 采用 | 流程图是「节点拖拽 / 缩放 / 状态着色 / 缩略图预览」，`@xyflow/react` 直接给到生产级画布能力，自己拿 Canvas 写要花几周；PixiJS 8 负责舞台（多立绘 crossfade + tween）性能足够；双语排版、Backlog、存档网格这些纯 UI 用 React 写最快。 |
| Ren'Py | ❌ 放弃 | 视觉小说标配功能开箱即用，但**双语同屏排版**要改 screen 语言、**流程图**要用 `renpy.screenshot` + 自绘 Viewport + 自定义节点数据，相当于在 Ren'Py 里再写一套 UI 框架；而且 8-bit 老素材的 letterbox 与 tween 也得手写。 |
| 打包 | **Electron 33 便携目录**（不装 electron-builder，直接复制运行时并改名 exe） | Tauri 要 Rust 工具链（本机没有），`dotnet` 只有 runtime 没 SDK，所以现成能跑的是 Electron；便携目录方式省掉安装器，整个文件夹拷走即可，`data/` 里放存档。 |

> 说明：本机是 Windows PowerShell 5.1 环境，`npm run build` 需要 `$env:TEMP` 指向工程内目录（见「常见问题」）。

---

## 2. 目录结构

```text
free-friend-remake/
├── public/assets/            # 运行时静态资源（引擎按相对路径直接加载）
│   ├── bg/                   # 背景 + 事件 CG（原版 .bmp 已转 .png）
│   ├── chara/                # 立绘与表情差分（已做黑底抠图）
│   ├── bgm/  se/  voice/     # .ogg 原音源
├── src/
│   ├── stage/AdvStage.tsx    # PixiJS 舞台：背景 / 立绘 crossfade / letterbox
│   ├── components/           # 文字窗、Backlog、存读档、流程图、鉴赏、设置
│   ├── store/useGameStore.ts # 脚本解释器 + 存档 + 已读/解锁状态（zustand）
│   ├── data/
│   │   ├── realData.ts       # 数据装配层：章节元数据 + 流程图重排 + 分支归一化
│   │   └── real/
│   │       ├── scenes/*.json # 50 个场景脚本（由二进制 .s 转换而来）
│   │       ├── chapters.json # 章节标题/简介/路线/章节归属（人工整理）
│   │       ├── flowchart.json gallery.json index.json  # 由 chapters + scenes 自动生成
│   │       └── translations/ # 日文原文/译文叠加层（见 ASSETS_GUIDE）
│   └── styles/adv.css
├── electron/
│   ├── main.cjs              # Electron 主进程：起本地 http → 加载 dist
│   └── server.cjs            # 静态服务（dist 托管 + Range + SPA 兜底，可脱离 Electron 单测）
├── tools/
│   ├── unpack-packdat.mjs    # PACKDAT.2 解包
│   ├── parse-script-v2.mjs   # .s 二进制脚本 → 结构化 JSON（逆向出的 opcode 表）
│   ├── build-real-data.mjs   # 生成流程图 / CG 分组 / 索引
│   ├── jp-pipeline.mjs       # 日文原版 script.dat → 双语叠加层
│   ├── convert-bmp.ps1       # BMP → PNG
│   ├── alpha-key.ps1         # 立绘黑底 → alpha 透明
│   ├── package-win.mjs       # 打便携版到 ../フリフレ
│   ├── verify-package.mjs    # 打包产物自检（10 项）
│   ├── cdp-shot.mjs          # 无头 Edge 截图 + 控制台抓取（本地联调）
│   └── cdp-attach.mjs        # 连已启动窗口的调试端口截图
└── shots/                    # 联调截图（title / game / choice / flowchart / gallery / save / ending…）
```

## 3. 跑起来

```bash
npm install
npm run dev            # 开发（Vite）
# 或
npm run build          # 生产构建（需要工作区内的 TEMP，见常见问题）
npm run preview        # 预览 dist
```

### 调试深链（联调/截图用，正式发布可加开关屏蔽）

| 参数 | 作用 |
| --- | --- |
| `?scene=a0210` | 直接从指定场景开始 |
| `?modal=flowchart` | 直接打开某个界面（flowchart / gallery / config / save / load / backlog） |
| `?ff=120` | 同步推进 N 句台词（遇到选项即停），用于定位画面 |
| `?skip=1` | 开启快进（含未读） |
| `?unlock=1` | 一键全解锁流程图与 CG |

例：`http://localhost:5199/?scene=0200&ff=400` → 卡在「序章·照片」的分支选项上。

## 4. 已实现的功能

**双语对照**
- 三种显示档：中日双语（上中下日 / 上日下中可切）、仅中文、仅日文；字号比例与行距按 800×600 文本框调过，长句不溢出。
- Backlog 保留双语文本，带语音的句子可点「重放语音」。

**树状流程图（柚子社风）**
- 49 节点 = 1 起点 + 37 场景 + 4 分支 + 7 结局；按路线分道（共通/教师/关系/胁迫/堕落），可拖拽、缩放、MiniMap。
- 已读解锁 vs 未读虚线锁定；点击节点侧栏出封面缩略图 + 双语标题 + 剧情简介，已解锁可「从此节点开始游玩」。
- 原版坐标是「一路线一列、每场一行」的 23 行长链，fitView 会缩到 0.17 不可读，已在 `realData.ts` 里按路线分道、每 8 个蛇形折行重排。

**ADV 标配**
- 操作：左键 / 空格 / 回车 / **滚轮向下** = 下一句；**滚轮向上** = 对话历史；Ctrl 或 S = 快进；A = 自动；H 或 Tab = 隐藏对话框；Esc 或右键 = 设置。滚轮做了 80ms 节流，一段甩动不会连跳好几句。
- **历史对话里滚到底再继续向下滚 = 关闭历史回到正文**（`App.tsx` 的 wheel 监听在 `activeModal === 'backlog'` 分支里判断 `scrollTop + clientHeight >= scrollHeight - 4`）。
- Skip（可切换允许跳过未读）、Auto（可调延迟）、右键/H/Tab 隐藏 UI 纯净看图。
- 3 页 × 6 槽存读档：自动截当前舞台画面做缩略图，记录时间、场景标题、双语首句；存档可删除。
- CG 鉴赏（24 组，含差分循环）、BGM 鉴赏（8 曲，单曲循环）、设置面板（BGM/SE/Voice 三档音量 + 单角色语音静音 + 文字速度 + Auto 延迟 + 全屏）。
- 结局画面：结局标题（中日）+ 简介 + 跳流程图 / 从头开始 / 回标题。

## 5. 数据管线（一条命令）

```bash
npm run pipeline
```

等价于依次执行：`unpack`（解 PACKDAT.2）→ `convert`（`.s` → 场景 JSON）→ `data`（生成流程图/CG/索引）→ `jp`（解 **日文原版** `script.dat` 并以 Shift_JIS 解析 → 生成双语叠加层）→ `assets:png`（BMP→PNG）→ `assets:alpha`（立绘抠底）。

日文原文链路可以单独跑：

```bash
npm run jp        # 等价 node tools/jp-pipeline.mjs，默认读 ../フリフレ原版/フリフレ/script.dat
```

它做的事：解 `script.dat`（50 个 `.s`）→ `parse-script-v2.mjs --encoding shift_jis` → `build-translations.mjs` 按 `场景id_序号` 与汉化场景一一配对，写出 `src/data/real/translations/<sceneId>.json`。配对是**逐 id 严格对齐**的：7867 条台词全部命中，0 条缺失。

注意 Node 的 `TextDecoder` 只认 `shift_jis`（ICU 不带 `cp932` 别名）；若你的 Node 是 small-icu 构建，需要换用带完整 ICU 的 Node。

逆向出的原版 opcode（详见 `tools/parse-script-v2.mjs` 头注释）：

| opcode | 含义 |
| --- | --- |
| `0x0400` | 文本；以全角 `＃` 开头的是「说话人」设置；正文里的全角 `＄` 是换行标记（解析时转 `\n`） |
| `0x040F` / `0x0412` | 背景 / 立绘文件名 |
| `0x0813` / `0x0814` / `0x080E` | 立绘 x、y、转场时长 |
| `0x0822` / `0x0827` / `0x0828` | BGM / 语音 id / SE |
| `0x0402` | 跳转（`xxxx.s`） |
| `0x080C` | 行号记录（原版用来对语音） |

**分支归一化**：原版脚本层只有一个 `jump`，分支语义在流程图里。`realData.ts` 的 `normalizeCommands()` 会把「脚本多 jump」或「流程图里的 branch 节点出边」统一改写成一条 `choice`，选项文案取目标章节标题，并写入 `route_a/b/c/d` 标记位。

## 6. 与需求的差距（如实说明）

1. **分支选项文案是章节标题**，不是原版选项原句——原版选项文本不在脚本指令流里（已逐文件扫描：只有 `0200.s` 含两条 jump，其余分支靠流程图连线）。若要原句，需在 `chapters.json` 或选项覆盖表里补。
2. **「全部路线」视图仍偏小**：49 个节点硬塞进一屏只做到可辨认，按路线过滤后才是舒适阅读尺寸。
3. 原版若有日程/地点选择类特殊界面，本套数据里未见（50 个脚本全是线性对话 + jump），故未做对应面板。
4. **中日台词是「句子级」对齐而非「分句级」**：原版一个文本指令就是一条台词，中文汉化版按同一指令切分，所以逐句对得上；但如果某句汉化时被合并/拆分，就会在该 id 上错位。当前 7867 条全部按 id 严格命中，未发现错位。

## 7. 打包成便携 exe

```bash
npm run build
npm run package        # → node tools/package-win.mjs，输出到 ../フリフレ
node tools/verify-package.mjs --app "../フリフレ/resources/app"   # 自检 10 项
```

产出结构（整个文件夹可以直接挪走）：

```text
フリフレ/
├── フリフレ.exe                 # C# 启动器（唯一入口）：清 ELECTRON_RUN_AS_NODE + 补兼容开关
├── furifure-runtime.exe        # Electron 运行时（不能叫 electron.exe，见下）
├── launcher.log / runtime.log  # 启动器与运行时子进程的 stdout/stderr
├── 说明.txt
├── play-compat.bat             # 兜底：直接跑运行时 + 禁 GPU + 关沙箱
├── diagnose.bat                # 跑启动器 + 裸运行时两轮并打印 data\boot.log / stderr
├── resources/app/
│   ├── main.cjs  server.cjs  package.json
│   └── dist/                    # vite 产物 + assets（bg/chara/bgm/se/voice，292.9 MB）
└── data/                        # 首次运行自动创建：存档 / 设置 / 已读 / boot.log
```

`main.cjs` 每次启动都往 `data\boot.log` 追加分段日志（boot → isPackaged → userData → http server → BrowserWindow → loadURL → ready-to-show），窗口 `show: true` 立即显示，不再等 `ready-to-show`；单实例锁冲突时会弹框说明而不是静默退出。

- 体积 561.0 MB（其中素材 292.9 MB，Electron 运行时约 260 MB）。
- `main.cjs` 让窗口加载 `http://127.0.0.1:<随机端口>/` 而不是 `file://`，这样 ES module、`/assets/...` 绝对路径、音频 Range 拖动都正常。
- `app.setPath('userData', <exe 目录>/data)` 把 localStorage 落到便携目录，换机拷走即可带走进度。
- 改了素材不必重打包：直接替换 `resources/app/dist/assets/` 里的同名文件。
- **`verify-package.mjs` 用打包目录里的 `server.cjs` 起同一套服务**，校验 index/bundle（含中文字符串）/背景/立绘/BGM/语音/OGG Range 206/SPA 兜底，10 项全过。

打包时的两个硬约束（都踩过，别再改回去）：

1. **运行时不能叫 `electron.exe`**。Electron 靠可执行文件名判断自己是不是「默认 app」：叫 `electron.exe` 时 `process.defaultApp === true` → `app.isPackaged === false`，随后 Chromium 在自己的初始化里 abort，实测 `exit -36861`（`0xFFFF7003`）且 `data\boot.log` 只剩前几行。改名 `furifure-runtime.exe` 后同参数正常启动。
2. **兼容开关必须在外层补**（`--no-sandbox --disable-gpu-sandbox`）。某些机器上 Chromium 子进程沙箱一创建就失败，进程在 `main.cjs` 之前就带着 `0x80000003` 退出，进程内 `app.commandLine.appendSwitch` 来不及生效——所以要有 C# 启动器。启动器还会清掉继承来的 `ELECTRON_RUN_AS_NODE`（DSH/VS Code 这类 Electron 宿主会全局导出它，导致运行时退化成纯 Node 静默退出），并把子进程 stdout/stderr 收到 `runtime.log`，避免外壳等管道 EOF 卡住。

```powershell
# 想验证「双击」这条路径是否健康：看这两个文件
Get-Content .\launcher.log            # 启动器是否起来了、传了哪些参数
Get-Content .\data\boot.log           # 主进程走到哪一步（最后一行应是 ready-to-show）
```

## 8. 常见问题

- **`npm run build` 报 `spawn EPERM` / `esbuild ... Access is denied`**：Windows 沙箱/杀软挡住 `%TEMP%` 里的 esbuild 临时目录。解法：`$env:TEMP="$PWD\tmp"; $env:TMP="$PWD\tmp"` 后再 build。
- **立绘黑底**：原版 BMP 用纯黑当透明键，`MakeTransparent(Black)` 不够（内部有 1~12 级近黑），要跑 `npm run assets:alpha`（阈值 12）。
- **改了 `public/` 但页面没变**：`vite preview` 服务的是 `dist/`，改素材后必须重新 `npm run build`；`dev` 模式才实时读 `public/`。
- **`.bmp` 加载失败**：PixiJS 不解析 BMP，必须走 `assets:png`。
- **点「开始游戏」后画面一片黑**：不是卡死。`0000.json` 前三条指令是 `se` → `bgm` → 旁白，`bg` 在第 5 条，即原版开场两句旁白**本来就在无背景场景上播**。现在做了两件事让它不像是崩了：开场显示约 1.9s 的章节卡（`序章・欢乐街的夜`），且 Pixi 画布背景透明、由 `.adv-canvas` 的深色渐变托底（不再是纯黑）。若仍是全黑且没有对话框，说明跑的是旧 `dist/`，重新 `npm run build`。
