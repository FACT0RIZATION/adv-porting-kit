import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BaseEdge,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ViewportPortal,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type ReactFlowInstance
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import '../styles/flow-edge.css';
import { assetUrl } from '../engine/assetUrl';
import type { FlowchartNode, RouteId, SceneScript } from '../types/script';
import { GAME_META, getRouteMeta, getScene, realFlowchart, realGallery } from '../data/realData';
import { useGameStore } from '../store/useGameStore';

export type YuzuThemeId = 'crimson' | 'plum' | 'azure' | 'sunset' | 'emerald' | 'amethyst';

export interface YuzuThemePalette {
  /** 章节/选项板 4 段金属渐变 */
  plateGrad: [string, string, string, string];
  plateStroke: string;
  plateInner: string;
  /** 结局板 4 段金属渐变与金边 */
  endGrad: [string, string, string, string];
  endStroke: string;
  endInner: string;
  /** (选项) 六边形左右尖帽色 */
  hubTipFill: string;
  hubTipStroke: string;
  /** 连线色：已走 / 未走 / 当前 */
  edgeUnlocked: string;
  edgeLocked: string;
  edgeLive: string;
}

export const YUZU_THEMES: Record<YuzuThemeId, YuzuThemePalette> = {
  // 经典猩红（DRACU-RIOT! / フリフレ）
  crimson: {
    plateGrad: ['#a00f16', '#6a0409', '#82070e', '#4c0206'],
    plateStroke: '#d61e27',
    plateInner: 'rgba(255,112,120,0.42)',
    endGrad: ['#9e1b26', '#6c0812', '#84101c', '#4c040a'],
    endStroke: '#e6a84c',
    endInner: 'rgba(255,214,128,0.48)',
    hubTipFill: '#b81018',
    hubTipStroke: '#e0242c',
    edgeUnlocked: '#eab8ba',
    edgeLocked: '#60636c',
    edgeLive: '#ffd480'
  },
  // 绛紫樱红（魔女的夜宴 / フリフレ２）
  plum: {
    plateGrad: ['#94165c', '#5e0637', '#780b48', '#420326'],
    plateStroke: '#d42c86',
    plateInner: 'rgba(255,142,204,0.42)',
    endGrad: ['#8e2068', '#5c0c42', '#741454', '#40062c'],
    endStroke: '#f0b85c',
    endInner: 'rgba(255,220,148,0.48)',
    hubTipFill: '#ad186a',
    hubTipStroke: '#e23a96',
    edgeUnlocked: '#f0bcd8',
    edgeLocked: '#625e6b',
    edgeLive: '#ffd984'
  },
  // 雨夜深海蓝（RIDDLE JOKER / 雨恋）
  azure: {
    plateGrad: ['#165ea8', '#0a366b', '#104987', '#06244a'],
    plateStroke: '#2e8be8',
    plateInner: 'rgba(130,204,255,0.42)',
    endGrad: ['#1a629e', '#0c3a66', '#134c80', '#072646'],
    endStroke: '#f0c464',
    endInner: 'rgba(255,224,142,0.48)',
    hubTipFill: '#186bc0',
    hubTipStroke: '#42a0ff',
    edgeUnlocked: '#b8dcf8',
    edgeLocked: '#5a6472',
    edgeLive: '#ffe082'
  },
  // 黄昏琥珀橙（放課後の先パイ）
  sunset: {
    plateGrad: ['#b85812', '#7a3306', '#96430a', '#572203'],
    plateStroke: '#e87c24',
    plateInner: 'rgba(255,186,120,0.44)',
    endGrad: ['#b04818', '#742808', '#8e360e', '#521a04'],
    endStroke: '#ffd068',
    endInner: 'rgba(255,230,156,0.5)',
    hubTipFill: '#cc6214',
    hubTipStroke: '#f29038',
    edgeUnlocked: '#f5d2b2',
    edgeLocked: '#6b635d',
    edgeLive: '#fff098'
  },
  // 翡翠薄荷绿（マーブル★ブルマ）
  emerald: {
    plateGrad: ['#148262', '#084f3a', '#0e694e', '#053627'],
    plateStroke: '#28bd90',
    plateInner: 'rgba(128,242,204,0.42)',
    endGrad: ['#1c7e68', '#0c4d40', '#136454', '#07352c'],
    endStroke: '#f0c664',
    endInner: 'rgba(255,226,144,0.48)',
    hubTipFill: '#169670',
    hubTipStroke: '#38d4a6',
    edgeUnlocked: '#b6ebd8',
    edgeLocked: '#586862',
    edgeLive: '#ffe484'
  },
  // 冷冽紫罗兰（CureGirl）
  amethyst: {
    plateGrad: ['#5e2ca4', '#38146b', '#4b1f88', '#250c4a'],
    plateStroke: '#8d52e2',
    plateInner: 'rgba(190,154,255,0.44)',
    endGrad: ['#6c2b9e', '#421468', '#561f84', '#2c0c48'],
    endStroke: '#eab964',
    endInner: 'rgba(255,220,148,0.48)',
    hubTipFill: '#6e34be',
    hubTipStroke: '#a26cf2',
    edgeUnlocked: '#d6c2f8',
    edgeLocked: '#615d6e',
    edgeLive: '#ffe084'
  }
};

