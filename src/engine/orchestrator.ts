import type { AgentNode, GraphEdge, ProviderConfig, RunStatus } from '../types';
import { topoWaves } from '../lib/topology';
import { isLocalBase } from '../config/providers';
import { streamChat, type ChatMessage } from './llm';
import { streamDemoReply } from './demoAgent';

export interface RunHooks {
  onRunStart: (total: number, waves: number) => void;
  onWave: (current: number, total: number) => void;
  onNodeStart: (nodeId: string) => void;
  onNodeDelta: (nodeId: string, text: string) => void;
  onNodeDone: (nodeId: string, chars: number, elapsedMs: number) => void;
  onNodeError: (nodeId: string, message: string) => void;
  onNodeCanceled: (nodeId: string) => void;
  onNodeSkip: (nodeId: string, reason: string) => void;
  onRunEnd: (status: RunStatus, summary: string) => void;
}

export interface RunInput {
  nodes: AgentNode[];
  edges: GraphEdge[];
  task: string;
  provider: ProviderConfig;
  signal: AbortSignal;
}

const OUTPUT_RULES =
  '\n\n输出要求：使用简体中文，结构清晰，避免空话；作为协作中的一环，只输出你的交付物。';

function buildUserMessage(
  task: string,
  upstream: Array<{ name: string; output: string }>,
): string {
  if (upstream.length === 0) {
    return `任务目标：${task}\n\n请从你的职责出发开始工作。`;
  }
  const blocks = upstream
    .map((u) => `【${u.name} 的输出】\n${u.output}`)
    .join('\n\n');
  return `任务目标：${task}\n\n上游 Agent 的产出：\n\n${blocks}\n\n请综合以上信息，完成你负责的部分。`;
}

/**
 * 编排引擎：按拓扑波次执行整张画布。
 *
 * - 同一波次的 Agent 并行执行（Promise.all）
 * - 上游失败时，下游节点标记为跳过
 * - 通过 hooks 把「开始 / 流式输出 / 完成 / 失败 / 取消」上报给 UI
 * - 通过 AbortSignal 支持随时停止
 */
export async function runWorkflow(input: RunInput, hooks: RunHooks): Promise<void> {
  const { nodes, edges, task, provider, signal } = input;

  if (nodes.length === 0) {
    hooks.onRunEnd('error', '画布上还没有 Agent，先添加一个吧');
    return;
  }
  if (!task.trim()) {
    hooks.onRunEnd('error', '任务目标为空，先写一句想完成的事');
    return;
  }

  let waves: AgentNode[][];
  try {
    waves = topoWaves(nodes, edges);
  } catch (err) {
    hooks.onRunEnd('error', err instanceof Error ? err.message : '拓扑排序失败');
    return;
  }

  if (provider.mode === 'live') {
    if (!provider.baseURL.trim() || !provider.model.trim()) {
      hooks.onRunEnd('error', '真实模式缺少 API 地址或模型名，请先在设置里补全');
      return;
    }
    if (!provider.apiKey && !isLocalBase(provider.baseURL)) {
      hooks.onRunEnd('error', '真实模式需要 API Key，或先切换到演示模式');
      return;
    }
  }

  const startedAt = performance.now();
  const outputs = new Map<string, string>();
  let success = 0;
  let failed = 0;
  let canceled = 0;

  hooks.onRunStart(nodes.length, waves.length);

  for (let index = 0; index < waves.length; index++) {
    if (signal.aborted) break;
    hooks.onWave(index + 1, waves.length);

    await Promise.all(
      waves[index].map(async (node) => {
        if (signal.aborted) return;

        const upstream = edges
          .filter((edge) => edge.target === node.id)
          .map((edge) => nodes.find((n) => n.id === edge.source))
          .filter((n): n is AgentNode => Boolean(n));

        const broken = upstream.filter((n) => !outputs.has(n.id));
        if (broken.length > 0) {
          const reason = `上游节点（${broken.map((n) => n.name).join('、')}）未成功，已跳过`;
          failed += 1;
          hooks.onNodeSkip(node.id, reason);
          return;
        }

        hooks.onNodeStart(node.id);
        const nodeStartedAt = performance.now();
        let accumulated = '';
        const onDelta = (text: string) => {
          accumulated += text;
          hooks.onNodeDelta(node.id, text);
        };

        try {
          if (provider.mode === 'demo') {
            await streamDemoReply({
              node,
              task,
              upstream: upstream.map((n) => ({
                name: n.name,
                output: outputs.get(n.id) ?? '',
              })),
              signal,
              onDelta,
            });
          } else {
            const messages: ChatMessage[] = [
              {
                role: 'system',
                content: `${node.systemPrompt || '你是一名协作 Agent。'}${OUTPUT_RULES}`,
              },
              {
                role: 'user',
                content: buildUserMessage(
                  task,
                  upstream.map((n) => ({
                    name: n.name,
                    output: outputs.get(n.id) ?? '',
                  })),
                ),
              },
            ];
            await streamChat({
              provider,
              model: node.model?.trim() || provider.model,
              messages,
              signal,
              onDelta,
            });
          }

          outputs.set(node.id, accumulated);
          success += 1;
          hooks.onNodeDone(node.id, accumulated.length, performance.now() - nodeStartedAt);
        } catch (err) {
          if (signal.aborted) {
            canceled += 1;
            hooks.onNodeCanceled(node.id);
          } else {
            failed += 1;
            const message = err instanceof Error ? err.message : String(err);
            hooks.onNodeError(node.id, message);
          }
        }
      }),
    );
  }

  const elapsed = performance.now() - startedAt;
  // 被取消时，还没轮到的节点也会被 UI 标记为「已取消」，一并计入汇总。
  if (signal.aborted) {
    canceled = Math.max(canceled, nodes.length - success - failed);
  }
  const status: RunStatus = signal.aborted ? 'canceled' : failed > 0 ? 'error' : 'success';
  const label = status === 'success' ? '成功' : status === 'canceled' ? '已取消' : '部分失败';
  const pieces = [`成功 ${success}/${nodes.length}`];
  if (failed > 0) pieces.push(`失败或跳过 ${failed}`);
  if (canceled > 0) pieces.push(`取消 ${canceled}`);
  pieces.push(`用时 ${(elapsed / 1000).toFixed(1)}s`);
  hooks.onRunEnd(status, `${label} · ${pieces.join(' · ')}`);
}