# START HERE — ADV 移植工具包

给接手这个文件夹的 AI（或人）看的第一份文件。

---

## 这是什么

一套**已经跑通过六部作品**的现代 Web 桌面端 ADV 引擎 + 素材/剧本管线。
第一部是 2009 年 Noesis 的《フリフレ》（已交付，源码归档在 `docs/ARCHIVE-frifure-*.md`）；
第二部是 Innocent Grey 的《Cure Girl》（含星冈汉化组简中补丁，已交付并从本仓库移走）；
第三部是 2004 年 Noesis 的《放課後の先パイ》（含机翻简中补丁，2026-12-13 已交付并移走，
记录在 `docs/ARCHIVE-houkago-README.md`，**这一作新踩的坑单独立表在 `docs/PITFALLS.md`**）；
第四部是 2008 年 F&C 的《マーブル★ブルマ》（含第三方简中补丁，2026-12-13 已交付并移走，
记录在 `docs/ARCHIVE-marble-README.md`，**「汉化组声明混进正文 + 繁简混排」的坑见 `docs/PITFALLS.md` §D5/D6**）；
第五部是 2026-12-13 交付的《雨恋》（1280×720 原版素材 + 简体中文补丁，67 场景 / 11235 句对白，
记录在 `docs/ARCHIVE-amekoi-README.md`，**「u16 op 家族的 8 字节 0x0804 / NUL 后脏字节 / 16:9 改造」的坑见 `docs/PITFALLS.md` §I**）；
第六部是 2026-12-13 交付的《フリフレ２》（800×600 原版素材 + 简体中文补丁 v1.2，63 场景 / 9376 句对白，
记录在 `MIGRATION-FRIF2.md`，**「IGA 条目 XOR(index+2) / `.s` 整体 XOR 0xFF / GBK 往返写坏源码 / csc 需要 BOM」的坑见下方坑表 14–17**）。

现在的状态：**引擎完整、管线完整，第六作《フリフレ２》的数据与运行时素材留在仓库里，中间产物已清**。
`src/data/frif2/` 是它的 63 个场景与全部索引（约 6 MB）；`public/assets/` 是它的 428 MB 运行时素材；
`build/`（594 MB 解包中间物）、`dist/`（431 MB 构建产物）、`tmp/`（1020 MB 无头浏览器临时 profile）、`tsconfig.tsbuildinfo` 已删；
便携包 `D:\8_Temp\测试用文件夹\5_free\フリフレ２`（699 MB，`verify:package` 10/10）已由用户取走。
仓库当前约 **880 MB**（其中 `node_modules` 434 MB + `public/assets` 428 MB）。
要彻底腾空间（进入下一作）：`tools/reset-for-next-game.mjs` 写死了 `src/data/real`（《雨恋》路径），
对 `src/data/frif2` 无效 —— 需先改 `tools/reset-for-next-game.mjs:154` 的 `realDir`，或手工删 `public/assets` 与 `src/data/frif2`。
要重新出包：

```bash
npm run build     # 通过（数据完整、素材在 public/assets）
npm run preview -- --port 5199   # 起预览；素材已在 public/assets，画面完整
node tools/package-win.mjs --out "D:\8_Temp\测试用文件夹\5_free\フリフレ２" --name "フリフレ２"
```

注意：本机 `npm run build` 若报 `spawn EPERM` / esbuild `Access is denied`，把 `$env:TEMP` 指到
工程内可写目录并给足进程权限（`docs/PITFALLS.md` §I-13）。接手新作时按下面「新作怎么起步」走。

---

## 上一作（Cure Girl）的交付记录

成品已由用户取走，仓库里不再保留。留档的数字供对照量级：

