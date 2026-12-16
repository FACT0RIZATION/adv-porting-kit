import indexJson from './real/index.json';
import chaptersJson from './real/chapters.json';
import flowchartJson from './real/flowchart.json';
import galleryJson from './real/gallery.json';
import metaJson from './real/meta.json';
import type {
  FlowchartData,
  FlowchartNode,
  GalleryData,
  GameMetaConfig,
  RouteId,
  RouteMeta,
  SceneScript
} from '../types/script';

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
const RAW_META = metaJson as GameMetaConfig;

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

const DEFAULT_ROUTES: Record<string, RouteMeta> = {
  common: { zh: '共通线', jp: '共通ルート', color: '#8ea3c4' }
};

/** 作品全部可配置项的单一真相源：换新作只需改 src/data/real/meta.json，不碰 src/ */
export const GAME_META = (() => {
  const sceneCount = INDEX.scenes.length;
  const cgCount = (GALLERY.cgs ?? []).length;
  const width = Number(RAW_META.resolution?.width) > 0 ? Number(RAW_META.resolution?.width) : 800;
  const height = Number(RAW_META.resolution?.height) > 0 ? Number(RAW_META.resolution?.height) : 600;
  const gameId = (RAW_META.gameId || 'adv_port').replace(/[^a-zA-Z0-9_-]/g, '_');

  return {
    gameId,
    title_zh: RAW_META.title_zh || 'ADV Porting Kit',
    title_jp: RAW_META.title_jp || '移植工具包',
    subtitle: RAW_META.subtitle || 'Bilingual ADV Engine · Flowchart Edition',
    footer:
      RAW_META.footer ||
      `原版 ${width}×${height} 美术 · ${sceneCount} 场景 · ${INDEX.endings.length} 结局 · ${cgCount} 组事件CG`,
    resolution: { width, height },
    startSceneId: RAW_META.startSceneId || INDEX.start,
    titleBg: RAW_META.titleBg || '',
    flowchartTheme: RAW_META.flowchartTheme || 'crimson',
    cgPattern: RAW_META.cgPattern || '^((?:e\\d{3}|ev_[0-9a-z_]+|cg_[0-9a-z_]+))',
    routes: { ...DEFAULT_ROUTES, ...(RAW_META.routes ?? {}) },
    characters: RAW_META.characters ?? {},
    assetPipeline: {
      alphaKey: Boolean(RAW_META.assetPipeline?.alphaKey),
      audioTranscodeToOgg: Boolean(RAW_META.assetPipeline?.audioTranscodeToOgg),
      audioBitrate: RAW_META.assetPipeline?.audioBitrate || '128k'
    },
    bgmLoops: RAW_META.bgmLoops ?? {}
  };
})();

export function getBgmLoopPoints(asset: string): { loopStart?: number; loopEnd?: number } | undefined {
  const id = (asset.split('/').pop() ?? '').replace(/\.[^.]+$/, '');
  return GAME_META.bgmLoops[id] ?? GAME_META.bgmLoops[id.toLowerCase()];
}

export const START_SCENE_ID = GAME_META.startSceneId;
export const ENDING_IDS = INDEX.endings;
export const ROUTE_LABELS: Record<string, RouteMeta> = GAME_META.routes;
export const characterNames: Record<string, { zh: string; jp: string }> = GAME_META.characters;

export function getRouteMeta(routeId: RouteId): RouteMeta {
  return ROUTE_LABELS[routeId] ?? { zh: routeId, jp: routeId, color: '#8ea3c4' };
}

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

const CG_REGEX = (() => {
  try {
    return new RegExp(GAME_META.cgPattern, 'i');
  } catch {
    return /^((?:e\d{3}|ev_[0-9a-z_]+|cg_[0-9a-z_]+))/i;
  }
})();

export function cgIdOfAsset(asset: string): string | null {
  const base = asset.split('/').pop() ?? '';
  const m = CG_REGEX.exec(base);
  return m ? (m[1] ?? m[0]).toLowerCase() : null;
}
