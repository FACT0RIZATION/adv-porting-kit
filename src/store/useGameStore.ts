import { create } from 'zustand';
import type { ChoiceOption, SceneScript, ScriptCommand, StageEffectEvent } from '../types/script';
import type { ActiveSprite, BacklogEntry, GameConfig, SaveSlotData } from '../types/game';
import { audioManager } from '../engine/audioManager';
import {
  GAME_META,
  START_SCENE_ID,
  cgIdOfAsset,
  chapterOf,
  getBgmLoopPoints,
  realGallery,
  realScenes
} from '../data/realData';

const STORAGE_PREFIX = GAME_META.gameId;
const STORAGE_SAVES_KEY = `${STORAGE_PREFIX}_saves_v3`;
const STORAGE_CONFIG_KEY = `${STORAGE_PREFIX}_config_v3`;
const STORAGE_READ_KEY = `${STORAGE_PREFIX}_read_v3`;

const DEFAULT_CONFIG: GameConfig = {
  languageMode: 'bilingual_zh_top',
  textSpeed: 45,
  autoDelayMs: 1800,
  skipUnread: true,
  bgmVolume: 0.55,
  seVolume: 0.75,
  voiceVolume: 0.85,
  mutedCharacters: {},
  unlockAllFlowchartAndCg: false,
  rightClickAction: 'config'
};

const STORAGE_FILE_MAP: Record<string, string> = {
  [STORAGE_SAVES_KEY]: 'saves',
  [STORAGE_CONFIG_KEY]: 'config',
  [STORAGE_READ_KEY]: 'progress'
};