| 项 | 值 |
| --- | --- |
| 产物 | 便携包 1342 MB，`Cure Girl.exe` 双击即玩，`verify:package` 10/10 |
| 数据 | 413 场景 / 32883 句对话（中日配对 32696 + 仅日文 293）/ 106 处选项（225 选项）/ 31 结局 / 3614 条流程边 |
| 引擎 | 已从「顺序播放」升级为**带指令指针的小 VM**：新增 `flag_set` / `flag_add` / `jmp`，支持场景内跳转、选项下标分支、纯跳转场景链式跟随 |
| 签名 | 打包脚本会自动用本机自签名证书签 exe（`tools/sign-app.ps1`），避免每次 SmartScreen 拦一次 |

## 上一作验证过的硬事实（同引擎的新作可直接复用，别再验一遍）

以下都是对着字节逐条对拍出来的，适用于 Noesis / Innocent Grey 这批 `igi` + `.s` 剧本的引擎（§ 指 `docs/PORTING_GUIDE.md`）：

| 项 | 值 |
| --- | --- |
| 剧本字节格式 | **u8 opcode + u8 len**；`len` 只含定长头，总长 = `len + strlen`；文本两种布局（§4.6） |
| 控制流 | `0x04/0x05` 变量读写、`0x0d`/`0x06`/`0x08`/`0x09` 跳转（目标和条件都在 payload 里）、`0x1b/1c/1d` 选项段、`0x21` 只是「本文件是结局」的声明（§4.9） |
| 选项目标 | **同文件内字节偏移**，不是场景名也不是指令序号（§4.9） |
| 语料 | 日文原版 413 个 `.s` / 中文汉化版 414 个（多一个 `i07h.s`）；两版**文件长度完全相同** |
| 解析自检 | 两侧 `tailDirty = 0`；中日**逐条对拍 98.42%**（409/413 文件精确） |
| 残留 | 4 个文件有专属记录类型未解：`0620_99.s`(0x5c)、`k03.s`(0x82)、`0000_00.s`(0x78)、`i08.s`(0xb5) —— 按已知布局绕行即可，不影响主线 |
| 注意 | 中文版说话人标记是同一字节对 `81 94`（GBK 解成 `仈`），**必须按字节判**，否则中文对白全变正文 |

已知遗留（下一作可顺手改进）：素材是 PNG 直出、没再压（上一作 1.07 GB，可考虑 WebP 或 zopfli）；路线名按场景前缀叫「分支组 M/K/R / 暗线 D」而非真实女主名（改 `src/data/real/chapters.json` 即可）；四个未解记录见上表。

---

## 用户的下一步意图

把这家公司（Noesis）的**其它作品**用同一套流程、做出同样效果：
- 原版素材（本作 1280×720）不重绘、不超分，靠等比例 letterbox 缩放
- 中日双语上下两行同屏（可切：仅中 / 仅日 / 日在上）
- 柚子社风格的树状剧情流程图，可拖拽缩放、已读解锁、任意节点跳转
- 存档缩略图 / 鉴赏（CG 差分 + BGM）/ 系统设置（四路音量、单角色静音、打字速度）
- 最后打包成 Windows 双击即玩的 exe（带启动器与日志）

新作的解包目录会直接放进这个工作区。**在动手前先读 `docs/NEXT_GAME.md`。**

---

## 三条命令先确认环境没坏

```bash
cd adv-porting-kit
npm run build                                      # 应输出 ✓ built in 2~3s
npm start                                          # 起窗口，看标题画面
node tools/cdp-shot.mjs "http://localhost:5199/?scene=0000&ff=1" shots/placeholder.png 3500
```

第三条会截图（无头 Edge + CDP），`shots/placeholder.png` 里应该看到深色渐变舞台 +
双语两行文字。看到这个就说明引擎、数据加载、渲染、字体都没问题。

> 注：`npm run preview` 占 5199 端口；截图脚本要连的也必须是这个端口。
> 打包后的成品验证用 `tools/cdp-attach.mjs`（连运行中的 Electron），不是这个脚本。

---

## 目录地图

