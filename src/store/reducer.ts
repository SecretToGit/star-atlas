import type {
  AgentNode,
  DockTab,
  GraphEdge,
  LogEntry,
  NodeRuntime,
  NodeStatus,
  Notice,
  ProviderConfig,
  ReplayState,
  RunInfo,
  RunStatus,
  RunTrace,
  Selection,
} from '../types';
import { DEFAULT_PROVIDER } from '../config/providers';
import { STARTER_EDGES, STARTER_NODES, STARTER_TASK } from '../config/starterGraph';
import { uid } from '../lib/id';
import { RUN_HISTORY_LIMIT } from '../lib/traceStore';

export interface WorkspaceState {
  nodes: AgentNode[];
  edges: GraphEdge[];
  task: string;
  provider: ProviderConfig;
  runtime: Record<string, NodeRuntime>;
  logs: LogEntry[];
  run: RunInfo;
  selection: Selection;
  dockTab: DockTab;
  dockCollapsed: boolean;
  providerOpen: boolean;
  notice: Notice | null;
  history: RunTrace[];
  historyLoaded: boolean;
  replay: ReplayState | null;
}

export type Action =
  | { type: 'task/set'; task: string }
  | { type: 'provider/set'; provider: ProviderConfig }
  | { type: 'select'; selection: Selection }
  | { type: 'dock/tab'; tab: DockTab }
  | { type: 'dock/collapse'; collapsed: boolean }
  | { type: 'modal/provider'; open: boolean }
  | { type: 'notice'; notice: Notice | null }
  | { type: 'node/add'; node: AgentNode }
  | { type: 'node/update'; id: string; patch: Partial<AgentNode> }
  | { type: 'node/move'; positions: Record<string, { x: number; y: number }> }
  | { type: 'node/delete'; id: string }
  | { type: 'edge/add'; edge: GraphEdge }
  | { type: 'edge/delete'; id: string }
  | { type: 'graph/reset'; nodes: AgentNode[]; edges: GraphEdge[]; task: string }
  | { type: 'run/start' }
  | { type: 'run/wave'; wave: number; total: number }
  | { type: 'run/end'; status: RunStatus; finishedAt: number }
  | { type: 'runtime/status'; id: string; status: NodeStatus; error?: string; startedAt?: number; finishedAt?: number }
  | { type: 'runtime/delta'; id: string; text: string }
  | { type: 'runtime/chars'; id: string; chars: number }
  | { type: 'log/add'; entry: LogEntry }
  | { type: 'logs/clear' }
  | { type: 'history/loaded'; traces: RunTrace[] }
  | { type: 'history/add'; trace: RunTrace }
  | { type: 'history/remove'; id: string }
  | { type: 'history/clear' }
  | { type: 'replay/start'; trace: RunTrace }
  | { type: 'replay/tick'; time: number }
  | { type: 'replay/seek'; time: number }
  | { type: 'replay/play' }
  | { type: 'replay/pause' }
  | { type: 'replay/speed'; speed: number }
  | { type: 'replay/stop' };

export function emptyRuntime(status: NodeStatus = 'idle'): NodeRuntime {
  return { status, output: '', chars: 0 };
}

export function makeRuntime(nodes: AgentNode[], status: NodeStatus = 'idle'): Record<string, NodeRuntime> {
  return Object.fromEntries(nodes.map((node) => [node.id, emptyRuntime(status)]));
}

export function makeWelcomeLog(): LogEntry {
  return {
    id: uid(),
    at: Date.now(),
    kind: 'system',
    text: '欢迎使用序流。点击右上角「运行」，四个 Agent 会按依赖关系协作完成当前任务。',
  };
}

function sortHistory(traces: RunTrace[]): RunTrace[] {
  return [...traces].sort((a, b) => b.startedAt - a.startedAt).slice(0, RUN_HISTORY_LIMIT);
}

/** 运行中的执行快照与回放轨迹都基于固定图结构，期间不允许增删节点或连线。 */
function structuralEditBlocked(state: WorkspaceState): boolean {
  return state.run.status === 'running' || state.replay !== null;
}

