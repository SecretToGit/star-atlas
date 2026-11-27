import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import type {
  AgentNode,
  FinishedRunStatus,
  GraphEdge,
  LogKind,
  NodeStatus,
  ProviderConfig,
  RunStatus,
  RunTrace,
  RunTraceEvent,
  Selection,
  WorkspaceView,
} from '../types';
import { DEFAULT_PROVIDER, isLocalBase, providerHint } from '../config/providers';
import {
  modernizeNode,
  STARTER_EDGES,
  STARTER_NODES,
  STARTER_TASK,
} from '../config/starterGraph';
import { uid } from '../lib/id';
import { loadWorkspace, saveWorkspace } from '../lib/storage';
import {
  clearTraces,
  listTraces,
  removeTrace,
  saveTrace,
} from '../lib/traceStore';
import { runtimeAt } from '../lib/replay';
import { runWorkflow } from '../engine/orchestrator';
import {
  createBaseState,
  makeRuntime,
  makeWelcomeLog,
  reducer,
  type WorkspaceState,
} from './reducer';

export interface WorkspaceActions {
  setTask: (task: string) => void;
  setProvider: (provider: ProviderConfig) => void;
  select: (selection: Selection) => void;
  setDockTab: (tab: WorkspaceState['dockTab']) => void;
  setDockCollapsed: (collapsed: boolean) => void;
  openProvider: (open: boolean) => void;
  notify: (text: string, tone?: 'info' | 'error') => void;
  addNode: (node: AgentNode) => void;
  updateNode: (id: string, patch: Partial<AgentNode>) => void;
  moveNodes: (positions: Record<string, { x: number; y: number }>) => void;
  deleteNode: (id: string) => void;
  addEdge: (edge: GraphEdge) => void;
  deleteEdge: (id: string) => void;
  resetGraph: () => void;
  clearLogs: () => void;
  run: () => void;
  stop: () => void;
  startReplay: (trace: RunTrace) => void;
  stopReplay: () => void;
  seekReplay: (time: number) => void;
  tickReplay: (time: number) => void;
  playReplay: () => void;
  pauseReplay: () => void;
  setReplaySpeed: (speed: number) => void;
  deleteHistoryItem: (id: string) => void;
  clearHistory: () => void;
}

interface WorkspaceContextValue {
  state: WorkspaceState;
  actions: WorkspaceActions;
  /** 画布展示的数据：实时状态或回放快照 */
  view: WorkspaceView;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/** 从 localStorage 恢复工作区，并做一次宽松的数据校验 */
function hydrate(): WorkspaceState {
  const base = createBaseState();
  const saved = loadWorkspace();
  if (!saved) return base;

  const rawNodes = Array.isArray(saved.nodes) ? saved.nodes : [];
  const validNodes: AgentNode[] = rawNodes
    .filter((node): node is AgentNode => Boolean(node) && typeof node.id === 'string' && typeof node.name === 'string')
    .map((node) => ({
      ...node,
      role: node.role || '协作',
      hue: typeof node.hue === 'number' ? node.hue : 45,
      x: Number.isFinite(node.x) ? node.x : 0,
      y: Number.isFinite(node.y) ? node.y : 0,
      systemPrompt: typeof node.systemPrompt === 'string' ? node.systemPrompt : '',
    }))
    .map(modernizeNode);
  const nodes = validNodes.length > 0 ? validNodes : base.nodes;

  const ids = new Set(nodes.map((node) => node.id));
  const edges = Array.isArray(saved.edges)
    ? saved.edges.filter((edge) => edge && ids.has(edge.source) && ids.has(edge.target))
    : base.edges;
  const task = typeof saved.task === 'string' && saved.task.trim() ? saved.task : base.task;
  const provider =
    saved.provider && typeof saved.provider === 'object'
      ? { ...DEFAULT_PROVIDER, ...saved.provider }
      : base.provider;

  return {
    ...base,
    nodes,
    edges,
    task,
    provider,
    runtime: makeRuntime(nodes),
    logs: [makeWelcomeLog()],
  };
}

function finishedStatus(status: RunStatus): FinishedRunStatus {
  return status === 'success' || status === 'error' || status === 'canceled'
    ? status
    : 'error';
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, null, () => hydrate());
  const abortRef = useRef<AbortController | null>(null);
  const activeRunRef = useRef(false);

  const log = useCallback((kind: LogKind, text: string, nodeId?: string) => {
    dispatch({
      type: 'log/add',
      entry: { id: uid(), at: Date.now(), kind, text, nodeId },
    });
  }, []);

