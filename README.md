# ADV 移植工具包（Noesis 系列作品通用）

一套把老式 Windows Galgame（`PACKDAT.2` 打包 + 二进制 `.s` 脚本 + 800×600 素材）
接进现代 Web 桌面端播放框架的引擎与管线。已用《フリフレ》(2009) 完整跑通并交付。

**接手者先读 [`START-HERE.md`](START-HERE.md)，接新作读 [`docs/NEXT_GAME.md`](docs/NEXT_GAME.md)。**

## 能力

- **中日双语同屏**：上下两行，可切「仅中 / 仅日 / 日在上」，Backlog 同样双语并可单句重放语音
- **树状剧情流程图**：React Flow，可拖拽缩放，已读解锁、未读锁定，点击任意节点带 flag 跳转
- **现代 ADV 标配**：快进（含未读）/ 自动播放 / 隐藏 UI / 滚轮推进（Backlog 滚到底即关闭）/ 多页多槽存档（自动截缩略图）/ CG 鉴赏（差分循环）/ BGM 播放器 / 四路音量与单角色静音
- **原版规格**：800×600 不重绘不超分，等比例 letterbox；立绘表情切换走 crossfade + tween
- **二进制剧本管线**：解包 → opcode 解析 → 素材转换 → 去黑底 → 路线/流程图生成 → 中日对齐，一键 `npm run pipeline`
- **Windows 打包**：双击即玩，含 C# 启动器、三处日志与完整性自检

## 一分钟上手

```bash
npm run build      # 通过（当前是占位数据）
npm start          # 起窗口
npm run pipeline   # 跑整条素材/剧本管线（需要先把新作解包目录放进来）
npm run package    # 打包成 exe
```

## 目录

| 路径 | 内容 |
| --- | --- |
| `src/` | 引擎（types / data / store / stage / components / audio） |
| `tools/` | 15 个管线与验证脚本 |
| `electron/` | Electron 壳 + 本地静态服务器 |
| `docs/` | `NEXT_GAME.md`（7 步）、`PORTING_GUIDE.md`（13 章机制与坑表）、上一部作品的归档说明 |
| `public/assets/` | 素材目录（bg / chara / se / bgm / voice，现在为空） |
| `shots/` | 上一部作品的 10 张截图，作为新作的目标画质基准 |

## 技术栈

React 18 · TypeScript · Vite · PixiJS 8 · React Flow · Electron 33。
Node 20+ / npm 10+；Windows（打包脚本用 csc.exe，Windows 自带，无需 VS）。