function loadJson<T>(key: string, fallback: T): T {
  const fileKey = STORAGE_FILE_MAP[key];
  if (fileKey && typeof XMLHttpRequest !== 'undefined') {
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', `/api/storage/${fileKey}`, false);
      xhr.send(null);
      if (xhr.status === 200 && xhr.responseText) {
        const parsed = JSON.parse(xhr.responseText) as { exists?: boolean; data?: T };
        if (typeof parsed.exists === 'boolean') {
          if (!parsed.exists) return fallback;
          // 合并默认字段，防止旧 config.json 缺少新增项（如 rightClickAction）
          if (fallback && typeof fallback === 'object' && !Array.isArray(fallback) && parsed.data && typeof parsed.data === 'object') {
            return { ...fallback, ...parsed.data };
          }
          return (parsed.data as T) ?? fallback;
        }
      }
    } catch {
      // vite dev 模式下无 /api/storage，回落 localStorage
    }
  }
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  const fileKey = STORAGE_FILE_MAP[key];
  if (fileKey && typeof fetch !== 'undefined') {
    fetch(`/api/storage/${fileKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
      keepalive: true
    }).catch(() => {});
  }
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

const sceneMap = new Map<string, SceneScript>(realScenes.map((s) => [s.id, s]));
// 大小写容错：串池里的跳转目标常是大写（L1_0615_0），场景 id 是小写
for (const s of realScenes) sceneMap.set(s.id.toLowerCase(), s);

export { sceneMap };

/** 旧存档的对话历史里可能留着旧文本；读档时按当前场景数据刷新一遍 */
function refreshBacklogText(entries: BacklogEntry[]): BacklogEntry[] {
  return entries.map((e) => {
    const scene = sceneMap.get(e.sceneId) ?? sceneMap.get(String(e.sceneId ?? '').toLowerCase());
    const cmd = scene?.commands.find((c) => c.id === e.id);
    if (cmd && cmd.type === 'dialogue') {
      return {
        ...e,
        speaker_jp: cmd.speaker_jp,
        speaker_zh: cmd.speaker_zh,
        text_jp: cmd.text_jp,
        text_zh: cmd.text_zh,
        voice: cmd.voice ?? e.voice,
        charaId: cmd.charaId ?? e.charaId
      };
    }
    return e;
  });
}

export type ActiveModal = 'none' | 'backlog' | 'save' | 'load' | 'flowchart' | 'gallery' | 'config';

interface GameState {
  screen: 'title' | 'playing';
  activeModal: ActiveModal;
  uiHidden: boolean;

  currentSceneId: string;
  commandIndex: number;
  flags: Record<string, number | boolean>;
  currentBg: string | null;
  activeSprites: ActiveSprite[];
  pendingEffects: StageEffectEvent[];
  currentBgm: string | null;
  currentDialogue: Extract<ScriptCommand, { type: 'dialogue' }> | null;
  currentChoice: Extract<ScriptCommand, { type: 'choice' }> | null;
  endingInfo: { endingId?: string; title_jp?: string; title_zh?: string; summary_zh?: string } | null;

  isAuto: boolean;
  isSkip: boolean;
  currentCommandWasRead: boolean;

  backlog: BacklogEntry[];
  readCommands: Record<string, boolean>;
  unlockedScenes: Record<string, boolean>;
  unlockedCgs: Record<string, boolean>;
  saves: Record<number, SaveSlotData>;
  config: GameConfig;

  startNewGame: (sceneId?: string, initialFlags?: Record<string, number | boolean>) => void;
  jumpToScene: (
    sceneId: string,
    initialFlags?: Record<string, number | boolean>,
    opts?: { fresh?: boolean; startCommandIndex?: number; keepVisual?: boolean }
  ) => void;
  returnToTitle: () => void;
  advance: () => void;
  selectChoice: (option: ChoiceOption) => void;
  setActiveModal: (modal: ActiveModal) => void;
  toggleUiHidden: () => void;
  toggleAuto: () => void;
  toggleSkip: () => void;
  stopModes: () => void;
  replayVoice: (entry: BacklogEntry) => void;
  jumpToBacklog: (entry: BacklogEntry) => void;
  saveToSlot: (slotId: number, thumbnailDataUrl: string) => void;
  loadFromSlot: (slotId: number) => void;
  deleteSaveSlot: (slotId: number) => void;
  updateConfig: (patch: Partial<GameConfig>) => void;
  unlockEverything: () => void;
  getCurrentScene: () => SceneScript | undefined;
  isCurrentCommandRead: () => boolean;
}

let effectSeq = 0;
let waitTimerId: number | null = null;

function clearWaitTimer() {
  if (waitTimerId !== null) {
    window.clearTimeout(waitTimerId);
    waitTimerId = null;
  }
}

function executeUntilInteractive(
  scene: SceneScript,
  startIdx: number,
  stateSnapshot: {
    flags: Record<string, number | boolean>;
    currentBg: string | null;
    activeSprites: ActiveSprite[];
    currentBgm: string | null;
    backlog: BacklogEntry[];
    readCommands: Record<string, boolean>;
    unlockedCgs: Record<string, boolean>;
    config: GameConfig;
    isSkip?: boolean;
  }
) {
  let idx = startIdx;
  const flags = { ...stateSnapshot.flags };
  let currentBg = stateSnapshot.currentBg;
  let activeSprites = [...stateSnapshot.activeSprites];
  let currentBgm = stateSnapshot.currentBgm;
  const backlog = [...stateSnapshot.backlog];
  const readCommands = { ...stateSnapshot.readCommands };
  const unlockedCgs = { ...stateSnapshot.unlockedCgs };
  const triggeredEffects: StageEffectEvent[] = [];

  let currentDialogue: Extract<ScriptCommand, { type: 'dialogue' }> | null = null;
  let currentCommandWasRead = false;
  let currentChoice: Extract<ScriptCommand, { type: 'choice' }> | null = null;
  let endingInfo: { endingId?: string; title_jp?: string; title_zh?: string; summary_zh?: string } | null = null;
  let nextSceneJump: string | null = null;
  let pendingWaitMs: number | null = null;

  let steps = 0;
  while (idx < scene.commands.length) {
    if (++steps > 200000) {
      console.warn('script step guard hit', scene.id);
      break;
    }
    const cmd = scene.commands[idx];
    if (cmd.type === 'bg') {
      currentBg = cmd.asset;
      const cgId = cgIdOfAsset(cmd.asset);
      if (cgId) unlockedCgs[cgId] = true;
      idx++;
    } else if (cmd.type === 'chara') {
      const nextSprite: ActiveSprite = {
        charaId: cmd.charaId,
        sprite: cmd.sprite,
        layers: cmd.layers,
        position: cmd.position,
        x: cmd.x,
        y: cmd.y,
        scale: cmd.scale,
        transition: cmd.transition ?? 'fade',
        durationMs: cmd.durationMs ?? 300
      };
      const existingIdx = activeSprites.findIndex((s) => s.charaId === cmd.charaId);
      if (existingIdx >= 0) {
        activeSprites[existingIdx] = nextSprite;
      } else {
        activeSprites.push(nextSprite);
      }
      idx++;
    } else if (cmd.type === 'chara_clear') {
      if (cmd.charaId) {
        activeSprites = activeSprites.filter((s) => s.charaId !== cmd.charaId);
      } else {
        activeSprites = [];
      }
      idx++;
    } else if (cmd.type === 'bgm') {
      currentBgm = cmd.asset;
      const metaLoop = getBgmLoopPoints(cmd.asset);
      const loopOpts =
        cmd.loopStart !== undefined || cmd.loopEnd !== undefined
          ? { loopStart: cmd.loopStart, loopEnd: cmd.loopEnd }
          : metaLoop;
      audioManager.playBgm(cmd.asset, cmd.fadeInMs ?? 900, loopOpts);
      idx++;
    } else if (cmd.type === 'bgm_stop') {
      currentBgm = null;
      audioManager.stopBgm(cmd.fadeOutMs ?? 600);
      idx++;
    } else if (cmd.type === 'se') {
      audioManager.playSe(cmd.asset);
      idx++;
    } else if (cmd.type === 'wait') {
      if (stateSnapshot.isSkip || cmd.durationMs <= 0) {
        idx++;
      } else {
        pendingWaitMs = cmd.durationMs;
        break;
      }
    } else if (cmd.type === 'effect') {
      if (!stateSnapshot.isSkip) {
        triggeredEffects.push({
          nonce: ++effectSeq,
          kind: cmd.kind,
          target: cmd.target,
          durationMs: cmd.durationMs,
          intensity: cmd.intensity,
          color: cmd.color
        });
      }
      idx++;
    } else if (cmd.type === 'set_flag') {
      Object.assign(flags, cmd.flags);
      idx++;
    } else if (cmd.type === 'flag_set') {
      flags[cmd.flag] = cmd.value;
      idx++;
    } else if (cmd.type === 'flag_add') {
      flags[cmd.flag] = (typeof flags[cmd.flag] === 'number' ? (flags[cmd.flag] as number) : 0) + cmd.value;
      idx++;
    } else if (cmd.type === 'jmp') {
      // 原版 VM 的文件内跳转：条件满足就跳，否则顺序落下
      const ok =
        !cmd.condition ||
        (cmd.condition.cmp === 'eq'
          ? (flags[cmd.condition.flag] ?? 0) === cmd.condition.value
          : cmd.condition.cmp === 'ge'
            ? Number(flags[cmd.condition.flag] ?? 0) >= cmd.condition.value
            : Number(flags[cmd.condition.flag] ?? 0) <= cmd.condition.value);
      idx = ok ? cmd.to : idx + 1;
    } else if (cmd.type === 'jump') {
      nextSceneJump = cmd.targetSceneId;
      break;
    } else if (cmd.type === 'dialogue') {
      currentDialogue = cmd;
      currentCommandWasRead = Boolean(readCommands[cmd.id]);
      readCommands[cmd.id] = true;
      if (cmd.voice) {
        audioManager.playVoice(cmd.voice, cmd.charaId, stateSnapshot.config.mutedCharacters);
      }
      backlog.push({
        id: cmd.id,
        sceneId: scene.id,
        speaker_jp: cmd.speaker_jp,
        speaker_zh: cmd.speaker_zh,
        text_jp: cmd.text_jp,
        text_zh: cmd.text_zh,
        voice: cmd.voice,
        charaId: cmd.charaId
      });
      if (backlog.length > 300) backlog.shift();
      break;
    } else if (cmd.type === 'choice') {
      currentChoice = cmd;
      break;
    } else if (cmd.type === 'scene_end') {
      // 场景数据没有显式带结局标题时，退回用章节标题，避免结局卡只显示 "Route End"
      const sceneMeta = chapterOf(scene.id);
      endingInfo = {
        endingId: cmd.endingId ?? scene.id,
        title_jp: cmd.endingTitle_jp ?? sceneMeta?.title_jp ?? scene.title_jp,
        title_zh: cmd.endingTitle_zh ?? sceneMeta?.title_zh ?? scene.title_zh,
        summary_zh: sceneMeta?.summary_zh
      };
      break;
    } else {
      idx++;
    }
  }

  // 章节跑完且没有后续跳转 → 结局
  if (!currentDialogue && !currentChoice && !endingInfo && !nextSceneJump && pendingWaitMs === null && idx >= scene.commands.length) {
    const meta = chapterOf(scene.id);
    endingInfo = {
      endingId: scene.id,
      title_zh: meta?.title_zh ?? scene.title_zh,
      title_jp: meta?.title_jp ?? scene.title_jp,
      summary_zh: meta?.summary_zh
    };
  }

  return {
    commandIndex: idx,
    flags,
    currentBg,
    activeSprites,
    triggeredEffects,
    pendingWaitMs,
    currentBgm,
    currentDialogue,
    currentCommandWasRead,
    currentChoice,
    endingInfo,
    nextSceneJump,
    backlog,
    readCommands,
    unlockedCgs
  };
}

const initialConfig = loadJson<GameConfig>(STORAGE_CONFIG_KEY, DEFAULT_CONFIG);
audioManager.setVolumes(initialConfig.bgmVolume, initialConfig.seVolume, initialConfig.voiceVolume);

const initialReadData = loadJson<{
  readCommands: Record<string, boolean>;
  unlockedScenes: Record<string, boolean>;
  unlockedCgs: Record<string, boolean>;
}>(STORAGE_READ_KEY, {
  readCommands: {},
  unlockedScenes: { [START_SCENE_ID]: true },
  unlockedCgs: {}
});

let persistReadTimer: number | null = null;
let pendingReadPayload: {
  readCommands: Record<string, boolean>;
  unlockedScenes: Record<string, boolean>;
  unlockedCgs: Record<string, boolean>;
} | null = null;

function persistRead(
  state: {
    readCommands: Record<string, boolean>;
    unlockedScenes: Record<string, boolean>;
    unlockedCgs: Record<string, boolean>;
  },
  immediate = false
) {
  pendingReadPayload = state;
  if (immediate) {
    if (persistReadTimer !== null) {
      window.clearTimeout(persistReadTimer);
      persistReadTimer = null;
    }
    saveJson(STORAGE_READ_KEY, state);
    return;
  }
  if (persistReadTimer !== null) return;
  persistReadTimer = window.setTimeout(() => {
    persistReadTimer = null;
    if (pendingReadPayload) saveJson(STORAGE_READ_KEY, pendingReadPayload);
  }, 350);
}

export const useGameStore = create<GameState>((set, get) => ({
  screen: 'title',
  activeModal: 'none',
  uiHidden: false,

  currentSceneId: START_SCENE_ID,
  commandIndex: 0,
  flags: {},
  currentBg: null,
  activeSprites: [],
  pendingEffects: [],
  currentBgm: null,
  currentDialogue: null,
  currentChoice: null,
  endingInfo: null,

  isAuto: false,
  isSkip: false,
  currentCommandWasRead: false,

  backlog: [],
  readCommands: initialReadData.readCommands,
  unlockedScenes: initialReadData.unlockedScenes,
  unlockedCgs: initialReadData.unlockedCgs,
  saves: loadJson<Record<number, SaveSlotData>>(STORAGE_SAVES_KEY, {}),
  config: initialConfig,

  getCurrentScene: () => sceneMap.get(get().currentSceneId),

  isCurrentCommandRead: () => get().currentCommandWasRead,

  startNewGame: (sceneId = START_SCENE_ID, initialFlags) => {
    get().jumpToScene(sceneId, initialFlags, { fresh: true });
  },

  jumpToScene: (sceneId, initialFlags, opts) => {
    let sid = sceneId;
    let flagsIn = initialFlags;
    let curOpts = opts;
    let hops = 0;

    for (;;) {
      const scene = sceneMap.get(sid) ?? sceneMap.get(sid.toLowerCase());
      if (!scene) {
        console.warn('unknown scene', sid);
        return;
      }
      const state = get();
      clearWaitTimer();
      audioManager.stopVoice();
      audioManager.stopSe();

      const unlockedScenes = { ...state.unlockedScenes, [sid]: true };
      const keepVisual = curOpts?.keepVisual ?? false;
      const result = executeUntilInteractive(scene, curOpts?.startCommandIndex ?? 0, {
        flags: flagsIn ?? scene.initialFlags ?? {},
        currentBg: keepVisual ? state.currentBg : null,
        activeSprites: keepVisual ? state.activeSprites : [],
        currentBgm: keepVisual ? state.currentBgm : null,
        backlog: curOpts?.fresh ? [] : state.backlog,
        readCommands: state.readCommands,
        unlockedCgs: state.unlockedCgs,
        config: state.config,
        isSkip: false
      });

      persistRead({
        readCommands: result.readCommands,
        unlockedScenes,
        unlockedCgs: result.unlockedCgs
      });

      // 纯跳转场景（原版 VM 的入口/分流文件，例如 0000_00）没有可交互内容 → 继续顺着跳
      if (result.nextSceneJump && !result.currentDialogue && !result.currentChoice && !result.endingInfo && hops++ < 32) {
        sid = result.nextSceneJump;
        flagsIn = result.flags;
        curOpts = { fresh: false };
        continue;
      }

      set({
        screen: 'playing',
        activeModal: 'none',
        uiHidden: false,
        isAuto: false,
        isSkip: false,
        currentSceneId: sid,
        commandIndex: result.commandIndex,
        flags: result.flags,
        currentBg: result.currentBg,
        activeSprites: result.activeSprites,
        pendingEffects: result.triggeredEffects,
        currentBgm: result.currentBgm,
        currentDialogue: result.currentDialogue,
        currentCommandWasRead: result.currentCommandWasRead,
        currentChoice: result.currentChoice,
        endingInfo: result.endingInfo,
        backlog: result.backlog,
        readCommands: result.readCommands,
        unlockedScenes,
        unlockedCgs: result.unlockedCgs
      });
      if (result.pendingWaitMs !== null) {
        waitTimerId = window.setTimeout(() => {
          waitTimerId = null;
          get().advance();
        }, result.pendingWaitMs);
      }
      return;
    }
  },

  returnToTitle: () => {
    clearWaitTimer();
    audioManager.stopBgm();
    audioManager.stopVoice();
    audioManager.stopSe();
    set({
      screen: 'title',
      activeModal: 'none',
      isAuto: false,
      isSkip: false,
      uiHidden: false
    });
  },

  advance: () => {
    const state = get();
    if (state.uiHidden) {
      set({ uiHidden: false });
      return;
    }
    if (state.currentChoice || state.endingInfo) return;

    const scene = sceneMap.get(state.currentSceneId);
    if (!scene) return;

    clearWaitTimer();
    audioManager.stopVoice();
    audioManager.stopSe();

    const result = executeUntilInteractive(scene, state.commandIndex + 1, {
      flags: state.flags,
      currentBg: state.currentBg,
      activeSprites: state.activeSprites,
      currentBgm: state.currentBgm,
      backlog: state.backlog,
      readCommands: state.readCommands,
      unlockedCgs: state.unlockedCgs,
      config: state.config,
      isSkip: state.isSkip
    });

    if (result.nextSceneJump) {
      get().jumpToScene(result.nextSceneJump, result.flags);
      return;
    }

    persistRead({
      readCommands: result.readCommands,
      unlockedScenes: state.unlockedScenes,
      unlockedCgs: result.unlockedCgs
    });

    set({
      commandIndex: result.commandIndex,
      flags: result.flags,
      currentBg: result.currentBg,
      activeSprites: result.activeSprites,
      pendingEffects: result.triggeredEffects,
      currentBgm: result.currentBgm,
      currentDialogue: result.currentDialogue,
      currentCommandWasRead: result.currentCommandWasRead,
      currentChoice: result.currentChoice,
      endingInfo: result.endingInfo,
      backlog: result.backlog,
      readCommands: result.readCommands,
      unlockedCgs: result.unlockedCgs,
      ...(result.currentChoice || result.endingInfo ? { isAuto: false, isSkip: false } : {})
    });
    if (result.pendingWaitMs !== null) {
      waitTimerId = window.setTimeout(() => {
        waitTimerId = null;
        get().advance();
      }, result.pendingWaitMs);
    }
  },

  selectChoice: (option) => {
    const state = get();
    const nextFlags = { ...state.flags };
    if (option.flagChanges) {
      for (const [k, v] of Object.entries(option.flagChanges)) {
        if (typeof v === 'number' && typeof nextFlags[k] === 'number') {
          nextFlags[k] = (nextFlags[k] as number) + v;
        } else {
          nextFlags[k] = v;
        }
      }
    }
    if (typeof option.nextCommandIndex === 'number') {
      // 原版选项 = 同一场景内跳到某个命令下标，画面（背景/立绘/BGM）保持不变
      get().jumpToScene(state.currentSceneId, nextFlags, {
        startCommandIndex: option.nextCommandIndex,
        keepVisual: true,
      });
      return;
    }
    if (option.nextSceneId) get().jumpToScene(option.nextSceneId, nextFlags);
  },

  setActiveModal: (modal) => set({ activeModal: modal, isAuto: false, isSkip: false }),
  toggleUiHidden: () => set((s) => ({ uiHidden: !s.uiHidden })),
  toggleAuto: () => set((s) => ({ isAuto: !s.isAuto, isSkip: false })),
  toggleSkip: () => set((s) => ({ isSkip: !s.isSkip, isAuto: false })),
  stopModes: () => set({ isAuto: false, isSkip: false }),

  replayVoice: (entry) => {
    if (!entry.voice) return;
    audioManager.playVoice(entry.voice, entry.charaId, get().config.mutedCharacters);
  },

  jumpToBacklog: (entry) => {
    const state = get();
    const scene = sceneMap.get(entry.sceneId) ?? sceneMap.get(String(entry.sceneId ?? '').toLowerCase());
    if (!scene) return;
    const targetIdx = scene.commands.findIndex((c) => c.type === 'dialogue' && c.id === entry.id);
    if (targetIdx < 0) return;

    audioManager.stopVoice();
    audioManager.stopSe();

    // 从场景开头重放到目标句之前，还原当时的背景、立绘与 BGM
    let bg: string | null = entry.sceneId === state.currentSceneId ? state.currentBg : null;
    let sprites: ActiveSprite[] = [];
    let bgm: string | null = state.currentBgm;
    for (let i = 0; i < targetIdx; i++) {
      const c = scene.commands[i];
      if (c.type === 'bg') {
        bg = c.asset;
      } else if (c.type === 'chara') {
        const next: ActiveSprite = {
          charaId: c.charaId,
          sprite: c.sprite,
          layers: c.layers,
          position: c.position,
          x: c.x,
          y: c.y,
          scale: c.scale,
          transition: c.transition ?? 'fade',
          durationMs: c.durationMs ?? 300
        };
        const ex = sprites.findIndex((s) => s.charaId === c.charaId);
        if (ex >= 0) sprites[ex] = next;
        else sprites.push(next);
      } else if (c.type === 'chara_clear') {
        sprites = c.charaId ? sprites.filter((s) => s.charaId !== c.charaId) : [];
      } else if (c.type === 'bgm') {
        bgm = c.asset;
      } else if (c.type === 'bgm_stop') {
        bgm = null;
      }
    }

    if (bgm) audioManager.playBgm(bgm, 900, getBgmLoopPoints(bgm));
    else audioManager.stopBgm();

    const targetCmd = scene.commands[targetIdx] as Extract<ScriptCommand, { type: 'dialogue' }>;
    if (targetCmd.voice) {
      audioManager.playVoice(targetCmd.voice, targetCmd.charaId, state.config.mutedCharacters);
    }

    const cutIdx = state.backlog.findIndex((b) => b.id === entry.id && b.sceneId === entry.sceneId);
    const trimmedBacklog = cutIdx >= 0 ? state.backlog.slice(0, cutIdx + 1) : state.backlog;

    set({
      screen: 'playing',
      activeModal: 'none',
      uiHidden: false,
      isAuto: false,
      isSkip: false,
      currentSceneId: scene.id,
      commandIndex: targetIdx,
      currentBg: bg,
      activeSprites: sprites,
      currentBgm: bgm,
      currentDialogue: targetCmd,
      currentCommandWasRead: true,
      currentChoice: null,
      endingInfo: null,
      backlog: trimmedBacklog
    });
  },

  saveToSlot: (slotId, thumbnailDataUrl) => {
    const state = get();
    const scene = sceneMap.get(state.currentSceneId);
    if (!scene) return;

    audioManager.stopVoice();
    audioManager.stopSe();

    const saveData: SaveSlotData = {
      slotId,
      savedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
      sceneId: state.currentSceneId,
      commandIndex: state.commandIndex,
      sceneTitle_jp: scene.title_jp,
      sceneTitle_zh: scene.title_zh,
      previewText_jp: state.currentDialogue?.text_jp ?? scene.title_jp,
      previewText_zh: state.currentDialogue?.text_zh ?? scene.title_zh,
      thumbnailDataUrl,
      flags: { ...state.flags },
      currentBg: state.currentBg,
      activeSprites: [...state.activeSprites],
      currentBgm: state.currentBgm,
      backlog: [...state.backlog]
    };

    const nextSaves = { ...state.saves, [slotId]: saveData };
    saveJson(STORAGE_SAVES_KEY, nextSaves);
    set({ saves: nextSaves });
  },

  loadFromSlot: (slotId) => {
    const saveData = get().saves[slotId];
    if (!saveData) return;
    const scene = sceneMap.get(saveData.sceneId);
    if (!scene) return;

    audioManager.stopVoice();
    if (saveData.currentBgm) {
      audioManager.playBgm(saveData.currentBgm, 900, getBgmLoopPoints(saveData.currentBgm));
    } else {
      audioManager.stopBgm();
    }

    const cmd = scene.commands[saveData.commandIndex];
    set({
      screen: 'playing',
      activeModal: 'none',
      uiHidden: false,
      isAuto: false,
      isSkip: false,
      currentSceneId: saveData.sceneId,
      commandIndex: saveData.commandIndex,
      flags: { ...saveData.flags },
      currentBg: saveData.currentBg,
      activeSprites: [...saveData.activeSprites],
      currentBgm: saveData.currentBgm,
      currentDialogue: cmd?.type === 'dialogue' ? cmd : null,
      currentCommandWasRead: true,
      currentChoice: cmd?.type === 'choice' ? cmd : null,
      endingInfo: null,
      backlog: refreshBacklogText(saveData.backlog)
    });
  },

  deleteSaveSlot: (slotId) => {
    const nextSaves = { ...get().saves };
    delete nextSaves[slotId];
    saveJson(STORAGE_SAVES_KEY, nextSaves);
    set({ saves: nextSaves });
  },

  unlockEverything: () => {
    const state = get();
    const unlockedScenes: Record<string, boolean> = {};
    for (const scene of realScenes) unlockedScenes[scene.id] = true;
    const unlockedCgs: Record<string, boolean> = {};
    for (const cg of realGallery.cgs) unlockedCgs[cg.id] = true;
    const nextConfig = { ...state.config, unlockAllFlowchartAndCg: true };
    saveJson(STORAGE_CONFIG_KEY, nextConfig);
    persistRead({ readCommands: state.readCommands, unlockedScenes, unlockedCgs });
    set({ unlockedScenes, unlockedCgs, config: nextConfig });
  },

  updateConfig: (patch) => {
    const next = { ...get().config, ...patch };
    audioManager.setVolumes(next.bgmVolume, next.seVolume, next.voiceVolume);
    saveJson(STORAGE_CONFIG_KEY, next);
    set({ config: next });
  }
}));
