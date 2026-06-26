import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { autoUpdater } from 'electron-updater';
import { cacheStats, deleteCacheRecords, getCachedAudio, listCacheEntries, loadWorkspace, putCachedAudio, saveWorkspace } from './db';
import { addReference, deleteReference, generateSpeech, hasAudioSignature, listVoices, renameReference, testConnection, type ApiProfile } from './fish';
import { probeAudioDurationMs, runFfmpeg } from './ffmpeg';
import type { ProcessingRequest } from './validation';
import { assertMediaPath, createTtsCacheKey } from './validation';
import { archiveImportedFile, deleteWorkspaceFile, ensureWorkspaceDirectories, getWorkspacePaths, moveWorkspaceFile, relativeWorkspacePath, saveScriptFile, saveVoiceRecording, type StorageKind } from './storage';

function send(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
}

const ttsInFlight = new Map<string, Promise<{ filename: string; url: string; path: string; size: number; cached: boolean; durationMs?: number }>>();

function cachedDurationMs(metadata: string): number | undefined {
  try {
    const value = (JSON.parse(metadata) as { durationMs?: unknown }).durationMs;
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

async function removeCacheEntries(entries: Array<{ cacheKey: string; filePath: string }>): Promise<void> {
  await Promise.all(entries.map((entry) => fs.rm(entry.filePath, { force: true })));
  deleteCacheRecords(entries.map((entry) => entry.cacheKey));
}

async function validCachedAudio(filePath: string, expectedSize: number): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size !== expectedSize || stat.size < 4) return false;
    const handle = await fs.open(filePath, 'r');
    try { const header = Buffer.alloc(4); await handle.read(header, 0, 4, 0); return hasAudioSignature(header, path.extname(filePath).slice(1)); }
    finally { await handle.close(); }
  } catch { return false; }
}

