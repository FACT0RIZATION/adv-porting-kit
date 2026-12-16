export type LanguageDisplayMode = 'bilingual_zh_top' | 'bilingual_jp_top' | 'zh_only' | 'jp_only';

export type SpritePosition = 'left' | 'center' | 'right' | 'far_left' | 'far_right';

export type RouteId = 'common' | 'a' | 'b' | 'c' | 'd';

export interface BilingualText {
  jp: string;
  zh: string;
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
      sprite: string;
      position: SpritePosition;
      transition?: 'fade' | 'slide';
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
}

export interface GalleryData {
  cgs: CgEntry[];
  bgm: BgmEntry[];
}