export function createBaseState(): WorkspaceState {
  return {
    nodes: STARTER_NODES,
    edges: STARTER_EDGES,
    task: STARTER_TASK,
    provider: DEFAULT_PROVIDER,
    runtime: makeRuntime(STARTER_NODES),
    logs: [makeWelcomeLog()],
    run: { status: 'idle', wave: 0, waveTotal: 0 },
    selection: null,
    dockTab: 'logs',
    dockCollapsed: false,
    providerOpen: false,
    notice: null,
    history: [],
    historyLoaded: false,
    replay: null,
  };
}

export function reducer(state: WorkspaceState, action: Action): WorkspaceState {
  switch (action.type) {
    case 'task/set':
      return { ...state, task: action.task };

    case 'provider/set':
      return { ...state, provider: action.provider };

    case 'select':
      return {
        ...state,
        selection: action.selection,
        dockTab: action.selection ? 'detail' : state.dockTab,
      };

    case 'dock/tab':
      return { ...state, dockTab: action.tab };

    case 'dock/collapse':
      return { ...state, dockCollapsed: action.collapsed };

    case 'modal/provider':
      return { ...state, providerOpen: action.open };

    case 'notice':
      return { ...state, notice: action.notice };

    case 'node/add':
      if (structuralEditBlocked(state)) return state;
      return {
        ...state,
        nodes: [...state.nodes, action.node],
        runtime: { ...state.runtime, [action.node.id]: emptyRuntime() },
        selection: { type: 'node', id: action.node.id },
        dockTab: 'detail',
      };

    case 'node/update':
      return {
        ...state,
        nodes: state.nodes.map((node) =>
          node.id === action.id ? { ...node, ...action.patch } : node,
        ),
      };

    case 'node/move':
      if (structuralEditBlocked(state)) return state;
      return {
        ...state,
        nodes: state.nodes.map((node) => {
          const next = action.positions[node.id];
          return next ? { ...node, x: next.x, y: next.y } : node;
        }),
      };

    case 'node/delete': {
      if (structuralEditBlocked(state)) return state;
      const edges = state.edges.filter(
        (edge) => edge.source !== action.id && edge.target !== action.id,
      );
      const runtime = { ...state.runtime };
      delete runtime[action.id];
      const selected = state.selection;
      let selection: Selection = selected;
      if (selected?.type === 'node' && selected.id === action.id) selection = null;
      else if (selected?.type === 'edge' && !edges.some((edge) => edge.id === selected.id)) {
        selection = null;
      }
      return {
        ...state,
        nodes: state.nodes.filter((node) => node.id !== action.id),
        edges,
        runtime,
        selection,
      };
    }

    case 'edge/add':
      if (structuralEditBlocked(state)) return state;
      return {
        ...state,
        edges: [...state.edges, action.edge],
        selection: { type: 'edge', id: action.edge.id },
        dockTab: 'detail',
      };

    case 'edge/delete':
      if (structuralEditBlocked(state)) return state;
      return {
        ...state,
        edges: state.edges.filter((edge) => edge.id !== action.id),
        selection:
          state.selection?.type === 'edge' && state.selection.id === action.id
            ? null
            : state.selection,
      };

    case 'graph/reset':
      if (structuralEditBlocked(state)) return state;
      return {
        ...state,
        nodes: action.nodes,
        edges: action.edges,
        task: action.task,
        runtime: makeRuntime(action.nodes),
        logs: [
          {
            id: uid(),
            at: Date.now(),
            kind: 'system',
            text: '已恢复示例图',
          },
        ],
        run: { status: 'idle', wave: 0, waveTotal: 0 },
        selection: null,
        replay: null,
      };

    case 'run/start':
      return {
        ...state,
        runtime: makeRuntime(state.nodes, 'queued'),
        logs: [],
        run: { status: 'running', startedAt: Date.now(), wave: 0, waveTotal: 0 },
        dockTab: 'logs',
        selection: null,
        replay: null,
      };

    case 'run/wave':
      return { ...state, run: { ...state.run, wave: action.wave, waveTotal: action.total } };

    case 'run/end': {
      const runtime = { ...state.runtime };
      if (action.status !== 'success') {
        for (const id of Object.keys(runtime)) {
          const item = runtime[id];
          if (item.status === 'running' || item.status === 'queued') {
            runtime[id] = { ...item, status: 'canceled', finishedAt: action.finishedAt };
          }
        }
      }
      return {
        ...state,
        runtime,
        run: { ...state.run, status: action.status, finishedAt: action.finishedAt },
      };
    }

    case 'runtime/status': {
      const current = state.runtime[action.id];
      if (!current) return state;
      const next: NodeRuntime = { ...current, status: action.status };
      if (action.error !== undefined) next.error = action.error;
      if (action.startedAt !== undefined) {
        next.startedAt = action.startedAt;
        next.finishedAt = undefined;
      }
      if (action.finishedAt !== undefined) next.finishedAt = action.finishedAt;
      return { ...state, runtime: { ...state.runtime, [action.id]: next } };
    }

    case 'runtime/delta': {
      const current = state.runtime[action.id];
      if (!current) return state;
      return {
        ...state,
        runtime: {
          ...state.runtime,
          [action.id]: {
            ...current,
            status: 'running',
            output: current.output + action.text,
            chars: current.chars + action.text.length,
          },
        },
      };
    }

    case 'runtime/chars': {
      const current = state.runtime[action.id];
      if (!current) return state;
      return {
        ...state,
        runtime: { ...state.runtime, [action.id]: { ...current, chars: action.chars } },
      };
    }

    case 'log/add': {
      const logs = state.logs.length >= 400 ? state.logs.slice(-399) : state.logs;
      return { ...state, logs: [...logs, action.entry] };
    }

    case 'logs/clear':
      return { ...state, logs: [] };

    case 'history/loaded': {
      const byId = new Map<string, RunTrace>();
      for (const trace of action.traces) byId.set(trace.id, trace);
      for (const trace of state.history) byId.set(trace.id, trace);
      return { ...state, history: sortHistory([...byId.values()]), historyLoaded: true };
    }

    case 'history/add': {
      const byId = new Map<string, RunTrace>();
      for (const trace of state.history) byId.set(trace.id, trace);
      byId.set(action.trace.id, action.trace);
      return { ...state, history: sortHistory([...byId.values()]) };
    }

    case 'history/remove':
      return {
        ...state,
        history: state.history.filter((trace) => trace.id !== action.id),
        replay: state.replay?.trace.id === action.id ? null : state.replay,
      };

    case 'history/clear':
      return { ...state, history: [], replay: null };

    case 'replay/start':
      return {
        ...state,
        replay: { trace: action.trace, time: 0, playing: true, speed: 1 },
        selection: null,
        dockTab: 'replay',
      };

    case 'replay/tick':
      if (!state.replay) return state;
      return {
        ...state,
        replay: {
          ...state.replay,
          time: Math.min(Math.max(0, action.time), Math.max(0, state.replay.trace.durationMs)),
        },
      };

    case 'replay/seek':
      if (!state.replay) return state;
      return {
        ...state,
        replay: {
          ...state.replay,
          playing: false,
          time: Math.min(Math.max(0, action.time), Math.max(0, state.replay.trace.durationMs)),
        },
      };

    case 'replay/play':
      if (!state.replay) return state;
      return {
        ...state,
        replay: {
          ...state.replay,
          playing: true,
          time:
            state.replay.time >= Math.max(0, state.replay.trace.durationMs)
              ? 0
              : state.replay.time,
        },
      };

    case 'replay/pause':
      if (!state.replay) return state;
      return { ...state, replay: { ...state.replay, playing: false } };

    case 'replay/speed':
      if (!state.replay) return state;
      return { ...state, replay: { ...state.replay, speed: Math.max(1, action.speed) } };

    case 'replay/stop':
      return { ...state, replay: null };

    default:
      return state;
  }
}