import type { ApiProfile, GenerationSettings, Job, MediaAsset, Role, Segment } from '../types';

export const DEFAULT_MEDIA_DURATION_MS = 30000;

export function scriptLines(text: string): string[] {
  return text.split(/\r?\n+/).flatMap((line) => { const trimmed = line.trim(); return trimmed ? [trimmed] : []; });
}

export function roleDeletionFallback(roles: Role[], projectId: string, deletedRoleId: string): Role | undefined {
  return roles.find((role) => role.projectId === projectId && role.id !== deletedRoleId);
}

export function remapDeletedRole(segments: Segment[], deletedRoleId: string, fallback: Role): void {
  for (const segment of segments) {
    if (segment.roleId === deletedRoleId) {
      segment.roleId = fallback.id;
    }
    if ((segment.trackId ?? segment.roleId) === deletedRoleId) {
      segment.trackId = fallback.id;
    }
  }
}

export function projectAssets(media: MediaAsset[], projectId: string, effects: boolean): MediaAsset[] {
  return media.filter((asset) => isSourceAsset(asset) && asset.projectId === projectId && (asset.kind === 'effect') === effects);
}

export function isSourceAsset(asset: MediaAsset): boolean {
  return !asset.sourceAssetId;
}

export function isTimelineMediaClip(asset: MediaAsset): boolean {
  return Boolean(asset.sourceAssetId) && ['music', 'effect'].includes(asset.kind) && asset.visibleOnTimeline !== false;
}

export function withoutSegmentJobs(jobs: Job[], segmentIds: Set<string>): Job[] {
  return jobs.filter((job) => !segmentIds.has(job.segmentId));
}

export function assetStorageTarget(kind: MediaAsset['kind']): 'media' | 'effects' {
  return kind === 'effect' ? 'effects' : 'media';
}

export function invalidateSegmentGeneration(segment: Segment): void {
  segment.status = 'draft';
  segment.audioUrl = undefined;
  segment.audioPath = undefined;
  segment.generationKey = undefined;
  segment.error = undefined;
}

export function segmentGenerationKey(profile: ApiProfile, generation: GenerationSettings, segment: Segment, providerId: string): string {
  return JSON.stringify({
    baseUrl: profile.baseUrl.replace(/\/+$/, ''),
    endpoint: profile.ttsPath,
    model: profile.model,
    text: segment.text,
    reference_id: providerId,
    format: 'wav',
    normalize: true,
    streaming: generation.streaming,
    latency: generation.latency,
    chunk_length: generation.chunkLength,
    seed: generation.seed ?? null,
    temperature: segment.temperature,
    top_p: segment.topP,
    repetition_penalty: segment.repetitionPenalty,
  });
}

export function generationFieldsChanged(values: Partial<Segment>): boolean {
  return ['text', 'voiceId', 'temperature', 'topP', 'repetitionPenalty'].some((key) => key in values);
}
