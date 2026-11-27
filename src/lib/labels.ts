import type { FinishedRunStatus, NodeStatus } from '../types';

/** 节点状态在卡片、详情与图例中的统一文案 */
export const NODE_STATUS_LABEL: Record<NodeStatus, string> = {
  idle: '待运行',
  queued: '排队中',
  running: '运行中',
  success: '已完成',
  error: '失败',
  canceled: '已取消',
};

/** 运行终态在历史列表与回放条中的统一文案 */
export const RUN_OUTCOME_LABEL: Record<FinishedRunStatus, string> = {
  success: '成功',
  error: '部分失败',
  canceled: '已取消',
};