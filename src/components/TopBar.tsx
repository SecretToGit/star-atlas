import { useEffect, useState } from 'react';
import { isLocalBase, providerHint } from '../config/providers';
import { cx } from '../lib/format';
import { useWorkspace } from '../store/useWorkspace';

export function TopBar() {
  const { state, actions } = useWorkspace();
  const running = state.run.status === 'running' && !state.replay;
  const replaying = Boolean(state.replay);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 400);
    return () => window.clearInterval(timer);
  }, [running]);

  const elapsed = running && state.run.startedAt ? (now - state.run.startedAt) / 1000 : 0;
  const providerMissingKey =
    state.provider.mode === 'live' &&
    (!state.provider.apiKey || !state.provider.baseURL) &&
    !isLocalBase(state.provider.baseURL || '');

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-logo" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M7.4 6.6C11.2 6.9 11.8 12 17.4 12" />
            <path d="M7.4 17.4C11.2 17.1 11.8 12 17.4 12" />
            <circle cx="5.6" cy="6.5" r="1.9" />
            <circle cx="5.6" cy="17.5" r="1.9" />
            <circle cx="18.4" cy="12" r="2.1" />
          </svg>
        </span>
        <div className="brand-text">
          <strong>序流</strong>
          <span>Agent 编排工作台</span>
        </div>
      </div>

      <div className="task-box">
        <input
          value={state.task}
          onChange={(event) => actions.setTask(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && !replaying) {
              actions.run();
            }
          }}
          disabled={replaying}
          placeholder={
            replaying
              ? '回放中 · 退出后可编辑任务'
              : '描述任务目标，Agent 会按依赖顺序执行'
          }
          aria-label="任务目标"
          spellCheck={false}
        />
        {state.task.length > 0 && !running && !replaying && (
          <button
            type="button"
            className="task-clear"
            title="清空任务"
            aria-label="清空任务"
            onClick={() => actions.setTask('')}
          >
            ×
          </button>
        )}
      </div>

      <div className="topbar-actions">
        {running && (
          <span
            className="run-timer"
            role="timer"
            aria-label={`已运行 ${elapsed.toFixed(1)} 秒，第 ${state.run.wave} 波，共 ${state.run.waveTotal || '未知'} 波`}
            title="运行计时"
          >
            <i className="run-timer-dot" aria-hidden="true" />
            {elapsed.toFixed(1)}s
            <i className="timer-sep">·</i>
            {state.run.wave}/{state.run.waveTotal || '?'} 波
          </span>
        )}

        <button
          type="button"
          className={cx(
            'provider-chip',
            state.provider.mode === 'demo' && 'is-demo',
            providerMissingKey && 'is-warning',
          )}
          onClick={() => actions.openProvider(true)}
          title="模型接入设置"
          aria-haspopup="dialog"
          aria-expanded={state.providerOpen}
        >
          <span className="chip-dot" aria-hidden="true" />
          <span className="chip-label">
            {state.provider.mode === 'demo' ? '演示模式' : providerHint(state.provider)}
          </span>
          <span className="chip-model">
            {state.provider.mode === 'demo' ? '无需 Key' : state.provider.model || '待配置'}
          </span>
        </button>

        {replaying ? (
          <button type="button" className="btn btn-ghost" onClick={actions.stopReplay}>
            退出回放
          </button>
        ) : running ? (
          <button type="button" className="btn btn-danger" onClick={actions.stop}>
            <span aria-hidden="true">■</span> 停止运行
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={actions.run}>
            运行
          </button>
        )}
      </div>

      {running && (
        <div className="topbar-progress" aria-hidden="true">
          <span
            style={{
              width: `${Math.max(
                8,
                Math.min(100, (state.run.wave / Math.max(1, state.run.waveTotal)) * 100),
              )}%`,
            }}
          />
        </div>
      )}
    </header>
  );
}