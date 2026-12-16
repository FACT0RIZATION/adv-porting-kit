# 《雨恋》（amekoi）交付记录

第五部作品。前四部的记录见 `ARCHIVE-frifure-*.md` / `ARCHIVE-houkago-README.md` / `ARCHIVE-marble-README.md`，
通用机制看 `PORTING_GUIDE.md`，本作新踩的坑追加在 `PITFALLS.md` §I。

原版目录：`D:\8_Temp\测试用文件夹\4_雨恋`，剧本是 u16 op 家族（与《マーブル★ブルマ》同一系）。

---

## 1. 成品数字

| 项 | 值 |
| --- | --- |
| 便携包 | `D:\8_Temp\测试用文件夹\雨恋`，1147.1 MB，`雨恋.exe` 双击即玩，`verify:package` **10/10** |
| 剧本 | 67 个场景 / 13920 条指令 / **11235 句对白（中日 100% 配对）** / 11 组选项 / 6 个结局 |
| 流程 | 66 个流程图节点 + 65 条边；3 处场景级分歧（0110、b0370、b0450） |
| 素材 | 879.1 MB：bg 156 / chara 314 / bgm 13 / se 57 / voice 3973 / system 51 / video 1（op.mpg） |
| 分辨率 | 原版 **1280×720（16:9）**，不是上一作的 800×600 —— 引擎常量与 CSS 一起改的 |
| 鉴赏 | 37 组 CG 差分（ev001–032、eye01–03、gameover、normalend）+ 9 首 BGM |

路线：`common` 共通线 → 0110 处二选一 → `a` 少女奪還ルート（4 条结局线里的 3 个结局）/ `b` 新たな少女ルート。
结局：AルートEND(a0290z，空壳占位) / 後悔END(a0480) / 夏祭りEND(a0490z) / ノーマルEND(b0470) / ゲームオーバー(b0510z) / 開店END(b0520)。

---

## 2. 本作与上一作的差异（改了什么）

| 位置 | 改动 |
| --- | --- |
| `src/stage/AdvStage.tsx` | `STAGE_WIDTH/HEIGHT` 800×600 → **1280×720**；`POSITION_X` 按 1280 重算（far_left 208 / left 352 / center 640 / right 928 / far_right 1072） |
| `src/styles/adv.css` | `.stage-frame` 的 letterbox 从 4:3 改 16:9（`min(100vw, 100vh*16/9)`） |
| `src/App.tsx` + `adv.css` | 标题画面直接用原版 `system/title_logo.png`（整张 1280×720 标题画，左侧竖排 logo），菜单移到右侧留白，去掉自绘 `<h1>`；不再压暗原画 |
| `src/data/realData.ts` | `ROUTE_LABELS`（共通线/夺回少女线/新的少女线）、`characterNames`（mzk=瑞希、mzh=瑞穗）、`cgIdOfAsset` 支持 `ev###`/`eye##`/`gameover`/`normalend` 三种基名 |
| `src/components/FlowchartModal.tsx` | 路线筛选按钮改成「只列数据里真有节点的路线」，不再摆一排空的「备用」 |
| `tools/build-amekoi-data.mjs` | 本作专用数据管线（解 x→JSON、双语合并、flowchart/gallery 一次产出） |
| `tools/package-win.mjs` | 运行时改名 `amekoi-runtime.exe`、启动器 `雨恋.exe`、环境变量 `AMEKOI_*`、默认输出 `../雨恋` |

数据层沿用既有 `INDEX / CHAPTERS / FLOWCHART / GALLERY` 四个 JSON，引擎本身没有改动。

---

## 3. 重新灌数据

> 交付后 `build/`（解包中间物）与 `dist/`（构建产物）已清掉，`public/assets/` 保留。
> 所以下面第一步是**重建解包目录**——原版 `*.iga` 在 `..\4_雨恋\AMEKOI\雨恋\`：

```bash
# 1) 解包日文/中文剧本与素材到 build/amekoi/{jp,cn,asset}
node tools/unpack-iga.mjs "..\4_雨恋\AMEKOI\雨恋\script.iga" build/amekoi/jp/script
node tools/unpack-iga.mjs "..\4_雨恋\Noesis20140808雨恋v15426Windows脸肿汉化组20150609CHS\cnscr.iga" build/amekoi/cn/script
#    日文素材：七个 .iga 要**逐个**解到对应子目录（脚本对目录模式会再加一层包名目录）：
foreach ($m in @{bgimage='bg';fgimage='chara';system='system';bgm='bgm';se='se';voice='voice';video='video'}.GetEnumerator()) {
  node tools/unpack-iga.mjs "..\4_雨恋\AMEKOI\雨恋\$($m.Key).iga" "build/amekoi/jp/asset/$($m.Value)" --force
}
#    中文补丁包里另有 cnsys.iga（汉化后的系统图），解出来后覆盖 asset/system。
# 2) 生成数据；脚本会自动清空旧 scenes/ 并做「源 .s / index / flowchart / chapters」对账
node tools/build-amekoi-data.mjs           # 解析 + 合并 + 写 src/data/real/**
node tools/verify-assets-amekoi.mjs        # 素材完整性与尺寸抽查
npm run build                              # tsc + vite
npm run preview -- --port 5199             # 定点截图用
```

剧本解析器的定稿在 `tools/lib/amekoi-script.mjs`（`parseScript(raw, 'jp'|'cn')`），
`0x0804` 的 8 字节布局、`0x1472/0x1473` 的 20 字节矩形、`0x0400` 的「按首个 NUL 截断」都在里面写死了，
动之前先看 `PITFALLS.md` §I。

---

## 4. 验收记录

| 项 | 结果 |
| --- | --- |
| 解析自检 | 日/中两侧各 41862 条记录、**67/67 文件 tailDirty = 0**，逐条 1:1 对齐 |
| 数据自检 | 跳转目标全部存在、`jmp.to` 与选项 `nextCommandIndex` 全部在范围内、缺失资源 0 |
| 截图 | `shots/amekoi-*.png`：标题、立绘+双语、选项、流程图、鉴赏、系统设置、结局卡、打包版实机 |
| 打包自检 | `node tools/verify-package.mjs --app "../雨恋/resources/app"` → 10/10（index/JS/背景/立绘/BGM/语音/OGG Range/SPA 兜底） |
| 实机 | 打包版窗口标题「雨恋（AmeKoi）— 简体中文移植版」，CDP 连上后点开始、切场景、开流程图均正常 |

---

## 5. 未做 / 可继续

1. **BGM 曲名**仍是 `BGM 01 · BGM01` 这类按文件名的占位，原版没给出曲名表。
2. **op.mpg** 已随素材落地（128 MB），但游戏里没有播放入口；要接的话放在标题画面「开始游戏」之后。
3. **立绘位置**统一 `center`：原版每个场景的立绘只有瑞希一人，站位差异没还原。
4. 章节标题是管线按「路线 + 4 位数字前缀出现顺序」生成的（`共通編 第N話`），不是原版文本；
   同前缀的 h/z/a 变体共用同一个编号。
5. 流程图折行布局在 66 节点下可读但连线仍有交叉，节点再多要重排 `realData.ts` 的 `ROWS_PER_COL / COL_W`。
