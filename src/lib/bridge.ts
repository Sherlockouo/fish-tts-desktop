import { createSeedWorkspace } from '../data/seed';
import type { ApiProfile, DesktopBridge, UpdateState, WorkspaceSnapshot } from '../types';
import { hasAudioSignature } from './audio-signature';

const STORAGE_KEY = 'fish-tts-workshop:v2';
const browserFiles = new Map<string, File>();
const browserAudioCache = new Map<string, { url: string; size: number }>();

function apiUrl(profile: ApiProfile, endpoint: string): string {
  return `${profile.baseUrl.replace(/\/+$/, '')}/${endpoint.replace(/^\/+/, '')}`;
}

function apiHeaders(profile: ApiProfile, json = false, accept = 'application/json'): Record<string, string> {
  return { Accept: accept, ...(json ? { 'Content-Type': 'application/json' } : {}), ...(profile.apiKey ? { Authorization: `Bearer ${profile.apiKey}` } : {}) };
}

async function apiRequest(profile: ApiProfile, endpoint: string, init?: RequestInit): Promise<Response> {
  const url = apiUrl(profile, endpoint);
  try {
    const response = await fetch(url, init);
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${(await response.text()).slice(0, 200)}`);
    return response;
  } catch (error) {
    if (error instanceof TypeError && /fetch failed|failed to fetch|networkerror/i.test(error.message)) throw new Error(`无法连接 Fish API：${url}`);
    throw error;
  }
}

const browserBridge: DesktopBridge = {
  isDesktop: false,
  async loadWorkspace() {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) as WorkspaceSnapshot : createSeedWorkspace();
  },
  async saveWorkspace(snapshot) { localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot)); },
  async getWorkspacePaths() { return { root: '/Browser/FishTTS', scripts: '/Browser/FishTTS/scripts', media: '/Browser/FishTTS/media', effects: '/Browser/FishTTS/effects', voices: '/Browser/FishTTS/voices', cache: '/Browser/FishTTS/cache', exports: '/Browser/FishTTS/exports' }; },
  async saveScript(input) {
    const path = input.path || `browser-file:${crypto.randomUUID()}`;
    browserFiles.set(path, new File([input.content], input.name, { type: 'text/markdown' }));
    return { path, name: input.name, size: new Blob([input.content]).size };
  },
  async deleteWorkspaceFile(filePath) { browserFiles.delete(filePath); },
  async moveWorkspaceFile(input) { return { path: input.path }; },
  async importFiles(kind) {
    const files = await new Promise<File[]>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file'; input.multiple = kind !== 'script';
      input.accept = kind === 'script' ? '.txt,.md,.srt,.vtt,.json' : 'audio/*';
      input.onchange = () => resolve(Array.from(input.files ?? []));
      input.oncancel = () => resolve([]);
      input.click();
    });
    return Promise.all(files.map(async (file) => {
      const path = `browser-file:${crypto.randomUUID()}`;
      browserFiles.set(path, file);
      return { path, name: file.name, size: file.size, text: kind === 'script' ? await file.text() : undefined, url: kind === 'script' ? undefined : URL.createObjectURL(file) };
    }));
  },
  async saveVoiceRecording(input) {
    const file = new File([input.data], input.name, { type: input.type || 'audio/webm' });
    const path = `browser-file:${crypto.randomUUID()}`;
    browserFiles.set(path, file);
    return { path, name: file.name, size: file.size, url: URL.createObjectURL(file) };
  },
  async chooseExportPath(defaultName) { return `/Users/demo/Music/${defaultName}`; },
  async testConnection(profile: ApiProfile) {
    const started = Date.now();
    const response = await apiRequest(profile, profile.healthPath, { headers: apiHeaders(profile) });
    const data = await response.json() as { version?: string };
    return { latencyMs: Date.now() - started, version: data.version };
  },
  async listVoices(profile) {
    const response = await apiRequest(profile, profile.voicesPath, { headers: apiHeaders(profile) });
    const data = await response.json() as { reference_ids?: string[] };
    return data.reference_ids ?? [];
  },
  async addReference(profile, input) {
    const file = browserFiles.get(input.audioPath);
    if (!file) throw new Error('请重新选择参考音频');
    const form = new FormData(); form.append('id', input.id); form.append('text', input.text); form.append('audio', file, file.name);
    await apiRequest(profile, profile.addVoicePath, { method: 'POST', headers: apiHeaders(profile), body: form });
  },
  async deleteReference(profile, referenceId) {
    await apiRequest(profile, profile.deleteVoicePath, { method: 'DELETE', headers: apiHeaders(profile, true), body: JSON.stringify({ reference_id: referenceId }) });
  },
  async renameReference(profile, oldId, newId) {
    await apiRequest(profile, profile.updateVoicePath, { method: 'POST', headers: apiHeaders(profile, true), body: JSON.stringify({ old_reference_id: oldId, new_reference_id: newId }) });
  },
  async generateSpeech(profile, params) {
    const allowed = ['text', 'chunk_length', 'format', 'latency', 'references', 'reference_id', 'seed', 'use_memory_cache', 'normalize', 'streaming', 'max_new_tokens', 'top_p', 'repetition_penalty', 'temperature'];
    const payload = Object.fromEntries(allowed.flatMap((key) => params[key] === undefined ? [] : [[key, params[key]]]));
    if (payload.use_memory_cache === undefined) payload.use_memory_cache = 'on';
    const key = JSON.stringify(payload);
    const cached = browserAudioCache.get(key);
    if (cached) return { filename: 'cached.wav', url: cached.url, size: cached.size, cached: true };
    const response = await apiRequest(profile, profile.ttsPath, { method: 'POST', headers: apiHeaders(profile, true, 'audio/*, application/octet-stream'), body: JSON.stringify(payload) });
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('json') || contentType.startsWith('text/')) throw new Error(`Fish TTS returned ${contentType || 'a non-audio response'}`);
    const blob = await response.blob();
    const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    const format = String(payload.format ?? 'wav');
    if (!hasAudioSignature(head, format)) throw new Error(`Fish TTS returned invalid ${format} audio`);
    const url = URL.createObjectURL(blob);
    browserAudioCache.set(key, { url, size: blob.size });
    return { filename: `fish-${Date.now()}.${String(payload.format ?? 'wav')}`, url, size: blob.size, cached: false };
  },
  async cacheStats() { return { entries: browserAudioCache.size, bytes: [...browserAudioCache.values()].reduce((sum, item) => sum + item.size, 0) }; },
  async clearCache() { for (const item of browserAudioCache.values()) URL.revokeObjectURL(item.url); browserAudioCache.clear(); return { entries: 0, bytes: 0 }; },
  async processMedia() { throw new Error('FFmpeg processing is available in the desktop app'); },
  async checkForUpdates() { return null; },
  async downloadUpdate() { return null; },
  async installUpdate() { return null; },
  onFfmpegProgress() { return () => undefined; },
  onUpdateState(listener) {
    const timer = window.setTimeout(() => listener({ state: 'current' } as UpdateState), 300);
    return () => window.clearTimeout(timer);
  },
};

export const bridge: DesktopBridge = window.desktop
  ? { isDesktop: true, ...window.desktop }
  : browserBridge;
