export type LanguageDisplayMode = 'bilingual_zh_top' | 'bilingual_jp_top' | 'zh_only' | 'jp_only';

export type SpritePosition = 'left' | 'center' | 'right' | 'far_left' | 'far_right';

export type RouteId = string;

export interface RouteMeta {
  zh: string;
  jp: string;
  color: string;
}

export interface AssetPipelineConfig {
  /** 立绘是否需要去黑底（24-bit 不透明黑底 BMP 设为 true；自带 Alpha 的 PNG/WebP 保持 false） */
  alphaKey?: boolean;
  /** 是否把 WAV/MP3/OPUS 等音频统一转码为 OGG（需要本机 ffmpeg；false 则直通保留原格式） */
  audioTranscodeToOgg?: boolean;
  /** 转码 OGG 码率，默认 "128k" */
  audioBitrate?: string;
}

export interface BgmLoopPoints {
  /** 循环起点（秒），跳过前奏 */
  loopStart?: number;
  /** 循环终点（秒），缺省为曲尾 */
  loopEnd?: number;
}

export interface GameMetaConfig {
  /** 作品唯一标识（用于 localStorage 键前缀，避免不同作品串档） */
  gameId?: string;
  title_zh?: string;
  title_jp?: string;
  subtitle?: string;
  footer?: string;
  /** 原版舞台逻辑分辨率（动态驱动 Pixi 画布与 CSS 比例容器） */
  resolution?: { width: number; height: number };
  /** 覆盖 index.json 的默认起始场景 ID */
  startSceneId?: string;
  /** 标题画面背景图路径（相对于 assets/，如 "system/title_logo.png"） */
  titleBg?: string;
  /** 柚子社流程图主题：crimson | plum | azure | sunset | emerald | amethyst */
  flowchartTheme?: string;
  /** 事件 CG 资源文件名匹配正则（第一捕获组作为 cgId） */
  cgPattern?: string;
  /** 路线显示标签与配色 */
  routes?: Record<string, RouteMeta>;
  /** 带语音的角色字典（供设置页单角色静音列表使用） */
  characters?: Record<string, { zh: string; jp: string }>;
  /** 素材预处理策略（供 tools/media/prepare-assets.mjs 读取） */
  assetPipeline?: AssetPipelineConfig;
  /** 按 BGM 文件名（不含扩展名）声明循环点，供无内嵌 loop tag 时回退 */
  bgmLoops?: Record<string, BgmLoopPoints>;
}

export interface SpriteLayer {
  asset: string;
  dx?: number;
  dy?: number;
  alpha?: number;
}

export type StageEffectKind = 'shake' | 'flash' | 'hop' | (string & {});

export interface StageEffectEvent {
  nonce: number;
  kind: StageEffectKind;
  /** hop 时指定角色 charaId；shake/flash 可省略 */
  target?: string;
  durationMs?: number;
  intensity?: number;
  color?: string;
}

export interface ChoiceOption {
  id: string;
  label_jp: string;
  label_zh: string;
  /** 跨场景跳转（章节之间的选择） */
  nextSceneId?: string;
  /** 同一场景内继续跑：原版脚本的选项目标是「文件内字节偏移」，已解析成命令下标 */
  nextCommandIndex?: number;
  flagChanges?: Record<string, number | boolean>;
  condition?: {
    flag: string;
    equals: number | boolean;
  };
}

export type ScriptCommand =
  | {
      id: string;
      type: 'bg';
      asset: string;
      transition?: 'fade' | 'cut';
      durationMs?: number;
    }
  | {
      id: string;
      type: 'chara';
      charaId: string;
      /** 单张整图立绘（与 layers 二选一或共用，兼容旧作） */
      sprite?: string;
      /** 多层差分拼接（底图 + 服装/表情/脸红差分），按顺序叠加 */
      layers?: SpriteLayer[];
      position?: SpritePosition;
      /** 精确舞台像素坐标（指定时优先于 position 槽位，不参与自动避让） */
      x?: number;
      y?: number;
      scale?: number;
      transition?: 'fade' | 'slide' | 'cut';
      durationMs?: number;
    }
  | {
      id: string;
      type: 'chara_clear';
      charaId?: string;
      durationMs?: number;
    }
  | {
      id: string;
      type: 'bgm';
      asset: string;
      loop?: boolean;
      fadeInMs?: number;
      /** 无缝循环起点（秒） */
      loopStart?: number;
      /** 无缝循环终点（秒） */
      loopEnd?: number;
    }
  | {
      id: string;
      type: 'bgm_stop';
      fadeOutMs?: number;
    }
  | {
      id: string;
      type: 'se';
      asset: string;
    }
  | {
      id: string;
      type: 'wait';
      durationMs: number;
    }
  | {
      id: string;
      type: 'effect';
      kind: StageEffectKind;
      /** hop 时填目标 charaId */
      target?: string;
      durationMs?: number;
      intensity?: number;
      /** flash 颜色，默认 '#ffffff' */
      color?: string;
    }
  | {
      id: string;
      type: 'dialogue';
      speaker_jp?: string;
      speaker_zh?: string;
      text_jp: string;
      text_zh: string;
      voice?: string;
      charaId?: string;
    }
  | {
      id: string;
      type: 'choice';
      prompt_jp?: string;
      prompt_zh?: string;
      options: ChoiceOption[];
    }
  | {
      id: string;
      type: 'set_flag';
      flags: Record<string, number | boolean>;
    }
  | {
      id: string;
      type: 'flag_set';
      flag: string;
      value: number | boolean;
    }
  | {
      id: string;
      type: 'flag_add';
      flag: string;
      value: number;
    }
  | {
      id: string;
      type: 'jmp';
      to: number;
      condition?: {
        flag: string;
        cmp: 'eq' | 'ge' | 'le';
        value: number;
      };
    }
  | {
      id: string;
      type: 'jump';
      targetSceneId: string;
    }
  | {
      id: string;
      type: 'scene_end';
      endingId?: string;
      endingTitle_jp?: string;
      endingTitle_zh?: string;
    };

export interface SceneScript {
  id: string;
  title_jp: string;
  title_zh: string;
  summary_jp?: string;
  summary_zh?: string;
  route: RouteId;
  thumbnail?: string;
  initialFlags?: Record<string, number | boolean>;
  commands: ScriptCommand[];
}

export interface FlowchartNode {
  id: string;
  sceneId: string;
  title_jp: string;
  title_zh: string;
  summary_jp: string;
  summary_zh: string;
  route: RouteId;
  nodeType: 'start' | 'scene' | 'branch' | 'ending';
  position: { x: number; y: number };
  thumbnail?: string;
  initialFlags: Record<string, number | boolean>;
  dialogues?: number;
}

export interface FlowchartEdge {
  id: string;
  source: string;
  target: string;
  label_jp?: string;
  label_zh?: string;
}

export interface FlowchartData {
  nodes: FlowchartNode[];
  edges: FlowchartEdge[];
}

export interface CgEntry {
  id: string;
  title: string;
  category: string;
  variants: string[];
}

export interface BgmEntry {
  id: string;
  title: string;
  asset: string;
  loopStart?: number;
  loopEnd?: number;
}

export interface GalleryData {
  cgs: CgEntry[];
  bgm: BgmEntry[];
}
