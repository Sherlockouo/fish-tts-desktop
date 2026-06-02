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

  interface GeneratedScriptPartial {
    requestId: string;
    result: GeneratedScript;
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
    /** Export audio file to destination dir with a readable filename */
    exportAudioAs: (filename: string, dstDir: string, exportName: string) => Promise<void>;
    /** Read saved audio bytes */
    readAudio: (filename: string) => Promise<number[]>;
    /** Open native directory picker */
    pickExportDir: () => Promise<string | null>;
    /** Load app settings from main process storage */
    getSettings: () => Promise<AppSettings>;
    /** Save app settings in main process storage */
    saveSettings: (settings: AppSettings) => Promise<void>;
    /** Test DeepSeek credentials without persisting new input */
    testDeepSeek: (settings: AppSettings) => Promise<{ ok: boolean }>;
    /** Generate structured dubbing script via DeepSeek */
    generateScript: (request: GenerateScriptRequest) => Promise<GeneratedScript>;
    /** Subscribe to successful parsed script snapshots while streaming */
    onScriptPartial: (callback: (payload: GeneratedScriptPartial) => void) => () => void;
  }

  interface Window {
    api: ElectronAPI;
  }
}

export {};
