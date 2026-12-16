import { useEffect, useRef, useState } from 'react';
import { Application, Assets, Container, Sprite, Texture } from 'pixi.js';
import type { ActiveSprite } from '../types/game';
import type { SpritePosition } from '../types/script';
import { useGameStore } from '../store/useGameStore';
import { assetUrl } from '../engine/assetUrl';
import { GAME_META } from '../data/realData';

/** 舞台逻辑分辨率由 src/data/real/meta.json 的 resolution 动态驱动 */
const STAGE_WIDTH = GAME_META.resolution.width;
const STAGE_HEIGHT = GAME_META.resolution.height;

const POSITION_X: Record<SpritePosition, number> = {
  far_left: Math.round(STAGE_WIDTH * 0.16),
  left: Math.round(STAGE_WIDTH * 0.28),
  center: Math.round(STAGE_WIDTH * 0.5),
  right: Math.round(STAGE_WIDTH * 0.72),
  far_right: Math.round(STAGE_WIDTH * 0.84)
};

function createMockBgTexture(asset: string): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = STAGE_WIDTH;
  canvas.height = STAGE_HEIGHT;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
  if (asset.includes('sunset')) {
    grad.addColorStop(0, '#3a2352');
    grad.addColorStop(0.55, '#c45b68');
    grad.addColorStop(1, '#f0a66c');
  } else if (asset.includes('cafe')) {
    grad.addColorStop(0, '#fff3e0');
    grad.addColorStop(0.6, '#f6d1a5');
    grad.addColorStop(1, '#c98a5b');
  } else {
    grad.addColorStop(0, '#1e2c3a');
    grad.addColorStop(0.65, '#3b5368');
    grad.addColorStop(1, '#263340');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

  // Subtle architectural lines so stage feels grounded
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, STAGE_WIDTH - 96, STAGE_HEIGHT - 160);
  ctx.beginPath();
  ctx.moveTo(0, 440);
  ctx.lineTo(STAGE_WIDTH, 440);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.font = '600 18px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`STAGE ${STAGE_WIDTH}x${STAGE_HEIGHT} → ${asset.replace('mock://', '')}`, STAGE_WIDTH - 24, 34);

  return Texture.from(canvas);
}

function createMockSpriteTexture(charaId: string, spriteAsset: string): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 300;
  canvas.height = 540;
  const ctx = canvas.getContext('2d')!;

  const isYui = charaId === 'yui';
  const primary = isYui ? '#f06d8d' : '#5882c8';
  const secondary = isYui ? '#ffd7e2' : '#d6e6ff';
  const mood = spriteAsset.split('_').pop() ?? 'normal';

  // Soft silhouette card
  const grad = ctx.createLinearGradient(0, 40, 0, 540);
  grad.addColorStop(0, secondary);
  grad.addColorStop(1, primary);

  ctx.fillStyle = 'rgba(12, 14, 24, 0.35)';
  ctx.beginPath();
  ctx.roundRect(38, 56, 224, 476, 26);
  ctx.fill();

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(30, 48, 240, 480, 26);
  ctx.fill();

  // Head circle
  ctx.fillStyle = '#fff5ee';
  ctx.beginPath();
  ctx.arc(150, 145, 52, 0, Math.PI * 2);
  ctx.fill();

  // Simple expressive eyes/mouth based on mood
  ctx.strokeStyle = '#2b2430';
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (mood === 'happy' || mood === 'smile') {
    ctx.arc(132, 142, 7, Math.PI, 0);
    ctx.moveTo(175, 142);
    ctx.arc(168, 142, 7, Math.PI, 0);
  } else {
    ctx.moveTo(125, 142);
    ctx.lineTo(139, 142);
    ctx.moveTo(161, 142);
    ctx.lineTo(175, 142);
  }
  ctx.stroke();

  ctx.beginPath();
  if (mood === 'pout') {
    ctx.arc(150, 170, 7, Math.PI, 0);
  } else {
    ctx.arc(150, 162, 10, 0, Math.PI);
  }
  ctx.stroke();

  // Label badge
  ctx.fillStyle = 'rgba(18, 20, 32, 0.85)';
  ctx.beginPath();
  ctx.roundRect(56, 248, 188, 64, 12);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isYui ? '結衣 (Yui)' : '美琴 (Mikoto)', 150, 278);
  ctx.fillStyle = secondary;
  ctx.font = '500 14px monospace';
  ctx.fillText(`expr: ${mood}`, 150, 300);

  return Texture.from(canvas);
}

