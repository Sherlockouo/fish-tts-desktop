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

interface AppSettings {
  deepSeekApiKey?: string;
  deepSeekModel?: string;
  hasDeepSeekKey?: boolean;
}

interface GenerateScriptRequest {
  requestId: string;
  sourceText: string;
  style: string;
  model?: string;
}

interface GenerateScriptPartial {
  requestId: string;
  result: GeneratedScript;
}

interface GeneratedScriptRole {
  name: string;
  type: 'character' | 'narrator';
  description: string;
  voiceId?: string;
}

interface GeneratedScriptLine {
  id?: string;
  role: string;
  text: string;
  emotion?: string;
  voiceId?: string;
}

interface GeneratedScript {
  roles: GeneratedScriptRole[];
  lines: GeneratedScriptLine[];
}

interface ElectronApi {
  dbBatch: (queries: BatchQuery[]) => Promise<unknown[]>;
  dbSelect: (sql: string, params?: unknown[]) => Promise<unknown[]>;
  dbRun: (sql: string, params?: unknown[]) => Promise<unknown>;
  onDelta: (callback: (delta: SyncDelta) => void) => () => void;
  requestSync: () => Promise<void>;
  saveAudio: (bytes: number[], ext: string) => Promise<string>;
  exportAudio: (filename: string, dstDir: string) => Promise<void>;
  exportAudioAs: (filename: string, dstDir: string, exportName: string) => Promise<void>;
  readAudio: (filename: string) => Promise<number[]>;
  pickExportDir: () => Promise<string | null>;
  getSettings: () => Promise<AppSettings>;
  saveSettings: (settings: AppSettings) => Promise<void>;
  testDeepSeek: (settings: AppSettings) => Promise<{ ok: boolean }>;
  generateScript: (request: GenerateScriptRequest) => Promise<GeneratedScript>;
  onScriptPartial: (callback: (payload: GenerateScriptPartial) => void) => () => void;
}

// §11: contextBridge.exposeInMainWorld — only safe, typed methods exposed
const api: ElectronApi = {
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

  exportAudioAs: (filename: string, dstDir: string, exportName: string): Promise<void> => {
    return ipcRenderer.invoke('audio:export-as', { filename, dstDir, exportName });
  },

  /**
   * Read saved audio bytes for renderer-side timeline mixing
   */
  readAudio: (filename: string): Promise<number[]> => {
    return ipcRenderer.invoke('audio:read', { filename });
  },

  /**
   * Open native directory picker dialog
   */
  pickExportDir: (): Promise<string | null> => {
    return ipcRenderer.invoke('dialog:pickExportDir');
  },

  getSettings: (): Promise<AppSettings> => {
    return ipcRenderer.invoke('settings:get');
  },

  saveSettings: (settings: AppSettings): Promise<void> => {
    return ipcRenderer.invoke('settings:save', settings);
  },

  testDeepSeek: (settings: AppSettings): Promise<{ ok: boolean }> => {
    return ipcRenderer.invoke('deepseek:test', settings);
  },

  generateScript: (request: GenerateScriptRequest): Promise<GeneratedScript> => {
    return ipcRenderer.invoke('deepseek:generate-script', request);
  },

  onScriptPartial: (callback: (payload: GenerateScriptPartial) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: GenerateScriptPartial): void => {
      callback(payload);
    };
    ipcRenderer.on('deepseek:script-partial', handler);
    return () => {
      ipcRenderer.removeListener('deepseek:script-partial', handler);
    };
  },
};

contextBridge.exposeInMainWorld('api', api);