```
adv-porting-kit/
├── START-HERE.md            ← 你正在读
├── package.json             脚本：dev/build/preview/pipeline/package/verify:package
├── index.html  vite.config.ts  tsconfig.json
├── src/
│   ├── types/script.ts      全部数据结构（ScriptCommand 联合类型是核心）
│   ├── data/realData.ts     把 JSON 数据装配成引擎可用的形式（含流程图分道布局）
│   ├── data/frif2/          ← 作品数据（《フリフレ２》：scenes/ + chapters/flowchart/gallery/index/meta.json）
│   ├── store/useGameStore.ts  状态机：推进、分支、存档、已读、解锁、设置
│   ├── stage/AdvStage.tsx   Pixi 舞台：背景/立绘/转场/letterbox
│   ├── components/          TextWindow 双语文档框、Flowchart、Gallery、Config、Save/Load、Backlog、Choice
│   ├── audio/audioManager.ts  BGM/SE/Voice 三路与音量
│   └── App.tsx              标题/正文/模态框路由 + 键盘鼠标滚轮 + 调试深链
├── public/assets/           素材（bg/chara/cg/bgm/se/voice/system，428 MB）
├── tools/                   全部管线与验证脚本（见下表）
├── electron/                main.cjs + server.cjs（本地静态服务器 + Electron 壳）
├── docs/
│   ├── NEXT_GAME.md         ← 接下一部作品：7 步（先读这个）
│   ├── PORTING_GUIDE.md     ← 机制与踩坑全量说明（13 章）
│   ├── PITFALLS.md          ← 第三部作品新踩的 20 条坑（PACKDAT / 字节码 / 中文补丁 / 打包）
│   ├── ARCHIVE-frifure-*.md 第一部作品的 README 与素材清单（参考实现）
│   ├── ARCHIVE-houkago-README.md 第三部作品的交付记录与处理思路
│   └── ARCHIVE-marble-README.md  第四部《マーブル★ブルマ》的交付记录
├── MIGRATION-FRIF2.md       ← 第六部《フリフレ２》的移植记录（管线命令 / 改动清单 / 踩坑）
└── shots/                   验收截图（`frif2-*.png` 是本作：标题/对话/立绘/选项/流程图/鉴赏/存档/设置/回想/结局）
```

### tools 一览

