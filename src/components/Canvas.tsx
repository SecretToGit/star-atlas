import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { AgentNode } from '../types';
import { CARD_H, CARD_W, findSpawnPosition, layoutPositions } from '../lib/canvas';
import { clamp, cx } from '../lib/format';
import { HUE_PALETTE } from '../config/starterGraph';
import { uid } from '../lib/id';
import { wouldCreateCycle } from '../lib/topology';
import { useWorkspace } from '../store/useWorkspace';
import { AgentCard } from './AgentCard';
import { EdgeLayer } from './EdgeLayer';
import { ReplayBar } from './ReplayBar';

interface Viewport {
  x: number;
  y: number;
  scale: number;
}

const MIN_SCALE = 0.32;
const MAX_SCALE = 1.8;

/** 删除节点后继续添加时，优先填回最小的空编号，避免出现同名 Agent。 */
function nextAgentName(nodes: AgentNode[]): string {
  const used = new Set(nodes.map((node) => node.name));
  let index = 1;
  while (used.has(`Agent ${index}`)) index += 1;
  return `Agent ${index}`;
}

/**
 * 编排画布：
 * - 拖动空白处平移，滚轮以光标为中心缩放
 * - 拖动卡片调整位置
 * - 从卡片右侧端口拖到另一张卡片左侧端口创建连线
 * - Delete 删除选中项，Esc 取消
 */
