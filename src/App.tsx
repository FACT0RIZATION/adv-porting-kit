import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from './store/useGameStore';
import { AdvStage } from './stage/AdvStage';
import { TextWindow } from './components/TextWindow';
import { ChoicePanel } from './components/ChoicePanel';
import { BacklogModal } from './components/BacklogModal';
import { SaveLoadModal } from './components/SaveLoadModal';
import { FlowchartModal } from './components/FlowchartModal';
import { GalleryModal } from './components/GalleryModal';
import { ConfigModal } from './components/ConfigModal';
import { chapterOf, GAME_META } from './data/realData';
import { assetUrl } from './engine/assetUrl';

export function App() {
  const {
    screen,
    activeModal,
    uiHidden,
    currentBg,
    activeSprites,
    currentDialogue,
    currentChoice,
    endingInfo,
    currentSceneId,
    saves,
    config,
    isAuto,
    isSkip,
    startNewGame,
    loadFromSlot,
    returnToTitle,
    advance,
    toggleUiHidden,
    toggleAuto,
    toggleSkip,
    setActiveModal
  } = useGameStore();

  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastWheelAt = useRef(0);

  const captureThumbnail = useCallback(() => {
    const canvas = stageCanvasRef.current;
    if (!canvas) return '';
    try {
      const tmp = document.createElement('canvas');
      tmp.width = 320;
      tmp.height = 240;
      tmp.getContext('2d')?.drawImage(canvas, 0, 0, 320, 240);
      return tmp.toDataURL('image/jpeg', 0.7);
    } catch {
      return '';
    }
  }, []);

  const latestSaveSlot = useMemo(() => {
    const entries = Object.values(saves);
    if (entries.length === 0) return null;
    return entries.sort((a, b) => b.slotId - a.slotId).pop() ?? null;
  }, [saves]);

  useEffect(() => {
    // 动态同步页面标题与舞台分辨率 CSS 变量（由 meta.json 驱动）
    document.title = GAME_META.title_zh || GAME_META.title_jp || 'ADV Porting Kit';
    document.documentElement.style.setProperty('--stage-w', String(GAME_META.resolution.width));
    document.documentElement.style.setProperty('--stage-h', String(GAME_META.resolution.height));
    // 调试出口：控制台可用 __advKit.getState()（兼容 __furifure）查看/导出状态
    const dbg = { getState: () => useGameStore.getState() };
    const win = window as unknown as { __advKit?: unknown; __furifure?: unknown };
    win.__advKit = dbg;
    win.__furifure = dbg;
  }, []);

  useEffect(() => {
    // 调试用深链：?scene=a0210 直接进入某场景，&modal=flowchart 打开对应界面
    const params = new URLSearchParams(window.location.search);
    const scene = params.get('scene');
    const modal = params.get('modal');
    if (scene) {
      startNewGame(scene);
    }
    if (modal) {
      setActiveModal(modal as never);
    }
    // &skip=1 用于本地截图验证：开启快进（含未读），几秒内即可推进到有背景/立绘的画帧
    if (params.has('skip')) {
      useGameStore.getState().updateConfig({ skipUnread: true });
      useGameStore.getState().toggleSkip();
    }
    // &ff=N：同步推进 N 句（遇到选项即停），用于确定性地截图某个画面
    const ff = Number(params.get('ff') ?? 0);
    if (ff > 0) {
      for (let i = 0; i < ff; i++) {
        const s = useGameStore.getState();
        if (s.currentChoice) break;
        s.advance();
      }
    }
    // &unlock=1：全解锁（等同设置里的「解锁全部流程图与 CG」）
    if (params.has('unlock')) {
      useGameStore.getState().unlockEverything();
    }
    // 仅首次挂载执行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (screen !== 'playing') return;
      if (activeModal !== 'none') {
        if (e.key === 'Escape') setActiveModal('none');
        return;
      }
      if (e.key === 'Escape') {
        setActiveModal('config');
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        advance();
      } else if (e.key.toLowerCase() === 'h' || e.key === 'Tab') {
        e.preventDefault();
        toggleUiHidden();
      } else if (e.key.toLowerCase() === 'a') {
        if (!e.repeat) toggleAuto();
      } else if (e.key.toLowerCase() === 's' || e.key === 'Control') {
        if (!e.repeat) toggleSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, activeModal, advance, toggleUiHidden, setActiveModal, toggleAuto, toggleSkip]);

  // 滚轮推进剧情：向下滚 = 下一句；向上滚 = 打开 Backlog
  // Backlog 打开时：滚到列表底部后继续向下滚 = 关闭 Backlog（回到正文）
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (screen !== 'playing') return;

      if (activeModal === 'backlog') {
        if (e.deltaY < 0) return; // 向上滚交给列表自己滚
        const list = document.querySelector('.backlog-list') as HTMLElement | null;
        if (!list) return;
        const atBottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 4;
        if (!atBottom) return; // 还没到底，让列表继续滚
        const now = performance.now();
        if (now - lastWheelAt.current < 120) return;
        lastWheelAt.current = now;
        setActiveModal('none');
        return;
      }

      if (activeModal !== 'none') return;
      if (Math.abs(e.deltaY) < 3) return; // 触摸板/横向滚动忽略
      const now = performance.now();
      if (now - lastWheelAt.current < 80) return; // 一段滚轮会触发多次事件，节流
      lastWheelAt.current = now;
      if (e.deltaY < 0) {
        setActiveModal('backlog');
      } else {
        advance();
      }
    };
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => window.removeEventListener('wheel', onWheel);
  }, [screen, activeModal, advance, setActiveModal]);

  const chapter = chapterOf(currentSceneId);

  // 场景开始时的章节卡：仅在切换场景时弹出；开启/关闭快进（Ctrl）不再重复触发本章标题
  const [sceneIntro, setSceneIntro] = useState<{ zh: string; jp: string; key: number } | null>(null);
  useEffect(() => {
    if (screen !== 'playing') {
      setSceneIntro(null);
      return;
    }
    const meta = chapterOf(currentSceneId);
    if (!meta || useGameStore.getState().isSkip) {
      setSceneIntro(null);
      return;
    }
    setSceneIntro({ zh: meta.title_zh, jp: meta.title_jp, key: Date.now() });
    const timer = window.setTimeout(() => setSceneIntro(null), 1900);
    return () => window.clearTimeout(timer);
  }, [screen, currentSceneId]);

  useEffect(() => {
    if (isSkip) setSceneIntro(null);
  }, [isSkip]);

  return (
    <div className="viewport-shell">
      <div
        className="stage-frame"
        onContextMenuCapture={(e) => {
          e.preventDefault();
          if (activeModal !== 'none') {
            e.stopPropagation();
            setActiveModal('none');
            return;
          }
          if (screen === 'playing' && activeModal === 'none') {
            const action = config.rightClickAction ?? 'config';
            if (action === 'flowchart') {
              setActiveModal('flowchart');
            } else if (action === 'hide_ui') {
              toggleUiHidden();
            } else {
              setActiveModal('config');
            }
          }
        }}
        onClick={() => {
          // 点画面任意位置都能推进（不只点文字框）；文字框与弹层各自 stopPropagation
          if (screen !== 'playing' || activeModal !== 'none') return;
          if (uiHidden) {
            toggleUiHidden();
            return;
          }
          advance();
        }}
      >
        {screen === 'title' ? (
          <div className="title-screen">
            <div
              className="title-bg"
              style={
                GAME_META.titleBg
                  ? { backgroundImage: `url(${assetUrl(GAME_META.titleBg)})` }
                  : undefined
              }
            />
            <div className="title-vignette" />
            <div className="title-logo">
              <h1>{GAME_META.title_jp}</h1>
              <p className="title-sub">{GAME_META.title_zh}</p>
              <p className="title-note">{GAME_META.subtitle}</p>
            </div>
            <div className="title-menu">
              <button onClick={() => startNewGame()}>开始游戏</button>
              <button
                disabled={!latestSaveSlot}
                onClick={() => latestSaveSlot && loadFromSlot(latestSaveSlot.slotId)}
              >
                继续游戏
              </button>
              <button onClick={() => setActiveModal('load')}>读取存档</button>
              <button onClick={() => setActiveModal('flowchart')}>剧情流程图</button>
              <button onClick={() => setActiveModal('gallery')}>鉴赏模式</button>
              <button onClick={() => setActiveModal('config')}>系统设置</button>
            </div>
            <div className="title-footer">
              {GAME_META.footer}
            </div>
          </div>
        ) : (
          <>
            <AdvStage
              currentBg={currentBg}
              activeSprites={activeSprites}
              stageCanvasRef={stageCanvasRef}
            />

            {!uiHidden && chapter && (
              <div className="chapter-chip">
                <span className="chapter-chip-title">{chapter.title_zh}</span>
                <span className="chapter-chip-jp">{chapter.title_jp}</span>
              </div>
            )}

            {!uiHidden && sceneIntro && (
              <div className="scene-intro" key={sceneIntro.key}>
                <span className="scene-intro-route">SCENE</span>
                <span className="scene-intro-zh">{sceneIntro.zh}</span>
                {sceneIntro.jp && <span className="scene-intro-jp">{sceneIntro.jp}</span>}
              </div>
            )}

            {!uiHidden && currentDialogue && !currentChoice && !endingInfo && (
              <TextWindow dialogue={currentDialogue} />
            )}

            {!uiHidden && currentChoice && <ChoicePanel choice={currentChoice} />}

            {!uiHidden && (isAuto || isSkip) && (
              <div className="mode-badge">{isSkip ? 'SKIP' : 'AUTO'}</div>
            )}

            {endingInfo && (
              <div className="ending-overlay">
                <div className="ending-card">
                  <span className="ending-tag">ENDING</span>
                  <h2>{endingInfo.title_zh || endingInfo.title_jp || 'Route End'}</h2>
                  <p className="ending-jp">{endingInfo.title_jp}</p>
                  {endingInfo.summary_zh && <p className="ending-summary">{endingInfo.summary_zh}</p>}
                  <div className="ending-actions">
                    <button onClick={() => setActiveModal('flowchart')}>打开流程图</button>
                    <button onClick={() => startNewGame()}>从头开始</button>
                    <button onClick={returnToTitle}>返回标题画面</button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {activeModal === 'backlog' && <BacklogModal />}
        {(activeModal === 'save' || activeModal === 'load') && (
          <SaveLoadModal mode={activeModal} captureThumbnail={captureThumbnail} />
        )}
        {activeModal === 'flowchart' && <FlowchartModal />}
        {activeModal === 'gallery' && <GalleryModal />}
        {activeModal === 'config' && <ConfigModal />}
      </div>
    </div>
  );
}
