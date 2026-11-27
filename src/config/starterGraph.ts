import type { AgentNode, GraphEdge } from '../types';

/** 默认示例任务：首次打开就能直接点「运行」 */
export const STARTER_TASK =
  '制定一份面向个人开发者的 AI Agent 开发路线建议：从框架选型，到第一个可运行的多 Agent 原型。';

/** 示例协作图：规划 → 双线研究 → 汇总 */
export const STARTER_NODES: AgentNode[] = [
  {
    id: 'agent-planner',
    name: '规划员',
    role: '任务拆解',
    hue: 40,
    x: 60,
    y: 252,
    systemPrompt:
      '你是一名任务规划员。把用户目标拆解为 2~3 个可并行研究的子问题，并说明每个子问题的产出物。只输出简明的行动计划，不要展开研究内容。',
  },
  {
    id: 'agent-research',
    name: '研究员',
    role: '资料检索',
    hue: 205,
    x: 430,
    y: 92,
    systemPrompt:
      '你是一名资料研究员，擅长检索与事实梳理。根据上游计划，围绕「框架能力与生态」提炼 3~4 条关键信息，标注依据类型（官方文档 / 社区 / 实践）。',
  },
  {
    id: 'agent-cases',
    name: '分析师',
    role: '案例对比',
    hue: 158,
    x: 430,
    y: 412,
    systemPrompt:
      '你是一名案例分析师。根据上游计划，给出 2 个典型使用场景或案例对比，说明各自的适用边界与取舍，不要复述计划原文。',
  },
  {
    id: 'agent-writer',
    name: '撰写员',
    role: '汇总成稿',
    hue: 20,
    x: 800,
    y: 252,
    systemPrompt:
      '你是一名撰写员。综合上游各 Agent 的产出，写一份结论先行的小结：先给结论，再分点给论据，最后给出 1 条可以立即执行的行动建议。',
  },
];

/** 旧版示例名字迁移：保留位置、提示词和自定义内容 */
const LEGACY_NODE_COPY: Record<string, Pick<AgentNode, 'name' | 'role' | 'hue'>> = {
  织星: { name: '规划员', role: '任务拆解', hue: 40 },
  巡星: { name: '研究员', role: '资料检索', hue: 205 },
  观澜: { name: '分析师', role: '案例对比', hue: 158 },
  叙光: { name: '撰写员', role: '汇总成稿', hue: 20 },
};

/** 把旧版示例节点名替换为当前命名。 */
export function modernizeNode(node: AgentNode): AgentNode {
  const next = LEGACY_NODE_COPY[node.name];
  return next ? { ...node, ...next } : node;
}

export const STARTER_EDGES: GraphEdge[] = [
  { id: 'edge-p-r', source: 'agent-planner', target: 'agent-research' },
  { id: 'edge-p-c', source: 'agent-planner', target: 'agent-cases' },
  { id: 'edge-r-w', source: 'agent-research', target: 'agent-writer' },
  { id: 'edge-c-w', source: 'agent-cases', target: 'agent-writer' },
];

/** 新节点的调色板（标识色相） */
export const HUE_PALETTE = [40, 205, 158, 20, 264, 320];