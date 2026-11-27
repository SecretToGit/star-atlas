import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { AgentNode, LogEntry, NodeRuntime, RunTrace } from '../types';
import { cx, excerpt, formatClock, formatDateTime, formatSeconds } from '../lib/format';
import { NODE_STATUS_LABEL, RUN_OUTCOME_LABEL } from '../lib/labels';
import { RUN_HISTORY_LIMIT } from '../lib/traceStore';
import { HUE_PALETTE } from '../config/starterGraph';
import { useWorkspace } from '../store/useWorkspace';

const DETAIL_PANEL_PROPS = {
  id: 'dock-panel-detail',
  role: 'tabpanel',
  'aria-labelledby': 'dock-tab-detail',
} as const;

function markFor(kind: LogEntry['kind']): string {
  switch (kind) {
    case 'success':
      return '✓';
    case 'error':
      return '✕';
    case 'warn':
      return '!';
    case 'agent':
      return '›';
    default:
      return '·';
  }
}

export function Dock() {
  const { state, actions } = useWorkspace();
  const tabOrder = ['logs', 'replay', 'detail'] as const;

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = tabOrder.indexOf(state.dockTab);
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? tabOrder.length - 1
          : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabOrder.length) % tabOrder.length;
    const next = tabOrder[nextIndex];
    actions.setDockTab(next);
    requestAnimationFrame(() => document.getElementById(`dock-tab-${next}`)?.focus());
  };

  if (state.dockCollapsed) {
    return (
      <button
        type="button"
        className="dock-rail"
        onClick={() => actions.setDockCollapsed(false)}
        title="展开执行面板"
        aria-label="展开执行面板"
      >
        <span aria-hidden="true">▤</span>
        <span className="dock-rail-label">执行详情</span>
      </button>
    );
  }

  return (
    <aside className="dock">
      <header className="dock-head">
        <div className="dock-tabs" role="tablist" aria-label="执行面板" onKeyDown={onTabKeyDown}>
          <button
            type="button"
            role="tab"
            id="dock-tab-logs"
            aria-controls="dock-panel-logs"
            aria-selected={state.dockTab === 'logs'}
            tabIndex={state.dockTab === 'logs' ? 0 : -1}
            className={cx('dock-tab', state.dockTab === 'logs' && 'is-active')}
            onClick={() => actions.setDockTab('logs')}
          >
            执行日志
            <span className="tab-count">{state.logs.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="dock-tab-replay"
            aria-controls="dock-panel-replay"
            aria-selected={state.dockTab === 'replay'}
            tabIndex={state.dockTab === 'replay' ? 0 : -1}
            className={cx('dock-tab', state.dockTab === 'replay' && 'is-active')}
            onClick={() => actions.setDockTab('replay')}
            title="运行记录与回放"
          >
            回放
            <span className="tab-count">
              {state.historyLoaded ? state.history.length : '…'}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            id="dock-tab-detail"
            aria-controls="dock-panel-detail"
            aria-selected={state.dockTab === 'detail'}
            tabIndex={state.dockTab === 'detail' ? 0 : -1}
            className={cx('dock-tab', state.dockTab === 'detail' && 'is-active')}
            onClick={() => actions.setDockTab('detail')}
          >
            Agent 详情
            {state.selection && <i className="tab-dot" aria-hidden="true" />}
          </button>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => actions.setDockCollapsed(true)}
          title="收起面板"
          aria-label="收起执行面板"
        >
          ›
        </button>
      </header>
      {state.dockTab === 'logs' && <LogPanel />}
      {state.dockTab === 'replay' && <ReplayPanel />}
      {state.dockTab === 'detail' && <DetailPanel />}
    </aside>
  );
}