async function resolveTexture(asset: string, kind: 'bg' | 'chara', charaId = ''): Promise<Texture> {
  if (asset.startsWith('mock://')) {
    return kind === 'bg' ? createMockBgTexture(asset) : createMockSpriteTexture(charaId, asset);
  }
  try {
    return await Assets.load(assetUrl(asset));
  } catch (err) {
    console.warn(`[AdvStage] texture load failed: ${assetUrl(asset)}`, err);
    return kind === 'bg' ? createMockBgTexture(asset) : createMockSpriteTexture(charaId, asset);
  }
}

interface AdvStageProps {
  currentBg: string | null;
  activeSprites: ActiveSprite[];
  stageCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
}

export function AdvStage({ currentBg, activeSprites, stageCanvasRef }: AdvStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  // 模态框（流程图/CG/BGM/存读档）覆盖全屏时停掉 Pixi ticker。
  // 舞台被完全遮住却仍在 60fps 重绘，与上层几千个 DOM 叠加后是最典型的拖拽掉帧来源。
  // 注意 activeModal 的「关闭」值是字符串 'none'，不是 null/undefined。
  const modalOpen = useGameStore((s) => s.activeModal !== 'none');
  // Pixi 的 init 是异步的：初始化完成前挂载的 effect 会因图层未就绪而直接返回，
  // 因此用 readyTick 在 renderer 就绪后重放一次背景与立绘。
  const [readyTick, setReadyTick] = useState(0);
  const appRef = useRef<Application | null>(null);
  const bgLayerRef = useRef<Container | null>(null);
  const charaLayerRef = useRef<Container | null>(null);
  useEffect(() => {
    const app = appRef.current;
    if (!app) return;
    if (modalOpen) app.ticker.stop();
    else app.ticker.start();
  }, [modalOpen, readyTick]);

  const spriteNodesRef = useRef<Map<string, { sprite: Sprite; asset: string; targetX: number; targetAlpha: number }>>(
    new Map()
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let destroyed = false;
    const app = new Application();

    const forced = new URLSearchParams(window.location.search).get('renderer');
    const initOptions = {
      width: STAGE_WIDTH,
      height: STAGE_HEIGHT,
      // 背景交给 CSS 渐变（见 .adv-canvas），未指定 bg 的场景不会呈现死黑层
      backgroundAlpha: 0,
      antialias: true,
      preserveDrawingBuffer: true
    } as const;

    const boot = async () => {
      try {
        await app.init({ ...initOptions, preference: forced === 'canvas' ? 'canvas' : 'webgl' });
      } catch (err) {
        // WebGL 不可用（老旧显卡、无头环境）时退回 Canvas2D 渲染器，保证画面不黑。
        await app.init({ ...initOptions, preference: 'canvas' });
      }
    };

    boot()
      .then(() => {
        if (destroyed) {
          app.destroy(true);
          return;
        }
        appRef.current = app;
        stageCanvasRef.current = app.canvas;
        app.canvas.className = 'adv-canvas';
        host.innerHTML = '';
        host.appendChild(app.canvas);

        const bgLayer = new Container();
        const charaLayer = new Container();
        app.stage.addChild(bgLayer, charaLayer);
        bgLayerRef.current = bgLayer;
        charaLayerRef.current = charaLayer;

        setReadyTick((n) => n + 1);
        // 自检/调试用：无头截图脚本可以拿到 Pixi 实例核对 ticker 与图层状态。
        (window as unknown as { __pixiApp?: Application }).__pixiApp = app;

        app.ticker.add((ticker) => {
          const dt = Math.min(ticker.deltaMS / 1000, 0.05);
          // Smoothly crossfade background layers
          for (const child of bgLayer.children) {
            const spr = child as Sprite & { targetAlpha?: number };
            if (typeof spr.targetAlpha === 'number') {
              spr.alpha += (spr.targetAlpha - spr.alpha) * Math.min(1, dt * 8);
            }
          }
          if (bgLayer.children.length > 2) {
            const oldest = bgLayer.children[0] as Sprite;
            if (oldest.alpha < 0.02) {
              bgLayer.removeChild(oldest);
              oldest.destroy();
            }
          }

          // Smoothly tween character sprites (alpha + X position)
          for (const [id, entry] of spriteNodesRef.current.entries()) {
            entry.sprite.alpha += (entry.targetAlpha - entry.sprite.alpha) * Math.min(1, dt * 10);
            entry.sprite.x += (entry.targetX - entry.sprite.x) * Math.min(1, dt * 10);
            if (entry.targetAlpha === 0 && entry.sprite.alpha < 0.02) {
              charaLayer.removeChild(entry.sprite);
              entry.sprite.destroy();
              spriteNodesRef.current.delete(id);
            }
          }
        });
      })
      .catch((err) => console.error('[AdvStage] stage init failed', err));

    return () => {
      destroyed = true;
      stageCanvasRef.current = null;
      spriteNodesRef.current.clear();
      // init 尚未完成时 appRef 还是 null，此时 destroy 会因为内部 _cancelResize
      // 未挂上而抛错；让 boot().then 里的 destroyed 分支在 init 完成后再销毁。
      if (appRef.current === app) {
        appRef.current = null;
        try {
          app.destroy(true);
        } catch (err) {
          console.warn('[AdvStage] destroy failed', err);
        }
      }
    };
  }, [stageCanvasRef]);

  // Background crossfade
  useEffect(() => {
    const bgLayer = bgLayerRef.current;
    if (!bgLayer || !currentBg) return;

    let cancelled = false;
    resolveTexture(currentBg, 'bg').then((tex) => {
      if (cancelled || !bgLayerRef.current) return;
      const spr = new Sprite(tex) as Sprite & { targetAlpha?: number };
      spr.width = STAGE_WIDTH;
      spr.height = STAGE_HEIGHT;
      spr.alpha = bgLayer.children.length === 0 ? 1 : 0;
      spr.targetAlpha = 1;
      for (const old of bgLayer.children) {
        (old as Sprite & { targetAlpha?: number }).targetAlpha = 0;
      }
      bgLayer.addChild(spr);
    });

    return () => {
      cancelled = true;
    };
  }, [currentBg, readyTick]);

  // Character sprite crossfade & slide tween (含同位多角色自动避让 + 异步加载防幽灵立绘)
  useEffect(() => {
    const charaLayer = charaLayerRef.current;
    if (!charaLayer) return;

    let cancelled = false;
    const activeIds = new Set(activeSprites.map((s) => s.charaId));
    for (const [id, entry] of spriteNodesRef.current.entries()) {
      if (!activeIds.has(id)) {
        entry.targetAlpha = 0;
      }
    }

    // 同一 position 槽位出现多名角色时（常见于多立绘均落到 center），自动水平展开避免叠在一起
    const byPos = new Map<string, ActiveSprite[]>();
    for (const item of activeSprites) {
      const key = item.position || 'center';
      const arr = byPos.get(key) ?? [];
      arr.push(item);
      byPos.set(key, arr);
    }
    const resolvedX = new Map<string, number>();
    for (const [pos, group] of byPos.entries()) {
      if (group.length === 1) {
        resolvedX.set(group[0].charaId, POSITION_X[pos as SpritePosition] ?? STAGE_WIDTH / 2);
      } else if (group.length === 2) {
        resolvedX.set(group[0].charaId, Math.round(STAGE_WIDTH * 0.3));
        resolvedX.set(group[1].charaId, Math.round(STAGE_WIDTH * 0.7));
      } else {
        const spanStart = STAGE_WIDTH * 0.2;
        const spanEnd = STAGE_WIDTH * 0.8;
        group.forEach((it, idx) => {
          resolvedX.set(
            it.charaId,
            Math.round(spanStart + ((spanEnd - spanStart) * idx) / (group.length - 1))
          );
        });
      }
    }

    for (const item of activeSprites) {
      const targetX = resolvedX.get(item.charaId) ?? POSITION_X[item.position] ?? STAGE_WIDTH / 2;
      const existing = spriteNodesRef.current.get(item.charaId);
      if (existing && existing.asset === item.sprite) {
        const halfW = existing.sprite.width / 2;
        existing.targetX = Math.min(Math.max(targetX, halfW - 40), STAGE_WIDTH - halfW + 40);
        existing.targetAlpha = 1;
        continue;
      }

      resolveTexture(item.sprite, 'chara', item.charaId).then((tex) => {
        if (cancelled || !charaLayerRef.current) return;
        const prev = spriteNodesRef.current.get(item.charaId);
        if (prev) {
          charaLayer.removeChild(prev.sprite);
          prev.sprite.destroy();
        }
        const spr = new Sprite(tex);
        const maxH = STAGE_HEIGHT - 96;
        if (spr.height > maxH) spr.scale.set(maxH / spr.height);
        spr.anchor.set(0.5, 1);
        spr.y = STAGE_HEIGHT + 6;
        const halfW = spr.width / 2;
        const safeX = Math.min(Math.max(targetX, halfW - 40), STAGE_WIDTH - halfW + 40);
        spr.x = item.transition === 'slide' ? safeX + 45 : safeX;
        spr.alpha = 0;
        charaLayer.addChild(spr);
        spriteNodesRef.current.set(item.charaId, {
          sprite: spr,
          asset: item.sprite,
          targetX: safeX,
          targetAlpha: 1
        });
      });
    }

    return () => {
      cancelled = true;
    };
  }, [activeSprites, readyTick]);

  return <div ref={hostRef} className="adv-stage-host" />;
}
