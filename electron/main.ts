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

const DEV_SERVER_URL = process.env.TTS_WORKSHOP_DEV_SERVER_URL || 'http://127.0.0.1:5176/';
const AUDIO_FILENAME_PATTERN = /^[0-9a-f-]{36}\.(wav|mp3|pcm|opus)$/i;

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
    mainWindow.loadURL(DEV_SERVER_URL);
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
    try {
      const filePath = resolveAudioPath(audioDir, filename);
      callback({ path: filePath });
    } catch {
      callback({ error: -6 });
    }
  });
}

function resolveAudioPath(audioDir: string, filename: string): string {
  if (!AUDIO_FILENAME_PATTERN.test(filename) || path.basename(filename) !== filename) {
    throw new Error(`Invalid audio filename: ${filename}`);
  }

  const resolvedAudioDir = path.resolve(audioDir);
  const resolvedFilePath = path.resolve(resolvedAudioDir, filename);
  if (!resolvedFilePath.startsWith(`${resolvedAudioDir}${path.sep}`)) {
    throw new Error(`Invalid audio path: ${filename}`);
  }

  return resolvedFilePath;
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