type VisualKind = 'chapter' | 'choice_hub' | 'choice_option';

type YuzuNodeData = FlowchartNode &
  Record<string, unknown> & {
    visualKind: VisualKind;
    displayLabel: string;
    unlocked: boolean;
    isCurrent: boolean;
    read: boolean;
    targetSceneId: string;
    theme: YuzuThemePalette;
  };

type YuzuEdgeData = Record<string, unknown> & {
  unlocked: boolean;
  live: boolean;
  fromHubSide?: 'left' | 'right' | 'center';
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  theme: YuzuThemePalette;
};

// 柚子社风节点尺寸（与 CSS 保持严格一致）
const CHAPTER_W = 240;
const CHAPTER_H = 46;
const HUB_W = 224;
const HUB_H = 42;
const OPT_W = 220;
const OPT_H = 44;

const COL_GAP = 272;
const ROW_STEP = 86;
const HUB_TO_OPT_STEP = 88;
const CANVAS_EDGE_THRESHOLD = 180;

function nodeSize(kind: VisualKind): { w: number; h: number } {
  if (kind === 'choice_hub') return { w: HUB_W, h: HUB_H };
  if (kind === 'choice_option') return { w: OPT_W, h: OPT_H };
  return { w: CHAPTER_W, h: CHAPTER_H };
}

/** 从场景的 choice 命令中提取某个分支目标对应的选项文案 */
function resolveChoiceLabel(
  sourceScene: SceneScript | undefined,
  targetSceneId: string,
  fallbackTitle: string
): string {
  if (sourceScene) {
    for (const cmd of sourceScene.commands) {
      if (cmd.type === 'choice') {
        const hit = cmd.options.find((opt) => opt.nextSceneId === targetSceneId);
        if (hit?.label_zh) return hit.label_zh;
        if (hit?.label_jp) return hit.label_jp;
      }
    }
  }
  return fallbackTitle;
}

