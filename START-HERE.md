# START HERE — ADV Porting Kit

面向接手 AI 与开发者的精简入口。**当前仓库为干净的可构建模板**（`src/data/real/` 仅含占位场景，`public/assets/` 为空）。

## 1. 架构边界

- **引擎层（`src/`、`electron/`）完全与原版引擎解耦**：只认 `src/types/script.ts` 定义的 `SceneScript` JSON 与 `public/assets/` 下的 PNG/OGG。接非 Noesis 引擎（Kirikiri、BGI、Artemis、NeXAS、Innocent Grey 等）只需写该引擎的解包与转 JSON 脚本，**不要改播放器核心**。
- **已验证作品（6 部）**：《フリフレ》《Cure Girl》《放課後の先パイ》《マーブル★ブルマ》《雨恋》《フリフレ２》（详细数据与差异归档于 `docs/ARCHIVE-*.md` 与 `docs/PORTING_GUIDE.md` §13）。

## 2. 环境自检

```bash
npm install
npm run build   # 预期：tsc -b && vite build 零错误（若 esbuild 报 TEMP 权限错，把 $env:TEMP 指到工作区）
npm run dev     # 本地预览占位模板
```

## 3. 接入新作必读顺序

1. [`docs/NEXT_GAME.md`](docs/NEXT_GAME.md) — 7 步换数据清单（先看这个）。
2. [`docs/PORTING_GUIDE.md`](docs/PORTING_GUIDE.md) — 解包、opcode 反推、双语对齐、柚子社流程图规范（§14）、交互与 `save/` 存档规范（§15）、60+ 踩坑表（§10）。
3. [`docs/PITFALLS.md`](docs/PITFALLS.md) — PACKDAT / u16 字节码 / 中文补丁字形修复专项坑表。

## 4. 关键铁律（高频踩坑压缩版）

1. **先量格式再解析**：换作先用 `probe-ops.mjs` / `--report` 确认 opcode 宽度（u8/u16）、`len` 是否含文本、`strlen` 偏移；唯一验收标准是所有文件恰好走到 EOF（`tailDirty = 0`）。
2. **标记字节按原始字节判**：如 `0x81 0x94` 在 CP932 是 `＃`、GBK 是 `仈`，绝不按解码后字符判；Node small-icu 缺码表用 `tools/cp932.json` / `gbk.json`。
3. **保留原版规格**：不重绘、不超分；按素材实际尺寸设 `AdvStage` 逻辑分辨率；无 alpha 立绘用泛洪去黑底（`alpha-key.ps1`）。
4. **流程图与配色**：小中型图自动走矢量柚子社树排（`meta.json` 配 `flowchartTheme`：`crimson/plum/azure/sunset/emerald/amethyst`）；超大图/日历地图型按日程与路线分页（`PORTING_GUIDE.md` §14.5）。
5. **Windows 打包硬约束**：运行时 exe 不能叫 `electron.exe`；`--no-sandbox --disable-gpu-sandbox` 由 C# 启动器外层传入并清 `ELECTRON_RUN_AS_NODE`；`.ps1`/含非 GBK 字符的 `.cs` 必须带 UTF-8 BOM；打包后注意排查目录 `Low Mandatory Level` 与 `Zone.Identifier`（`PORTING_GUIDE.md` §10）。
6. **编码纪律**：禁止用 PowerShell `Get-Content / Set-Content` 改写 UTF-8 源码。

## 5. `tools/` 分层索引（引擎适配器 + 通用后处理）

| 目录 | 职责 |
| --- | --- |
| `tools/adapters/<engine>/` | **只做解包 + 转标准 `SceneScript` JSON**（已内置 `packdat/`、`ig-iga/`、`nexas/`，新引擎新增子目录即可） |
| `tools/pipeline/` | **引擎无关通用后处理**（只认 `scenes/*.json` + `meta.json`）：`sanitize-text.mjs`（剥离补丁声明 + 繁简统一）、`align-bilingual.mjs`（双语统计）、`build-indexes.mjs`（自动生成 `index/flowchart/gallery`）、`check-assets.mjs`（全量素材 404 扫描）；一键 `npm run post:all` |
| `tools/media/` | 通用素材转换与码表：`convert-bmp.ps1` / `bmp-to-png.mjs`、`alpha-key.ps1` / `png-alpha.mjs`、`gen-codepage.ps1` / `cp932.json` / `gbk.json` |
| `tools/release/` | 通用打包与验收：`package-win.mjs`、`sign-app.ps1`、`verify-package.mjs`、`cdp-shot.mjs`、`cdp-attach.mjs`、`static-server.mjs`、`reset-for-next-game.mjs` |