| 脚本 | 作用 |
| --- | --- |
| `unpack-packdat.mjs` | 解 `PACKDAT.2` 包（索引 + 两种加密：XOR 0xFF / 32 位 ROL） |
| `unpack-iga.mjs` | 解 `IGA0` 包（IG Studio 一系，条目索引 XOR(index+2)）；解出的 `.s` 还要整体 XOR 0xFF |
| `parse-script-v2.mjs` | `.s` 二进制剧本 → JSON 场景；`--report` 打未识别 opcode 直方图 |
| `parse-igscript.mjs` | **u8 opcode 型 `.s`（Cure Girl 一系）**专用解析器：`--encoding cp932\|gbk`、`--side`、`--raw`（供对比）、`--stats`；三行命令见下 |
| `parse-frif2.mjs` | **IG u16 opcode 家族**解析器（`>>8` 为 0x08/0x04 的 8/4 字节头）：`--encoding shift_jis\|gbk`、`--report`；《フリフレ２》用的就是它 |
| `probe-ops.mjs` | 按字节窗口看某条记录（`--file/--from/--to`）或抽样某 op 的上下文（`--op 0xNN`）——重推格式的第一步 |
| `learn-ops.mjs` | 用「后面那串字节像不像文本」反推未知 op 的布局（内容判据，不靠猜） |
| `repair-ops.mjs` | 剥洋葱式自动修复未知 op；**默认只打印不写盘**，`--apply` 才落 `ops-table.json`。⚠ 它的分数会把「注册 op」当加分，只能当建议生成器，验收一律用 `align-check` |
| `align-check.mjs` | 中日两版逐条对拍 `(op,len,off)` → **解析正确率的下界**（Cure 实测 98.42% / 409 文件精确） |
| `merge-scenes.mjs` | 日/中两份场景 JSON 合并成双语（按 `src` 指令号对齐，缺字段只补不覆盖） |
| `compare-builds.mjs` | 比两版解包目录的文件长度/头部字节 —— 先用它确认「两版是同一剧本」，再谈对齐 |
| `gen-codepage.ps1` | 用 .NET 10902/936 生成 `tools/cp932.json` / `tools/gbk.json`（Node 的 small-icu 缺这两个编码，见坑表） |
| `convert-bmp.ps1` | BMP → PNG |
| `install-frif2-assets.ps1` | 第六作素材安装：解出的 PNG/OGG 铺到 `public/assets`（180 项） |
| `alpha-key.ps1` / `alpha-chara.ps1` | 立绘去黑底（泛洪，不是阈值） |
| `build-real-data.mjs` | 汇总 index / chapters / flowchart / gallery（含路线分道与节点坐标） |
| `build-translations.mjs` | 中日按 `sceneId + 序号` 配对 |
| `jp-pipeline.mjs` | 日文原版一键：解包 → 配对 → 写 `translations/` |
| `cdp-shot.mjs` / `cdp-eval.mjs` | 无头 Edge 截图 / 在页面里跑 JS（验证交互） |
| `static-server.mjs` | 零依赖静态服务器：`node tools/static-server.mjs 5199` 直接服务 `dist/`（不想起 vite 时用） |
| `build-cure-data.mjs` | **Cure Girl 的数据装配**：raw JSON → `src/data/real/{scenes,chapters.json,flowchart.json,gallery.json,index.json,meta.json}`，含 `off→下标` 换算、`routeFor()` 路线归属、按前缀族的流程图分列 |
| `build-houkago-scenes.mjs` | **放課後の先パイ 的场景装配**：`CHAPTERS / NEXT / BRANCH` 三张表 + 分支线性化 + 选项合并 + 中文补丁修字表 `CN_FIX`（u16 家族最完整的参考实现） |
| `build-houkago-data.mjs` | 由上一步的场景 JSON 汇总出 `chapters / flowchart / gallery / index / meta` |
| `flf2-prep.mjs` / `build-frif2-data.mjs` | 第六作专用：前者剥 `.s` 的 XOR 层并做中日行号对齐，后者装配 `src/data/frif2`（含 0 号校验） |
| `cdp-attach.mjs` | 连**运行中的** Electron（打包后验证） |
| `package-win.mjs` | 打包 exe（含 C# 启动器；见下方两条硬约束） |
| `verify-package.mjs` | 打包完整性自检（文件、资源、日志） |
| `reset-for-next-game.mjs` | 清空上一部作品的中间产物，重置成占位数据 |

### ⚠ 换游戏的第一件事：确认 opcode 宽度与文本布局（别直接套上一作的表）

`.s` 的字节结构**逐作不同**，`parse-script-v2.mjs`（u16 opcode，`0x0400` 那一套）只对《フリフレ》有效。
Cure Girl 是 **u8 opcode + u8 len**，照抄上一作的 opcode 表 → 每条记录错位、满屏未知 op。

```bash
# ① 看字节：找一条能肉眼认出的文本记录
node tools/probe-ops.mjs --file build/<game>/plain/jp/0619.s --from 0 --to 400
# ② 全量频次：谁最多、长度是否恒定
node tools/parse-igscript.mjs --in build/<game>/plain/jp --encoding cp932 --stats --out build/<game>/json/jp
# ③ 未知 op 的候选布局（内容判据）
node tools/learn-ops.mjs --in build/<game>/plain/jp --encoding cp932
# ④ 有双语版时：两侧对拍，一致率就是解析正确率的下界
node tools/align-check.mjs
```