/** 柚子社风三态矢量节点：斜切金属章节点 / 银灰彩帽六边形选项枢纽 / 双银弧胶囊选项 */
const YuzuStoryNode = memo(function YuzuStoryNode({ data }: NodeProps<Node<YuzuNodeData>>) {
  const { visualKind, unlocked, isCurrent, nodeType, displayLabel, theme } = data;
  const uid = `yz_${data.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  if (visualKind === 'choice_hub') {
    return (
      <div
        className={`yuzu-node yuzu-hub ${unlocked ? 'unlocked' : 'locked'} ${isCurrent ? 'current' : ''}`}
        style={{ width: HUB_W, height: HUB_H }}
      >
        <Handle type="target" position={Position.Top} className="yuzu-handle" />
        <svg className="yuzu-shape-svg" viewBox="0 0 224 42" width={HUB_W} height={HUB_H} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}_hub`} x1="0" y1="0" x2="0" y2="1">
              {unlocked ? (
                <>
                  <stop offset="0%" stopColor="#46494f" />
                  <stop offset="52%" stopColor="#6c7078" />
                  <stop offset="100%" stopColor="#a0a4ac" />
                </>
              ) : (
                <>
                  <stop offset="0%" stopColor="#26282c" />
                  <stop offset="100%" stopColor="#45484f" />
                </>
              )}
            </linearGradient>
          </defs>
          <polygon
            points="20,1 204,1 223,21 204,41 20,41 1,21"
            fill={unlocked ? theme.hubTipFill : '#3a3d44'}
            stroke={unlocked ? theme.hubTipStroke : '#555861'}
            strokeWidth="1.4"
          />
          <polygon points="25,2.5 199,2.5 210,21 199,39.5 25,39.5 14,21" fill={`url(#${uid}_hub)`} />
          <line x1="26" y1="3.5" x2="198" y2="3.5" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
        </svg>
        <span className="yuzu-node-label">{displayLabel}</span>
        <Handle type="source" position={Position.Bottom} className="yuzu-handle" />
        <Handle id="left" type="source" position={Position.Left} className="yuzu-handle" />
        <Handle id="right" type="source" position={Position.Right} className="yuzu-handle" />
      </div>
    );
  }

  if (visualKind === 'choice_option') {
    const [g0, g1, g2, g3] = theme.plateGrad;
    return (
      <div
        className={`yuzu-node yuzu-option ${unlocked ? 'unlocked' : 'locked'} ${isCurrent ? 'current' : ''}`}
        style={{ width: OPT_W, height: OPT_H }}
      >
        <Handle type="target" position={Position.Top} className="yuzu-handle" />
        <svg className="yuzu-shape-svg" viewBox="0 0 220 44" width={OPT_W} height={OPT_H} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}_opt`} x1="0" y1="0" x2="0" y2="1">
              {unlocked ? (
                <>
                  <stop offset="0%" stopColor={g0} />
                  <stop offset="48%" stopColor={g1} />
                  <stop offset="54%" stopColor={g2} />
                  <stop offset="100%" stopColor={g3} />
                </>
              ) : (
                <>
                  <stop offset="0%" stopColor="#2b2d31" />
                  <stop offset="100%" stopColor="#141518" />
                </>
              )}
            </linearGradient>
          </defs>
          <rect
            x="1.5"
            y="1.5"
            width="217"
            height="41"
            rx="20.5"
            ry="20.5"
            fill={`url(#${uid}_opt)`}
            stroke={unlocked ? theme.plateStroke : '#585b63'}
            strokeWidth="1.8"
          />
          <path
            d="M 24 7.5 A 14.5 14.5 0 0 0 24 36.5"
            fill="none"
            stroke={unlocked ? '#d8dce2' : '#666970'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M 196 7.5 A 14.5 14.5 0 0 1 196 36.5"
            fill="none"
            stroke={unlocked ? '#d8dce2' : '#666970'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
        <span className="yuzu-node-label">{unlocked ? displayLabel : '？？？'}</span>
        <Handle type="source" position={Position.Bottom} className="yuzu-handle" />
      </div>
    );
  }

  const isEnding = nodeType === 'ending';
  const isStart = nodeType === 'start';
  const [g0, g1, g2, g3] = isEnding ? theme.endGrad : theme.plateGrad;
  return (
    <div
      className={`yuzu-node yuzu-chapter ${unlocked ? 'unlocked' : 'locked'} ${isCurrent ? 'current' : ''} ${
        isEnding ? 'is-ending' : ''
      }`}
      style={{ width: CHAPTER_W, height: CHAPTER_H }}
    >
      <Handle type="target" position={Position.Top} className="yuzu-handle" />
      <svg className="yuzu-shape-svg" viewBox="0 0 240 46" width={CHAPTER_W} height={CHAPTER_H} aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}_ch`} x1="0" y1="0" x2="0" y2="1">
            {unlocked ? (
              <>
                <stop offset="0%" stopColor={g0} />
                <stop offset="48%" stopColor={g1} />
                <stop offset="54%" stopColor={g2} />
                <stop offset="100%" stopColor={g3} />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#2e3036" />
                <stop offset="100%" stopColor="#16171b" />
              </>
            )}
          </linearGradient>
        </defs>
        <polygon
          points="12,1.5 238.5,1.5 238.5,34 228,44.5 1.5,44.5 1.5,12"
          fill={`url(#${uid}_ch)`}
          stroke={unlocked ? (isEnding ? theme.endStroke : theme.plateStroke) : '#52555e'}
          strokeWidth="1.8"
        />
        <polygon
          points="13.5,4 235.5,4 235.5,32.5 226.5,42 4.5,42 4.5,13.5"
          fill="none"
          stroke={unlocked ? (isEnding ? theme.endInner : theme.plateInner) : 'rgba(255,255,255,0.08)'}
          strokeWidth="1"
        />
      </svg>
      <span className="yuzu-node-label">{unlocked ? displayLabel : '？？？'}</span>
      {isStart && <span className="yuzu-tag yuzu-tag-start">START</span>}
      {isEnding && <span className="yuzu-tag yuzu-tag-end">END</span>}
      {isCurrent && <span className="yuzu-tag yuzu-tag-now">NOW</span>}
      <Handle type="source" position={Position.Bottom} className="yuzu-handle" />
    </div>
  );
});

