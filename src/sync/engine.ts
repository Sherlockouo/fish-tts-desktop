/**
 * Sync Engine — Delta listener via window.api.onDelta
 * §9: Main pushes deltas. Renderer applies to store.
 * §11: Push, don't poll.
 */
import type { RootStore } from '../store';

class SyncEngine {
  private store: RootStore | null = null;
  private unsubscribe: (() => void) | null = null;

  /**
   * §9: Start sync engine AFTER initial render (Phase 5)
   * Subscribes to delta events from main process.
   */
  start(store: RootStore): void {
    this.store = store;

    // §11: Push, don't poll — subscribe to delta events from main
    this.unsubscribe = window.api.onDelta((delta) => {
      if (!this.store) return;

      console.log('[sync] Received delta:', delta.entity, delta.operation, delta.id);
      this.store.applyDelta(delta);
    });

    // Request initial sync (in production: fetch deltas since last timestamp)
    window.api.requestSync().catch((err) => {
      console.warn('[sync] Initial sync request failed (expected in local-only mode):', err);
    });
  }

  /**
   * Stop listening for deltas
   */
  stop(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    this.store = null;
  }
}

export const syncEngine = new SyncEngine();
