/**
 * Type declarations for window.api exposed by preload via contextBridge
 * §11: Typed IPC channels — renderer never accesses ipcRenderer directly
 */

declare global {
  interface BatchQuery {
    type: 'select' | 'run';
    sql: string;
    params: unknown[];
  }

  interface RunResult {
    changes: number;
    lastInsertRowid: number | bigint;
  }

  interface SyncDelta {
    entity: string;
    operation: 'insert' | 'update' | 'delete';
    data: Record<string, unknown>;
    id: string;
    timestamp: number;
  }

  interface ElectronAPI {
    /** §11: Batch IPC — single round-trip for multiple queries */
    dbBatch: (queries: BatchQuery[]) => Promise<unknown[]>;
    /** Single SELECT query */
    dbSelect: (sql: string, params?: unknown[]) => Promise<unknown[]>;
    /** Single INSERT/UPDATE/DELETE */
    dbRun: (sql: string, params?: unknown[]) => Promise<RunResult>;
    /** §11: Push, don't poll — subscribe to delta events from main */
    onDelta: (callback: (delta: SyncDelta) => void) => () => void;
    /** Request full sync */
    requestSync: () => Promise<void>;
    /** Save audio bytes → returns filename */
    saveAudio: (bytes: number[], ext: string) => Promise<string>;
    /** Export audio file to destination dir */
    exportAudio: (filename: string, dstDir: string) => Promise<void>;
    /** Open native directory picker */
    pickExportDir: () => Promise<string | null>;
  }

  interface Window {
    api: ElectronAPI;
  }
}

export {};
