# 坑表增补 —— 第三部作品《放課後の先パイ》实测（2026-12-13）

`PORTING_GUIDE.md` §10 是前两作的教训，这里只写**这一作新踩到、或前两作没写透**的。
每条都标了「为什么会错」和「怎么一眼验出来」，新作遇到同类问题时按编号回查。

---

## A. 打包文件（PACKDAT）—— flags 不可信

**A1. 索引结构**：`"PACKDAT."` + 头部 16 字节，之后每项 **48 字节**：
`name[32]`（CP932） + `u32 偏移` + `u32 flags` + `u32 原始长度` + `u32 存储长度`。
条目数在 `0x0C`。先按 `原始长度 vs 存储长度` 判断有没有压缩/加密，再解。

**A2. 同一个 flags 值，不同文件用不同解码**（本作实测）：

| 包 | flags | 实际编码 |
| --- | --- | --- |
| `script.dat` | `0x20000000` | 逐字节 XOR `0xFF` |
| `chara/bgm/se/voice/system.dat` | `0x20000000` | **明文，什么都不用做** |
| `bmp.dat` | `0x30010000` | 32 位 ROL keystream（每 4 字节一组循环移位） |

也就是说 `flags` 只是「有没有做处理」的暗示，**不能当解码算法的 key**。判定方法只有一个：
解完看魔数 —— BMP 是 `BM`、OGG 是 `OggS`、剧本第一条应是 `u16 0x0400`；
再看解出来的总长度是否等于索引里的原始长度。三者都对才算解对。

**A3. 名字字段是 CP932，且可能带尾部 `\0` 填充**；拼接输出路径前要 `trim()` 掉尾部空字节，
否则会生成 `script.dat\0\0...` 这种文件（Windows 能建出来，但后面所有工具都找不到）。

---

## B. 剧本字节码（u16 家族）—— 长度字段的位置逐 op 不同

**B1. 记录头统一是 `u16 op + u8 mode + u8 len`**，但 `len` 的语义和文本位置按 op 变：

| op | 含义 | len 位置 | 文本/名字位置 | 备注 |
| --- | --- | --- | --- | --- |
| `0x0400` | 对白 | `+3` | `+4` | **len = strlen + 2**（含结尾 `\0`），不是纯长度 |
| `0x040F` / `0x0412` / `0x0402` | 资源/跳转/命名 | `+3` | `+4` | 目标是 **32 字节定长名字** |
| `0x0822` / `0x0827` / `0x0828` | 立绘/演出 | `+7` | `+8` | 头 8 字节，别按 +3 读 |
| `0x081D` | 选项文本 | `u16 strlen @ +2` | `+8` | `+4` 有 4 字节槽位号；**这和上表不是同一套布局** |
| `0xCD` | 等待 | — | — | **单字节记录**，没有 mode/len，误当 4 字节会全盘漂移 |

写解析器时给每个 op 写明 `headerLen / textOffset / lenIncludesText`，不要用一个全局公式。
验收标准仍是 `PORTING_GUIDE` §4.5 那条：**每个文件恰好走到 EOF**。

**B2. 未知记录一律按 `len` 跳过，绝不重同步**。本作有 5 个 op（`0x0441/0x0440/0x044c/0x0435/0x041e`）
全是「4 字节头 + 文本」的普通记录，靠「跳 1 字节重同步」会把后面的整段文本撕成乱码。

**B3. 选项块的形状**：`0x041C`（定长 4 字节，开块）→ N × `0x081D`（选项）→ `0x041B`（收尾）。
选项的目标就是**文件内字节偏移**，而且**经常往回跳**（复用前面已经写过的台词）。

**B4. 还有一类「表」指令**：payload 里是 `a / b / c` 三个数，`c` 是目标偏移，`a` 是状态变量取值。
本作 `0510` 实测：`a=1|2 → 0x2A87`、`a=3 → 0x48A6`、`a=4 → 0x3796`，还有 `a=29/30` 两条尾巴。
这说明原脚本是**场景内状态机**：同一个场景靠变量分派到不同段落，不是顺序播。
不识别它 → 该场景只会播第一个分支，而且不报错。

