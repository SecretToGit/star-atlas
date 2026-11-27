import { useEffect, useRef, useState } from 'react';
import type { ProviderConfig } from '../types';
import { isLocalBase, PRESETS, providerHint } from '../config/providers';
import { cx } from '../lib/format';
import { useWorkspace } from '../store/useWorkspace';

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** 模型接入弹窗：演示模式 / 真实 OpenAI 兼容 API */
export function ProviderModal() {
  const { state, actions } = useWorkspace();
  const open = state.providerOpen;
  const [draft, setDraft] = useState<ProviderConfig>(state.provider);
  const [error, setError] = useState('');
  const modalRef = useRef<HTMLElement>(null);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  useEffect(() => {
    if (open) {
      setDraft(state.provider);
      setError('');
    }
  }, [open, state.provider]);

  useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    // 从按钮打开时焦点会回到原按钮；程序化打开时回退到顶部模型胶囊
    const previousFocus =
      active instanceof HTMLElement && active !== document.body
        ? active
        : document.querySelector<HTMLElement>('.provider-chip');

    const focusInside = () => {
      const modal = modalRef.current;
      if (!modal) return;
      const target =
        modal.querySelector<HTMLElement>('[data-initial-focus]') ??
        modal.querySelector<HTMLElement>(FOCUSABLE) ??
        modal;
      target.focus();
    };
    const raf = requestAnimationFrame(focusInside);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        actionsRef.current.openProvider(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const modal = modalRef.current;
      if (!modal) return;
      const items = Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) {
        event.preventDefault();
        modal.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !modal.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !modal.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown, true);
      previousFocus?.focus();
    };
  }, [open]);

  if (!open) return null;

  const patch = (partial: Partial<ProviderConfig>) => {
    setDraft((current) => ({ ...current, ...partial }));
    setError('');
  };

  const activePreset = PRESETS.find((preset) => preset.id === draft.presetId);
  const customLocal = isLocalBase(draft.baseURL);
  const localEndpoint = activePreset?.local ?? (!activePreset && customLocal);

  const handleSave = () => {
    const next: ProviderConfig = {
      ...draft,
      baseURL: draft.baseURL.trim(),
      model: draft.model.trim(),
      apiKey: draft.apiKey.trim(),
    };
    if (next.mode === 'live') {
      if (!next.baseURL) {
        setError('请填写 API Base URL');
        return;
      }
      try {
        const url = new URL(next.baseURL);
        if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('bad protocol');
      } catch {
        setError('API Base URL 需要是合法的 http/https 地址');
        return;
      }
      if (!next.model) {
        setError('请填写模型名');
        return;
      }
    }
    actions.setProvider(next);
    actions.openProvider(false);
    actions.notify(
      next.mode === 'demo' ? '已切换为演示模式' : `已保存配置 · ${providerHint(next)}`,
    );
  };

  const close = () => actions.openProvider(false);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section
        ref={modalRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="provider-modal-title"
        aria-describedby="provider-modal-desc"
        tabIndex={-1}
      >
        <header className="modal-head">
          <h2 id="provider-modal-title">模型接入设置</h2>
          <button
            type="button"
            className="icon-btn modal-close"
            aria-label="关闭模型设置"
            title="关闭"
            onClick={close}
          >
            ×
          </button>
          <p id="provider-modal-desc">选择运行方式：本地演示，或接入兼容 OpenAI 的服务。</p>
        </header>

        <div className="segmented" role="group" aria-label="运行模式">
          <button
            type="button"
            className={cx(draft.mode === 'demo' && 'is-active')}
            aria-pressed={draft.mode === 'demo'}
            data-initial-focus
            onClick={() => patch({ mode: 'demo' })}
          >
            演示模式 · 无需 Key
          </button>
          <button
            type="button"
            className={cx(draft.mode === 'live' && 'is-active')}
            aria-pressed={draft.mode === 'live'}
            onClick={() => patch({ mode: 'live' })}
          >
            真实 API
          </button>
        </div>

        {draft.mode === 'demo' ? (
          <div className="demo-note">
            <span className="demo-note-bar" aria-hidden="true" />
            <div>
              <strong>本地模拟，开箱即用</strong>
              <p>
                按角色生成流式文本，用来观察编排、连线与执行日志。
                切换到「真实 API」后，这些节点会调用大模型。
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="field">
              <span>服务预设</span>
              <div className="preset-row">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={cx('preset-chip', draft.presetId === preset.id && 'is-active')}
                    aria-pressed={draft.presetId === preset.id}
                    onClick={() =>
                      patch({ presetId: preset.id, baseURL: preset.baseURL, model: preset.model })
                    }
                  >
                    {preset.label}
                  </button>
                ))}
                {draft.presetId === 'custom' && (
                  <span className="preset-custom">自定义地址</span>
                )}
              </div>
            </div>

            <label className="field">
              <span>API Base URL</span>
              <input
                value={draft.baseURL}
                onChange={(event) => patch({ baseURL: event.target.value, presetId: 'custom' })}
                placeholder="https://api.deepseek.com/v1"
                spellCheck={false}
              />
              <small>兼容 OpenAI /chat/completions 协议，请求经本地 Vite 代理转发。</small>
            </label>

            <div className="field-grid">
              <label className="field">
                <span>模型名</span>
                <input
                  value={draft.model}
                  onChange={(event) => patch({ model: event.target.value })}
                  placeholder="deepseek-chat"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                <span>温度 {draft.temperature.toFixed(1)}</span>
                <input
                  type="range"
                  min={0}
                  max={1.4}
                  step={0.1}
                  value={draft.temperature}
                  onChange={(event) => patch({ temperature: Number(event.target.value) })}
                />
              </label>
            </div>

            <label className="field">
              <span>API Key</span>
              <input
                type="password"
                value={draft.apiKey}
                onChange={(event) => patch({ apiKey: event.target.value })}
                placeholder={activePreset?.keyHint ?? (customLocal ? '本地服务可留空' : 'sk-…')}
                autoComplete="off"
                spellCheck={false}
              />
              <small>
                {localEndpoint
                  ? '本地服务通常无需鉴权，Key 留空即可。'
                  : 'Key 仅保存在本机浏览器存储中，不会上传到其他服务；请勿在共享设备上使用。'}
              </small>
            </label>

            {draft.presetId === 'mock' && (
              <p className="modal-tip">
                先在终端运行 <code>npm run mock:llm</code>，即可用本地 Mock 服务验证真实模式链路。
              </p>
            )}
          </>
        )}

        {error && (
          <p className="modal-error" role="alert">
            {error}
          </p>
        )}

        <footer className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={close}>
            取消
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            保存设置
          </button>
        </footer>
      </section>
    </div>
  );
}