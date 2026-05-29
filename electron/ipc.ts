/**
 * IPC Handlers — Main process side
 * §11: Batch IPC pattern + audio file management + export
 */
import { ipcMain, BrowserWindow, dialog, app } from 'electron';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from './db';

interface BatchQuery {
  type: 'select' | 'run';
  sql: string;
  params: unknown[];
}

/**
 * Register all IPC handlers
 * §11: All handlers async. Long ops in worker threads.
 */
export function registerIpcHandlers(): void {
  const audioDir = path.join(app.getPath('userData'), 'audio');
  if (!fs.existsSync(audioDir)) {
    fs.mkdirSync(audioDir, { recursive: true });
  }

  /**
   * §11: Batch IPC — Never N sequential IPC calls. Batch into one round-trip.
   * Wraps all queries in a transaction for consistency.
   */
  ipcMain.handle('db:batch', (_event, queries: BatchQuery[]): unknown[] => {
    const db = getDatabase();

    // Execute all queries in a single transaction
    const results = db.transaction(() => {
      return queries.map((query) => {
        if (query.type === 'select') {
          return db.prepare(query.sql).all(...query.params);
        } else {
          const result = db.prepare(query.sql).run(...query.params);
          return { changes: result.changes, lastInsertRowid: result.lastInsertRowid };
        }
      });
    })();

    return results;
  });

  /**
   * audio:save — Save audio bytes to userData/audio/<uuid>.<ext>
   * Returns the filename (not full path) for use with app-audio:// protocol
   */
  ipcMain.handle('audio:save', (_event, data: { bytes: number[]; ext: string }): string => {
    const filename = `${uuidv4()}.${data.ext}`;
    const filePath = path.join(audioDir, filename);
    const buffer = Buffer.from(data.bytes);
    fs.writeFileSync(filePath, buffer);
    return filename;
  });

  /**
   * audio:export — Copy audio file to user-selected directory
   */
  ipcMain.handle('audio:export', (_event, data: { filename: string; dstDir: string }): void => {
    const srcPath = path.join(audioDir, data.filename);
    const dstPath = path.join(data.dstDir, data.filename);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, dstPath);
    }
  });

  /**
   * dialog:pickExportDir — Show native directory picker
   */
  ipcMain.handle('dialog:pickExportDir', async (): Promise<string | null> => {
    const win = BrowserWindow.getFocusedWindow();
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Export Directory',
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  /**
   * §9: Sync request handler — no-op for TTS workshop (local only)
   */
  ipcMain.handle('sync:request', () => {
    return { success: true };
  });
}

/**
 * §11: Push deltas to renderer (not request-response)
 */
export function pushDelta(delta: {
  entity: string;
  operation: 'insert' | 'update' | 'delete';
  data: Record<string, unknown>;
  id: string;
  timestamp: number;
}): void {
  const windows = BrowserWindow.getAllWindows();
  for (const win of windows) {
    win.webContents.send('sync:delta', delta);
  }
}
