import type { NodeRuntime, RunTrace } from '../types';

/**
 * 从轨迹事件重建某一时刻的节点运行时。
 * 回放只读，不会修改实时运行状态。
 */
export function runtimeAt(trace: RunTrace, time: number): Record<string, NodeRuntime> {
  const runtime: Record<string, NodeRuntime> = {};
  for (const node of trace.nodes) {
    runtime[node.id] = { status: 'queued', output: '', chars: 0 };
  }

  const cursor = Math.min(Math.max(0, time), Math.max(0, trace.durationMs));
  for (const event of trace.events) {
    if (event.at > cursor) break;
    if (!event.nodeId) continue;
    const current = runtime[event.nodeId];
    if (!current) continue;

    switch (event.type) {
      case 'node-start':
        runtime[event.nodeId] = {
          status: 'running',
          output: '',
          chars: 0,
          startedAt: trace.startedAt + event.at,
        };
        break;
      case 'node-delta':
        runtime[event.nodeId] = {
          ...current,
          status: 'running',
          output: current.output + (event.text ?? ''),
          chars: current.chars + (event.text?.length ?? 0),
        };
        break;
      case 'node-done':
        runtime[event.nodeId] = {
          ...current,
          status: 'success',
          chars: event.chars ?? current.chars,
          finishedAt: trace.startedAt + event.at,
        };
        break;
      case 'node-error':
      case 'node-skip':
        runtime[event.nodeId] = {
          ...current,
          status: 'error',
          error: event.message ?? '执行失败',
          finishedAt: trace.startedAt + event.at,
        };
        break;
      case 'node-canceled':
        runtime[event.nodeId] = {
          ...current,
          status: 'canceled',
          finishedAt: trace.startedAt + event.at,
        };
        break;
      default:
        break;
    }
  }

  // 兼容早期未显式记录取消事件的轨迹。
  if (cursor >= trace.durationMs && trace.status === 'canceled') {
    for (const node of trace.nodes) {
      const item = runtime[node.id];
      if (item.status === 'queued' || item.status === 'running') {
        runtime[node.id] = {
          ...item,
          status: 'canceled',
          finishedAt: trace.startedAt + trace.durationMs,
        };
      }
    }
  }

  return runtime;
}

/** 当前回放时刻处于第几波 */
export function activeWaveAt(trace: RunTrace, time: number): { wave: number; total: number } {
  let wave = 0;
  let total = trace.totalWaves;
  for (const event of trace.events) {
    if (event.at > time) break;
    if (event.type === 'wave') {
      wave = event.wave ?? wave;
      total = event.waveTotal ?? total;
    }
  }
  return { wave, total };
}