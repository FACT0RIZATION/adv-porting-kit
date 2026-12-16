import { useEffect, useRef, useState } from 'react';
import { Application, Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { ActiveSprite } from '../types/game';
import type { SpriteLayer, SpritePosition } from '../types/script';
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

  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, STAGE_WIDTH - 96, STAGE_HEIGHT - 160);
  ctx.beginPath();
  ctx.moveTo(0, Math.round(STAGE_HEIGHT * 0.73));
  ctx.lineTo(STAGE_WIDTH, Math.round(STAGE_HEIGHT * 0.73));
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
  const mood = spriteAsset.split('_').pop() ?? 'normal';
  const grad = ctx.createLinearGradient(0, 40, 0, 540);
  grad.addColorStop(0, '#ffd7e2');
  grad.addColorStop(1, '#f06d8d');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(30, 48, 240, 480, 26);
  ctx.fill();

  ctx.fillStyle = '#fff5ee';
  ctx.beginPath();
  ctx.arc(150, 145, 52, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(18, 20, 32, 0.85)';
  ctx.beginPath();
  ctx.roundRect(56, 248, 188, 64, 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(charaId || 'chara', 150, 278);
  ctx.font = '500 13px monospace';
  ctx.fillText(mood, 150, 300);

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

function spriteAssetKey(item: ActiveSprite): string {
  if (item.layers && item.layers.length > 0) {
    return item.layers
      .map((l) => `${l.asset}@${l.dx ?? 0},${l.dy ?? 0},${l.alpha ?? 1}`)
      .join('|');
  }
  return item.sprite ?? '';
}

function parseHexColor(color?: string): number {
  if (!color) return 0xffffff;
  const clean = color.replace(/^#/, '');
  const parsed = Number.parseInt(clean, 16);
  return Number.isFinite(parsed) ? parsed : 0xffffff;
}

interface SpriteEntry {
  node: Container;
  assetKey: string;
  baseW: number;
  targetX: number;
  baseY: number;
  targetAlpha: number;
  fadeSpeed: number;
  hop?: { elapsed: number; durationMs: number; intensity: number };
}

interface AdvStageProps {
  currentBg: string | null;
  activeSprites: ActiveSprite[];
  stageCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
}

export function AdvStage({ currentBg, activeSprites, stageCanvasRef }: AdvStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const modalOpen = useGameStore((s) => s.activeModal !== 'none');
  const pendingEffects = useGameStore((s) => s.pendingEffects);
  const [readyTick, setReadyTick] = useState(0);

  const appRef = useRef<Application | null>(null);
  const worldLayerRef = useRef<Container | null>(null);
  const bgLayerRef = useRef<Container | null>(null);
  const charaLayerRef = useRef<Container | null>(null);
  const flashRectRef = useRef<Graphics | null>(null);

  const shakeRef = useRef<{ elapsed: number; durationMs: number; intensity: number } | null>(null);
  const flashRef = useRef<{ elapsed: number; durationMs: number } | null>(null);
  const lastEffectNonceRef = useRef(0);

  useEffect(() => {
    const app = appRef.current;
    if (!app) return;
    if (modalOpen) app.ticker.stop();
    else app.ticker.start();
  }, [modalOpen, readyTick]);

  const spriteNodesRef = useRef<Map<string, SpriteEntry>>(new Map());

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let destroyed = false;
    const app = new Application();
    const forced = new URLSearchParams(window.location.search).get('renderer');
    const initOptions = {
      width: STAGE_WIDTH,
      height: STAGE_HEIGHT,
      backgroundAlpha: 0,
      antialias: true,
      preserveDrawingBuffer: true
    } as const;

    const boot = async () => {
      try {
        await app.init({ ...initOptions, preference: forced === 'canvas' ? 'canvas' : 'webgl' });
      } catch {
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

        const worldLayer = new Container();
        const bgLayer = new Container();
        const charaLayer = new Container();
        const flashRect = new Graphics();
        flashRect.alpha = 0;

        worldLayer.addChild(bgLayer, charaLayer);
        app.stage.addChild(worldLayer, flashRect);
        worldLayerRef.current = worldLayer;
        bgLayerRef.current = bgLayer;
        charaLayerRef.current = charaLayer;
        flashRectRef.current = flashRect;

        setReadyTick((n) => n + 1);
        (window as unknown as { __pixiApp?: Application }).__pixiApp = app;

        app.ticker.add((ticker) => {
          const dtMs = Math.min(ticker.deltaMS, 50);
          const dt = dtMs / 1000;

          // 1) 背景交叉淡入淡出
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

          // 2) 立绘位置 / 透明度 / 轻跳 (hop) 动画
          for (const [id, entry] of spriteNodesRef.current.entries()) {
            entry.node.alpha += (entry.targetAlpha - entry.node.alpha) * Math.min(1, dt * entry.fadeSpeed);
            entry.node.x += (entry.targetX - entry.node.x) * Math.min(1, dt * 10);
            if (entry.hop) {
              entry.hop.elapsed += dtMs;
              const p = Math.min(1, entry.hop.elapsed / entry.hop.durationMs);
              entry.node.y = entry.baseY - Math.sin(p * Math.PI) * entry.hop.intensity;
              if (p >= 1) {
                entry.node.y = entry.baseY;
                entry.hop = undefined;
              }
            } else {
              entry.node.y += (entry.baseY - entry.node.y) * Math.min(1, dt * 10);
            }
            if (entry.targetAlpha === 0 && entry.node.alpha < 0.02) {
              charaLayer.removeChild(entry.node);
              entry.node.destroy({ children: true });
              spriteNodesRef.current.delete(id);
            }
          }

          // 3) 震屏 (shake)
          if (shakeRef.current) {
            const sh = shakeRef.current;
            sh.elapsed += dtMs;
            const p = Math.min(1, sh.elapsed / sh.durationMs);
            if (p >= 1) {
              worldLayer.x = 0;
              worldLayer.y = 0;
              shakeRef.current = null;
            } else {
              const decay = 1 - p;
              const amp = sh.intensity * decay;
              worldLayer.x = Math.sin(sh.elapsed * 0.075) * amp;
              worldLayer.y = Math.cos(sh.elapsed * 0.11) * amp * 0.65;
            }
          }

          // 4) 闪屏 (flash)
          if (flashRef.current && flashRectRef.current) {
            const fl = flashRef.current;
            fl.elapsed += dtMs;
            const p = Math.min(1, fl.elapsed / fl.durationMs);
            flashRectRef.current.alpha = (1 - p) * 0.92;
            if (p >= 1) {
              flashRectRef.current.alpha = 0;
              flashRef.current = null;
            }
          }
        });
      })
      .catch((err) => console.error('[AdvStage] stage init failed', err));

    return () => {
      destroyed = true;
      stageCanvasRef.current = null;
      spriteNodesRef.current.clear();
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

  // 触发舞台演出特效（shake / flash / hop；未知 kind 优雅降级忽略）
  useEffect(() => {
    if (!pendingEffects.length) return;
    for (const ev of pendingEffects) {
      if (ev.nonce <= lastEffectNonceRef.current) continue;
      lastEffectNonceRef.current = ev.nonce;
      if (ev.kind === 'shake') {
        shakeRef.current = {
          elapsed: 0,
          durationMs: Math.max(60, ev.durationMs ?? 380),
          intensity: ev.intensity ?? 10
        };
      } else if (ev.kind === 'flash') {
        const rect = flashRectRef.current;
        if (rect) {
          rect.clear();
          rect.rect(0, 0, STAGE_WIDTH, STAGE_HEIGHT).fill(parseHexColor(ev.color));
          rect.alpha = 0.92;
          flashRef.current = { elapsed: 0, durationMs: Math.max(60, ev.durationMs ?? 280) };
        }
      } else if (ev.kind === 'hop') {
        const target = ev.target
          ? spriteNodesRef.current.get(ev.target)
          : spriteNodesRef.current.values().next().value;
        if (target) {
          target.hop = {
            elapsed: 0,
            durationMs: Math.max(80, ev.durationMs ?? 260),
            intensity: ev.intensity ?? 22
          };
        }
      }
    }
  }, [pendingEffects, readyTick]);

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

  // 立绘渲染：兼容单图与多层差分拼接（layers），支持精确 (x, y) 坐标与同槽位自动避让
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

    // 仅对未指定精确像素 x 的角色执行槽位自动避让
    const byPos = new Map<string, ActiveSprite[]>();
    for (const item of activeSprites) {
      if (typeof item.x === 'number') continue;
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
      const hasExactX = typeof item.x === 'number';
      const rawTargetX = hasExactX
        ? item.x!
        : (resolvedX.get(item.charaId) ?? POSITION_X[item.position ?? 'center'] ?? STAGE_WIDTH / 2);
      const baseY = typeof item.y === 'number' ? item.y : STAGE_HEIGHT + 6;
      const key = spriteAssetKey(item);
      if (!key) continue;

      const existing = spriteNodesRef.current.get(item.charaId);
      if (existing && existing.assetKey === key) {
        const halfW = existing.baseW / 2;
        existing.targetX = hasExactX
          ? rawTargetX
          : Math.min(Math.max(rawTargetX, halfW - 40), STAGE_WIDTH - halfW + 40);
        existing.baseY = baseY;
        existing.targetAlpha = 1;
        continue;
      }

      const layerSpecs: SpriteLayer[] =
        item.layers && item.layers.length > 0
          ? item.layers
          : item.sprite
            ? [{ asset: item.sprite }]
            : [];

      Promise.all(layerSpecs.map((l) => resolveTexture(l.asset, 'chara', item.charaId))).then((textures) => {
        if (cancelled || !charaLayerRef.current || textures.length === 0) return;
        const prev = spriteNodesRef.current.get(item.charaId);
        if (prev) {
          charaLayer.removeChild(prev.node);
          prev.node.destroy({ children: true });
        }

        const container = new Container();
        const baseTex = textures[0];
        const baseW = baseTex.width || 300;
        const baseH = baseTex.height || 540;

        if (item.layers && item.layers.length > 0) {
          // 多层差分按底图底部居中为原点拼接
          textures.forEach((tex, idx) => {
            const spec = layerSpecs[idx];
            const child = new Sprite(tex);
            child.anchor.set(0, 0);
            child.x = -baseW / 2 + (spec.dx ?? 0);
            child.y = -baseH + (spec.dy ?? 0);
            if (typeof spec.alpha === 'number') child.alpha = spec.alpha;
            container.addChild(child);
          });
        } else {
          const spr = new Sprite(baseTex);
          spr.anchor.set(0.5, 1);
          container.addChild(spr);
        }

        const maxH = STAGE_HEIGHT - 96;
        const finalScale =
          typeof item.scale === 'number'
            ? item.scale
            : baseH > maxH
              ? maxH / baseH
              : 1;
        if (finalScale !== 1) container.scale.set(finalScale);

        const scaledW = baseW * finalScale;
        const halfW = scaledW / 2;
        const safeX = hasExactX
          ? rawTargetX
          : Math.min(Math.max(rawTargetX, halfW - 40), STAGE_WIDTH - halfW + 40);

        container.x = item.transition === 'slide' ? safeX + 45 : safeX;
        container.y = baseY;
        container.alpha = item.transition === 'cut' ? 1 : 0;
        charaLayer.addChild(container);

        const fadeSpeed = item.durationMs > 0 ? Math.max(4, 3000 / item.durationMs) : 10;
        spriteNodesRef.current.set(item.charaId, {
          node: container,
          assetKey: key,
          baseW: scaledW,
          targetX: safeX,
          baseY,
          targetAlpha: 1,
          fadeSpeed
        });
      });
    }

    return () => {
      cancelled = true;
    };
  }, [activeSprites, readyTick]);

  return <div ref={hostRef} className="adv-stage-host" />;
}
