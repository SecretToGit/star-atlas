import { memo, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { AgentNode, NodeRuntime } from '../types';
import { CARD_H, CARD_W } from '../lib/canvas';
import { cx, excerpt } from '../lib/format';
import { NODE_STATUS_LABEL } from '../lib/labels';

interface AgentCardProps {
  node: AgentNode;
  runtime: NodeRuntime;
  selected: boolean;
  dragging: boolean;
  fresh: boolean;
  onPointerDown: (node: AgentNode, event: ReactPointerEvent<HTMLElement>) => void;
  onStartLink: (node: AgentNode, event: ReactPointerEvent<HTMLButtonElement>) => void;
  onFinishLink: (nodeId: string) => void;
}

export const AgentCard = memo(function AgentCard({
  node,
  runtime,
  selected,
  dragging,
  fresh,
  onPointerDown,
  onStartLink,
  onFinishLink,
}: AgentCardProps) {
  const status = runtime.status;
  // 运行中看最新的流式尾巴，结束后从头展示结论，更符合阅读习惯。
  const preview = runtime.output
    ? status === 'running'
      ? excerpt(`${runtime.output.length > 180 ? '…' : ''}${runtime.output.slice(-180)}`, 156)
      : excerpt(runtime.output, 156)
    : excerpt(node.systemPrompt || '尚未填写系统提示词', 156);
  const previewLabel = runtime.output
    ? status === 'running'
      ? '实时输出'
      : '输出预览'
    : '系统提示词';

  const meta =
    status === 'running'
      ? runtime.chars > 0
        ? `${runtime.chars.toLocaleString()} 字 · 流式中`
        : '流式输出中…'
      : runtime.chars > 0
        ? `${runtime.chars.toLocaleString()} 字`
        : status === 'error'
          ? '未产出内容'
          : status === 'canceled'
            ? '已中断'
            : node.model
              ? node.model
              : '未运行';

  const style = {
    '--hue': node.hue,
    width: CARD_W,
    height: CARD_H,
    transform: `translate3d(${node.x}px, ${node.y}px, 0)`,
  } as CSSProperties;

  return (
    <article
      className={cx(
        'agent-card',
        `status-${status}`,
        selected && 'is-selected',
        dragging && 'is-dragging',
        fresh && 'is-fresh',
      )}
      style={style}
      onPointerDown={(event) => onPointerDown(node, event)}
    >
      <header className="agent-head">
        <span className="agent-glyph" aria-hidden="true">
          {node.name.slice(0, 1) || node.role.slice(0, 1)}
        </span>
        <div className="agent-titles">
          <h3>{node.name}</h3>
          <span className="agent-role">{node.role}</span>
        </div>
        <span className={cx('node-status', `status-${status}`)} title={runtime.error ?? NODE_STATUS_LABEL[status]}>
          <i className="status-dot" />
          {NODE_STATUS_LABEL[status]}
        </span>
      </header>

      <div className="agent-body">
        <span className="agent-kicker">{previewLabel}</span>
        <p className="agent-preview">
          {preview || '（未填写提示词）'}
          {status === 'running' && <span className="stream-caret" aria-hidden="true" />}
        </p>
      </div>

      <footer className="agent-foot">
        <span className={cx('agent-foot-status', `status-${status}`)}>
          {runtime.error ? '出现错误' : NODE_STATUS_LABEL[status]}
        </span>
        <span className="agent-meta">{meta}</span>
      </footer>

      <button
        type="button"
        className="node-port port-in"
        aria-label="输入连接点"
        title="输入：把上游连线拖到这里"
        onPointerUp={(event) => {
          event.stopPropagation();
          onFinishLink(node.id);
        }}
      />
      <button
        type="button"
        className="node-port port-out"
        aria-label="输出连接点"
        title="输出：从右侧圆点拖向另一个 Agent"
        onPointerDown={(event) => onStartLink(node, event)}
      />
    </article>
  );
});