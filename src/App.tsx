/**
 * App Root — TTS Workshop three-column layout
 * Left: Voice Library | Center: Playground | Right: History
 */
import React, { Suspense, lazy } from 'react';
import { observer } from 'mobx-react-lite';
import { Spinner } from '@heroui/react';
import { useStore } from './store';

// Lazy load heavy views
const VoicePanel = lazy(() => import('./views/VoicePanel'));
const Playground = lazy(() => import('./views/Playground'));
const HistoryPanel = lazy(() => import('./views/HistoryPanel'));
const CommandPalette = lazy(() => import('./views/CommandPalette'));

const LoadingFallback = () => (
  <div className="flex items-center justify-center flex-1">
    <Spinner size="sm" />
  </div>
);

const App: React.FC = observer(() => {
  const store = useStore();

  return (
    <div className="flex h-screen bg-background text-foreground">
      {/* Left Sidebar — Voice Library */}
      <aside className="w-60 flex-shrink-0 border-r border-separator bg-surface flex flex-col drag-region">
        <Suspense fallback={<LoadingFallback />}>
          <VoicePanel />
        </Suspense>
      </aside>

      {/* Center — TTS Playground */}
      <main className="flex-1 flex flex-col overflow-hidden">
        <Suspense fallback={<LoadingFallback />}>
          <Playground />
        </Suspense>
      </main>

      {/* Right — History Panel */}
      <aside className="w-72 flex-shrink-0 border-l border-separator bg-surface flex flex-col overflow-hidden">
        <Suspense fallback={<LoadingFallback />}>
          <HistoryPanel />
        </Suspense>
      </aside>

      {/* Toast notification */}
      {store.toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-surface-secondary text-foreground px-4 py-2 rounded-lg shadow-lg border border-border text-sm animate-appearance-in">
          {store.toast}
        </div>
      )}

      {/* Command palette */}
      {store.commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      )}
    </div>
  );
});

export default App;
