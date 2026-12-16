# ADV Porting Kit

引擎无关的现代双语视觉小说播放框架与老式 Galgame 移植管线（React 19 + TypeScript + PixiJS 8 + Zustand + `@xyflow/react` + Electron 33）。已在 6 部跨引擎作品（Noesis / IG Studio / F&C / Innocent Grey，4:3 与 16:9）上验证并交付。

> 接手入门：[`START-HERE.md`](START-HERE.md) ｜ 接入新作：[`docs/NEXT_GAME.md`](docs/NEXT_GAME.md) ｜ 原理与踩坑：[`docs/PORTING_GUIDE.md`](docs/PORTING_GUIDE.md)

## 架构与适用范围

- **播放层（`src/` + `electron/`）——引擎无关**：只消费标准 `src/data/real/*.json`（见 `src/types/script.ts`）与 `public/assets/{bg,chara,bgm,se,voice}/` 下的 PNG / OGG。**任意老式 Galgame 引擎**（Kirikiri/KAG、BGI、Artemis、CatSystem2、RealLive/Siglus、NeXAS 等）只要提供对应的「解包 + 剧本转 `SceneScript` JSON」脚本即可直接复用整套播放器与打包管线。
- **管线层（`tools/`）——按原版引擎插拔**：已内置 `PACKDAT`/`PACKDAT.2`、`IGA0`、u8/u16 `.s` 脚本解析、NeXAS 实验工具、BMP→PNG、泛洪去黑底、无头 Edge 截图验收与 Windows 便携打包。

## 核心能力

- **双语同屏**：中上日下 / 日上中下 / 仅中 / 仅日即时切换，Backlog 同步双语。
- **柚子社风流程图**：三态矢量节点 + 自动树排 + 6 套内置主题（`meta.json` 配置 `flowchartTheme`），支持大图 Canvas 渲染与按日历/路线分页。
- **现代 ADV 交互**：右键可配（设置 / 流程图 / 隐藏 UI）且任意弹窗右键返回；Backlog 单句回跳并还原画面/BGM；16ms 极速 Skip 与精准已读边界；多立绘同位自动避让与防幽灵；长 SE 实时音量与切句停止。
- **便携存储与打包**：存档/设置/进度原子落盘至游戏根目录 `save/{saves,config,progress}.json`；Electron 33 + 固定本地端口 + C# 启动器一键打包。

## 快速开始

```bash
npm install
npm run post:all   # 通用后处理：文本净化 → 双语统计 → 生成索引 → 素材 404 扫描
npm run build      # 当前为空白占位模板，开箱零错误通过
npm run dev        # 本地预览
npm run package    # 打包 Windows 便携版
```

## 目录

| 路径 | 职责 |
| --- | --- |
| `src/` | 引擎无关播放层（所有作品差异项均收拢于 `src/data/real/meta.json`） |
| `electron/` | 主进程（固定端口 + 便携目录）与静态/存档服务（`/api/storage/*`） |
| `tools/adapters/` | 按原版引擎分目录（`packdat/`、`ig-iga/`、`nexas/`），只负责解包与转 `SceneScript` JSON |
| `tools/pipeline/` | 引擎无关通用后处理（`sanitize-text` / `align-bilingual` / `build-indexes` / `check-assets`） |
| `tools/media/` | 通用素材转码（BMP→PNG、泛洪去黑底、CP932/GBK 码表） |
| `tools/release/` | 通用验收与 Windows 便携打包（`package-win` / `sign-app` / `verify-package` / `cdp-shot`） |
| `docs/` | `NEXT_GAME.md`、`PORTING_GUIDE.md`、`PITFALLS.md` 及历作归档 |
| `public/assets/` | 运行时素材目录（已 `.gitignore`） |
