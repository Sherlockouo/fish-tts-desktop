/**
 * App Root — TTS Workshop navigation shell
 */
import React, { Suspense, lazy } from 'react';
import { observer } from 'mobx-react-lite';
import { Button, Spinner } from '@heroui/react';
import {
  History,
  Mic2,
  Settings,
  Sparkles,
} from 'lucide-react';
import { useStore, type AppPage } from './store';

// Lazy load heavy views
const HistoryPanel = lazy(() => import('./views/HistoryPanel'));
const ScriptGenerator = lazy(() => import('./views/ScriptGenerator'));
const SettingsPage = lazy(() => import('./views/SettingsPage'));
const VoiceTestPage = lazy(() => import('./views/VoiceTestPage'));
const CommandPalette = lazy(() => import('./views/CommandPalette'));

const LoadingFallback = () => (
  <div className="flex items-center justify-center flex-1">
    <Spinner size="sm" />
  </div>
);

const App: React.FC = observer(() => {
  const store = useStore();

  return (
    <div className="h-screen overflow-hidden bg-background p-2 text-foreground">
      <div className="tts-shell-card flex h-full overflow-hidden rounded-[28px]">
        <aside className="flex w-56 shrink-0 flex-col border-r border-separator/80 bg-surface/90 px-3 pb-4 pt-10 drag-region">
          <div className="no-drag-region px-2 pb-5">
            <div className="text-lg font-bold tracking-tight">TTS Workshop</div>
            <div className="text-xs text-muted">配音创作工作台</div>
          </div>
          <nav className="no-drag-region flex flex-1 flex-col gap-2">
            <NavButton page="studio" icon={<Sparkles size={16} />} label="剧本 / 时间线" />
            <NavButton page="voices" icon={<Mic2 size={16} />} label="音色 / 测试" />
            <NavButton page="history" icon={<History size={16} />} label="历史记录" />
            <div className="mt-auto">
              <NavButton page="settings" icon={<Settings size={16} />} label="设置" />
            </div>
          </nav>
        </aside>

        <main className="min-w-0 flex-1 overflow-hidden">
          <Suspense fallback={<LoadingFallback />}>
            <ActivePage />
          </Suspense>
        </main>

        {store.toast && (
          <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-border bg-surface-secondary px-4 py-2 text-sm text-foreground shadow-lg animate-appearance-in">
            {store.toast}
          </div>
        )}

        {store.commandPaletteOpen && (
          <Suspense fallback={null}>
            <CommandPalette />
          </Suspense>
        )}
      </div>
    </div>
  );
});

const NavButton: React.FC<{
  page: AppPage;
  icon: React.ReactNode;
  label: string;
}> = observer(({ page, icon, label }) => {
  const store = useStore();
  const active = store.activePage === page;
  return (
    <Button
      variant={active ? 'primary' : 'ghost'}
      className="w-full justify-start"
      onPress={() => store.setActivePage(page)}
    >
      {icon}
      {label}
    </Button>
  );
});

const ActivePage: React.FC = observer(() => {
  const store = useStore();
  if (store.activePage === 'voices') return <VoiceTestPage />;
  if (store.activePage === 'history') return <HistoryPanel />;
  if (store.activePage === 'settings') return <SettingsPage />;
  return <ScriptGenerator />;
});

export default App;
