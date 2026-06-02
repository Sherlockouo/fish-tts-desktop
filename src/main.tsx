/**
 * Bootstrap Sequence — TTS Workshop
 * §1: shell paint → DB open → hydrate store → render → fetch voices
 * Each phase has performance.mark for profiling.
 */
import { createRoot } from 'react-dom/client';
import { RootStore, StoreContext } from './store';
import { dbClient } from './db/client';
import { syncEngine } from './sync/engine';
import { registerShortcuts } from './shortcuts';
import App from './App';
import './styles/tailwind.css';

async function bootstrap(): Promise<void> {
  // Phase 1: Shell already visible via inline HTML/CSS (<50ms)
  performance.mark('shell-visible');
  console.log('[boot] Phase 1: Shell visible');

  const store = new RootStore();

  // Phase 2: Load data from local database via IPC (skip if no Electron)
  try {
    performance.mark('db-open-start');
    const [voices, history, scriptHistory] = await dbClient.batch([
      { type: 'select', sql: 'SELECT * FROM voices ORDER BY id', params: [] },
      { type: 'select', sql: 'SELECT * FROM history ORDER BY created_at DESC LIMIT 200', params: [] },
      { type: 'select', sql: 'SELECT * FROM script_history ORDER BY updated_at DESC LIMIT 100', params: [] },
    ]);
    performance.mark('db-open-end');
    performance.measure('db-load', 'db-open-start', 'db-open-end');
    console.log('[boot] Phase 2: DB loaded', { voices: voices.length, history: history.length });

    // Phase 3: Hydrate reactive store from local DB
    store.voiceStore.hydrate(voices as never[]);
    store.historyStore.hydrate(history as never[]);
    store.scriptStore.hydrate(scriptHistory as never[]);
    console.log('[boot] Phase 3: Store hydrated');
  } catch (err) {
    console.warn('[boot] DB unavailable (browser mode), skipping hydration:', err);
  }

  // Phase 4: Render (data available — no loading states)
  performance.mark('render-start');
  const root = createRoot(document.getElementById('app')!);
  root.render(
    <StoreContext.Provider value={store}>
      <App />
    </StoreContext.Provider>
  );
  performance.mark('first-render');
  performance.measure('render', 'render-start', 'first-render');
  console.log('[boot] Phase 4: First render complete');

  // Phase 5: Start background sync + fetch fresh voice list from server
  try {
    syncEngine.start(store);
    store.voiceStore.fetchFromServer().catch((err) => {
      console.warn('[boot] Voice fetch failed (server may be offline):', err);
    });
    console.log('[boot] Phase 5: Sync engine started, voices fetching');
  } catch (err) {
    console.warn('[boot] Sync engine unavailable:', err);
  }

  // Register keyboard shortcuts
  registerShortcuts(store);

  // Log total bootstrap time
  performance.measure('total-bootstrap', 'shell-visible', 'first-render');
  const totalTime = performance.getEntriesByName('total-bootstrap')[0]?.duration;
  console.log(`[boot] Total bootstrap: ${totalTime?.toFixed(1)}ms`);
}

bootstrap().catch((err) => {
  console.error('[boot] Fatal error during bootstrap:', err);
});
