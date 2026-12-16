import indexJson from './real/index.json';
import chaptersJson from './real/chapters.json';
import flowchartJson from './real/flowchart.json';
import galleryJson from './real/gallery.json';
import metaJson from './real/meta.json';
import type { FlowchartData, FlowchartNode, GalleryData, RouteId, SceneScript } from '../types/script';

interface ChapterMeta {
  title_zh: string;
  title_jp: string;
  summary_zh: string;
  summary_jp: string;
  route: RouteId;
}

const CHAPTERS = chaptersJson as Record<string, ChapterMeta>;
const GALLERY = galleryJson as unknown as GalleryData;
const INDEX = indexJson as { start: string; scenes: string[]; endings: string[] };

const rawModules = import.meta.glob<{ default: SceneScript }>('./real/scenes/*.json', {
  eager: true
});

/** 日文译文叠加层：键为 sceneId，值为 { commandId: { text_jp, speaker_jp, text_zh } } */
const translationModules = import.meta.glob<{
  default: Record<string, Record<string, { text_jp?: string; speaker_jp?: string; text_zh?: string }>>;
}>('./real/translations/*.json', { eager: true });

const TRANSLATIONS: Record<string, Record<string, { text_jp?: string; speaker_jp?: string; text_zh?: string }>> = {};
for (const mod of Object.values(translationModules)) {
  for (const [sceneId, lines] of Object.entries(mod.default ?? {})) {
    TRANSLATIONS[sceneId] = { ...(TRANSLATIONS[sceneId] ?? {}), ...lines };
  }
}

function charaIdFromVoice(voice?: string): string | undefined {
  if (!voice) return undefined;
  const name = voice.split('/').pop() ?? '';
  const m = /^([a-z]{3})/i.exec(name);
  return m ? m[1].toLowerCase() : undefined;
}

function normalizeScene(raw: SceneScript): SceneScript {
  const meta = CHAPTERS[raw.id];
  const overlay = TRANSLATIONS[raw.id] ?? {};
  const commands = raw.commands.map((cmd) => {
    if (cmd.type !== 'dialogue') return cmd;
    const lineOverlay = overlay[cmd.id];
    return {
      ...cmd,
      text_jp: lineOverlay?.text_jp ?? cmd.text_jp ?? '',
      speaker_jp: lineOverlay?.speaker_jp ?? cmd.speaker_jp ?? '',
      text_zh: lineOverlay?.text_zh ?? cmd.text_zh,
      charaId: cmd.charaId ?? charaIdFromVoice(cmd.voice)
    };
  });

  return {
    ...raw,
    title_zh: meta?.title_zh ?? raw.id,
    title_jp: meta?.title_jp ?? raw.id,
    summary_zh: meta?.summary_zh,
    summary_jp: meta?.summary_jp,
    route: meta?.route ?? 'common',
    initialFlags: {},
    commands
  };
}

const SCENE_MAP = new Map<string, SceneScript>();
for (const [path, mod] of Object.entries(rawModules)) {
  const scene = mod.default;
  if (!scene?.id || scene.id === 'start') continue;
  if (path.includes('start.json')) continue;
  SCENE_MAP.set(scene.id, normalizeScene(scene));
}

export const START_SCENE_ID = INDEX.start;
export const ENDING_IDS = INDEX.endings;

/** 标题画面与流程图主题配置：换作品只改 src/data/real/meta.json */
export const GAME_META = (() => {
  const raw = metaJson as {
    title_zh?: string;
    title_jp?: string;
    subtitle?: string;
    footer?: string;
    flowchartTheme?: string;
  };
  const sceneCount = INDEX.scenes.length;
  const cgCount = (GALLERY.cgs ?? []).length;
  return {
    title_zh: raw.title_zh || 'ADV Porting Kit',
    title_jp: raw.title_jp || '移植工具包',
    subtitle: raw.subtitle || 'Bilingual ADV Engine · Flowchart Edition',
    footer:
      raw.footer ||
      `原版美术 · ${sceneCount} 场景 · ${INDEX.endings.length} 结局 · ${cgCount} 组事件CG`,
    flowchartTheme: raw.flowchartTheme
  };
})();

export const realScenes: SceneScript[] = [...SCENE_MAP.values()];

export function getScene(sceneId: string): SceneScript | undefined {
  return SCENE_MAP.get(sceneId);
}

export function hasScene(sceneId: string): boolean {
  return SCENE_MAP.has(sceneId);
}

const CHAPTER_OF_SCENE = (sceneId: string) => CHAPTERS[sceneId];

export const realFlowchart: FlowchartData = (() => {
  const raw = flowchartJson as unknown as FlowchartData;
  const nodes = raw.nodes.map((n) => ({
    ...n,
    title_zh: CHAPTERS[n.sceneId]?.title_zh ?? n.title_zh,
    title_jp: CHAPTERS[n.sceneId]?.title_jp ?? n.title_jp,
    summary_zh: CHAPTERS[n.sceneId]?.summary_zh ?? n.summary_zh,
    summary_jp: CHAPTERS[n.sceneId]?.summary_jp ?? n.summary_jp,
    route: (CHAPTERS[n.sceneId]?.route ?? n.route) as RouteId,
    initialFlags: {}
  }));
  return { nodes, edges: raw.edges };
})();

export const flowchartNodeMap = new Map<string, FlowchartNode>(
  realFlowchart.nodes.map((n) => [n.sceneId, n])
);

export interface EndingMeta {
  id: string;
  title_zh: string;
  title_jp: string;
  summary_zh: string;
  summary_jp: string;
  route: RouteId;
}

export const endings: EndingMeta[] = ENDING_IDS.map((id) => {
  const node = flowchartNodeMap.get(id);
  return {
    id,
    title_zh: node?.title_zh ?? id,
    title_jp: node?.title_jp ?? id,
    summary_zh: node?.summary_zh ?? '',
    summary_jp: node?.summary_jp ?? '',
    route: node?.route ?? 'common'
  };
});

export const realGallery: GalleryData = GALLERY;

export function chapterOf(sceneId: string) {
  return CHAPTER_OF_SCENE(sceneId);
}

/** 换作品时按目标游戏的事件 CG 命名规则调整正则 */
export function cgIdOfAsset(asset: string): string | null {
  const base = asset.split('/').pop() ?? '';
  const m = /^((?:e\d{3}|ev_[0-9a-z_]+|cg_[0-9a-z_]+))/i.exec(base);
  return m ? m[1].toLowerCase() : null;
}

/** 换作品时按目标游戏实际路线改标签 */
export const ROUTE_LABELS: Record<RouteId, { zh: string; jp: string; color: string }> = {
  common: { zh: '共通线', jp: '共通ルート', color: '#8ea3c4' },
  a: { zh: 'A 线', jp: 'A ルート', color: '#f06d8d' },
  b: { zh: 'B 线', jp: 'B ルート', color: '#6fc2a8' },
  c: { zh: 'C 线', jp: 'C ルート', color: '#c58bd8' },
  d: { zh: 'D 线', jp: 'D ルート', color: '#e0a15c' }
};

/** 换作品时填入各带语音角色的 charaId 与显示名（供设置页单角色静音使用） */
export const characterNames: Record<string, { zh: string; jp: string }> = {};