export function registerIpcHandlers(): void {
  ipcMain.handle('workspace:load', () => loadWorkspace());
  ipcMain.handle('workspace:save', (_event, snapshot: unknown) => saveWorkspace(snapshot));
  ipcMain.handle('workspace:paths', () => getWorkspacePaths());
  ipcMain.handle('workspace:script-save', (_event, input: { path?: string; name: string; content: string }) => saveScriptFile(input));
  ipcMain.handle('workspace:file-delete', (_event, filePath: string) => deleteWorkspaceFile(filePath));
  ipcMain.handle('workspace:file-move', async (_event, input: { path: string; to: 'media' | 'effects'; name?: string }) => {
    const result = await moveWorkspaceFile(input);
    return { ...result, url: `workshop-media://${relativeWorkspacePath(result.path)}` };
  });
  ipcMain.handle('workspace:voice-recording-save', async (_event, input: { name: string; data: ArrayBuffer; type: string }) => {
    const result = await saveVoiceRecording(input);
    const wavPath = result.path.replace(/\.[^.]+$/, '.wav');
    const outputPath = wavPath === result.path ? path.join(path.dirname(result.path), `${path.basename(result.path, path.extname(result.path))}-${randomUUID()}.wav`) : wavPath;
    await runFfmpeg({ inputPath: result.path, outputPath, format: 'wav', sampleRate: 48000, bitrate: 192 }, () => undefined);
    await fs.rm(result.path, { force: true });
    const size = (await fs.stat(outputPath)).size;
    return { path: outputPath, name: path.basename(outputPath), size, url: `workshop-media://${relativeWorkspacePath(outputPath)}` };
  });

  ipcMain.handle('dialog:import', async (_event, kind: StorageKind) => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', ...(kind !== 'script' ? ['multiSelections' as const] : [])],
      filters: kind !== 'script'
        ? [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'm4a', 'ogg', 'opus'] }]
        : [{ name: 'Scripts', extensions: ['txt', 'md', 'srt', 'vtt', 'json'] }],
    });
    if (result.canceled) return [];
    return Promise.all(result.filePaths.map(async (sourcePath) => {
      const filePath = await archiveImportedFile(kind, sourcePath);
      return { path: filePath, name: path.basename(filePath), size: (await fs.stat(filePath)).size, text: kind === 'script' ? await fs.readFile(filePath, 'utf8') : undefined, url: kind === 'script' ? undefined : `workshop-media://${relativeWorkspacePath(filePath)}` };
    }));
  });

  ipcMain.handle('dialog:export', async (_event, defaultName: string) => {
    const result = await dialog.showSaveDialog({ defaultPath: defaultName });
    return result.canceled ? null : result.filePath;
  });

  ipcMain.handle('fish:test', (_event, profile: ApiProfile) => testConnection(profile));
  ipcMain.handle('fish:voices', (_event, profile: ApiProfile) => listVoices(profile));
  ipcMain.handle('fish:add-reference', async (_event, profile: ApiProfile, input: { id: string; text: string; audioPath: string }) => {
    const voices = (await ensureWorkspaceDirectories()).voices;
    await removeCacheEntries(listCacheEntries(input.id.trim()));
    return addReference(profile, { ...input, audioPath: assertMediaPath(voices, input.audioPath) });
  });
  ipcMain.handle('fish:delete-reference', async (_event, profile: ApiProfile, referenceId: string) => {
    await removeCacheEntries(listCacheEntries(referenceId));
    await deleteReference(profile, referenceId);
  });
  ipcMain.handle('fish:rename-reference', async (_event, profile: ApiProfile, oldId: string, newId: string) => {
    await removeCacheEntries(listCacheEntries(oldId));
    await renameReference(profile, oldId, newId);
  });
  ipcMain.handle('fish:generate', async (_event, profile: ApiProfile, params: Record<string, unknown>) => {
    const cacheKey = createTtsCacheKey(profile, params);
    const cached = getCachedAudio(cacheKey);
    if (cached && await validCachedAudio(cached.filePath, cached.size)) {
      return { filename: path.basename(cached.filePath), url: `workshop-media://${relativeWorkspacePath(cached.filePath)}`, path: cached.filePath, size: cached.size, cached: true, durationMs: cachedDurationMs(cached.metadata) };
    }
    if (cached) deleteCacheRecords([cacheKey]);
    const running = ttsInFlight.get(cacheKey);
    if (running) return running;
    const task = (async () => {
      const result = await generateSpeech(profile, params);
      const dir = (await ensureWorkspaceDirectories()).cache;
      const filename = `${cacheKey}.${result.format}`;
      const filePath = path.join(dir, filename);
      const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
      await fs.writeFile(temporaryPath, result.bytes);
      await fs.rename(temporaryPath, filePath).catch(async (error) => { await fs.rm(temporaryPath, { force: true }); throw error; });
      const durationMs = await probeAudioDurationMs(filePath);
      putCachedAudio(cacheKey, filePath, result.bytes.byteLength, { voice: params.reference_id, text: params.text, model: profile.model, format: result.format, durationMs });
      return { filename, url: `workshop-media://${relativeWorkspacePath(filePath)}`, path: filePath, size: result.bytes.byteLength, cached: false, durationMs };
    })();
    ttsInFlight.set(cacheKey, task);
    try { return await task; } finally { ttsInFlight.delete(cacheKey); }
  });

  ipcMain.handle('cache:stats', () => cacheStats());
  ipcMain.handle('cache:clear', async () => {
    await removeCacheEntries(listCacheEntries());
    return cacheStats();
  });

  ipcMain.handle('ffmpeg:process', async (_event, request: ProcessingRequest) => {
    const workspaceRoot = (await ensureWorkspaceDirectories()).root;
    const safeRequest: ProcessingRequest = {
      ...request,
      inputPath: request.inputPath ? assertMediaPath(workspaceRoot, request.inputPath) : undefined,
      mixInputs: request.mixInputs?.map((input) => assertMediaPath(workspaceRoot, input)),
      timelineInputs: request.timelineInputs?.map((input) => ({ ...input, path: assertMediaPath(workspaceRoot, input.path) })),
    };
    const outputPath = request.outputPath || path.join((await ensureWorkspaceDirectories()).exports, `${randomUUID()}.${request.format}`);
    return runFfmpeg({ ...safeRequest, outputPath }, (progress) => send('ffmpeg:progress', progress));
  });

  ipcMain.handle('updates:check', () => {
    if (!app.isPackaged) {
      send('updates:state', { state: 'current', version: app.getVersion() });
      return null;
    }
    return autoUpdater.checkForUpdates();
  });
  ipcMain.handle('updates:download', () => autoUpdater.downloadUpdate());
  ipcMain.handle('updates:install', () => autoUpdater.quitAndInstall());

  autoUpdater.autoDownload = false;
  autoUpdater.on('checking-for-update', () => send('updates:state', { state: 'checking' }));
  autoUpdater.on('update-not-available', (info) => send('updates:state', { state: 'current', version: info.version }));
  autoUpdater.on('update-available', (info) => send('updates:state', { state: 'available', version: info.version }));
  autoUpdater.on('download-progress', (info) => send('updates:state', { state: 'downloading', progress: info.percent }));
  autoUpdater.on('update-downloaded', (info) => send('updates:state', { state: 'ready', version: info.version }));
  autoUpdater.on('error', (error) => send('updates:state', { state: 'error', message: error.message }));
}
