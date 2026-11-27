import type { AgentNode } from '../types';

export interface DemoArgs {
  node: AgentNode;
  task: string;
  upstream: Array<{ name: string; output: string }>;
  signal: AbortSignal;
  onDelta: (text: string) => void;
}

/** 可中断的等待 */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function taskBrief(task: string): string {
  return task.replace(/\s+/g, ' ').slice(0, 46);
}

/** 按角色生成一段像样的演示文本，让离线状态下的画布也有「剧情」。 */
function buildDemoText({ node, task, upstream }: DemoArgs): string {
  const brief = taskBrief(task);
  const upstreamNames = upstream.map((u) => u.name).join('、') || '任务起点';
  const label = `${node.role}${node.name}`;

  if (node.role.includes('规划')) {
    return `【任务解读】
「${brief}…」的核心是：用最小成本跑通「单 Agent → 多 Agent」的完整闭环，而不是先追求复杂架构。

【子问题拆解】
1. 框架与能力边界 —— 对比主流编排方式在流程控制、生态与学习成本上的差异。
2. 落地路径 —— 从单 Agent 验证到多角色协作，最短可行步骤是什么。
3. 风险与取舍 —— 成本、延迟、密钥安全与可维护性如何平衡。

【交给下游】
请「资料研究」补齐框架事实，「案例对比」给出真实场景取舍；最终由执笔人输出结论先行的路线建议。`;
  }

  if (node.role.includes('研究') || node.role.includes('检索')) {
    return `【要点速览】
1. 图结构编排（如 LangGraph）：对状态与分支控制最细，适合流程复杂的项目；代价是需要自己承担更多样板代码。
2. 角色化框架（如 CrewAI）：多 Agent 原型开箱即用，概念直观；遇到复杂分支时定制成本会后置出现。
3. 轻量 SDK 直连模型：函数调用与流式能力扎实，编排、重试、日志都要自己补——但透明、可控、好调试。
4. 常被低估的维度是可观测性：节点状态、流式事件、可中断的运行控制，直接决定排障效率。

【依据类型】官方文档 + GitHub 社区讨论 + 开发者实践的综合整理。
【给下游】建议以「一周内能跑通闭环」为第一优先级，再评估生态与扩展性。`;
  }

  if (node.role.includes('案例') || node.role.includes('对比')) {
    return `【案例 A · 个人知识库助理】
单 Agent + 工具调用即可完成检索与总结，链路线性、上下文可一次装入。
引入多 Agent 反而增加协调成本，结论：先不用。

【案例 B · 内容生产小工坊】
「规划 → 检索 → 撰写 → 审校」四个角色串联，其中两个检索节点并行，
把整体等待时间大约压缩四成；每个节点输出短、职责清晰，失败可单独重跑。

【对比结论】
当任务满足「可拆分 + 子任务弱耦合 + 需要不同专业视角」时，多 Agent 才有正收益；
否则先把单 Agent 的提示词与工具打磨好。`;
  }

  if (node.role.includes('汇总') || node.role.includes('执笔') || node.role.includes('报告')) {
    return `【结论先行】
个人开发者的最优路径是：轻量客户端起步，单 Agent 跑通闭环，再升级为可观测的多 Agent 编排。

【建议路线】
1. 第 1 周：选择一个 OpenAI 兼容客户端，打通流式输出、错误处理与中断控制。
2. 第 2 周：用图结构思路接入 2~3 个角色，明确「上游输出 → 下游输入」的拼装契约。
3. 第 3 周：补可观测性——节点状态、执行日志、运行耗时，这些决定你能否持续迭代。

【关键取舍】
角色化框架适合快速演示；需要强流程控制时选图编排。无论选谁，把输入拼装逻辑握在自己手里。

【今晚就能动手】
给一个你反复做的任务写出 3 个 Agent 的系统提示词，放到画布上跑一遍，观察哪一环最慢。`;
  }

  return `【${label}】已完成本轮协作。

围绕任务「${brief}…」，我结合 ${upstreamNames} 的产出，从「${node.role}」的职责出发整理了要点：
1. 明确本环节要回答的问题，避免与上下游重复。
2. 输出结构化结论，便于下游直接引用。
3. 标注不确定项，留给后续节点验证。

这是演示模式生成的占位内容——接入真实模型后，这里会显示模型的真实输出。`;
}

/**
 * 演示模式：不用任何 API，按字符流式吐出模拟回复，
 * 用来观察画布的节点状态、连线流动与日志效果。
 */
export async function streamDemoReply(args: DemoArgs): Promise<number> {
  const text = buildDemoText(args);
  let chars = 0;
  let cursor = 0;

  while (cursor < text.length) {
    if (args.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const size = 2 + Math.floor(Math.random() * 4);
    const chunk = text.slice(cursor, cursor + size);
    cursor += size;
    chars += chunk.length;
    args.onDelta(chunk);
    await sleep(chunk.includes('\n') ? 68 : 20, args.signal);
  }
  return chars;
}