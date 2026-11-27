import { memo } from 'react';
import type { AgentNode, GraphEdge, NodeRuntime } from '../types';
import { CARD_H, CARD_W } from '../lib/canvas';
import { cx } from '../lib/format';

interface EdgeLayerProps {
  nodes: AgentNode[];
  edges: GraphEdge[];
  runtime: Record<string, NodeRuntime>;
  selectedEdgeId: string | null;
  onSelectEdge: (id: string) => void;
}

interface EdgeItem {
  edge: GraphEdge;
  d: string;
  active: boolean;
  success: boolean;
  failed: boolean;
  selected: boolean;
}

/** 流式输出会让 runtime 对象每帧变化，但连线只关心节点状态，避免无谓重绘。 */
function edgeLayerEqual(prev: EdgeLayerProps, next: EdgeLayerProps): boolean {
  if (
    prev.nodes !== next.nodes ||
    prev.edges !== next.edges ||
    prev.selectedEdgeId !== next.selectedEdgeId ||
    prev.onSelectEdge !== next.onSelectEdge
  ) {
    return false;
  }
  if (prev.runtime === next.runtime) return true;
  for (const edge of next.edges) {
    if (
      (prev.runtime[edge.source]?.status ?? 'idle') !==
      (next.runtime[edge.source]?.status ?? 'idle')
    ) {
      return false;
    }
    if (
      (prev.runtime[edge.target]?.status ?? 'idle') !==
      (next.runtime[edge.target]?.status ?? 'idle')
    ) {
      return false;
    }
  }
  return true;
}

/**
 * 连线层：用 SVG 贝塞尔曲线连接卡片。
 * 上游运行中时显示流动光点，直观看到「数据正在沿连线传递」。
 */
export const EdgeLayer = memo(function EdgeLayer({
  nodes,
  edges,
  runtime,
  selectedEdgeId,
  onSelectEdge,
}: EdgeLayerProps) {
  const positions = new Map(nodes.map((node) => [node.id, node]));
  const items: EdgeItem[] = [];

  for (const edge of edges) {
    const source = positions.get(edge.source);
    const target = positions.get(edge.target);
    if (!source || !target) continue;

    const sx = source.x + CARD_W;
    const sy = source.y + CARD_H / 2;
    const tx = target.x;
    const ty = target.y + CARD_H / 2;
    const bend = Math.max(64, Math.abs(tx - sx) * 0.42);
    const d = `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`;

    const sourceStatus = runtime[edge.source]?.status ?? 'idle';
    const targetStatus = runtime[edge.target]?.status ?? 'idle';
    const active =
      sourceStatus === 'running' ||
      (sourceStatus === 'success' && (targetStatus === 'running' || targetStatus === 'queued'));
    const success = sourceStatus === 'success' && targetStatus === 'success';
    const failed = sourceStatus === 'error' || sourceStatus === 'canceled';

    items.push({
      edge,
      d,
      active,
      success,
      failed,
      selected: edge.id === selectedEdgeId,
    });
  }

  return (
    <svg
      className="edge-layer"
      width={20000}
      height={20000}
      viewBox="-10000 -10000 20000 20000"
      aria-hidden="true"
    >
      {items.map((item) => (
        <g
          key={item.edge.id}
          className={cx(
            'edge',
            item.active && 'is-active',
            item.success && 'is-success',
            item.failed && 'is-failed',
            item.selected && 'is-selected',
          )}
        >
          <path
            className="edge-hit"
            d={item.d}
            onPointerDown={(event) => {
              event.stopPropagation();
              onSelectEdge(item.edge.id);
            }}
          />
          <path className="edge-visual" d={item.d} />
          <path className="edge-flow" d={item.d} />
          {item.active && (
            <circle className="edge-spark" r={3}>
              <animateMotion dur="2.2s" repeatCount="indefinite" path={item.d} />
            </circle>
          )}
        </g>
      ))}
    </svg>
  );
}, edgeLayerEqual);