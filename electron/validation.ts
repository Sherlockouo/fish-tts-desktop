import path from 'node:path';
import { createHash } from 'node:crypto';

export interface ProcessingRequest {
  inputPath?: string;
  outputPath: string;
  durationMs?: number;
  timelineInputs?: Array<{ path: string; startMs: number; durationMs?: number; sourceOffsetMs?: number; gain: number }>;
  trim?: { enabled: boolean; startMs: number; endMs?: number };
  normalize?: { enabled: boolean; targetLufs: number };
  denoise?: { enabled: boolean; strength: number };
  fade?: { enabled: boolean; inMs: number; outMs: number };
  mixInputs?: string[];
  mixGain?: number;
  format: 'wav' | 'mp3' | 'flac' | 'opus';
  sampleRate: 44100 | 48000;
  bitrate: number;
}

export function normalizeBaseUrl(value: string): string {
  const url = new URL(value.trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('API URL must use HTTP or HTTPS');
  url.pathname = url.pathname.replace(/\/+$/, '');
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

export function safeJoinUrl(baseUrl: string, endpoint: string): string {
  const base = normalizeBaseUrl(baseUrl);
  return `${base}/${endpoint.replace(/^\/+/, '')}`;
}

export function assertMediaPath(root: string, candidate: string): string {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(candidate);
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error('Media path is outside the workspace');
  }
  return resolved;
}

export function buildFfmpegArgs(request: ProcessingRequest): string[] {
  if (!request.outputPath || (!request.inputPath && !request.timelineInputs?.length)) throw new Error('Input and output paths are required');
  const args = ['-y'];
  const filters: string[] = [];
  if (request.denoise?.enabled) filters.push(`afftdn=nr=${Math.max(1, Math.min(30, request.denoise.strength))}`);
  if (request.normalize?.enabled) filters.push(`loudnorm=I=${Math.max(-30, Math.min(-5, request.normalize.targetLufs))}:TP=-1.5:LRA=11`);
  if (request.fade?.enabled) {
    if (request.fade.inMs > 0) filters.push(`afade=t=in:st=0:d=${(request.fade.inMs / 1000).toFixed(3)}`);
    const endMs = request.durationMs ?? request.trim?.endMs;
    if (request.fade.outMs > 0 && endMs) filters.push(`afade=t=out:st=${Math.max(0, endMs - request.fade.outMs) / 1000}:d=${(request.fade.outMs / 1000).toFixed(3)}`);
  }

  if (request.timelineInputs?.length) {
    request.timelineInputs.forEach((input) => args.push('-i', input.path));
    const graph = request.timelineInputs.map((input, index) => {
      const trim = `atrim=start=${Math.max(0, input.sourceOffsetMs ?? 0) / 1000}${input.durationMs ? `:duration=${input.durationMs / 1000}` : ''}`;
      return `[${index}:a]${trim},asetpts=PTS-STARTPTS,adelay=${Math.max(0, Math.round(input.startMs))}:all=1,volume=${Math.max(0, Math.min(4, input.gain))}[t${index}]`;
    });
    graph.push(`${request.timelineInputs.map((_input, index) => `[t${index}]`).join('')}amix=inputs=${request.timelineInputs.length}:duration=longest:normalize=0[mixed]`);
    const mixedLabel = request.durationMs ? 'padded' : 'mixed';
    if (request.durationMs) graph.push(`[mixed]apad=whole_dur=${(request.durationMs / 1000).toFixed(3)}[padded]`);
    graph.push(filters.length ? `[${mixedLabel}]${filters.join(',')}[out]` : `[${mixedLabel}]anull[out]`);
    args.push('-filter_complex', graph.join(';'), '-map', '[out]');
  } else {
  if (request.trim?.enabled) {
    if (request.trim.startMs < 0) throw new Error('Trim start must be positive');
    args.push('-ss', (request.trim.startMs / 1000).toFixed(3));
    if (request.trim.endMs != null) {
      if (request.trim.endMs <= request.trim.startMs) throw new Error('Trim end must be after start');
      args.push('-to', (request.trim.endMs / 1000).toFixed(3));
    }
  }
  args.push('-i', request.inputPath!);
  for (const mixInput of request.mixInputs ?? []) args.push('-i', mixInput);
  if (request.mixInputs?.length) {
    const graph = [`[0:a]${filters.length ? filters.join(',') : 'anull'}[voice]`];
    const labels = ['[voice]'];
    request.mixInputs.forEach((_input, index) => {
      const label = `bg${index}`;
      graph.push(`[${index + 1}:a]volume=${Math.max(0, Math.min(1, request.mixGain ?? 0.22))}[${label}]`);
      labels.push(`[${label}]`);
    });
    graph.push(`${labels.join('')}amix=inputs=${labels.length}:duration=first:dropout_transition=2`);
    args.push('-filter_complex', graph.join(';'));
  } else if (filters.length) {
    args.push('-af', filters.join(','));
  }
  }
  args.push('-ar', String(request.sampleRate));
  if (request.format === 'mp3' || request.format === 'opus') args.push('-b:a', `${request.bitrate}k`);
  if (request.durationMs) args.push('-t', (request.durationMs / 1000).toFixed(3));
  args.push(request.outputPath);
  return args;
}

export function createTtsCacheKey(profile: { baseUrl: string; model: string; ttsPath?: string }, params: Record<string, unknown>): string {
  const canonical = JSON.stringify({
    baseUrl: normalizeBaseUrl(profile.baseUrl), endpoint: profile.ttsPath ?? '/v1/tts', model: profile.model,
    voice: params.reference_id ?? '', text: params.text ?? '',
    format: params.format ?? 'wav', temperature: params.temperature ?? 0.8,
    topP: params.top_p ?? 0.8, repetitionPenalty: params.repetition_penalty ?? 1.1,
    chunkLength: params.chunk_length ?? 200, latency: params.latency ?? 'normal', seed: params.seed ?? null,
    normalize: params.normalize ?? true, streaming: params.streaming ?? false,
    memoryCache: params.use_memory_cache ?? 'on', maxNewTokens: params.max_new_tokens ?? 1024,
    references: params.references ?? [],
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function assertWorkspacePayload(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object') throw new Error('Workspace payload must be an object');
  const workspace = value as Record<string, unknown>;
  if (workspace.schemaVersion !== 2) throw new Error('Unsupported workspace schema');
  for (const key of ['projects', 'voices', 'roles', 'scripts', 'segments', 'jobs', 'media', 'apiProfiles']) {
    if (!Array.isArray(workspace[key])) throw new Error(`Workspace ${key} must be an array`);
    const ids = new Set<string>();
    for (const item of workspace[key]) {
      if (!item || typeof item !== 'object' || typeof (item as { id?: unknown }).id !== 'string') throw new Error(`Workspace ${key} contains an invalid entity`);
      const id = (item as { id: string }).id;
      if (!id || ids.has(id)) throw new Error(`Workspace ${key} contains a missing or duplicate ID`);
      ids.add(id);
    }
  }
  const ids = (key: string) => new Set((workspace[key] as Array<{ id: string }>).map((item) => item.id));
  const projects = ids('projects'); const voices = ids('voices'); const roles = ids('roles'); const segments = ids('segments'); const profiles = ids('apiProfiles');
  if (!projects.has(String(workspace.activeProjectId)) || !profiles.has(String(workspace.activeProfileId))) throw new Error('Workspace active selection is invalid');
  for (const role of workspace.roles as Array<{ projectId?: string; voiceId?: string }>) if (!projects.has(String(role.projectId)) || !voices.has(String(role.voiceId))) throw new Error('Workspace role reference is invalid');
  for (const segment of workspace.segments as Array<{ projectId?: string; roleId?: string; voiceId?: string }>) if (!projects.has(String(segment.projectId)) || !roles.has(String(segment.roleId)) || !voices.has(String(segment.voiceId))) throw new Error('Workspace segment reference is invalid');
  for (const key of ['scripts', 'media', 'jobs']) for (const item of workspace[key] as Array<{ projectId?: string }>) if (!projects.has(String(item.projectId))) throw new Error(`Workspace ${key} project reference is invalid`);
  for (const job of workspace.jobs as Array<{ segmentId?: string }>) if (job.segmentId && !segments.has(job.segmentId)) throw new Error('Workspace job segment reference is invalid');
}