export function Canvas() {
  const { state, actions, view } = useWorkspace();
  const replay = state.replay;
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, scale: 1 });
  const [dragId, setDragId] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [linking, setLinking] = useState<{ fromId: string; x: number; y: number } | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const stateRef = useRef(state);
  stateRef.current = state;
  const viewRef = useRef(view);
  viewRef.current = view;
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const dragRef = useRef<{
    id: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const panRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const linkingRef = useRef<{ fromId: string } | null>(null);
  const viewAnimRef = useRef<number | null>(null);

  const cancelViewAnimation = useCallback(() => {
    if (viewAnimRef.current !== null) {
      cancelAnimationFrame(viewAnimRef.current);
      viewAnimRef.current = null;
    }
  }, []);

  /** 运行中使用快照执行，画布结构若同时变化会让实时状态与轨迹错位，因此锁定结构编辑。 */
  const guardStructuralEdit = useCallback(() => {
    if (stateRef.current.replay) return false;
    if (stateRef.current.run.status === 'running') {
      actionsRef.current.notify('运行中画布结构已锁定，请先停止运行', 'error');
      return false;
    }
    return true;
  }, []);

  const animateViewportTo = useCallback(
    (target: Viewport) => {
      cancelViewAnimation();
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduceMotion) {
        viewportRef.current = target;
        setViewport(target);
        return;
      }
      const from = viewportRef.current;
      const startedAt = performance.now();
      const duration = 320;
      const tick = (now: number) => {
        const t = Math.min(1, (now - startedAt) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const next = {
          x: from.x + (target.x - from.x) * eased,
          y: from.y + (target.y - from.y) * eased,
          scale: from.scale + (target.scale - from.scale) * eased,
        };
        viewportRef.current = next;
        setViewport(next);
        if (t < 1) {
          viewAnimRef.current = requestAnimationFrame(tick);
        } else {
          viewAnimRef.current = null;
        }
      };
      viewAnimRef.current = requestAnimationFrame(tick);
    },
    [cancelViewAnimation],
  );

  useEffect(() => cancelViewAnimation, [cancelViewAnimation]);

  const toWorld = useCallback((clientX: number, clientY: number) => {
    const el = stageRef.current;
    const vp = viewportRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: (clientX - rect.left - vp.x) / vp.scale,
      y: (clientY - rect.top - vp.y) / vp.scale,
    };
  }, []);

  const fitView = useCallback(
    (animate = false) => {
      const el = stageRef.current;
      if (!el) return;
      cancelViewAnimation();
      const { width, height } = el.getBoundingClientRect();
      const nodes = viewRef.current.nodes;
      if (nodes.length === 0) {
        const target = { x: 0, y: 0, scale: 1 };
        if (animate) animateViewportTo(target);
        else {
          viewportRef.current = target;
          setViewport(target);
        }
        return;
      }
      const minX = Math.min(...nodes.map((node) => node.x));
      const minY = Math.min(...nodes.map((node) => node.y));
      const maxX = Math.max(...nodes.map((node) => node.x + CARD_W));
      const maxY = Math.max(...nodes.map((node) => node.y + CARD_H));
      const boundsW = Math.max(1, maxX - minX);
      const boundsH = Math.max(1, maxY - minY);
      const padding = Math.min(120, width * 0.12);
      const scale = clamp(
        Math.min((width - padding * 2) / boundsW, (height - padding * 2) / boundsH),
        MIN_SCALE,
        1.05,
      );
      const target = {
        scale,
        x: (width - boundsW * scale) / 2 - minX * scale,
        y: (height - boundsH * scale) / 2 - minY * scale,
      };
      if (animate) {
        animateViewportTo(target);
      } else {
        viewportRef.current = target;
        setViewport(target);
      }
    },
    [animateViewportTo, cancelViewAnimation],
  );

  // 首次挂载、进入回放与退出回放时，把当前画布内容适配进视野
  const replayTraceId = replay?.trace.id ?? null;
  useEffect(() => {
    const raf = requestAnimationFrame(() => fitView());
    return () => cancelAnimationFrame(raf);
  }, [fitView, replayTraceId]);

  // 回放或删除节点后，清掉不再有效的新卡片高亮
  useEffect(() => {
    if (replayTraceId) setFreshId(null);
  }, [replayTraceId]);

  useEffect(() => {
    setFreshId((current) =>
      current && view.nodes.some((node) => node.id === current) ? current : null,
    );
  }, [view.nodes]);

  // 滚轮缩放（需要非 passive 才能 preventDefault）
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      cancelViewAnimation();
      const rect = el.getBoundingClientRect();
      const current = viewportRef.current;
      const factor = Math.exp(-event.deltaY * 0.0014);
      const nextScale = clamp(current.scale * factor, MIN_SCALE, MAX_SCALE);
      if (nextScale === current.scale) return;
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const worldX = (sx - current.x) / current.scale;
      const worldY = (sy - current.y) / current.scale;
      setViewport({
        scale: nextScale,
        x: sx - worldX * nextScale,
        y: sy - worldY * nextScale,
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [cancelViewAnimation]);

  // 指针柔光：只移动独立的柔光层，不触碰画布/卡片的样式，避免文字反复重绘
  useEffect(() => {
    const el = stageRef.current;
    const spot = spotRef.current;
    if (!el || !spot) return;
    const half = (spot.offsetWidth || 640) / 2;
    let rect = el.getBoundingClientRect();
    let raf = 0;
    let px = 0;
    let py = 0;
    const syncRect = () => {
      rect = el.getBoundingClientRect();
    };
    const moveTo = (x: number, y: number) => {
      spot.style.transform = `translate3d(${x - half}px, ${y - half}px, 0)`;
    };
    const apply = () => {
      raf = 0;
      moveTo(px, py);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      px = event.clientX - rect.left;
      py = event.clientY - rect.top;
      spot.style.opacity = '1';
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const onEnter = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      syncRect();
      px = event.clientX - rect.left;
      py = event.clientY - rect.top;
      spot.style.transform = `translate3d(${px - half}px, ${py - half}px, 0)`;
      spot.style.opacity = '1';
    };
    const onLeave = () => {
      spot.style.opacity = '0';
    };
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncRect);
    observer?.observe(el);
    moveTo(rect.width * 0.5, rect.height * 0.42);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer?.disconnect();
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  // 全局指针移动 / 抬起：统一处理卡片拖拽、画布平移、连线跟随
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (drag && drag.pointerId === event.pointerId) {
        const vp = viewportRef.current;
        const dx = (event.clientX - drag.startClientX) / vp.scale;
        const dy = (event.clientY - drag.startClientY) / vp.scale;
        actionsRef.current.moveNodes({
          [drag.id]: { x: Math.round(drag.originX + dx), y: Math.round(drag.originY + dy) },
        });
        return;
      }
      const pan = panRef.current;
      if (pan && pan.pointerId === event.pointerId) {
        setViewport((current) => ({
          ...current,
          x: pan.originX + (event.clientX - pan.startClientX),
          y: pan.originY + (event.clientY - pan.startClientY),
        }));
        return;
      }
      if (linkingRef.current) {
        const world = toWorld(event.clientX, event.clientY);
        setLinking({ fromId: linkingRef.current.fromId, x: world.x, y: world.y });
      }
    };

    const onUp = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (drag && drag.pointerId === event.pointerId) {
        dragRef.current = null;
        setDragId(null);
      }
      if (panRef.current && panRef.current.pointerId === event.pointerId) {
        panRef.current = null;
        setPanning(false);
      }
      if (linkingRef.current) {
        linkingRef.current = null;
        setLinking(null);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [toWorld]);

  // Delete / Backspace 删除选中项，Esc 取消
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const typing = target?.closest('input, textarea, select, [contenteditable="true"]');
      if (event.key === 'Escape') {
        if (typing) return;
        if (stateRef.current.replay) {
          actionsRef.current.stopReplay();
          return;
        }
        linkingRef.current = null;
        setLinking(null);
        setFreshId(null);
        actionsRef.current.select(null);
        return;
      }
      if (typing) return;
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (stateRef.current.replay) return;
        if (stateRef.current.run.status === 'running') {
          if (stateRef.current.selection) {
            event.preventDefault();
            actionsRef.current.notify('运行中不能删除节点或连线，请先停止运行', 'error');
          }
          return;
        }
        const selection = stateRef.current.selection;
        if (!selection) return;
        event.preventDefault();
        if (selection.type === 'node') actionsRef.current.deleteNode(selection.id);
        else actionsRef.current.deleteEdge(selection.id);
        actionsRef.current.select(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    cancelViewAnimation();
    setFreshId(null);
    setPanning(true);
    actions.select(null);
    panRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: viewportRef.current.x,
      originY: viewportRef.current.y,
    };
  };

  const handleNodePointerDown = useCallback(
    (node: AgentNode, event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || stateRef.current.replay) return;
      event.stopPropagation();
      cancelViewAnimation();
      setFreshId(null);
      actionsRef.current.select({ type: 'node', id: node.id });
      // 运行中仍可选中查看详情，但不允许拖动画布结构
      if (stateRef.current.run.status === 'running') return;
      dragRef.current = {
        id: node.id,
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        originX: node.x,
        originY: node.y,
      };
      setDragId(node.id);
    },
    [cancelViewAnimation],
  );

  const handleStartLink = useCallback(
    (node: AgentNode, event: ReactPointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || stateRef.current.replay) return;
      event.stopPropagation();
      event.preventDefault();
      if (!guardStructuralEdit()) return;
      linkingRef.current = { fromId: node.id };
      const world = toWorld(event.clientX, event.clientY);
      setLinking({ fromId: node.id, x: world.x, y: world.y });
    },
    [guardStructuralEdit, toWorld],
  );

  const handleFinishLink = useCallback((targetId: string) => {
    if (stateRef.current.replay) return;
    const link = linkingRef.current;
    linkingRef.current = null;
    setLinking(null);
    if (!link || link.fromId === targetId) return;
    if (stateRef.current.run.status === 'running') return;
    const { edges } = stateRef.current;
    if (edges.some((edge) => edge.source === link.fromId && edge.target === targetId)) {
      actionsRef.current.notify('这两个 Agent 之间已经有一条连线了', 'error');
      return;
    }
    if (wouldCreateCycle(edges, link.fromId, targetId)) {
      actionsRef.current.notify('这条连线会形成循环依赖，已阻止', 'error');
      return;
    }
    actionsRef.current.addEdge({ id: uid(), source: link.fromId, target: targetId });
  }, []);

  const handleSelectEdge = useCallback((id: string) => {
    if (stateRef.current.replay) return;
    actionsRef.current.select({ type: 'edge', id });
  }, []);

  const handleAddAgent = () => {
    const el = stageRef.current;
    if (!el || !guardStructuralEdit()) return;
    cancelViewAnimation();
    const rect = el.getBoundingClientRect();
    const vp = viewportRef.current;
    const { nodes } = stateRef.current;
    const index = nodes.length;

    // 工具栏与左下角图例占据的屏幕空间不参与落位，避免新卡片被挡住
    const padX = Math.min(28, rect.width * 0.04);
    const topInset = Math.min(82, rect.height * 0.14);
    const bottomInset = Math.min(76, rect.height * 0.12);
    const area = {
      left: Math.round((padX - vp.x) / vp.scale),
      top: Math.round((topInset - vp.y) / vp.scale),
      right: Math.round((rect.width - padX - vp.x) / vp.scale) - CARD_W,
      bottom: Math.round((rect.height - bottomInset - vp.y) / vp.scale) - CARD_H,
    };
    const placement = findSpawnPosition(nodes, area, 20);

    const node: AgentNode = {
      id: uid(),
      name: nextAgentName(nodes),
      role: '协作',
      hue: HUE_PALETTE[index % HUE_PALETTE.length],
      x: placement.x,
      y: placement.y,
      systemPrompt:
        '你是一名协作 Agent。请根据任务目标与上游输入，完成你负责的部分，输出结构化、可被下游直接引用的结果。',
    };
    actions.select(null);
    actions.addNode(node);
    setFreshId(node.id);

    if (placement.inView) {
      actions.notify('已添加 Agent，点击高亮卡片可编辑');
    } else {
      // 视野内确实放不下时才落到最近空位，并把视口平移过去，保证能找到
      animateViewportTo({
        scale: vp.scale,
        x: rect.width / 2 - (node.x + CARD_W / 2) * vp.scale,
        y: rect.height / 2 - (node.y + CARD_H / 2) * vp.scale,
      });
      actions.notify('当前视野已满，已放到最近空位');
    }
  };

  const handleAutoLayout = () => {
    if (!guardStructuralEdit()) return;
    const { nodes, edges } = stateRef.current;
    if (nodes.length === 0) return;
    const positions = layoutPositions(nodes, edges);
    if (Object.keys(positions).length === 0) {
      actions.notify('画布存在循环依赖，无法自动排列', 'error');
      return;
    }
    setFreshId(null);
    actions.moveNodes(positions);
    window.setTimeout(() => fitView(true), 360);
  };

  const handleReset = () => {
    if (!guardStructuralEdit()) return;
    if (!window.confirm('恢复示例图？当前的 Agent、连线与提示词都会被替换。')) return;
    setFreshId(null);
    actions.resetGraph();
    window.setTimeout(() => fitView(true), 60);
  };

  const zoomBy = (factor: number) => {
    const el = stageRef.current;
    if (!el) return;
    cancelViewAnimation();
    const rect = el.getBoundingClientRect();
    setViewport((current) => {
      const nextScale = clamp(current.scale * factor, MIN_SCALE, MAX_SCALE);
      const sx = rect.width / 2;
      const sy = rect.height / 2;
      const worldX = (sx - current.x) / current.scale;
      const worldY = (sy - current.y) / current.scale;
      return {
        scale: nextScale,
        x: sx - worldX * nextScale,
        y: sy - worldY * nextScale,
      };
    });
  };

  const running = state.run.status === 'running';
  const selectedEdgeId =
    !replay && state.selection?.type === 'edge' ? state.selection.id : null;
  const linkSource = linking ? view.nodes.find((node) => node.id === linking.fromId) : null;
  let tempPath: string | null = null;
  if (!replay && linking && linkSource) {
    const sx = linkSource.x + CARD_W;
    const sy = linkSource.y + CARD_H / 2;
    const bend = Math.max(50, Math.abs(linking.x - sx) * 0.4);
    tempPath = `M ${sx} ${sy} C ${sx + bend} ${sy}, ${linking.x - bend} ${linking.y}, ${linking.x} ${linking.y}`;
  }

  return (
    <section className="canvas-shell" aria-label="Agent 编排画布">
      <div
        ref={stageRef}
        className={cx(
          'canvas-stage',
          linking && 'is-linking',
          panning && 'is-panning',
          (dragId !== null || panning || linking) && 'is-interacting',
          replay && 'is-replay',
          running && !replay && 'is-structural-locked',
        )}
        onPointerDown={handleStagePointerDown}
      >
        <div ref={spotRef} className="canvas-spotlight" aria-hidden="true" />
        <div
          className="canvas-world"
          style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})` }}
        >
          <EdgeLayer
            nodes={view.nodes}
            edges={view.edges}
            runtime={view.runtime}
            selectedEdgeId={selectedEdgeId}
            onSelectEdge={handleSelectEdge}
          />

          {view.nodes.map((node) => (
            <AgentCard
              key={node.id}
              node={node}
              runtime={view.runtime[node.id] ?? { status: 'idle', output: '', chars: 0 }}
              selected={
                !replay && state.selection?.type === 'node' && state.selection.id === node.id
              }
              dragging={!replay && dragId === node.id}
              fresh={!replay && freshId === node.id}
              onPointerDown={handleNodePointerDown}
              onStartLink={handleStartLink}
              onFinishLink={handleFinishLink}
            />
          ))}

          {tempPath && linking && (
            <svg
              className="link-layer"
              width={20000}
              height={20000}
              viewBox="-10000 -10000 20000 20000"
              aria-hidden="true"
            >
              <path className="temp-link" d={tempPath} />
              <circle className="temp-spark" cx={linking.x} cy={linking.y} r={3.5} />
            </svg>
          )}
        </div>

        {replay ? (
          <div className="canvas-mode">
            <i aria-hidden="true" />
            回放中 · 只读
          </div>
        ) : (
          <div className="canvas-toolbar" onPointerDown={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="tool-btn is-accent"
              onClick={handleAddAgent}
              disabled={running}
              title={running ? '运行中不能修改画布结构，请先停止运行' : '在当前视野内添加 Agent'}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 3.2v9.6M3.2 8h9.6" />
              </svg>
              添加 Agent
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={handleAutoLayout}
              disabled={running}
              title={running ? '运行中不能修改画布结构，请先停止运行' : '按依赖关系重新排列'}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect x="2.2" y="3" width="4.4" height="4.4" rx="1.2" />
                <rect x="9.4" y="3" width="4.4" height="4.4" rx="1.2" />
                <rect x="5.8" y="9.2" width="4.4" height="4.4" rx="1.2" />
              </svg>
              自动排列
            </button>
            <button type="button" className="tool-btn" onClick={() => fitView(true)} title="把全部 Agent 收进视野">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6 2.6H2.6V6M10 2.6h3.4V6M6 13.4H2.6V10M10 13.4h3.4V10" />
              </svg>
              适应视图
            </button>
            <button
              type="button"
              className="tool-btn is-muted"
              onClick={handleReset}
              disabled={running}
              title={running ? '运行中不能恢复示例，请先停止运行' : '恢复默认示例图'}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M3.1 8a4.9 4.9 0 1 0 1.5-3.5M3.1 3.1v2.6h2.6" />
              </svg>
              恢复示例
            </button>
          </div>
        )}

        <div className="canvas-legend" onPointerDown={(event) => event.stopPropagation()}>
          <span className="legend-item"><i className="legend-dot is-idle" />待运行</span>
          <span className="legend-item"><i className="legend-dot is-running" />运行中</span>
          <span className="legend-item"><i className="legend-dot is-success" />已完成</span>
          <span className="legend-item"><i className="legend-dot is-error" />失败</span>
        </div>

        <div className="canvas-zoom" onPointerDown={(event) => event.stopPropagation()}>
          <button type="button" aria-label="放大" onClick={() => zoomBy(1.16)}>+</button>
          <span>{Math.round(viewport.scale * 100)}%</span>
          <button type="button" aria-label="缩小" onClick={() => zoomBy(1 / 1.16)}>−</button>
        </div>

        {!replay && linking && (
          <div className="canvas-hint">拖到目标 Agent 左侧的连接点后松开</div>
        )}

        {!replay && view.nodes.length === 0 && (
          <div className="canvas-empty">
            <span className="empty-star" aria-hidden="true">✦</span>
            <p>画布上还没有 Agent</p>
            <button type="button" className="btn btn-primary" onClick={handleAddAgent}>
              添加第一个 Agent
            </button>
          </div>
        )}
      </div>

      {replay && <ReplayBar />}
    </section>
  );
}