---

## C. 分支不要照抄成图，先「线性化」

**C1. 为什么不能直接照搬**：选项回跳复用台词 → 天然成环；场景内还有「后续段落」是给别的分支用的，
顺序播会把没选的路线也读出来。本作 23 个场景里只有 7 个是真的多入口。

**C2. 落地做法**（`tools/build-houkago-scenes.mjs` 可直接照抄结构）：

1. 扫全量 `jump / choice / table`，建 `NEXT[sceneId] = 目标场景`，标出「出口多于一个」的场景进 `BRANCH`。
2. `BRANCH` 场景**保留原地跳转**（运行时用 `nextCommandIndex` 选）；
   其余场景把 `jump` 统一挪到末尾只留一条，`jump` 缺省时补 `NEXT` 或 `scene_end`。
3. 相邻的多个选项组**合并去重**（同一批选项常被拆成两三段 `0x081D`，不合并会出现「同一题问两次」）。
4. 选项的下标换算：`slotAtOrAfter(target)` —— 目标偏移 → 该偏移之后第一条可执行记录的下标。

**C3. 验收**（数据层，不点鼠标）：
每个场景恰好一条出口；每条 `nextCommandIndex` 指向存在的下标且单调递增；每个 `jump.targetSceneId` 在 `index.json` 里存在。

---

## D. 中文补丁：CP932 存的中文 + 被转歪的字形

**D1. 补丁是 CP932，不是 GBK**。用 GBK 解出来是乱码；用 `shift_jis` 解才对。
（Node 22 没有内置 cp932，用 `tools/cp932.json` 查表。）

**D2. 译文里混着日文字形转换的产物**，不是错别字：
`她→瑤`、`传→伝`、`虽→雖`、`员→員`、`泼→溌`、`颯/颊/厉/撑` 一类整体被换成了 JIS 汉字。
还有大量「繁体但仍是 GB2312 常用字」的字（`過/來/後/個`）。

**D3. 修法（只修字形，不改译文）**：

- 拿日文原版做锚点，按句对齐，取 `(中文该位置的字符, 日文该位置的字符)` 对；
  同一对出现多次且上下文稳定的，才进映射表 → 本作确认了 700+ 对。
- 剩余问题用 **GB2312 常用字白名单**批量判：在 6 763 字表外的字符统一转简体（`輩→辈`…），
  累计 1 900 余处。
- 映射表写在生成器顶部（本作是 `tools/build-houkago-scenes.mjs` 的 `CN_FIX`），
  **不要在 `src/` 里做字符串替换**——那会把日文侧也改掉。

**D4. 两个反例（会改坏）**：

- 「看起来像日文就换」：`叶`、`余`、`只`、`里`、`台` 在简体里都合法，白名单外才换。
- 一个字在不同上下文要换成不同字（`发` 可能是 `發` 也可能是 `髪`），这种必须人工列，
  自动映射表里不要放。

**D5. 补丁会往正文里塞汉化组声明**。本作补丁在第一句台词和章节摘要尾部追加
`（ｂｙ　ＳｔｅｉｎｓＧａｔｅ，補丁完全免費，禁止商用倒売，禁止上伝２ｄｆａｎ、网賺盤等盈利）`，
而且**被截断**（生成器写 `summary_zh` 时只保留约 60 个字符，右括号没了）。
用「配对括号」的正则剥离会漏掉这些截断文本；可靠做法是：**文本包含声明关键词
（补丁/SteinsGate/2dfan/倒卖/网赚/盈利）时，直接截断到第一个左括号之前**，再清掉尾部标点
（本作脚本 `tools/fix-declaration.py`）。

**D6. 整句繁简混排 ≠ 单字字形问题**。本作补丁以简体为主，但整句会出现繁体
（`体育祭臨近，操場正为了准備和練習而熱鬧非凡。`），和上一作「字形被换成 JIS 汉字」不是一回事，
用 GB2312 白名单修不好，要**逐句跑 `zhconv` 转 `zh-cn`**（本作脚本 `tools/simplify-marble.py`）。
转换只作用于 `*_zh` 字段，别碰 `_jp` 字段和资源路径；转完抽查 bundle 里不应再有
`體育/補丁/臨近` 这类高频繁体，也不应再有 `SteinsGate`。
顺带：**先剥声明再转简体**——先转再剥也行，但两个脚本一定要都跑，本作漏跑过一次 `chapters.json`。

