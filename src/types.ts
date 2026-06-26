export type ViewId = 'studio' | 'scripts' | 'roles' | 'voices' | 'media' | 'effects' | 'queue' | 'settings';
export type SettingsSection = 'api' | 'generation' | 'storage' | 'updates';
export type SegmentStatus = 'draft' | 'queued' | 'generating' | 'ready' | 'error';
export type JobStatus = 'queued' | 'running' | 'done' | 'error';

export interface ApiProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs: number;
  healthPath: string;
  voicesPath: string;
  ttsPath: string;
  addVoicePath: string;
  deleteVoicePath: string;
  updateVoicePath: string;
}

export interface Project {
  id: string;
  name: string;
  kind: string;
  sampleRate: 44100 | 48000;
  bitDepth: 16 | 24;
  createdAt: string;
  updatedAt: string;
}

export interface Voice {
  id: string;
  name: string;
  providerId: string;
  language: string;
  description: string;
  tags: string[];
}

export interface Role {
  id: string;
  projectId: string;
  name: string;
  voiceId: string;
  avatar: string;
  color: string;
  description: string;
  muted: boolean;
  solo: boolean;
  locked?: boolean;
}

export interface ScriptDocument {
  id: string;
  projectId: string;
  name: string;
  path: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface Segment {
  id: string;
  projectId: string;
  index: number;
  text: string;
  /** Semantic speaker/character. Changing this should not move the clip on the timeline. */
  roleId: string;
  /** Timeline voice track. Legacy workspaces fall back to roleId. */
  trackId?: string;
  voiceId: string;
  startMs: number;
  durationMs: number;
  /** Offset into the generated/source audio after a left-edge trim. */
  sourceOffsetMs?: number;
  locked?: boolean;
  status: SegmentStatus;
  audioUrl?: string;
  audioPath?: string;
  generationKey?: string;
  error?: string;
  temperature: number;
  topP: number;
  repetitionPenalty: number;
}

export interface GenerationSettings {
  latency: 'normal' | 'balanced';
  streaming: boolean;
  chunkLength: number;
  seed?: number;
}

export interface Job {
  id: string;
  projectId: string;
  segmentId: string;
  kind: 'generate' | 'process' | 'export';
  status: JobStatus;
  progress: number;
  createdAt: string;
  error?: string;
}

export interface MediaAsset {
  id: string;
  projectId: string;
  sourceAssetId?: string;
  name: string;
  path: string;
  audioUrl?: string;
  kind: 'music' | 'effect' | 'reference' | 'output';
  size: number;
  durationMs?: number;
  startMs: number;
  visibleOnTimeline?: boolean;
  /** Offset into the source file after a left-edge trim. */
  sourceOffsetMs?: number;
  gain: number;
  muted: boolean;
  solo: boolean;
  locked?: boolean;
}

export interface ProcessingChain {
  enabled: boolean;
  preset: string;
  trim: { enabled: boolean; startMs: number; endMs?: number };
  normalize: { enabled: boolean; targetLufs: number };
  denoise: { enabled: boolean; strength: number };
  fade: { enabled: boolean; inMs: number; outMs: number };
  mix: { enabled: boolean; backgroundGain: number };
  format: 'wav' | 'mp3' | 'flac' | 'opus';
  sampleRate: 44100 | 48000;
  bitrate: number;
}

export interface Preferences {
  language: 'zh-CN' | 'en';
  theme: 'light' | 'dark';
  autoSave: boolean;
  exportDirectory: string;
  zoom: number;
}

export interface WorkspaceSnapshot {
  schemaVersion: 2;
  projects: Project[];
  voices: Voice[];
  roles: Role[];
  scripts: ScriptDocument[];
  segments: Segment[];
  jobs: Job[];
  media: MediaAsset[];
  apiProfiles: ApiProfile[];
  activeProjectId: string;
  activeSegmentId: string;
  activeProfileId: string;
  processing: ProcessingChain;
  generation: GenerationSettings;
  preferences: Preferences;
}

export type UpdateState =
  | { state: 'idle' | 'checking' | 'current' }
  | { state: 'available' | 'ready'; version: string }
  | { state: 'downloading'; progress: number }
  | { state: 'error'; message: string };

export interface DesktopBridge {
  isDesktop: boolean;
  loadWorkspace(): Promise<WorkspaceSnapshot | null>;
  saveWorkspace(snapshot: WorkspaceSnapshot): Promise<void>;
  getWorkspacePaths(): Promise<{ root: string; scripts: string; media: string; effects: string; voices: string; cache: string; exports: string }>;
  saveScript(input: { path?: string; name: string; content: string }): Promise<{ path: string; name: string; size: number }>;
  deleteWorkspaceFile(filePath: string): Promise<void>;
  moveWorkspaceFile(input: { path: string; to: 'media' | 'effects'; name?: string }): Promise<{ path: string; url?: string }>;
  importFiles(kind: 'script' | 'audio' | 'effect' | 'voice'): Promise<Array<{ path: string; name: string; size: number; text?: string; url?: string }>>;
  saveVoiceRecording(input: { name: string; data: ArrayBuffer; type: string }): Promise<{ path: string; name: string; size: number; url?: string }>;
  chooseExportPath(defaultName: string): Promise<string | null>;
  testConnection(profile: ApiProfile): Promise<{ latencyMs: number; version?: string }>;
  listVoices(profile: ApiProfile): Promise<string[]>;
  addReference(profile: ApiProfile, input: { id: string; text: string; audioPath: string }): Promise<void>;
  deleteReference(profile: ApiProfile, referenceId: string): Promise<void>;
  renameReference(profile: ApiProfile, oldId: string, newId: string): Promise<void>;
  generateSpeech(profile: ApiProfile, params: Record<string, unknown>): Promise<{ filename: string; url: string; path?: string; size: number; cached?: boolean; durationMs?: number }>;
  cacheStats(): Promise<{ entries: number; bytes: number }>;
  clearCache(): Promise<{ entries: number; bytes: number }>;
  processMedia(request: Record<string, unknown>): Promise<string>;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  installUpdate(): Promise<unknown>;
  onFfmpegProgress(listener: (progress: number) => void): () => void;
  onUpdateState(listener: (state: UpdateState) => void): () => void;
}

declare global {
  interface Window { desktop?: Omit<DesktopBridge, 'isDesktop'>; }
}
