# ARCHIVE — 《マーブル★ブルマ / 弹珠★布鲁马》移植记录（第四部作品）

> 引擎骨架与流程沿用 [`START-HERE.md`](../START-HERE.md) 与 [`PORTING_GUIDE.md`](PORTING_GUIDE.md)；
> **这一作新增的坑已补进 [`PITFALLS.md`](PITFALLS.md) 的 I 部分**。

---

## 1. 量级

| 项 | 值 |
| --- | --- |
| 原版 | `[081010] マーブル★ブルマ`（F&C 2008），800×600，`PACKDAT` 打包（`script.dat` / `bmp.dat` / `chara.dat` / `bgm.dat` / `se.dat` / `voice.dat` / `system.dat`） |
| 中文 | 第三方汉化补丁（`マーブルブルマ汉化`），同样 `PACKDAT`，只替换 text/script 与部分素材 |
| 剧本 | 39 个 `.s`，**u16 opcode 家族**（`0x0400` 那一套，与《フリフレ》《放課後の先パイ》同族） |
| 内容 | 40 个场景节点 / **3 194 句对白** / 22 处选项（序章 2 + 共通 3 + 露娜 3 + 沙希 3 + 备用 11）/ 3 结局（露娜 / 沙希 / 第三女主） |
| 美术 | 97 张背景（+ 264 张 CG 差分，49 组事件 CG） |
| 立绘 | 389 张 ARGB **334×600**（`{chara}_1_{表情}_{服装}.bmp`，含 `*_ds` 差分与 `_mask` 遮罩） |
| 音频 | 5 BGM / 3 SE / 1 162 语音，全是 OGG |
| 素材体积 | 转换后 318.0 MB（bg 约 97 张 / cg 264 张 / chara 389 张 / voice 1162 条） |
| 成品 | 便携包 **585.9 MB**，`マーブル★ブルマ.exe` 双击即玩，已自签名 |

## 2. 剧本格式与解码（这一作实测，和上一作不同）

- `script.dat`：**XOR 0xFF**。解出来是 CP932 的 u16 记录流，所有文件都能恰好走到 EOF 且 `tailDirty=0`。
- `bmp.dat` / `chara.dat` / `system.dat`：**32-bit ROL 键流**（不是 XOR）。关键细节：
  每一帧都从 key 初始值重新开始，key 由 `readUInt16LE(frame)(keys)` 推进、变换量与 `IMAGE_KEYS` 无关——
  实测用 `ROL(byte, shift)` 的链式 key 能解出「BM」magic 与正确长度，**逐项重放**才是对的；
  中途复用上一项的 key 会解出花屏（见 PITFALLS §I1）。
- `bgm.dat` / `voice.dat` / `se.dat`：明文 OGG，无需解码。
- 记录头：`op u16 + len u16`；`text` 的 len 是 `align4(strlen+1)`（含 1 字节尾 NUL），字符串在记录内、CP932 编码。
- 实测 opcode：`0x0400` 文本 / `0x081D` 跳转（u16 源偏移 + u32 目标偏移 + 文本）/ `0x041C` 选项块开始 / `0x041B` 选项块结束 /
  `0x146E` 选项条目（x y color time 各 4 字节）/ `0x080D` 条件跳转 / `0x0804` 标记设置 / `0x106A` 章节标签 / `0x1006` 背景 /
  `0x0C50` 立绘 / `0x0551` 表情 / `0x0E0C` 语音 / `0x0404` 演出 / `0x080A` 等待 / `0x0140` 存档点 / `0x041B` 选项关闭。

## 3. 这一作专属的处理

1. **章节表**：场景 id 前缀映射到章节（`0000` 序章、`a01_00`~`a05_00` 露娜线、`b01_00`~`b05_00` 沙希线、`c00_00` 第三女主、`a10_01/b10_01/c00_00` 结局），
   表在 `src/data/real/chapters.json`。
2. **分支线性化**：`tools/build-marble-scenes.mjs` 里的 `NEXT` 表把每个场景的 `jump` 目标收成单链；
   选项的 `nextSceneId` 映射到「主线继续」的后续场景，保证线性播放不断流。
3. **说话人与语音**：脚本里的「＃角色名」只作用于紧随其后的一句，用完即清（与上一作相同）；
   语音按文件内出现顺序与 `voice/lun0001.ogg` 等文件配对，`charaId` 取当前说话人。
