import { useEffect, useState } from 'react';
import { AppHeader, Sidebar } from './components/AppChrome';
import { Workbench } from './components/Workbench';
import { Transport } from './components/Transport';
import { EffectsView, MediaView, QueueView, RolesView, ScriptsView, SettingsView, VoicesView } from './views/LibraryViews';
import { useWorkbench } from './state/WorkbenchContext';

function ActiveView() {
  const app = useWorkbench();
  if (app.view === 'scripts') return <ScriptsView />;
  if (app.view === 'roles') return <RolesView />;
  if (app.view === 'voices') return <VoicesView />;
  if (app.view === 'media') return <MediaView />;
  if (app.view === 'effects') return <EffectsView />;
  if (app.view === 'queue') return <QueueView />;
  if (app.view === 'settings') return <SettingsView />;
  return <Workbench />;
}

export default function App() {
  const app = useWorkbench();
  const [sidebarOpen, setSidebarOpen] = useState(() => localStorage.getItem('fish-sidebar-open') !== 'false');
  const [inspectorOpen, setInspectorOpen] = useState(() => localStorage.getItem('fish-inspector-open') !== 'false');
  const toggleSidebar = () => setSidebarOpen((value) => {
    localStorage.setItem('fish-sidebar-open', String(!value));
    return !value;
  });
  const toggleInspector = () => setInspectorOpen((value) => {
    localStorage.setItem('fish-inspector-open', String(!value));
    return !value;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing = target?.matches('input, textarea, select, [contenteditable="true"]');
      if (event.code === 'Space' && !editing) { event.preventDefault(); app.togglePlayback(); }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault(); void app.saveNow().then(() => app.notify('工作区已保存')).catch(() => app.notify('工作区保存失败'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [app.notify, app.saveNow, app.togglePlayback]);

  return (
    <div className="app-shell">
      <AppHeader />
      <div className={`app-body ${app.view === 'studio' ? 'has-transport' : ''} ${sidebarOpen ? '' : 'sidebar-collapsed'}`}><Sidebar open={sidebarOpen} onToggle={toggleSidebar} />{app.view === 'studio' ? <Workbench inspectorOpen={inspectorOpen} onToggleInspector={toggleInspector} /> : <ActiveView />}</div>
      {app.view === 'studio' ? <Transport /> : null}
      {app.toast ? <div className="toast" role="status" data-testid="toast">{app.toast}</div> : null}
    </div>
  );
}
