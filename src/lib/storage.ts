import type { AgentNode, GraphEdge, ProviderConfig } from '../types';

const STORAGE_KEY = 'star-atlas.workspace.v1';

export interface PersistedWorkspace {
  nodes: AgentNode[];
  edges: GraphEdge[];
  task: string;
  provider: ProviderConfig;
}

/** 读取本地保存的工作区；数据损坏时静默回退到示例。 */
export function loadWorkspace(): Partial<PersistedWorkspace> | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<PersistedWorkspace>;
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch {
    return null;
  }
}

/** 保存工作区（节点位置、提示词、任务、模型配置）。 */
export function saveWorkspace(workspace: PersistedWorkspace): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
  } catch {
    // 存储空间不足或被禁用时忽略，不影响当前会话
  }
}