  const notify = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    dispatch({ type: 'notice', notice: { id: Date.now(), tone, text } });
  }, []);

  // 启动时恢复历史运行轨迹（与工作区 localStorage 分离）
  useEffect(() => {
    let cancelled = false;
    void listTraces().then((traces) => {
      if (!cancelled) dispatch({ type: 'history/loaded', traces });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 工作区自动保存（不包含运行状态、日志与回放）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveWorkspace({
        nodes: state.nodes,
        edges: state.edges,
        task: state.task,
        provider: state.provider,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [state.nodes, state.edges, state.task, state.provider]);

  // 轻提示自动消失
  useEffect(() => {
    if (!state.notice) return;
    const timer = window.setTimeout(() => {
      dispatch({ type: 'notice', notice: null });
    }, 3600);
    return () => window.clearTimeout(timer);
  }, [state.notice]);

  const run = useCallback(() => {
    if (state.run.status === 'running' || activeRunRef.current) return;
    if (state.replay) {
      notify('先退出回放，再开始新的运行', 'error');
      return;
    }
    if (!state.task.trim()) {
      notify('先写一句任务目标', 'error');
      return;
    }
    if (state.nodes.length === 0) {
      notify('画布上还没有 Agent，先添加一个', 'error');
      return;
    }

    const provider = state.provider;
    if (provider.mode === 'live') {
      if (!provider.baseURL.trim() || !provider.model.trim()) {
        dispatch({ type: 'modal/provider', open: true });
        notify('请先补全 API 地址与模型名', 'error');
        return;
      }
      if (!provider.apiKey && !isLocalBase(provider.baseURL)) {
        dispatch({ type: 'modal/provider', open: true });
        notify('真实模式需要 API Key，或切换到演示模式', 'error');
        return;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    activeRunRef.current = true;

    const snapshot = state.nodes;
    const task = state.task.trim();
    const perfStart = performance.now();
    const traceStartedAt = Date.now();
    const traceNodes = snapshot.map((node) => ({ ...node }));
    const traceEdges = state.edges.map((edge) => ({ ...edge }));
    const events: RunTraceEvent[] = [];
    const statuses = new Map<string, NodeStatus>(
      traceNodes.map((node) => [node.id, 'queued']),
    );
    const providerLabel = provider.mode === 'demo' ? '演示模式' : providerHint(provider);

    let recordingStarted = false;
    let recordingFinished = false;
    let finalized = false;
    let totalWaves = 0;

    const elapsedMs = () => Math.max(0, Math.round(performance.now() - perfStart));
    const record = (event: Omit<RunTraceEvent, 'at'>) => {
      if (!recordingStarted || recordingFinished) return;
      events.push({ ...event, at: elapsedMs() });
    };

    const finalize = (status: RunStatus, summary: string) => {
      if (finalized) return;
      finalized = true;
      activeRunRef.current = false;
      abortRef.current = null;
      dispatch({ type: 'run/end', status, finishedAt: Date.now() });
      log(
        status === 'success' ? 'success' : status === 'canceled' ? 'warn' : 'error',
        `运行结束 · ${summary}`,
      );
      if (status === 'error') notify('运行中出现失败，查看执行日志了解详情', 'error');
      if (!recordingStarted) return;

      // 被取消时，尚未轮到的节点也补一条取消事件，保证回放终态与实时 UI 一致。
      for (const node of traceNodes) {
        const nodeStatus = statuses.get(node.id);
        if (nodeStatus === 'queued' || nodeStatus === 'running') {
          record({ type: 'node-canceled', nodeId: node.id });
          statuses.set(node.id, 'canceled');
        }
      }
      recordingFinished = true;
      const finalStatus = finishedStatus(status);
      const durationMs = Math.max(
        elapsedMs(),
        events.reduce((latest, event) => Math.max(latest, event.at), 0),
      );
      const trace: RunTrace = {
        id: uid(),
        task,
        providerMode: provider.mode,
        providerLabel,
        startedAt: traceStartedAt,
        durationMs,
        status: finalStatus,
        summary,
        totalWaves,
        nodes: traceNodes,
        edges: traceEdges,
        events,
      };
      dispatch({ type: 'history/add', trace });
      void saveTrace(trace);
      log('system', '本次运行已记录 · 可在「回放」中查看');
    };

    dispatch({ type: 'run/start' });
    log(
      'system',
      provider.mode === 'demo'
        ? '以演示模式运行（本地模拟流式输出，无需 API）'
        : `以真实模式运行 · ${provider.model} · ${provider.baseURL}`,
    );

    void runWorkflow(
      {
        nodes: state.nodes,
        edges: state.edges,
        task,
        provider,
        signal: controller.signal,
      },
      {
        onRunStart: (total, waves) => {
          recordingStarted = true;
          totalWaves = waves;
          log('system', `运行开始 · ${total} 个 Agent · ${waves} 个执行波次`);
        },
        onWave: (current, total) => {
          record({ type: 'wave', wave: current, waveTotal: total });
          dispatch({ type: 'run/wave', wave: current, total });
        },
        onNodeStart: (id) => {
          record({ type: 'node-start', nodeId: id });
          statuses.set(id, 'running');
          dispatch({ type: 'runtime/status', id, status: 'running', startedAt: Date.now() });
          const node = snapshot.find((n) => n.id === id);
          if (node) log('agent', `${node.name} 开始执行`, id);
        },
        onNodeDelta: (id, text) => {
          record({ type: 'node-delta', nodeId: id, text });
          dispatch({ type: 'runtime/delta', id, text });
        },
        onNodeDone: (id, chars, elapsed) => {
          record({ type: 'node-done', nodeId: id, chars });
          statuses.set(id, 'success');
          dispatch({ type: 'runtime/status', id, status: 'success', finishedAt: Date.now() });
          dispatch({ type: 'runtime/chars', id, chars });
          const node = snapshot.find((n) => n.id === id);
          if (node) {
            log(
              'success',
              `${node.name} 完成 · ${chars} 字 · ${(elapsed / 1000).toFixed(1)}s`,
              id,
            );
          }
        },
        onNodeError: (id, message) => {
          record({ type: 'node-error', nodeId: id, message });
          statuses.set(id, 'error');
          dispatch({
            type: 'runtime/status',
            id,
            status: 'error',
            error: message,
            finishedAt: Date.now(),
          });
          const node = snapshot.find((n) => n.id === id);
          if (node) log('error', `${node.name} 失败：${message}`, id);
        },
        onNodeCanceled: (id) => {
          record({ type: 'node-canceled', nodeId: id });
          statuses.set(id, 'canceled');
          dispatch({ type: 'runtime/status', id, status: 'canceled', finishedAt: Date.now() });
          const node = snapshot.find((n) => n.id === id);
          if (node) log('warn', `${node.name} 已取消`, id);
        },
        onNodeSkip: (id, reason) => {
          record({ type: 'node-skip', nodeId: id, message: reason });
          statuses.set(id, 'error');
          dispatch({
            type: 'runtime/status',
            id,
            status: 'error',
            error: reason,
            finishedAt: Date.now(),
          });
          const node = snapshot.find((n) => n.id === id);
          if (node) log('warn', `${node.name}：${reason}`, id);
        },
        onRunEnd: finalize,
      },
    ).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      finalize('error', `运行异常 · ${message}`);
    });
  }, [state, log, notify]);

  const stop = useCallback(() => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    notify('正在停止运行…');
  }, [notify]);

  const startReplay = useCallback(
    (trace: RunTrace) => {
      if (state.run.status === 'running') {
        notify('运行结束后才能回放', 'error');
        return;
      }
      dispatch({ type: 'replay/start', trace });
    },
    [notify, state.run.status],
  );

  const deleteHistoryItem = useCallback(
    (id: string) => {
      dispatch({ type: 'history/remove', id });
      void removeTrace(id);
      notify('已删除这条运行记录');
    },
    [notify],
  );

  const clearHistory = useCallback(() => {
    dispatch({ type: 'history/clear' });
    void clearTraces();
    notify('运行记录已清空');
  }, [notify]);

  const actions = useMemo<WorkspaceActions>(
    () => ({
      setTask: (task) => dispatch({ type: 'task/set', task }),
      setProvider: (provider) => dispatch({ type: 'provider/set', provider }),
      select: (selection) => dispatch({ type: 'select', selection }),
      setDockTab: (tab) => dispatch({ type: 'dock/tab', tab }),
      setDockCollapsed: (collapsed) => dispatch({ type: 'dock/collapse', collapsed }),
      openProvider: (open) => dispatch({ type: 'modal/provider', open }),
      notify,
      addNode: (node) => dispatch({ type: 'node/add', node }),
      updateNode: (id, patch) => dispatch({ type: 'node/update', id, patch }),
      moveNodes: (positions) => dispatch({ type: 'node/move', positions }),
      deleteNode: (id) => dispatch({ type: 'node/delete', id }),
      addEdge: (edge) => dispatch({ type: 'edge/add', edge }),
      deleteEdge: (id) => dispatch({ type: 'edge/delete', id }),
      resetGraph: () =>
        dispatch({
          type: 'graph/reset',
          nodes: STARTER_NODES.map((node) => ({ ...node })),
          edges: STARTER_EDGES.map((edge) => ({ ...edge })),
          task: STARTER_TASK,
        }),
      clearLogs: () => dispatch({ type: 'logs/clear' }),
      run,
      stop,
      startReplay,
      stopReplay: () => dispatch({ type: 'replay/stop' }),
      seekReplay: (time) => dispatch({ type: 'replay/seek', time }),
      tickReplay: (time) => dispatch({ type: 'replay/tick', time }),
      playReplay: () => dispatch({ type: 'replay/play' }),
      pauseReplay: () => dispatch({ type: 'replay/pause' }),
      setReplaySpeed: (speed) => dispatch({ type: 'replay/speed', speed }),
      deleteHistoryItem,
      clearHistory,
    }),
    [clearHistory, deleteHistoryItem, notify, run, startReplay, stop],
  );

  const view = useMemo<WorkspaceView>(() => {
    if (!state.replay) {
      return { mode: 'live', nodes: state.nodes, edges: state.edges, runtime: state.runtime };
    }
    return {
      mode: 'replay',
      nodes: state.replay.trace.nodes,
      edges: state.replay.trace.edges,
      runtime: runtimeAt(state.replay.trace, state.replay.time),
    };
  }, [state.nodes, state.edges, state.runtime, state.replay]);

  const value = useMemo(() => ({ state, actions, view }), [state, actions, view]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace 必须在 WorkspaceProvider 内使用');
  return ctx;
}