/** 生成直角折线 + 下指 V 形箭头路径 */
function buildOrthogonalPath(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  fromHubSide?: 'left' | 'right' | 'center'
): { linePath: string; arrowPath: string } {
  const tipY = ty - 2;
  let linePath: string;
  if (fromHubSide === 'left' || fromHubSide === 'right') {
    linePath = `M ${sx} ${sy} L ${tx} ${sy} L ${tx} ${tipY}`;
  } else if (Math.abs(sx - tx) < 1.5) {
    linePath = `M ${sx} ${sy} L ${tx} ${tipY}`;
  } else {
    const midY = sy + (tipY - sy) * 0.52;
    linePath = `M ${sx} ${sy} L ${sx} ${midY} L ${tx} ${midY} L ${tx} ${tipY}`;
  }
  const arrowPath = `M ${tx - 6.5} ${tipY - 8} L ${tx} ${tipY} L ${tx + 6.5} ${tipY - 8}`;
  return { linePath, arrowPath };
}

/** 矢量直角折线边 */
const YuzuOrthogonalEdge = memo(function YuzuOrthogonalEdge({ id, data }: EdgeProps<Edge<YuzuEdgeData>>) {
  if (!data) return null;
  const { sx, sy, tx, ty, unlocked, live, fromHubSide, theme } = data;
  const { linePath, arrowPath } = buildOrthogonalPath(sx, sy, tx, ty, fromHubSide);
  const stroke = live ? theme.edgeLive : unlocked ? theme.edgeUnlocked : theme.edgeLocked;
  const width = live ? 3 : unlocked ? 2.6 : 2.2;
  return (
    <g className={`yuzu-edge ${unlocked ? 'unlocked' : 'locked'} ${live ? 'live' : ''}`}>
      <BaseEdge
        id={id}
        path={linePath}
        style={{
          stroke,
          strokeWidth: width,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter'
        }}
      />
      <path
        d={arrowPath}
        fill="none"
        stroke={stroke}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
});

const nodeTypes = { yuzuNode: YuzuStoryNode };
const edgeTypes = { yuzuEdge: YuzuOrthogonalEdge };
const EMPTY_EDGES: Edge<YuzuEdgeData>[] = [];

function buildYuzuGraph(
  visibleNodes: FlowchartNode[],
  allEdges: Array<{ id: string; source: string; target: string }>,
  unlockedScenes: Record<string, boolean>,
  unlockAll: boolean,
  currentSceneId: string,
  readSceneSet: Set<string>,
  synthesizeChoices: boolean,
  theme: YuzuThemePalette
): {
  nodes: Node<YuzuNodeData>[];
  edges: Edge<YuzuEdgeData>[];
} {
  const byId = new Map(visibleNodes.map((n) => [n.id, n]));
  const visibleIds = new Set(byId.keys());
  const rawEdges = allEdges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target));

  const rawOut = new Map<string, string[]>();
  for (const n of visibleNodes) rawOut.set(n.id, []);
  for (const e of rawEdges) {
    const outs = rawOut.get(e.source)!;
    if (!outs.includes(e.target)) outs.push(e.target);
  }

  interface InternalNode {
    id: string;
    visualKind: VisualKind;
    base: FlowchartNode;
    displayLabel: string;
    unlocked: boolean;
    isCurrent: boolean;
    read: boolean;
    targetSceneId: string;
  }
  interface InternalEdge {
    id: string;
    source: string;
    target: string;
    unlocked: boolean;
    live: boolean;
    fromHub?: boolean;
  }

  const vNodes = new Map<string, InternalNode>();
  const vEdges: InternalEdge[] = [];

  for (const n of visibleNodes) {
    const isUnlocked = Boolean(unlockAll || unlockedScenes[n.sceneId]);
    vNodes.set(n.id, {
      id: n.id,
      visualKind: 'chapter',
      base: n,
      displayLabel: n.title_zh,
      unlocked: isUnlocked,
      isCurrent: n.sceneId === currentSceneId,
      read: readSceneSet.has(n.sceneId),
      targetSceneId: n.sceneId
    });
  }

  for (const n of visibleNodes) {
    const outs = rawOut.get(n.id) ?? [];
    const srcUnlocked = Boolean(unlockAll || unlockedScenes[n.sceneId]);
    if (synthesizeChoices && outs.length >= 2) {
      const hubId = `__hub__${n.id}`;
      vNodes.set(hubId, {
        id: hubId,
        visualKind: 'choice_hub',
        base: n,
        displayLabel: '(选项)',
        unlocked: srcUnlocked,
        isCurrent: false,
        read: readSceneSet.has(n.sceneId),
        targetSceneId: n.sceneId
      });
      vEdges.push({
        id: `e_${n.id}_to_${hubId}`,
        source: n.id,
        target: hubId,
        unlocked: srcUnlocked,
        live: n.sceneId === currentSceneId
      });

      const srcScene = getScene(n.sceneId);
      for (const targetId of outs) {
        const targetNode = byId.get(targetId)!;
        const tgtUnlocked = Boolean(unlockAll || unlockedScenes[targetNode.sceneId]);
        const optId = `__opt__${n.id}__${targetId}`;
        vNodes.set(optId, {
          id: optId,
          visualKind: 'choice_option',
          base: targetNode,
          displayLabel: resolveChoiceLabel(srcScene, targetNode.sceneId, targetNode.title_zh),
          unlocked: tgtUnlocked,
          isCurrent: false,
          read: readSceneSet.has(targetNode.sceneId),
          targetSceneId: targetNode.sceneId
        });
        vEdges.push({
          id: `e_${hubId}_to_${optId}`,
          source: hubId,
          target: optId,
          unlocked: srcUnlocked && tgtUnlocked,
          live: n.sceneId === currentSceneId,
          fromHub: true
        });
        vEdges.push({
          id: `e_${optId}_to_${targetId}`,
          source: optId,
          target: targetId,
          unlocked: tgtUnlocked,
          live: false
        });
      }
    } else {
      for (const targetId of outs) {
        const targetNode = byId.get(targetId)!;
        const tgtUnlocked = Boolean(unlockAll || unlockedScenes[targetNode.sceneId]);
        vEdges.push({
          id: `e_${n.id}_to_${targetId}`,
          source: n.id,
          target: targetId,
          unlocked: srcUnlocked && tgtUnlocked,
          live: n.sceneId === currentSceneId
        });
      }
    }
  }

  const childrenMap = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const id of vNodes.keys()) {
    childrenMap.set(id, []);
    inDegree.set(id, 0);
  }
  for (const e of vEdges) {
    childrenMap.get(e.source)?.push(e.target);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }

  const roots = Array.from(vNodes.keys())
    .filter((id) => (inDegree.get(id) ?? 0) === 0)
    .sort((a, b) => {
      const na = vNodes.get(a)!.base;
      const nb = vNodes.get(b)!.base;
      if (na.nodeType === 'start') return -1;
      if (nb.nodeType === 'start') return 1;
      return a.localeCompare(b);
    });

  const treeChildren = new Map<string, string[]>();
  const visited = new Set<string>();
  const buildSpanning = (id: string) => {
    visited.add(id);
    const kids: string[] = [];
    for (const c of childrenMap.get(id) ?? []) {
      if (!visited.has(c)) {
        kids.push(c);
        buildSpanning(c);
      }
    }
    treeChildren.set(id, kids);
  };

  const forestRoots: string[] = [];
  for (const r of roots) {
    if (!visited.has(r)) {
      forestRoots.push(r);
      buildSpanning(r);
    }
  }
  for (const id of vNodes.keys()) {
    if (!visited.has(id)) {
      forestRoots.push(id);
      buildSpanning(id);
    }
  }

  const subWidth = new Map<string, number>();
  const calcWidth = (id: string): number => {
    const kids = treeChildren.get(id) ?? [];
    if (!kids.length) {
      subWidth.set(id, 1);
      return 1;
    }
    let sum = 0;
    for (const k of kids) sum += calcWidth(k);
    const w = Math.max(1, sum);
    subWidth.set(id, w);
    return w;
  };
  for (const r of forestRoots) calcWidth(r);

  const centerPos = new Map<string, { cx: number; y: number }>();
  const assignPos = (id: string, leftCol: number, y: number) => {
    const kids = treeChildren.get(id) ?? [];
    const node = vNodes.get(id)!;
    const stepY = node.visualKind === 'choice_hub' ? HUB_TO_OPT_STEP : ROW_STEP;
    if (!kids.length) {
      centerPos.set(id, { cx: (leftCol + 0.5) * COL_GAP, y });
      return;
    }
    let cursor = leftCol;
    const childCenters: number[] = [];
    for (const k of kids) {
      const kw = subWidth.get(k) ?? 1;
      assignPos(k, cursor, y + stepY);
      childCenters.push(centerPos.get(k)!.cx);
      cursor += kw;
    }
    const cx = (childCenters[0] + childCenters[childCenters.length - 1]) / 2;
    centerPos.set(id, { cx, y });
  };

  let colCursor = 0;
  for (const r of forestRoots) {
    const rw = subWidth.get(r) ?? 1;
    assignPos(r, colCursor, 0);
    colCursor += rw + 0.35;
  }

  const rfNodes: Node<YuzuNodeData>[] = [];
  const boxMap = new Map<string, { x: number; y: number; w: number; h: number; kind: VisualKind }>();
  for (const [id, vn] of vNodes.entries()) {
    const { w, h } = nodeSize(vn.visualKind);
    const pos = centerPos.get(id) ?? { cx: 0, y: 0 };
    const x = Math.round(pos.cx - w / 2);
    const y = Math.round(pos.y);
    boxMap.set(id, { x, y, w, h, kind: vn.visualKind });
    rfNodes.push({
      id,
      type: 'yuzuNode',
      position: { x, y },
      data: {
        ...vn.base,
        id,
        visualKind: vn.visualKind,
        displayLabel: vn.displayLabel,
        unlocked: vn.unlocked,
        isCurrent: vn.isCurrent,
        read: vn.read,
        targetSceneId: vn.targetSceneId,
        theme
      }
    });
  }

  const rfEdges: Edge<YuzuEdgeData>[] = [];
  for (const e of vEdges) {
    const a = boxMap.get(e.source);
    const b = boxMap.get(e.target);
    if (!a || !b) continue;
    const tx = b.x + b.w / 2;
    const ty = b.y;
    let sx = a.x + a.w / 2;
    let sy = a.y + a.h;
    let fromHubSide: 'left' | 'right' | 'center' | undefined;
    let sourceHandle: string | undefined;

    if (e.fromHub && a.kind === 'choice_hub') {
      if (tx < sx - 12) {
        sx = a.x + 2;
        sy = a.y + a.h / 2;
        fromHubSide = 'left';
        sourceHandle = 'left';
      } else if (tx > sx + 12) {
        sx = a.x + a.w - 2;
        sy = a.y + a.h / 2;
        fromHubSide = 'right';
        sourceHandle = 'right';
      } else {
        fromHubSide = 'center';
      }
    }

    rfEdges.push({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle,
      type: 'yuzuEdge',
      data: { unlocked: e.unlocked, live: e.live, fromHubSide, sx, sy, tx, ty, theme }
    });
  }

  return { nodes: rfNodes, edges: rfEdges };
}

