import { Canvas } from './components/Canvas';
import { Dock } from './components/Dock';
import { ProviderModal } from './components/ProviderModal';
import { Starfield } from './components/Starfield';
import { TopBar } from './components/TopBar';
import { WorkspaceProvider, useWorkspace } from './store/useWorkspace';

function Shell() {
  const { state } = useWorkspace();

  return (
    <div className="app">
      <Starfield />
      <div className="app-nebula" aria-hidden="true" />

      <TopBar />
      <main className="app-main">
        <Canvas />
        <Dock />
      </main>

      <ProviderModal />

      {state.notice && (
        <div
          key={state.notice.id}
          className={`notice notice-${state.notice.tone}`}
          role={state.notice.tone === 'error' ? 'alert' : 'status'}
        >
          <span className="notice-mark" aria-hidden="true">
            {state.notice.tone === 'error' ? '✕' : '·'}
          </span>
          {state.notice.text}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <WorkspaceProvider>
      <Shell />
    </WorkspaceProvider>
  );
}