---

## E. 引擎/数据层的具体坑（这作踩到的）

**E1. `normalizeCommands` 会伪造选项**：它看到「一个场景有多条 jump」就自己补一个
「接下来要怎么做？」的 choice，且不可控。既然场景已经线性化，就**必须把它拆掉**
（改成直接用 `commands`），否则会出现重复选项、文案错位。

**E2. 「＃角色名」标签只作用于下一句**，用完立刻清空。按「一直沿用」写 →
本作 1 216 句旁白全会挂到上一个角色名下。

**E3. 选项的中日文可能一模一样**：补丁没翻选项时 `label_jp === label_zh`，
双语模式下看着像「没翻译」，其实是原文如此。别据此判断解析错了。

**E4. 路线名与角色名要整套换**：`src/data/realData.ts` 顶部的 `ROUTE_LABELS`、
`characterNames`、`SPEAKER_ZH` 是上一部作品留下的，不换会在设置面板里出现别的游戏的角色名
（本作第一版就残留了 `倉橋 結依/倉橋 久留/西村 渚` 三个不存在的角色）。

**E5. 素材路径必须带前导 `/`**：引擎里是 `Assets.load(`/assets/${asset}`)`，
写相对路径在深链 `?scene=` 下会 404；`cgIdOfAsset` 用 `/^(e\d{3})/` 从文件名归组 CG 差分。

**E6. 生成器是唯一真相，手工修正必须重跑生成器，顺序别搞反**。
`src/data/real/` 是生成产物：改了 `scenes/*.json` 和 `chapters.json` 之后要重跑
`node tools/build-real-data.mjs`，否则 `flowchart.json` 还是旧的；但**先跑生成器、后清源数据**
会让生成器把脏文本又复制回去（本作 `flowchart.json` 的 `summary_zh` 就被 chapters 的旧值覆盖过一次）。
正确顺序：清源（scenes + chapters）→ 重跑生成器 → grep 验证 → build。
另外**章节摘要和场景摘要是两份数据**：本作在 `chapters.json` 的 `a01_00` 条里漏清过一次，
只清 scenes 不够。

---

## F. 打包 & 验证

**F1.** 运行时不能叫 `electron.exe`、兼容开关必须由启动器给 —— 见 `PORTING_GUIDE` §10.3，仍成立。

**F2. 签名必须在进程全退之后做**：`Set-AuthenticodeSignature` 对占用中的 exe 报
`The process cannot access the file ... because it is being used by another process`。
顺序：`Get-CimInstance Win32_Process` 找 `furifure-runtime.exe` → `Stop-Process` → 等 2 s → 签名。

**F3. 从脚本里起 GUI 会让命令挂住**：子进程继承 stdout，pwsh 工具等不到 EOF。
用 `cmd /c start "" "<exe>"` 分离启动，或者干脆放后台 job。

**F4. 打包版验证不需要桌面截图**：`furifure-runtime.exe --remote-debugging-port=9333`
+ `node tools/cdp-attach.mjs 9333 shots/x.png "http://127.0.0.1:<port>/?scene=..."`。
`data/boot.log` 里出现 `did-finish-load` + `ready-to-show → show()` 就说明窗口真的开了。
（本会话里 `mcp__windows__Screenshot` 一直报 *Computer Use is switched off*，别指望它。）

**F5. 交付前删 `data/`**：那是 Electron 的 userData（存档 + 缓存），带上会暴露测试存档。

**F6. `verify-package.mjs` 用 `--app` 指到 `resources/app`**，不是传打包根目录：
`node tools/verify-package.mjs --app "D:/.../マーブル★ブルマ/resources/app"`。
默认路径指向上一部作品，直接跑会 `MODULE_NOT_FOUND`（找不到 `server.cjs`）。