const ROUTES: RouteId[] = Array.from(new Set(realFlowchart.nodes.map((n) => n.route)));

function resolveThemeId(): YuzuThemeId {
  const raw = (GAME_META as { flowchartTheme?: string }).flowchartTheme;
  if (raw && raw in YUZU_THEMES) return raw as YuzuThemeId;
  return 'crimson';
}

export function FlowchartModal() {
  const {
    unlockedScenes,
    unlockedCgs,
    readCommands,
    currentSceneId,
    config,
    jumpToScene,
    setActiveModal,
    unlockEverything,
    updateConfig
  } = useGameStore();
  const [selected, setSelected] = useState<YuzuNodeData | null>(null);
  const [routeFilter, setRouteFilter] = useState<RouteId | 'all'>('all');
  const [showAllLinks, setShowAllLinks] = useState(true);
  const rfRef = useRef<ReactFlowInstance<Node<YuzuNodeData>, Edge<YuzuEdgeData>> | null>(null);

  const themeId = resolveThemeId();
  const theme = YUZU_THEMES[themeId];

  const visibleNodes = useMemo(
    () => realFlowchart.nodes.filter((n) => routeFilter === 'all' || n.route === routeFilter),
    [routeFilter]
  );

  const readSceneSet = useMemo(() => {
    const set = new Set<string>();
    for (const key of Object.keys(readCommands)) {
      const cut = key.lastIndexOf('_');
      if (cut > 0) set.add(key.slice(0, cut));
    }
    return set;
  }, [readCommands]);

  const unlockAll = Boolean(config.unlockAllFlowchartAndCg);
  const isLargeGraph = visibleNodes.length > CANVAS_EDGE_THRESHOLD;

  const { nodes, edges } = useMemo(
    () =>
      buildYuzuGraph(
        visibleNodes,
        realFlowchart.edges,
        unlockedScenes,
        unlockAll,
        currentSceneId,
        readSceneSet,
        !isLargeGraph,
        theme
      ),
    [visibleNodes, unlockedScenes, unlockAll, currentSceneId, readSceneSet, isLargeGraph, theme]
  );

  const useCanvasEdges = edges.length > CANVAS_EDGE_THRESHOLD;
  const edgeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const bounds = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      const { w, h } = nodeSize(n.data.visualKind);
      minX = Math.min(minX, n.position.x);
      minY = Math.min(minY, n.position.y);
      maxX = Math.max(maxX, n.position.x + w);
      maxY = Math.max(maxY, n.position.y + h);
    }
    if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 1, h: 1 };
    return { x: minX - 64, y: minY - 64, w: maxX - minX + 128, h: maxY - minY + 128 };
  }, [nodes]);

  useEffect(() => {
    if (!useCanvasEdges) return;
    let rafId = 0;
    let tries = 0;
    const draw = () => {
      const canvas = edgeCanvasRef.current;
      if (!canvas) {
        if (tries++ < 40) rafId = window.requestAnimationFrame(draw);
        return;
      }
      const maxDim = Math.max(bounds.w, bounds.h, 1);
      const scale = maxDim > 7500 ? 0.5 : 1;
      canvas.width = Math.max(1, Math.round(bounds.w * scale));
      canvas.height = Math.max(1, Math.round(bounds.h * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(scale, 0, 0, scale, -bounds.x * scale, -bounds.y * scale);
      ctx.lineCap = 'square';
      ctx.lineJoin = 'miter';

      const batches: Array<{ color: string; width: number; items: YuzuEdgeData[] }> = [
        { color: theme.edgeLocked, width: 2.2, items: [] },
        { color: theme.edgeUnlocked, width: 2.6, items: [] },
        { color: theme.edgeLive, width: 3.0, items: [] }
      ];
      for (const e of edges) {
        const d = e.data;
        if (!d) continue;
        if (!showAllLinks && !d.live && !d.unlocked) continue;
        batches[d.live ? 2 : d.unlocked ? 1 : 0].items.push(d);
      }

      for (const batch of batches) {
        if (!batch.items.length) continue;
        ctx.strokeStyle = batch.color;
        ctx.lineWidth = batch.width;
        ctx.beginPath();
        for (const d of batch.items) {
          const tipY = d.ty - 2;
          if (d.fromHubSide === 'left' || d.fromHubSide === 'right') {
            ctx.moveTo(d.sx, d.sy);
            ctx.lineTo(d.tx, d.sy);
            ctx.lineTo(d.tx, tipY);
          } else if (Math.abs(d.sx - d.tx) < 1.5) {
            ctx.moveTo(d.sx, d.sy);
            ctx.lineTo(d.tx, tipY);
          } else {
            const midY = d.sy + (tipY - d.sy) * 0.52;
            ctx.moveTo(d.sx, d.sy);
            ctx.lineTo(d.sx, midY);
            ctx.lineTo(d.tx, midY);
            ctx.lineTo(d.tx, tipY);
          }
          ctx.moveTo(d.tx - 6.5, tipY - 8);
          ctx.lineTo(d.tx, tipY);
          ctx.lineTo(d.tx + 6.5, tipY - 8);
        }
        ctx.stroke();
      }
    };
    draw();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [useCanvasEdges, bounds, edges, showAllLinks, theme]);

  const centerOnCurrent = useCallback(() => {
    const inst = rfRef.current;
    if (!inst) return;
    const cur = nodes.find((n) => n.data.isCurrent) ?? nodes[0];
    if (!cur) return;
    const { w, h } = nodeSize(cur.data.visualKind);
    inst.setCenter(cur.position.x + w / 2, cur.position.y + h / 2, { zoom: 0.92, duration: 260 });
  }, [nodes]);

  const stats = useMemo(() => {
    const total = realFlowchart.nodes.length;
    const unlocked = realFlowchart.nodes.filter(
      (n) => config.unlockAllFlowchartAndCg || unlockedScenes[n.sceneId]
    ).length;
    const cgTotal = realGallery.cgs.length;
    const cgUnlocked = Object.keys(unlockedCgs).length;
    return { total, unlocked, cgTotal, cgUnlocked: Math.min(cgUnlocked, cgTotal) };
  }, [unlockedScenes, unlockedCgs, config.unlockAllFlowchartAndCg]);

  const visibleSvgEdges = useMemo(() => {
    if (useCanvasEdges) return EMPTY_EDGES;
    if (showAllLinks) return edges;
    return edges.filter((e) => e.data?.live || e.data?.unlocked);
  }, [useCanvasEdges, showAllLinks, edges]);

  return (
    <div
      className="modal-backdrop yuzu-flow-backdrop"
      data-yuzu-theme={themeId}
      onClick={() => setActiveModal('none')}
    >
      <div className="modal-panel flowchart-panel yuzu-flow-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header yuzu-flow-header">
          <h2>FLOWCHART · 剧情流程图</h2>
          <span className="flow-hint">拖拽画布 · 滚轮缩放 · 点击节点查看详情并跳转</span>
          <span className="flow-stats">
            节点 {stats.unlocked}/{stats.total} · CG {stats.cgUnlocked}/{stats.cgTotal}
          </span>
          <button className="mini-btn" onClick={centerOnCurrent} title="定位到当前场景节点">
            定位当前
          </button>
          {useCanvasEdges && (
            <button
              className={showAllLinks ? 'mini-btn active' : 'mini-btn'}
              onClick={() => setShowAllLinks((v) => !v)}
            >
              {showAllLinks ? '只看已走路径' : '显示全部连线'}
            </button>
          )}
          <button
            className="mini-btn"
            onClick={() => {
              if (config.unlockAllFlowchartAndCg) {
                updateConfig({ unlockAllFlowchartAndCg: false });
              } else {
                unlockEverything();
              }
            }}
          >
            {config.unlockAllFlowchartAndCg ? '关闭全解锁' : '一键解锁全部'}
          </button>
          <button className="close-btn" onClick={() => setActiveModal('none')}>
            关闭
          </button>
        </div>

        <div className="flow-legend yuzu-flow-legend">
          <button
            className={routeFilter === 'all' ? 'active' : ''}
            onClick={() => setRouteFilter('all')}
          >
            全部路线
          </button>
          {ROUTES.map((r) => (
            <button
              key={r}
              className={routeFilter === r ? 'active' : ''}
              onClick={() => setRouteFilter(r)}
            >
              {getRouteMeta(r).zh}
            </button>
          ))}
        </div>

        <div className="flowchart-body yuzu-flow-body">
          <div className="flowchart-canvas yuzu-flow-canvas" key={routeFilter}>
            <ReactFlow<Node<YuzuNodeData>, Edge<YuzuEdgeData>>
              key={routeFilter}
              nodes={nodes}
              edges={visibleSvgEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onInit={(inst) => {
                rfRef.current = inst;
                const cur = nodes.find((n) => n.data.isCurrent) ?? nodes[0];
                if (cur) {
                  const { w, h } = nodeSize(cur.data.visualKind);
                  inst.setCenter(cur.position.x + w / 2, cur.position.y + h / 2 + 120, {
                    zoom: nodes.length <= 90 ? 0.9 : 0.65
                  });
                }
              }}
              minZoom={0.12}
              maxZoom={1.6}
              colorMode="dark"
              proOptions={{ hideAttribution: true }}
              elementsSelectable={false}
              nodesConnectable={false}
              nodesDraggable={false}
              nodesFocusable={false}
              edgesFocusable={false}
              elevateNodesOnSelect={false}
              elevateEdgesOnSelect={false}
              onNodeClick={(_evt, node) => setSelected(node.data)}
              onPaneClick={() => setSelected(null)}
            >
              {useCanvasEdges && (
                <ViewportPortal>
                  <canvas
                    ref={edgeCanvasRef}
                    className="flow-edge-canvas"
                    style={{ left: bounds.x, top: bounds.y, width: bounds.w, height: bounds.h }}
                  />
                </ViewportPortal>
              )}
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>

          {selected && (
            <div className="flow-inspector yuzu-flow-inspector">
              <div className="flow-insp-route">
                {getRouteMeta(selected.route).zh} / {getRouteMeta(selected.route).jp}
              </div>
              <h3>{selected.unlocked ? selected.title_zh : '未解锁节点'}</h3>
              <p className="flow-insp-jp">
                {selected.unlocked ? selected.title_jp : 'Locked'}
              </p>

              {selected.unlocked && selected.thumbnail && (
                <img
                  className="flow-insp-thumb"
                  src={assetUrl(selected.thumbnail)}
                  alt={selected.title_zh}
                  loading="lazy"
                />
              )}

              <p className="flow-insp-summary">
                {selected.unlocked
                  ? selected.summary_zh
                  : '推进对应剧情分支后即可解锁此节点。'}
              </p>
              {selected.unlocked && selected.summary_jp && (
                <p className="flow-insp-summary jp">{selected.summary_jp}</p>
              )}

              <div className="flow-insp-meta">
                <span>{selected.dialogues ?? 0} 句台词</span>
                <span>{selected.nodeType === 'ending' ? '结局' : '可跳转'}</span>
              </div>

              {selected.unlocked && (
                <button
                  className="flow-jump-btn yuzu-jump-btn"
                  onClick={() => {
                    jumpToScene(selected.targetSceneId, {}, { fresh: true });
                    setActiveModal('none');
                  }}
                >
                  从此节点开始游玩 / Jump
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
