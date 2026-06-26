import { safeJoinUrl } from './validation';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface ApiProfile {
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

const audioFormats = new Set(['wav', 'mp3', 'opus', 'pcm']);

function headers(profile: ApiProfile, json = false, accept = 'application/json'): Record<string, string> {
  return {
    Accept: accept,
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(profile.apiKey ? { Authorization: `Bearer ${profile.apiKey}` } : {}),
  };
}

async function request(profile: ApiProfile, path: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, Math.min(600_000, profile.timeoutMs || 120_000)));
  try {
    const response = await fetch(safeJoinUrl(profile.baseUrl, path), { ...init, signal: controller.signal });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${(await response.text()).slice(0, 240)}`);
    return response;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('Fish API request timed out');
    if (error instanceof TypeError && /fetch failed/i.test(error.message)) throw new Error(`无法连接 Fish API：${safeJoinUrl(profile.baseUrl, path)}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function testConnection(profile: ApiProfile): Promise<{ latencyMs: number; version?: string }> {
  const started = Date.now();
  const response = await request(profile, profile.healthPath, { headers: headers(profile) });
  const body = await response.text();
  let version: string | undefined;
  try { version = (JSON.parse(body) as { version?: string }).version; } catch { version = undefined; }
  return { latencyMs: Date.now() - started, version };
}

export async function listVoices(profile: ApiProfile): Promise<string[]> {
  const response = await request(profile, profile.voicesPath, { headers: headers(profile) });
  const data = await response.json() as { reference_ids?: string[]; voices?: Array<string | { id?: string; reference_id?: string }> } | string[];
  const values = Array.isArray(data) ? data.map(String) : data.reference_ids ?? (data.voices ?? []).map((voice) => typeof voice === 'string' ? voice : voice.reference_id ?? voice.id ?? '');
  return [...new Set(values.flatMap((value) => { const trimmed = value.trim(); return trimmed ? [trimmed] : []; }))];
}

export function normalizeTtsPayload(body: Record<string, unknown>): Record<string, unknown> {
  if (typeof body.text !== 'string' || !body.text.trim()) throw new Error('TTS text is required');
  const format = typeof body.format === 'string' ? body.format : 'wav';
  if (!audioFormats.has(format)) throw new Error(`Unsupported TTS audio format: ${format}`);
  const allowed = [
    'text', 'chunk_length', 'format', 'latency', 'references', 'reference_id', 'seed',
    'use_memory_cache', 'normalize', 'streaming', 'max_new_tokens', 'top_p',
    'repetition_penalty', 'temperature',
  ];
  const payload = Object.fromEntries(allowed.flatMap((key) => body[key] === undefined ? [] : [[key, body[key]]]));
  payload.text = body.text.trim();
  payload.format = format;
  if (payload.use_memory_cache === undefined) payload.use_memory_cache = 'on';
  return payload;
}

export async function generateSpeech(profile: ApiProfile, body: Record<string, unknown>): Promise<{ bytes: Buffer; format: string }> {
  const payload = normalizeTtsPayload(body);
  const format = String(payload.format);
  const response = await request(profile, profile.ttsPath, {
    method: 'POST',
    headers: headers(profile, true, 'audio/*, application/octet-stream'),
    body: JSON.stringify(payload),
  });
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('json') || contentType.startsWith('text/')) throw new Error(`Fish TTS returned ${contentType || 'a non-audio response'}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw new Error('Fish TTS returned empty audio');
  if (!hasAudioSignature(bytes, format)) throw new Error(`Fish TTS returned invalid ${format} audio`);
  return { bytes, format };
}

export function hasAudioSignature(bytes: Uint8Array, format: string): boolean {
  const prefix = Buffer.from(bytes.subarray(0, 4)).toString('ascii');
  return format === 'pcm'
    || (format === 'wav' && ['RIFF', 'RF64'].includes(prefix))
    || (format === 'opus' && prefix === 'OggS')
    || (format === 'mp3' && (prefix.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)));
}

function normalizeReferenceId(value: string): string {
  const id = value.trim();
  if (!id || id === '.' || id === '..' || /[\\/\0]/.test(id)) throw new Error('Invalid reference ID');
  return id;
}

export async function addReference(profile: ApiProfile, input: { id: string; text: string; audioPath: string }): Promise<void> {
  if (!input.audioPath) throw new Error('Reference audio is required');
  const form = new FormData();
  form.append('id', normalizeReferenceId(input.id));
  form.append('text', input.text.trim());
  form.append('audio', new Blob([await fs.readFile(input.audioPath)]), path.basename(input.audioPath));
  await request(profile, profile.addVoicePath, { method: 'POST', headers: headers(profile), body: form });
}

export async function deleteReference(profile: ApiProfile, referenceId: string): Promise<void> {
  await request(profile, profile.deleteVoicePath, {
    method: 'DELETE', headers: headers(profile, true), body: JSON.stringify({ reference_id: normalizeReferenceId(referenceId) }),
  });
}

export async function renameReference(profile: ApiProfile, oldId: string, newId: string): Promise<void> {
  await request(profile, profile.updateVoicePath, {
    method: 'POST', headers: headers(profile, true), body: JSON.stringify({ old_reference_id: normalizeReferenceId(oldId), new_reference_id: normalizeReferenceId(newId) }),
  });
}
