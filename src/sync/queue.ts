/**
 * SyncQueue — Background sync with retry, rollback, and IndexedDB persistence
 * §9: Sync engine with exponential backoff and idle-time persistence
 */

export interface SyncOperation {
  id: string;
  timestamp: number;
  type: 'create' | 'update' | 'delete';
  entity: string;
  payload: Record<string, unknown>;
  rollback: () => void;
  retries: number;
}

type NotifyCallback = (op: SyncOperation, error: unknown) => void;

/**
 * §9: SyncQueue — queue operations, flush in background, retry with backoff
 */
class SyncQueue {
  private queue: SyncOperation[] = [];
  private processing = false;
  private onFailureCallbacks: NotifyCallback[] = [];
  private dbName = 'sync-queue-db';
  private storeName = 'queue';

  constructor() {
    // Restore persisted queue on startup
    this.restoreQueue();
  }

  /**
   * §9: Push operation to queue, persist, and flush
   */
  push(op: SyncOperation): void {
    this.queue.push(op);
    this.persistQueue();
    this.flush();
  }

  /**
   * Subscribe to failure notifications (for toast UI)
   */
  onFailure(callback: NotifyCallback): () => void {
    this.onFailureCallbacks.push(callback);
    return () => {
      const idx = this.onFailureCallbacks.indexOf(callback);
      if (idx !== -1) this.onFailureCallbacks.splice(idx, 1);
    };
  }

  /**
   * §9: Flush queue — process operations sequentially with retry
   */
  private async flush(): Promise<void> {
    if (this.processing) return;
    this.processing = true;

    while (this.queue.length > 0) {
      const op = this.queue[0];
      try {
        await this.sendToServer(op);
        this.queue.shift();
        this.persistQueue();
      } catch (e) {
        if (op.retries++ > 3) {
          // §2: Rollback UX — toast with undo, not error modals
          op.rollback();
          this.queue.shift();
          this.persistQueue();
          this.notifyFailure(op, e);
        } else {
          await this.backoff(op.retries);
        }
      }
    }
    this.processing = false;
  }

  /**
   * §9: Exponential backoff — min 1s, max 30s
   */
  private backoff(retries: number): Promise<void> {
    const delay = Math.min(1000 * 2 ** retries, 30000);
    return new Promise((resolve) => setTimeout(resolve, delay));
  }

  /**
   * §9: Send to server — In production, this would be a real API call.
   * For this template, we simulate success (local-first demo).
   */
  private async sendToServer(_op: SyncOperation): Promise<void> {
    // Simulate network request
    // In production: await fetch('/api/sync', { method: 'POST', body: JSON.stringify(op) });
    // For demo purposes, always succeeds:
    return Promise.resolve();
  }

  /**
   * §9: Persist queue with requestIdleCallback to avoid blocking main thread (<16ms budget)
   */
  private persistQueue(): void {
    const serializableQueue = this.queue.map(({ rollback, ...rest }) => rest);

    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(() => {
        this.writeToIndexedDB(serializableQueue);
      });
    } else {
      // Fallback for environments without requestIdleCallback
      setTimeout(() => {
        this.writeToIndexedDB(serializableQueue);
      }, 0);
    }
  }

  /**
   * Write queue state to IndexedDB for crash recovery
   */
  private writeToIndexedDB(data: Omit<SyncOperation, 'rollback'>[]): void {
    const request = indexedDB.open(this.dbName, 1);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(this.storeName)) {
        db.createObjectStore(this.storeName, { keyPath: 'id' });
      }
    };

    request.onsuccess = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      store.clear();
      store.put({ id: 'pending', ops: data });
      db.close();
    };
  }

  /**
   * Restore queue from IndexedDB on startup
   */
  private restoreQueue(): void {
    const request = indexedDB.open(this.dbName, 1);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(this.storeName)) {
        db.createObjectStore(this.storeName, { keyPath: 'id' });
      }
    };

    request.onsuccess = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      const tx = db.transaction(this.storeName, 'readonly');
      const store = tx.objectStore(this.storeName);
      const getReq = store.get('pending');

      getReq.onsuccess = () => {
        if (getReq.result?.ops?.length) {
          // Restored ops lack rollback — mark them for sync only (no rollback on old ops)
          const restoredOps: SyncOperation[] = getReq.result.ops.map(
            (op: Omit<SyncOperation, 'rollback'>) => ({
              ...op,
              rollback: () => {}, // Can't rollback after restart
            })
          );
          this.queue.push(...restoredOps);
          this.flush();
        }
      };
      db.close();
    };
  }

  private notifyFailure(op: SyncOperation, error: unknown): void {
    for (const cb of this.onFailureCallbacks) {
      cb(op, error);
    }
  }
}

export const syncQueue = new SyncQueue();
