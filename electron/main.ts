/**
 * Electron Main Process — TTS Workshop
 * §11: Main process owns DB, filesystem, native APIs.
 * contextIsolation: true + nodeIntegration: false (production security)
 */
import { app, BrowserWindow, protocol } from 'electron';
import path from 'path';
import fs from 'fs';
import { initDatabase } from './db';
import { registerIpcHandlers } from './ipc';

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    title: 'TTS Workshop',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      // §11: Production-grade security — no node in renderer
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: false, // Required for better-sqlite3 native module in preload context
    },
  });

  // Dev: load Vite dev server; Prod: load built files
  if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'bottom' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/**
 * Register custom protocol `app-audio://` to serve audio files from userData/audio/
 */
function registerAudioProtocol(): void {
  const audioDir = path.join(app.getPath('userData'), 'audio');
  if (!fs.existsSync(audioDir)) {
    fs.mkdirSync(audioDir, { recursive: true });
  }

  protocol.registerFileProtocol('app-audio', (request, callback) => {
    // app-audio://filename.wav → userData/audio/filename.wav
    const filename = decodeURIComponent(request.url.replace('app-audio://', ''));
    const filePath = path.join(audioDir, filename);
    callback({ path: filePath });
  });
}

app.whenReady().then(() => {
  // §1: Open local database before creating window (<10ms)
  initDatabase();
  registerAudioProtocol();
  registerIpcHandlers();
  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

// Export for IPC delta push
export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}
