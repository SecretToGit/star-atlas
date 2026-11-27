import type { AgentNode, GraphEdge } from '../types';
import { topoWaves } from './topology';

/** Agent 节点的固定尺寸：画布、连线、自动布局共用 */
export const CARD_W = 226;
export const CARD_H = 158;

const LAYER_GAP = 370;
const ROW_GAP = 216;
const ORIGIN_X = 60;
const CENTER_Y = 360;

/** 新卡片可落位的世界坐标范围；right / bottom 已经是卡片左上角的最大值 */
export interface PlacementArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface SpawnPlacement {
  x: number;
  y: number;
  /** 新卡片是否完整落在当前视野的安全区内 */
  inView: boolean;
}

/**
 * 在可视范围内给新卡片找位置：
 * 1. 优先选视野内、离中心最近的空位；
 * 2. 视野放不下时，选离视野最近的空位（交给调用方平滑移动视口）。
 */
export function findSpawnPosition(
  nodes: AgentNode[],
  area: PlacementArea,
  gap = 20,
): SpawnPlacement {
  const left = Math.min(area.left, area.right);
  const right = Math.max(area.left, area.right);
  const top = Math.min(area.top, area.bottom);
  const bottom = Math.max(area.top, area.bottom);
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  const baseX = centerX - CARD_W / 2;
  const baseY = centerY - CARD_H / 2;
  const stepX = CARD_W + gap + 12;
  const stepY = CARD_H + gap + 12;

  const overlaps = (x: number, y: number) =>
    nodes.some(
      (node) =>
        x < node.x + CARD_W + gap &&
        x + CARD_W + gap > node.x &&
        y < node.y + CARD_H + gap &&
        y + CARD_H + gap > node.y,
    );

  const inBounds = (x: number, y: number) =>
    x >= left && x <= right && y >= top && y <= bottom;

  const candidates: Array<{ x: number; y: number; inView: boolean; score: number }> = [];
  for (let col = -8; col <= 8; col += 1) {
    for (let row = -8; row <= 8; row += 1) {
      const x = Math.round(baseX + col * stepX);
      const y = Math.round(baseY + row * stepY);
      const outsideX = Math.max(left - x, 0, x - right);
      const outsideY = Math.max(top - y, 0, y - bottom);
      const dx = x + CARD_W / 2 - centerX;
      const dy = y + CARD_H / 2 - centerY;
      candidates.push({
        x,
        y,
        inView: inBounds(x, y),
        score: (outsideX * outsideX + outsideY * outsideY) * 4 + dx * dx + dy * dy,
      });
    }
  }

  candidates.sort((a, b) => a.score - b.score);
  const picked = candidates.find((candidate) => !overlaps(candidate.x, candidate.y));
  if (picked) return picked;

  const x = Math.round(Math.max(...nodes.map((node) => node.x + CARD_W), 0) + gap + 24);
  return { x, y: Math.round(baseY), inView: false };
}

/**
 * 按拓扑波次自动摆放节点：左 -> 右分层，同层上下排开。
 * 遇到环时返回空对象，由调用方提示。
 */
export function layoutPositions(
  nodes: AgentNode[],
  edges: GraphEdge[],
): Record<string, { x: number; y: number }> {
  let waves: AgentNode[][];
  try {
    waves = topoWaves(nodes, edges);
  } catch {
    return {};
  }

  const positions: Record<string, { x: number; y: number }> = {};
  waves.forEach((wave, waveIndex) => {
    const span = (wave.length - 1) * ROW_GAP;
    wave.forEach((node, rowIndex) => {
      positions[node.id] = {
        x: ORIGIN_X + waveIndex * LAYER_GAP,
        y: CENTER_Y - CARD_H / 2 - span / 2 + rowIndex * ROW_GAP,
      };
    });
  });
  return positions;
}