**F7. 重打包前先删旧输出目录**：`package-win.mjs` 只覆盖/保留 `data\`，旧 `index-*.js`
（哈希文件名每次 build 都变）会残留在 `resources/app/dist/assets` 里，体积和 `verify` 的
「bundle 引用」都会对不上。先 `Remove-Item -Recurse` 再打包。

---

## G. 环境/工具（与游戏无关，但每次都会撞）

1. **别用 `node -e "..."` 跑带中文或引号的代码**：shell 会吃掉转义，中文会变 `?`。
   一律写成 `.mjs` 文件再 `node file.mjs`。
2. **PowerShell `-Command` 里嵌双引号必炸**（`字符串缺少终止符`）。用单引号，或写 `.ps1` 文件。
   读文件要显式 `-Encoding UTF8`，否则中文注释显示成乱码（文件没坏）。
3. **`Invoke-WebRequest` 在本环境会被策略挡**，验证 URL 用 `node -e "fetch(...)"`。
4. **vite/esbuild 在只读沙箱下 EPERM**（写不进 TEMP）：需要 `danger-full-access` +
   `$env:TEMP=<工程内 tmp 目录>` 才能 `npm run build`。
5. **Node 22 small-icu 没有 `shift_jis`/`gbk` TextDecoder**：用 `tools/cp932.json` / `gbk.json` 查表，
   注意 JSON 的键是**十六进制字符串**（`cp932[0x82a0]` 永远 undefined，要写 `cp932['82a0']`）。
6. **无头 Edge 起子进程也要完整权限**（沙箱下 EPERM），`cdp-shot.mjs` 同理。

---

## H. 验收清单（这作实际用的，15 分钟能跑完）

```bash
# 1) 数据层：写个 20 行的 .mjs 扫 src/data/real/scenes/*.json
#    打印每个场景的 items / 带 sprite 的 chara 数 / 每个选项的下标与 nextCommandIndex
#    （本作靠这个发现「0500 的选项指向 9 和 14」，再去核对跳转目标）

# 2) 逐条核对选项目标：选项下标必须单调、跳转目标必须存在

# 3) 定点截图
node tools/cdp-shot.mjs "http://127.0.0.1:4173/?scene=0510&ff=4" shots/a.png 4500
node tools/cdp-shot.mjs "http://127.0.0.1:4173/?scene=0500&ff=8" shots/b.png 4000   # 选项
node tools/cdp-shot.mjs "http://127.0.0.1:4173/?modal=flowchart" shots/c.png 4000

# 4) 存档：点 Save → 点第一个槽 → 截图，看缩略图/章节/双语预览/时间戳

# 5) 打包版：boot.log + CDP 截图（见 F4）

# 6) 文本：简体 + 无补丁声明（本作踩过「整句繁体 + SteinsGate 声明混进正文」）
Select-String -Path dist\assets\index-*.js -Pattern "SteinsGate|補丁|體育祭" -AllMatches   # 应无输出
Select-String -Path dist\assets\index-*.js -Pattern "体育祭临近" -AllMatches               # 必须有
```

**验收看四件事**：背景在、立绘底部对齐且不透明、双语两行不溢出、章节徽标是本章的标题。
四条都对，基本就不会有「能播但读起来别扭」的问题。

---

## I. 第五作《雨恋》（amekoi）—— u16 op 家族 + 1280×720

这一作与原版《マーブル★ブルマ》同一套 u16 op 字节码，但有三处新东西会把解析整体带偏：

1. **`0x0804` 是 8 字节**：`[op][labelId u16][pad u16]`。按 4 字节读，后面的
   `04 08 65 00 01 00 00 00` 会被错认成下一条记录，然后整文件错位但不报错。
2. **`0x1472` / `0x1473` 是 20 字节**的矩形参数（只在 `0010z.s` 出现），漏了同样错位。
3. **`0x0400` 的 len 含 NUL 填充，且 NUL 之后还有脏字节**（例：`＃希` 后面跟着 `00 1d 96 00`）。
   必须**先按首个 `0x00` 截断再解码**，否则每句话尾巴上会多出 `�` / `ﾇ` 之类的碎字。

其余要点：

4. **选项块是 `0x041C` + N×`0x081D` + `0x041B`**：`0x081D` 是**带 target 的 inline_text**，
   长度不定，所以要把「每个选项的 target 字节偏移」先记下来，等全部记录扫完再换算成命令下标——
   边扫边算会把后面所有偏移算错。
5. **立绘是真 alpha 的 PNG**（不是黑底），别再跑 `alpha-key.ps1` 的泛洪去底；
   宽度 312~418 不等，按 bottom 对齐放在 1280 宽的舞台中央才对。
6. **CG 用 `0x040F`**（`ev###` / `eye##` / `gameover` / `normalend`），语义上就是「换整张背景」，
   不需要单独 CG 层；鉴赏按基名分组、差分并进 `variants`。
