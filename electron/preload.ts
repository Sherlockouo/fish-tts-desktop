import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('desktop', {
  loadWorkspace: () => ipcRenderer.invoke('workspace:load'),
  saveWorkspace: (snapshot: unknown) => ipcRenderer.invoke('workspace:save', snapshot),
  getWorkspacePaths: () => ipcRenderer.invoke('workspace:paths'),
  saveScript: (input: unknown) => ipcRenderer.invoke('workspace:script-save', input),
  deleteWorkspaceFile: (filePath: string) => ipcRenderer.invoke('workspace:file-delete', filePath),
  moveWorkspaceFile: (input: unknown) => ipcRenderer.invoke('workspace:file-move', input),
  importFiles: (kind: 'script' | 'audio' | 'effect' | 'voice') => ipcRenderer.invoke('dialog:import', kind),
  saveVoiceRecording: (input: unknown) => ipcRenderer.invoke('workspace:voice-recording-save', input),
  chooseExportPath: (defaultName: string) => ipcRenderer.invoke('dialog:export', defaultName),
  testConnection: (profile: unknown) => ipcRenderer.invoke('fish:test', profile),
  listVoices: (profile: unknown) => ipcRenderer.invoke('fish:voices', profile),
  addReference: (profile: unknown, input: unknown) => ipcRenderer.invoke('fish:add-reference', profile, input),
  deleteReference: (profile: unknown, referenceId: string) => ipcRenderer.invoke('fish:delete-reference', profile, referenceId),
  renameReference: (profile: unknown, oldId: string, newId: string) => ipcRenderer.invoke('fish:rename-reference', profile, oldId, newId),
  generateSpeech: (profile: unknown, params: unknown) => ipcRenderer.invoke('fish:generate', profile, params),
  cacheStats: () => ipcRenderer.invoke('cache:stats'),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  processMedia: (request: unknown) => ipcRenderer.invoke('ffmpeg:process', request),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  onFfmpegProgress: (listener: (progress: number) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: number) => listener(progress);
    ipcRenderer.on('ffmpeg:progress', handler);
    return () => ipcRenderer.removeListener('ffmpeg:progress', handler);
  },
  onUpdateState: (listener: (state: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: unknown) => listener(state);
    ipcRenderer.on('updates:state', handler);
    return () => ipcRenderer.removeListener('updates:state', handler);
  },
});