4. **立绘站位**：场景里 1 人 → `center`；2 人 → 面向观众左/右各一（底对齐、锚点 `(0.5, 1)`）。
5. **素材转换**：`tools/bmp-to-png.mjs` 自带 BMP 解码器（支持 8/24/32 bpp、BI_BITFIELDS、自定义调色板），
   `tools/convert-assets.mjs` 把 `build/marble/asset/{bg,chara,system}` 批量转 PNG 到 `public/assets/{bg,chara}`，并把音频复制到 `public/assets/{bgm,voice}`。
6. **简体化与声明剥离**：汉化补丁是「简体为主 + 混入繁体/异体字」，且在正文句尾塞了汉化组声明
   （`（ｂｙ　ＳｔｅｉｎｓＧａｔｅ，補丁完全免費…）`，部分被截断）。用 `tools/simplify-marble.py`（`zhconv` 全量转 `zh-cn`）
   与 `tools/fix-declaration.py`（按括号截断声明，兼容无闭合括号的截断文本）处理后重灌数据；
   场景、`chapters.json`、`flowchart.json` 已无繁体残留，构建产物内联 bundle 也确认无声明字符串。

## 4. 验收记录

| 层 | 手段 | 结果 |
| --- | --- | --- |
| 剧本 | `tools/build-marble-scenes.mjs` 解析 + 逐文件 `tailDirty` 检查 | 40 场景 / 3784 条命令 / 3 194 对白 / 22 选项 / 3 结局 |
| 剧本对照 | JP 与 CN 双侧逐场景对齐（同场景 → 对白逐条配对） | 每句都有中/日两版，`zh_sha`/`jp` 双语输出 |
| 画面 | `tools/cdp-shot.mjs` 无头浏览器截图 | 标题 / 流程图 / 序章选项 / 立绘 `/marble-alpha2.png` / 鉴赏 / 设置 / 存档 |
| 立绘 alpha | `tools/png-alpha.mjs` 统计 PNG alpha 通道 | 透明 98528 / 不透明 97445 / 边缘过渡 4427 像素，符合立绘 |
| 音频 | `verify-package.mjs` 内 fetch OGG Range | 200 + 206 |
| 打包 | `tools/verify-package.mjs` | 10/10 通过（index、bundle、背景、立绘、BGM、语音、Range、SPA 兜底） |
| 文本 | 用户反馈后复查：`zhconv` 转简体 + 剥离汉化组声明，bundle 内 `体育祭临近` 10 处、无 `SteinsGate`/声明残留 | 通过 |

截图在 `shots/`：`marble-title.png` / `marble-flow.png` / `marble-choice.png` / `marble-chara2.png` / `marble-alpha2.png` / `marble-gallery.png`。

## 5. 已知未做 / 风险项

- 立绘表情（`表情` 差分）目前只取场景里出现的第一张，`#表情` 指令按文件顺序平移，个别场景可能错位。
- CG 演出没有做「遮罩 → 淡入」细节，直接叠画；`_mask` 遮罩未使用。
- 选项跳转是「近似映射」到主线场景，不是原作的字节偏移跳转；分支结构以流程图为准。
- 素材是 PNG 直出（318 MB），可压 WebP 或 zopfli（与上一作相同）。
- 语音与说话的配对按顺序，个别「女仆/无语音」句可能错位一格。

## 6. 交付与清理状态（2026-12-13）

- 便携包 `マーブル★ブルマ`（585.9 MB）已交付并被用户取走；`verify-package` 10/10、两个 exe 签名 Valid。
- 用户确认后已清理可重建的中间产物：`build/`（解包与转换中间件）、`dist/`、`public/assets/`（素材转换产物）、
  `tmp/`（无头浏览器配置）与未引用的调试截图，合计约 1.6 GB。
- 保留：`src/data/real/`（40 场景全量数据）、`docs/`、`tools/`（含 `simplify-marble.py`、`fix-declaration.py`）、
  `shots/` 下 7 张关键验收图。要再次出包，按 `START-HERE.md`「3. 重新灌数据」从 `3_marble` 原版重跑
  解包 + 素材转换即可（约 15 分钟）。
