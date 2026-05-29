/**
 * TTS API Client — Fish Speech API 1.5.0
 * Runs in renderer process via fetch (contextIsolation + sandbox: false allows this)
 */

export const TTS_BASE_URL = 'http://192.168.1.246:8080';

export interface TTSParams {
  text: string;
  format: 'wav' | 'mp3' | 'pcm' | 'opus';
  reference_id?: string;
  latency: 'normal' | 'balanced';
  seed?: number;
  normalize: boolean;
  streaming: boolean;
  chunk_length: number;
  max_new_tokens?: number;
  use_memory_cache: 'on' | 'off';
}

export interface VoiceListResponse {
  success: boolean;
  reference_ids: string[];
  message: string;
}

/**
 * List all reference voices
 */
export async function listVoices(): Promise<string[]> {
  const res = await fetch(`${TTS_BASE_URL}/v1/references/list`, {
    headers: { 'Accept': 'application/json' },
  });
  if (!res.ok) throw new Error(`Failed to list voices: ${res.status}`);
  const data: VoiceListResponse = await res.json();
  return data.reference_ids;
}

/**
 * Add a new reference voice (multipart upload)
 */
export async function addVoice(id: string, audioFile: File, text: string): Promise<void> {
  const formData = new FormData();
  formData.append('id', id);
  formData.append('audio', audioFile);
  formData.append('text', text);

  const res = await fetch(`${TTS_BASE_URL}/v1/references/add`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to add voice: ${res.status} - ${errText}`);
  }
}

/**
 * Delete a reference voice
 */
export async function deleteVoice(referenceId: string): Promise<void> {
  const res = await fetch(`${TTS_BASE_URL}/v1/references/delete`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ reference_id: referenceId }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to delete voice: ${res.status} - ${errText}`);
  }
}

/**
 * Rename a reference voice
 */
export async function renameVoice(oldId: string, newId: string): Promise<void> {
  const res = await fetch(`${TTS_BASE_URL}/v1/references/update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ old_reference_id: oldId, new_reference_id: newId }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to rename voice: ${res.status} - ${errText}`);
  }
}

/**
 * Generate TTS audio — returns raw audio bytes as ArrayBuffer
 */
export async function generateTTS(params: TTSParams): Promise<ArrayBuffer> {
  const res = await fetch(`${TTS_BASE_URL}/v1/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`TTS failed: ${res.status} - ${errText}`);
  }
  return res.arrayBuffer();
}