function ReplayPanel() {
  const { state, actions } = useWorkspace();
  const running = state.run.status === 'running';
  const replay = state.replay;

  const handleDelete = (trace: RunTrace) => {
    if (!window.confirm('删除这条运行记录？删除后无法恢复。')) return;
    actions.deleteHistoryItem(trace.id);
  };

  const handleClear = () => {
    if (!window.confirm('清空全部运行记录？删除后无法恢复。')) return;
    actions.clearHistory();
  };

  return (
    <div
      className="replay-panel"
      id="dock-panel-replay"
      role="tabpanel"
      aria-labelledby="dock-tab-replay"
    >
      <header className="replay-panel-head">
        <div className="replay-panel-title">
          <span className="record-mark" aria-hidden="true">REC</span>
          <div>
            <h3>运行回放</h3>
            <span>运行记录 · 时间轴</span>
          </div>
        </div>
        <p>
          每次运行都会保存画布快照与流式事件，刷新页面后仍保留最近 {RUN_HISTORY_LIMIT} 次。
          拖动时间轴，可以查看任意时刻的节点状态与输出。
        </p>
      </header>

      {running && (
        <p className="replay-note">运行进行中，结束或停止后才能回放历史记录。</p>
      )}

      {replay && (
        <div className="replay-active-card">
          <div>
            <strong>正在回放</strong>
            <small>{formatDateTime(replay.trace.startedAt)} · {replay.trace.summary}</small>
          </div>
          <button type="button" className="link-btn" onClick={actions.stopReplay}>
            退出
          </button>
        </div>
      )}

      <div className="replay-list-head">
        <span>历史记录</span>
        <button
          type="button"
          className="link-btn"
          disabled={state.history.length === 0}
          onClick={handleClear}
        >
          清空
        </button>
      </div>

      <div className="replay-scroll">
        {!state.historyLoaded ? (
          <div className="replay-loading">正在读取运行记录…</div>
        ) : state.history.length === 0 ? (
          <div className="dock-empty replay-empty">
            <span className="record-mark" aria-hidden="true">REC</span>
            <p>还没有运行记录</p>
            <small>完成一次运行后，这里会保留可回放的时间轴。</small>
          </div>
        ) : (
          <ul className="run-list">
            {state.history.map((trace) => (
              <li
                key={trace.id}
                className={cx('run-item', replay?.trace.id === trace.id && 'is-active')}
              >
                <button
                  type="button"
                  className="run-item-main"
                  disabled={running}
                  onClick={() => actions.startReplay(trace)}
                  title="回放这次运行"
                >
                  <span className="run-item-head">
                    <span className={cx('run-status', `is-${trace.status}`)}>
                      <i aria-hidden="true" />
                      {RUN_OUTCOME_LABEL[trace.status]}
                    </span>
                    <span className="run-item-time">{formatDateTime(trace.startedAt)}</span>
                    <span className="run-item-duration">{formatSeconds(trace.durationMs)}</span>
                  </span>
                  <span className="run-item-task">{excerpt(trace.task, 120)}</span>
                  <span className="run-item-meta">
                    {trace.providerLabel} · {trace.nodes.length} 个 Agent · {trace.totalWaves} 波
                  </span>
                </button>
                <button
                  type="button"
                  className="run-item-delete"
                  title="删除这条记录"
                  aria-label="删除这条运行记录"
                  onClick={() => handleDelete(trace)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function LogPanel() {
  const { state, actions } = useWorkspace();
  const scrollRef = useRef<HTMLDivElement>(null);
  const running = state.run.status === 'running';
  const progress = state.run.waveTotal ? Math.min(1, state.run.wave / state.run.waveTotal) : 0;

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.logs]);

  return (
    <div
      className="log-panel"
      id="dock-panel-logs"
      role="tabpanel"
      aria-labelledby="dock-tab-logs"
    >
      {running && (
        <div className="run-banner">
          <span className="pulse-dot" aria-hidden="true" />
          <div className="run-banner-text">
            <span>
              运行中 · 第 {Math.max(state.run.wave, 1)} / {state.run.waveTotal || '?'} 波次
            </span>
            <span className="run-banner-sub">
              {state.provider.mode === 'demo' ? '演示模式 · 本地模拟输出' : state.provider.model}
            </span>
          </div>
          <div className="run-progress">
            <i style={{ width: `${Math.max(4, progress * 100)}%` }} />
          </div>
        </div>
      )}

      <div className="log-toolbar">
        <span>共 {state.logs.length} 条执行记录</span>
        <button
          type="button"
          className="link-btn"
          disabled={state.logs.length === 0}
          onClick={actions.clearLogs}
        >
          清空
        </button>
      </div>

      <div
        className="log-scroll"
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="执行日志"
      >
        {state.logs.length === 0 ? (
          <div className="dock-empty">
            <span className="empty-star" aria-hidden="true">✧</span>
            <p>日志还是空的</p>
            <small>点击右上角「运行」后，每个 Agent 的开始、输出与失败原因会显示在这里。</small>
          </div>
        ) : (
          <ul className="log-list">
            {state.logs.map((entry) => {
              const hue = entry.nodeId
                ? state.nodes.find((node) => node.id === entry.nodeId)?.hue
                : undefined;
              return (
                <li key={entry.id} className={cx('log-row', `kind-${entry.kind}`)}>
                  <span className="log-time">{formatClock(entry.at)}</span>
                  <span
                    className="log-mark"
                    style={hue !== undefined ? { color: `hsl(${hue} 85% 76%)` } : undefined}
                    aria-hidden="true"
                  >
                    {markFor(entry.kind)}
                  </span>
                  <span className="log-text">{entry.text}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function DetailPanel() {
  const { state, actions } = useWorkspace();
  const selection = state.selection;
  const running = state.run.status === 'running';

  if (state.replay) {
    return (
      <div className="detail-panel detail-empty replay-readonly" {...DETAIL_PANEL_PROPS}>
        <span className="record-mark" aria-hidden="true">REPLAY</span>
        <p>回放模式下画布只读</p>
        <small>
          正在查看 {formatDateTime(state.replay.trace.startedAt)} 的运行快照。
          退出回放后才能修改 Agent 设置与连线。
        </small>
        <button type="button" className="btn btn-ghost" onClick={actions.stopReplay}>
          退出回放
        </button>
      </div>
    );
  }

  if (selection?.type === 'edge') {
    const edge = state.edges.find((item) => item.id === selection.id);
    if (edge) {
      const source = state.nodes.find((node) => node.id === edge.source);
      const target = state.nodes.find((node) => node.id === edge.target);
      return (
        <div className="detail-panel" {...DETAIL_PANEL_PROPS}>
          <div className="detail-heading">
            <span className="detail-star" aria-hidden="true">⇄</span>
            <div>
              <h3>连线</h3>
              <span>数据流向</span>
            </div>
          </div>
          <div className="edge-summary">
            <span className="edge-node">{source?.name ?? '未知'}</span>
            <span className="edge-arrow" aria-hidden="true">→</span>
            <span className="edge-node">{target?.name ?? '未知'}</span>
          </div>
          <p className="detail-desc">
            上游的输出会被拼进下游的用户消息。运行期间，连线上的光点表示数据正在传递。
          </p>
          {running && (
            <p className="detail-desc is-locked">运行中画布结构已锁定，停止后才能删除连线。</p>
          )}
          <button
            type="button"
            className="btn btn-ghost is-danger"
            disabled={running}
            title={running ? '运行中不能删除连线' : undefined}
            onClick={() => actions.deleteEdge(edge.id)}
          >
            删除这条连线
          </button>
        </div>
      );
    }
  }

  if (selection?.type === 'node') {
    const node = state.nodes.find((item) => item.id === selection.id);
    if (node) return <NodeDetail node={node} />;
  }

  return (
    <div className="detail-panel detail-empty" {...DETAIL_PANEL_PROPS}>
      <span className="empty-star" aria-hidden="true">✦</span>
      <p>选中一个 Agent 查看设置</p>
      <small>点击 Agent 卡片编辑提示词；选中连线后可以在这里删除。</small>
      <ul className="shortcut-list">
        <li><kbd>Delete</kbd> 删除选中项</li>
        <li><kbd>Esc</kbd> 取消选中</li>
        <li><kbd>滚轮</kbd> 缩放画布</li>
      </ul>
    </div>
  );
}

function NodeDetail({ node }: { node: AgentNode }) {
  const { state, actions } = useWorkspace();
  const runtime: NodeRuntime =
    state.runtime[node.id] ?? { status: 'idle', output: '', chars: 0 };
  const running = state.run.status === 'running';
  const elapsed = runtime.startedAt
    ? Math.max(0, (runtime.finishedAt ?? Date.now()) - runtime.startedAt) / 1000
    : null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(runtime.output);
      actions.notify('输出已复制到剪贴板');
    } catch {
      actions.notify('复制失败，请手动选择文本', 'error');
    }
  };

  return (
    <div className="detail-panel" {...DETAIL_PANEL_PROPS}>
      <div className="detail-heading">
        <span
          className="detail-star"
          style={{ color: `hsl(${node.hue} 85% 80%)` }}
          aria-hidden="true"
        >
          {node.name.slice(0, 1) || node.role.slice(0, 1)}
        </span>
        <div>
          <h3>{node.name}</h3>
          <span>{node.role} · Agent 设置</span>
        </div>
      </div>

      <label className="field">
        <span>名称</span>
        <input
          value={node.name}
          maxLength={24}
          onChange={(event) => actions.updateNode(node.id, { name: event.target.value })}
        />
      </label>

      <label className="field">
        <span>角色标签</span>
        <input
          value={node.role}
          maxLength={16}
          onChange={(event) => actions.updateNode(node.id, { role: event.target.value })}
        />
      </label>

      <label className="field">
        <span>系统提示词</span>
        <textarea
          rows={6}
          value={node.systemPrompt}
          placeholder="描述这个 Agent 的职责、输入与期望的输出格式…"
          onChange={(event) =>
            actions.updateNode(node.id, { systemPrompt: event.target.value })
          }
        />
      </label>

      <label className="field">
        <span>模型覆盖（可选）</span>
        <input
          value={node.model ?? ''}
          placeholder="留空则使用全局模型"
          onChange={(event) => actions.updateNode(node.id, { model: event.target.value })}
        />
      </label>

      <div className="field">
        <span>标识色</span>
        <div className="hue-row">
          {HUE_PALETTE.map((hue) => (
            <button
              key={hue}
              type="button"
              aria-label={`色相 ${hue}`}
              className={cx('hue-dot', node.hue === hue && 'is-active')}
              style={{ background: `hsl(${hue} 85% 70%)` }}
              onClick={() => actions.updateNode(node.id, { hue })}
            />
          ))}
        </div>
      </div>

      <div className="runtime-card">
        <div className="runtime-head">
          <span>运行状态</span>
          <span className={cx('runtime-status', `status-${runtime.status}`)}>
            {NODE_STATUS_LABEL[runtime.status]}
          </span>
        </div>
        <div className="runtime-meta">
          <span>{runtime.chars.toLocaleString()} 字</span>
          {elapsed !== null && <span>{elapsed.toFixed(1)}s</span>}
          {node.model && <span className="mono">{node.model}</span>}
        </div>
        {runtime.error && <p className="runtime-error">{runtime.error}</p>}
        {running && (
          <p className="detail-desc is-locked">
            运行中画布结构已锁定；这里的提示词修改会在下一次运行时生效。
          </p>
        )}
        {runtime.output ? (
          <div className="runtime-output-wrap">
            <div className="runtime-output-head">
              <span>完整输出</span>
              <button type="button" className="link-btn" onClick={handleCopy}>
                复制
              </button>
            </div>
            <pre className="runtime-output">{runtime.output}</pre>
          </div>
        ) : (
          <p className="detail-desc">运行后，这里会显示这个 Agent 的完整输出。</p>
        )}
      </div>

      <button
        type="button"
        className="btn btn-ghost is-danger"
        disabled={running}
        title={running ? '运行中不能删除 Agent' : undefined}
        onClick={() => actions.deleteNode(node.id)}
      >
        删除这个 Agent
      </button>
    </div>
  );
}