三个必须自己量出来的参数（写进 `ops-table.json`，别硬编码）：

1. **opcode 宽度**：u8 还是 u16。`0x0000` 开头的 `00 04 00 24` 是 u8 的「文本 op + len=4」，当 u16 读会变成 `0x0400`——两者都能自洽，必须靠「全部文件能否恰好走到 EOF」裁决。
2. **`len` 是否含尾随文本**。Cure 实测：**不含**，总长 = `len + strlen`。当成「含」→ 每条字符串记录少跳 strlen 字节 → 级联漂移，而且常常仍能凑巧走到 EOF。
3. **字符串长度字节的位置**。多数 op 在定长头最后一个字节；少数 op 是 `[op][strlen]+text` 只有 2 字节头（Cure 的 `0x78`）。两种布局都要写进表。

验收只有一条：**每个文件都恰好走到 EOF（`tailDirty = 0`）**。指令总数、对白条数都能被「看起来合理」的错误解析伪造。
细节见 `docs/PORTING_GUIDE.md` §4.5–§4.8。

---

## 开工前先向用户要三样东西

1. **新作的解包目录**（含 `script/` 和 `asset/`）。如果只有打包文件，先用 `unpack-packdat.mjs` 解。
2. **有没有现成中文译文**。有 → 走「译文对齐」；没有 → 需要先翻译（这是最花人力的部分，先确认再动手）。
3. **路线与角色表**：几条线、几个女主、结局怎么分。这决定 `RouteId` 与流程图分道，改错了整个流程图会乱。

---

## 可直接贴给下一个 AI 的起手 prompt

```
工程在 adv-porting-kit/，是一套已跑通过《フリフレ》的 ADV 引擎 + 管线骨架，
现在内容是占位的（能 build、能起，只是没有剧情）。

我要移植的是 <作品名>，解包目录在 <路径>。

请先读 docs/NEXT_GAME.md 与 docs/PORTING_GUIDE.md，然后：
0) **先确认剧本的字节格式**（见 START-HERE「换游戏的第一件事」）：opcode 宽度、
   len 是否含文本、strlen 在哪。用 probe-ops / parse --stats / learn-ops 推，
   验收标准是每个文件 tailDirty = 0。**不要直接套上一作的 opcode 表。**
1) 用 tools/unpack-packdat.mjs 解包，报告产出的 script/asset 数量；
2) 用对应的 parser 跑一遍（u16 型用 parse-script-v2.mjs，u8 型用 parse-igscript.mjs），
   把未识别 opcode 的直方图发给我，在我确认前不要开始写场景 JSON；
3) 素材转 PNG 与去黑底后，抽查 1 张立绘四角与脸中心的 alpha；
4) 有双语版就跑 align-check.mjs，把一致率发我；
5) 只做数据，不要改 src/ 的组件与 store —— 除非报告里说明为什么必须改。

重绘/超分/改分辨率：不要。保持原版 800×600 与原始像素。
```

---

## 十七条最容易踩的坑（完整 60+ 条在 PORTING_GUIDE §10 / §10.1 / §10.2 与 PITFALLS.md）

