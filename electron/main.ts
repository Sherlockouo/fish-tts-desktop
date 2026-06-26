import { app, BrowserWindow, protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { initDatabase } from './db';
import { registerIpcHandlers } from './ipc';
import { ensureWorkspaceDirectories, getWorkspacePaths } from './storage';

const DEV_SERVER_URL = process.env.TTS_WORKSHOP_DEV_SERVER_URL || 'http://127.0.0.1:5176/';
const MEDIA_PATH = /^(cache|media|effects|voices|exports)\/[A-Za-z0-9._-]+$/;
let mainWindow: BrowserWindow | null = null;

protocol.registerSchemesAsPrivileged([{ scheme: 'workshop-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 1024,
    minWidth: 980,
    minHeight: 680,
    title: 'Fish TTS Workshop',
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#ffffff',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
    void mainWindow.loadURL(DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
  mainWindow.on('closed', () => { mainWindow = null; });
}

function registerMediaProtocol(): void {
  const workspaceRoot = path.resolve(getWorkspacePaths().root);
  fs.mkdirSync(workspaceRoot, { recursive: true });
  protocol.registerFileProtocol('workshop-media', (request, callback) => {
    const relative = decodeURIComponent(request.url.replace('workshop-media://', '')).replace(/^\/+/, '');
    if (!MEDIA_PATH.test(relative)) {
      callback({ error: -6 });
      return;
    }
    const filePath = path.resolve(workspaceRoot, relative);
    if (!filePath.startsWith(`${workspaceRoot}${path.sep}`)) { callback({ error: -6 }); return; }
    callback({ path: filePath });
  });
}

app.whenReady().then(async () => {
  initDatabase();
  await ensureWorkspaceDirectories();
  registerIpcHandlers();
  registerMediaProtocol();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
