import type { AgentNode, GraphEdge } from '../types';

/**
 * 把有向图按拓扑层级切成「波次」（waves）。
 * 同一波次里的节点互相没有依赖，可以并行执行，
 * 这也是画布上并行 Agent 一起进入运行态的原因。
 *
 * 例如：规划 → （研究A、研究B）→ 汇总
 * 得到 3 个波次：[[规划], [研究A, 研究B], [汇总]]
 */
export function topoWaves(nodes: AgentNode[], edges: GraphEdge[]): AgentNode[][] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const indegree = new Map(nodes.map((n) => [n.id, 0]));
  const outgoing = new Map(nodes.map((n) => [n.id, [] as string[]]));

  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    if (edge.source === edge.target) {
      throw new Error('存在指向自身的连线，请先删除它');
    }
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    outgoing.get(edge.source)!.push(edge.target);
  }

  let current = nodes.filter((n) => (indegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  const visited = new Set<string>();
  const waves: AgentNode[][] = [];

  while (current.length > 0) {
    waves.push(current.map((id) => byId.get(id)!));
    for (const id of current) visited.add(id);
    const next: string[] = [];
    for (const id of current) {
      for (const target of outgoing.get(id) ?? []) {
        const left = (indegree.get(target) ?? 0) - 1;
        indegree.set(target, left);
        if (left === 0) next.push(target);
      }
    }
    current = next;
  }

  if (visited.size !== nodes.length) {
    throw new Error('画布中存在环（循环依赖），无法确定执行顺序');
  }
  return waves;
}

/**
 * 判断从 source 连到 target 是否会形成环。
 * 做法：看看 target 是否已经能顺着连线走到 source。
 */
export function wouldCreateCycle(
  edges: GraphEdge[],
  source: string,
  target: string,
): boolean {
  if (source === target) return true;
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge.target);
    outgoing.set(edge.source, list);
  }
  const stack = [target];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (id === source) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const next of outgoing.get(id) ?? []) stack.push(next);
  }
  return false;
}