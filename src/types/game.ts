import type { LanguageDisplayMode, SpriteLayer, SpritePosition } from './script';

export interface ActiveSprite {
  charaId: string;
  sprite?: string;
  layers?: SpriteLayer[];
  position?: SpritePosition;
  x?: number;
  y?: number;
  scale?: number;
  transition: 'fade' | 'slide' | 'cut';
  durationMs: number;
}

export interface BacklogEntry {
  id: string;
  sceneId: string;
  speaker_jp?: string;
  speaker_zh?: string;
  text_jp: string;
  text_zh: string;
  voice?: string;
  charaId?: string;
}

export interface SaveSlotData {
  slotId: number;
  savedAt: string;
  sceneId: string;
  commandIndex: number;
  sceneTitle_jp: string;
  sceneTitle_zh: string;
  previewText_jp: string;
  previewText_zh: string;
  thumbnailDataUrl: string;
  flags: Record<string, number | boolean>;
  currentBg: string | null;
  activeSprites: ActiveSprite[];
  currentBgm: string | null;
  backlog: BacklogEntry[];
}

export type RightClickAction = 'config' | 'flowchart' | 'hide_ui';

export interface GameConfig {
  languageMode: LanguageDisplayMode;
  textSpeed: number; // chars per second (20..120, 0 = instant)
  autoDelayMs: number; // 800..4000
  skipUnread: boolean;
  bgmVolume: number; // 0..1
  seVolume: number; // 0..1
  voiceVolume: number; // 0..1
  mutedCharacters: Record<string, boolean>;
  unlockAllFlowchartAndCg: boolean;
  rightClickAction?: RightClickAction;
}