1. **未识别 opcode 静默丢失**：未知指令若用「跳 1 字节重同步」，错一次后面全崩；现代做法是**按 length 不透明推进**（绝不漂移）+ 报告。必须看 `--report` 直方图。
2. **立绘黑底不是纯黑**：阈值法会留下灰边或吃掉头发。用泛洪 + alpha 阈值。
3. **打包后双击闪退**：运行时**不能叫 `electron.exe`**（Electron 据此判断默认 app，`app.isPackaged` 为 false → Chromium 初始化 abort）；兼容开关（`--no-sandbox --disable-gpu-sandbox`）**必须由外层启动器给**，进程内 append 无效；还要清掉宿主继承的 `ELECTRON_RUN_AS_NODE`。启动失败按 `launcher.log → runtime.log → data\boot.log` 顺序查。
4. **黑屏只有字幕**：场景开头两句本来就没有背景（原版就是这样）。`AdvStage` 已有渐变兜底，别误判成加载失败。
5. **PowerShell 5.1 读文件要显式 `-Encoding UTF8`**，否则中文注释显示成乱码，你会以为文件坏了 —— 文件其实是好的。批量 `-replace` 改写源码会真的写坏，改文件用 edit/write 工具；反过来 `Set-Content -Encoding UTF8` 会写 BOM，把 `.mjs` 写成语法错误。
6. **标记字符必须按字节判，不能按解码后的字符判**：说话人标记是字节对 `0x81 0x94`，CP932 解成 `＃`、**GBK 解成 `仈`**。按字符判 → 中文版每个文件凭空多出十几条对白，中日配对率 99%→65%（Cure 实测）。解析层要保留 `rec.raw` 原始字节。
7. **Node 22 是 small-icu，`TextDecoder` 不认 `cp932`/`gbk`**：症状是 `ERR_ENCODING_NOT_SUPPORTED` 或满屏 `���c�N`。用 `tools/gen-codepage.ps1` 预生成码表自己查；查表时注意 JSON 的键是**十六进制字符串**，用数字下标永远查不到。
8. **VM 指令的字段表不可信，从 payload 手解**：`ops-table.json` 的字段表和实测长度不符时会走 `specFail` 提前返回，`rec.args` 变 `undefined`，`u16(undefined)` 静默变 `0` —— 整条跳转链全指向 0，界面看起来「能播」但分支全废。正确做法：`decodeOne` 里存 `rec.payload = buf.subarray(off + 2, off + len)`，跳转/变量指令从 payload 手解并加长度守卫；另外**指令偏移字段名是 `r.off`（不是 `r._off`）**。
9. **三位数节点的流程图会糊成一条线**：`fitView` 把 4 万像素宽的图缩到 7%，什么都不剩。按场景 id 前缀族分列 + 每列 12 行 + `defaultViewport={{ zoom: 0.5 }}`（节点 > 80 时关掉 `fitView`），并让路线标签随作品改（否则是上一作的「教师篇/关系篇」）。
10. **流程图卡：连线别用 `<Edge>` 组件堆**：413 节点 / 3614 条边时每帧要重绘 7000+ 个 `<path>`，拖拽 25fps。把整张连线图一次画进 `<canvas>`（放进 `ViewportPortal`，随视图 transform，拖拽不重绘）→ 4ms/帧；再叠三条：模态框打开时 `app.ticker.stop()`、`.modal-backdrop:has(.flowchart-panel)` 关掉全屏模糊、节点 `memo` + 已读集合 Set 化。另注意 `activeModal` 的关闭值是字符串 `'none'`，判据写 `!== 'none'`，否则舞台停帧、关掉模态框后全黑。详见 PORTING_GUIDE §7.5。
11. **每次双击都弹「Windows 已保护你的电脑」**：exe 没签名，SmartScreen 查不到信誉就会拦（不是只有下载的文件才会）。用 `tools/sign-app.ps1` 自签一张代码签名证书，公钥装进 `Cert:\CurrentUser\Root` + `TrustedPublisher`（当前用户存储，不用管理员），再 `Set-AuthenticodeSignature` 签 exe；`package-win.mjs` 已自动做这一步。附带坑：**自写的 `.ps1` 必须存成 UTF-8 with BOM**，否则 PS 5.1 按 GBK 解析，中文引号会把脚本拆成 ParserError。
12. **同一个 `flags` 不等于同一种解码**（`PACKDAT`）：放課後の先パイ 里 `script.dat` 是 XOR `0xFF`，而同样 flags 的 `chara/bgm/voice` 是**明文**，`bmp.dat` 是 32 位 ROL keystream。判据只能是「解完看魔数 + 长度对得上」，别把 flags 当算法 key。索引每项 48 字节（名字 32 + 偏移 + flags + 原始长 + 存储长），名字是 CP932 且可能带 `\0` 填充。详见 `docs/PITFALLS.md` §A。
13. **中文补丁可能是「CP932 存的中文」**：解出来不是 GBK 乱码，而是通顺中文里混着日文字形（`她→瑤`、`传→伝`、`虽→雖`）。修法：以日文原文为锚做上下文配对，只修转歪的字形，再用 GB2312 常用字白名单批量简体化；映射表放生成器里（别在 `src/` 里替换，会连日文一起改）。机器翻译本身的质量问题不属于移植范围。详见 `docs/PITFALLS.md` §D。
14. **IGA0 条目的加密是「条目序号」不是固定 key**：IG Studio 包的每个条目按 `key = index+2` 逐字节 `XOR (key & 0xFF)`（解出来先看到 `IGA0` 头、再是逐条目乱码，别以为包坏了）；`.s` 条目还要再整体 `XOR 0xFF` 才见 `0x08xx` opcode。判据是「解完看魔数与文本能否阅读」，`unpack-iga.mjs` 已处理。
15. **PowerShell 改 UTF-8 源码会毁掉中文（本次真的毁过两个文件）**：`Get-Content` 按 GBK 读、`Set-Content -Encoding utf8` 写回 = 双重转码，`-replace` 还会因编码错位吞掉换行、把下一行代码拼进 `//` 注释。**改源码只用编辑器 / `apply_patch`**。补救：把乱码行按 `GBK.GetBytes → UTF8.GetString` 反解，有损字符（变 `?`/U+FFFD）逐行替换；别指望 `build/`、`dist/`、编辑器历史能救（本项目确认既无 sourcemap 也无本地备份）。
16. **csc 编译 C# 启动器要 UTF-8 BOM**：`.cs` 里出现「フリフレ２」这类非 GBK 字符时，不带 BOM 的源码会让 csc 按 ANSI 读而编译失败，`package-win.mjs` 随后**静默退回「electron.exe 改名」模式**（打包显示成功，双击却没反应）。另：`vite build` 的 esbuild 临时文件在 `%TEMP%` 被占用时报 `remove ...: Access is denied`，把 `TEMP/TMP` 指到工作区再构建即可。
17. **无头截图会冻结渲染**：`--headless=new` 下 CSS 动画与 Pixi 的 rAF 都不跑（连拍两张 hash 相同就是这症状），截到的是章节卡或黑屏。验证画面要在页面里 `app.renderer.render(app.stage)` 后取像素；调试时用深链 `?scene=0100&ff=800&modal=flowchart&unlock=1&skip=1` 直接跳场景/模态。另：换分辨率时必须从素材读舞台尺寸（本作 800×600，若沿用上一作写死的 1280×720 会裁切/变形）。