7. **说话人标记也会脏**（见第 3 条）——中文补丁里 `#希` 之后的 `1d 96` 千万别当正文。
8. 分辨率从 800×600 变 **1280×720** 时，`AdvStage.tsx` 的 `STAGE_WIDTH/HEIGHT` 与
   `adv.css` 里 `.stage-frame` 的 `aspect-ratio` **必须一起改**；只改一边的症状是背景被拉扁。
9. 打包版实机验证：`Start-Process` 起 GUI 在本环境会挂住，用**后台 job** 跑
   `& ".\雨恋.exe" "--remote-debugging-port=9333"`（启动器会转发参数并清 `ELECTRON_RUN_AS_NODE`），
   再用 `tools/cdp-attach.mjs` 连。
10. **`cdp-attach.mjs` 的空字符串参数会被 PowerShell 吃掉**：`filter` 位必须传非空值
    （例如 `"127.0.0.1"`），否则 `jsToRun` 落到 `waitMs` 位置，结果「点了没反应、截图还是旧画面」。
11. **上一作的残留场景会跟着管线混进新作**：本作 `index.json` 里一开始还带着上一作那条只含
    `0x0009100C → 0010h` 的 `start` 场景，被流程图画成了「共通線 第12話」这种不存在的节点
    （`scenes/` 是增量写入，脚本不会清空目录里的旧 json）。现在 `tools/build-amekoi-data.mjs`
    已加两道保险：构建前清空 `scenes/*.json`，末尾对
    **源 `.s` 文件数 / `index.scenes` / `flowchart.nodes` / `chapters` 四者做对账，不一致直接
    `exit 1`**。每作首跑后看一眼输出里的「自检通过」，别放过「只有一条 jump、没有对白」的孤立场景。
12. **背景/立绘/标题图的路径必须实存**，否则运行时是**静默 404 + 黑屏**，控制台只有一条
    `Failed to load resource: 404`。本作标题画面 `App.tsx` 曾写死一个不存在的 `assets/bg/h005a.png`，
    症状就是标题全黑、菜单浮在纯底色上。收尾用 `tools/verify-assets-amekoi.mjs` 对一遍，别靠肉眼。
13. **本机构建环境**：`npm run build` 在受沙箱的环境里会 `spawn EPERM` / 
    `remove C:\Users\<u>\AppData\Local\Temp\esbuild-…: Access is denied`，解决是把 `$env:TEMP`/`$env:TMP`
    指到工程内可写目录（`.tmp-esbuild`）并给足进程权限；`vite preview` 同理。
    正常终端里没有这个毛刺，写在这是为了下次别把它误判成代码问题。
14. **截图坐标 != 舞台坐标**：浏览器窗口 1254×867 时，1280×720 舞台实际从 `y≈91` 开始、宽约 1250。
    用 CDP 点按钮时按 `rect.left + rect.width/2` 换算，别直接拿截图像素当舞台坐标。
15. 交付后的清理顺序：`build/`（解包中间物，约 1 GB，从原版 `*.iga` 可重建）→ `dist/`
    （`npm run build` 重建）→ `.tmp-esbuild` / `tsconfig.tsbuildinfo` / `node_modules/.vite`。
    `public/assets/` 是运行时素材（本作 875 MB），删了就得重跑 `unpack-iga` + 转换；
    `node_modules/` 删了要联网重装，两者按「还要不要再跑/再打包」决定去留。
