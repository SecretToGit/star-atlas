import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { activeWaveAt } from '../lib/replay';
import { cx, excerpt, formatTimecode } from '../lib/format';
import { RUN_OUTCOME_LABEL } from '../lib/labels';
import { useWorkspace } from '../store/useWorkspace';

const SPEEDS = [1, 2, 4];

/** 画布底部的执行轨迹时间轴：播放、暂停、拖动与倍速。 */
export function ReplayBar() {
  const { state, actions } = useWorkspace();
  const replay = state.replay;
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const duration = Math.max(1, replay?.trace.durationMs ?? 0);

  useEffect(() => {
    if (!replay?.playing) return;
    let time = replay.time;
    let anchor = performance.now();
    let finished = false;
    const timer = window.setInterval(() => {
      const now = performance.now();
      time = Math.min(duration, time + (now - anchor) * replay.speed);
      anchor = now;
      actionsRef.current.tickReplay(time);
      if (time >= duration && !finished) {
        finished = true;
        window.clearInterval(timer);
        actionsRef.current.pauseReplay();
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [duration, replay?.playing, replay?.speed, replay?.trace.id]);

  if (!replay) return null;

  const { trace, time } = replay;
  const progress = Math.min(100, Math.max(0, (time / duration) * 100));
  const wave = activeWaveAt(trace, time);
  const waveMarks = trace.events.filter(
    (event) => event.type === 'wave' && typeof event.wave === 'number',
  );
  const rangeStyle = { '--replay-progress': `${progress}%` } as CSSProperties;

  return (
    <section
      className="replay-bar"
      aria-label="运行回放控制"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="replay-main">
        <button
          type="button"
          className="replay-play"
          aria-label={replay.playing ? '暂停回放' : '播放回放'}
          title={replay.playing ? '暂停' : '播放'}
          onClick={() => {
            if (replay.playing) actions.pauseReplay();
            else actions.playReplay();
          }}
        >
          <span aria-hidden="true">{replay.playing ? '❚❚' : '▶'}</span>
        </button>

        <div className="replay-track">
          <div className="replay-markers" aria-hidden="true">
            {waveMarks.map((event, index) => (
              <span
                key={`${event.at}-${index}`}
                className="replay-marker"
                style={{ left: `${Math.min(100, (event.at / duration) * 100)}%` }}
                title={`第 ${event.wave} 波`}
              />
            ))}
          </div>
          <input
            className="replay-range"
            type="range"
            min={0}
            max={duration}
            step={10}
            value={Math.min(time, duration)}
            aria-label="回放进度"
            style={rangeStyle}
            onChange={(event) => actions.seekReplay(Number(event.target.value))}
          />
        </div>

        <span className="replay-clock">
          {formatTimecode(time)}
          <i>/</i>
          {formatTimecode(trace.durationMs)}
        </span>

        <div className="replay-speeds" role="group" aria-label="回放倍速">
          {SPEEDS.map((speed) => (
            <button
              key={speed}
              type="button"
              className={cx('replay-speed', replay.speed === speed && 'is-active')}
              aria-pressed={replay.speed === speed}
              onClick={() => actions.setReplaySpeed(speed)}
            >
              {speed}×
            </button>
          ))}
        </div>

        <button type="button" className="replay-exit" onClick={actions.stopReplay}>
          退出回放
        </button>
      </div>

      <div className="replay-sub">
        <span className={cx('replay-status', `is-${trace.status}`)}>
          <i aria-hidden="true" />
          {RUN_OUTCOME_LABEL[trace.status]}
        </span>
        <span className="replay-task" title={trace.task}>
          {excerpt(trace.task, 72)}
        </span>
        <span className="replay-wave-label">
          {wave.wave > 0 ? `第 ${wave.wave} / ${wave.total || '?'} 波` : '准备执行'}
        </span>
        <span className="replay-provider">{trace.providerLabel}</span>
        <span className="replay-count">{trace.nodes.length} Agent</span>
      </div>
    </section>
  );
}