---

## 已验证过的技术栈（别换，换了要重做流程图上最难的那部分）

React 18 + TypeScript + Vite + PixiJS 8（WebGL，失败自动退 Canvas2D）+ React Flow（流程图）+ Electron 33。
选择理由见 `docs/ARCHIVE-frifure-README.md` §1；一句话：**树状流程图 + 细腻 UI 动效 + 中日双行排版**这三件事在 Web 栈里是现成组件，在 Ren'Py 里要自己造轮子。

## 最新一作（フリフレ２ / Free Friends 2）的交付记录

| 项 | 值 |
| --- | --- |
| 产物 | 便携包 699 MB，`フリフレ２.exe` 双击即玩，启动器已自签名（`安装本机证书.cer` 一并交付），`verify:package` 10/10 |
| 数据 | 63 场景（共通 8 / A 36 / B 19）/ 9376 句对白（8942 句带中文 95.4%，其余回退日文）/ 3 结局（`a0900`、`b0600z`、`b0610z`）/ 事件 CG 139 / 立绘 182 / 背景 135 / 语音 1292 / BGM 12 / SE 134 |
| 剧本 | **u16 opcode 家族**，IG Studio `IGA0` 包；日文原版 + 汉化补丁 v1.2 双侧；`.s` 整体 XOR 0xFF，条目索引 XOR(index+2) |
| 新增能力 | ① `tools/unpack-iga.mjs`（IGA0 解包，含条目加密）② `tools/flf2-prep.mjs` + `tools/parse-frif2.mjs`（8/4 字节头解析 + 中日行号对齐）③ `tools/build-frif2-data.mjs`（含 0 号校验）④ `tools/install-frif2-assets.ps1` |
| 改动 | `src/data/realData.ts` 整体重写（读 `src/data/frif2`、角色 sum/mik/yuk、路线 common/a/b）；`src/stage/AdvStage.tsx` 800×600 自适应 + `app.destroy()` 崩溃修复；`src/store/useGameStore.ts` 结局卡标题回退；`src/styles/adv.css` 4:3；`src/components/ConfigModal.tsx` 三角色静音 |
| 细节 | 章节 / 验收 / 已知限制见 `MIGRATION-FRIF2.md`；验证截图 `shots/frif2-*.png` |
| 清理状态 | 便携包交付后已删 `build\frif2`、`adv-porting-kit\build`、`dist\`、`tmp\`、`tsconfig.tsbuildinfo`（约 2.1 GB，均可按 `MIGRATION-FRIF2.md` §3 重建）；`build\amayoi-assets`（雨恋旧素材缓存 875 MB）未动 |

## 上一作（マーブル★ブルマ / 弹珠★布鲁马）的交付记录

| 项 | 值 |
| --- | --- |
| 产物 | 便携包 585.9 MB，`マーブル★ブルマ.exe` 双击即玩，已自签名（复用 `安装本机证书.cer`） |
| 数据 | 40 场景 / 3 194 句对白 / 22 选项 / 3 结局 / 49 组 CG（264 差分）/ 5 BGM / 1 162 语音 |
| 剧本 | **u16 opcode 家族**（与《フリフレ》《放課後の先パイ》同族），`PACKDAT` 打包，39 个 `.s`；日文原版 + 第三方汉化双侧逐场景对齐 |
| 解码 | `script.dat` XOR 0xFF；`bmp/chara/system.dat` 32-bit ROL **逐项重放**；`bgm/voice/se` 明文 OGG |
| 新增能力 | ① `tools/bmp-to-png.mjs`（自带 8/24/32 bpp BMP 解码器）② `tools/build-marble-scenes.mjs`（JP/CN 双侧对齐 + 章节/路线/选项映射） |
| 细节 | 章节表 / 验收记录 / 未做项见 `docs/ARCHIVE-marble-README.md` |
| 清理状态 | 便携包交付后已删 `build/`、`dist/`、`public/assets/`（约 1.3 GB，均可重建）；`src/data/real/` 与 `shots/marble-*.png` 保留 |

## 上一作（放課後の先パイ）的交付记录

| 项 | 值 |
| --- | --- |
| 产物 | 便携包 410.7 MB，`放課後の先パイ.exe` 双击即玩，已自签名（`安装本机证书.cer` 一并交付） |
| 数据 | 23 场景 / 2 729 句对白 / 27 处选项（62 个选项）/ 3 结局 / 22 组 CG（81 差分）/ 5 BGM / 1 041 语音 |
| 剧本 | **u16 opcode 家族**（跟《フリフレ》同族），`PACKDAT` 打包，24 个 `.s` |
| 新增能力 | ① 分支线性化生成器（`build-houkago-scenes.mjs`）② 中文补丁「修字形」管线（CP932 解码 + 上下文配对 + GB2312 白名单） |
| 细节 | 章节表 / 验收记录 / 未做项见 `docs/ARCHIVE-houkago-README.md` |

## 上一作（Cure Girl）的交付记录
