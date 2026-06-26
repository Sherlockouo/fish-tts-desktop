import type { Segment, Voice, Role } from '../../types';
import { invalidateSegmentGeneration } from '../library-utils';

export function mergeServerVoices(existing: Voice[], referenceIds: string[], makeId: () => string): Voice[] {
  const byProviderId = new Map(existing.map((voice) => [voice.providerId, voice]));
  const serverIds = new Set(referenceIds);
  const local = existing.map((voice) => {
    if (serverIds.has(voice.providerId)) return { ...voice, tags: [...new Set([...voice.tags, '服务端'])] };
    if (!voice.tags.includes('服务端')) return voice;
    const tags = voice.tags.filter((tag) => tag !== '服务端');
    return { ...voice, tags: tags.length ? tags : ['本地'] };
  });
  const added = referenceIds.filter((referenceId) => !byProviderId.has(referenceId)).map((referenceId) => ({
    id: makeId(), name: referenceId, providerId: referenceId, language: '未知', description: '从 Fish TTS 服务端同步', tags: ['服务端'],
  }));
  return [...local, ...added];
}

export function remapDeletedVoice(roles: Role[], segments: Segment[], deletedVoiceId: string, fallbackVoiceId: string): void {
  for (const role of roles) if (role.voiceId === deletedVoiceId) role.voiceId = fallbackVoiceId;
  for (const segment of segments) if (segment.voiceId === deletedVoiceId) { segment.voiceId = fallbackVoiceId; invalidateSegmentGeneration(segment); }
}
