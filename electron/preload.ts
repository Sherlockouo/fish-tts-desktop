/**
 * Preload Script — contextBridge with contextIsolation: true
 * §11: Exposes typed API to renderer via window.api
 * NOTE: This compiles to CommonJS (Electron requirement for preload)
 */
import { contextBridge, ipcRenderer } from 'electron';

/** Batch query type sent to main process */
interface BatchQuery {
  type: 'select' | 'run';
  sql: string;
  params: unknown[];
}

/** Delta pushed from main process sync engine */
interface SyncDelta {
  entity: string;
  operation: 'insert' | 'update' | 'delete';
  data: Record<string, unknown>;
  id: string;
  timestamp: number;
}

// §11: contextBridge.exposeInMainWorld — only safe, typed methods exposed
contextBridge.exposeInMainWorld('api', {
  /**
   * §11: Batch IPC — single round-trip for multiple queries
   * Never N sequential IPC calls. Batch into one.
   */
  dbBatch: (queries: BatchQuery[]): Promise<unknown[]> => {
    return ipcRenderer.invoke('db:batch', queries);
  },

  /**
   * Single select query helper
   */
  dbSelect: (sql: string, params: unknown[] = []): Promise<unknown[]> => {
    return ipcRenderer.invoke('db:batch', [{ type: 'select', sql, params }])
      .then((results: unknown[][]) => results[0]);
  },

  /**
   * Single run (INSERT/UPDATE/DELETE) helper
   */
  dbRun: (sql: string, params: unknown[] = []): Promise<unknown> => {
    return ipcRenderer.invoke('db:batch', [{ type: 'run', sql, params }])
      .then((results: unknown[]) => results[0]);
  },

  /**
   * §11: Push, don't poll — main pushes deltas via events
   */
  onDelta: (callback: (delta: SyncDelta) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, delta: SyncDelta): void => {
      callback(delta);
    };
    ipcRenderer.on('sync:delta', handler);
    // Return cleanup function
    return () => {
      ipcRenderer.removeListener('sync:delta', handler);
    };
  },

  /**
   * Request full sync from server
   */
  requestSync: (): Promise<void> => {
    return ipcRenderer.invoke('sync:request');
  },

  /**
   * Save audio bytes to userData/audio/ directory
   * Returns the filename for use with app-audio:// protocol
   */
  saveAudio: (bytes: number[], ext: string): Promise<string> => {
    return ipcRenderer.invoke('audio:save', { bytes, ext });
  },

  /**
   * Export audio file to a destination directory
   */
  exportAudio: (filename: string, dstDir: string): Promise<void> => {
    return ipcRenderer.invoke('audio:export', { filename, dstDir });
  },

  /**
   * Open native directory picker dialog
   */
  pickExportDir: (): Promise<string | null> => {
    return ipcRenderer.invoke('dialog:pickExportDir');
  },
});
