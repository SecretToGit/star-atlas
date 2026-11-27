/** 全局类型定义：图数据、运行时状态、日志与模型配置。 */

/** 单个 Agent 节点的运行状态 */
export type NodeStatus = 'idle' | 'queued' | 'running' | 'success' | 'error' | 'canceled';

/** 一次整图运行的状态 */
export type RunStatus = 'idle' | 'running' | 'success' | 'error' | 'canceled';

/** 已经结束、可写入运行轨迹的状态 */
export type FinishedRunStatus = Exclude<RunStatus, 'idle' | 'running'>;

/** 画布上的 Agent 节点（可持久化的设计数据） */
export interface AgentNode {
  id: string;
  name: string;
  /** 简短角色标签，如「规划师」 */
  role: string;
  /** 节点主题色相 0-360 */
  hue: number;
  x: number;
  y: number;
  systemPrompt: string;
  /** 可选：覆盖全局模型 */
  model?: string;
}

/** 有向连线：source 的输出会作为 target 的上游输入 */
export interface GraphEdge {
  id: string;
  source: string;
  target: string;
}

/** 节点的运行时状态（不持久化，每次运行重置） */
export interface NodeRuntime {
  status: NodeStatus;
  output: string;
  error?: string;
  chars: number;
  startedAt?: number;
  finishedAt?: number;
}

export type ProviderMode = 'live' | 'demo';

/** 模型接入配置 */
export interface ProviderConfig {
  mode: ProviderMode;
  presetId: string;
  baseURL: string;
  apiKey: string;
  model: string;
  temperature: number;
}

export type LogKind = 'system' | 'agent' | 'success' | 'error' | 'warn';

export interface LogEntry {
  id: string;
  at: number;
  kind: LogKind;
  /** 关联的节点（用于日志小圆点配色） */
  nodeId?: string;
  text: string;
}

export type Selection = { type: 'node' | 'edge'; id: string } | null;

export interface Notice {
  id: number;
  tone: 'info' | 'error';
  text: string;
}

export interface RunInfo {
  status: RunStatus;
  startedAt?: number;
  finishedAt?: number;
  wave: number;
  waveTotal: number;
}

export type DockTab = 'logs' | 'replay' | 'detail';

export type RunEventType =
  | 'wave'
  | 'node-start'
  | 'node-delta'
  | 'node-done'
  | 'node-error'
  | 'node-canceled'
  | 'node-skip';

/** 运行中的一条事件，at 为相对运行开始的毫秒数 */
export interface RunTraceEvent {
  at: number;
  type: RunEventType;
  nodeId?: string;
  text?: string;
  chars?: number;
  wave?: number;
  waveTotal?: number;
  message?: string;
}

/** 一次完整运行的可回放快照：图结构 + 流式事件 */
export interface RunTrace {
  id: string;
  task: string;
  providerMode: ProviderMode;
  providerLabel: string;
  /** epoch 毫秒，用于历史列表展示 */
  startedAt: number;
  durationMs: number;
  status: FinishedRunStatus;
  summary: string;
  totalWaves: number;
  nodes: AgentNode[];
  edges: GraphEdge[];
  events: RunTraceEvent[];
}

export interface ReplayState {
  trace: RunTrace;
  time: number;
  playing: boolean;
  speed: number;
}

/** 画布当前展示的数据：实时工作区或回放快照 */
export interface WorkspaceView {
  mode: 'live' | 'replay';
  nodes: AgentNode[];
  edges: GraphEdge[];
  runtime: Record<string, NodeRuntime>;
}