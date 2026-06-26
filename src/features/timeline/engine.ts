import type { MediaAsset, Segment, WorkspaceSnapshot } from '../../types';
import { DEFAULT_MEDIA_DURATION_MS, isTimelineMediaClip } from '../library-utils';
import { isSegmentTimelineLocked } from './operations/selection';

export const TIMELINE_GAP_MS = 200;
export const TIMELINE_SNAP_MS = 50;

export type TimelineClipRef = { kind: 'segment' | 'media'; id: string };
export type TimelineTrackKind = 'voice' | 'music' | 'effect';
export type CollisionMode = 'append' | 'snap-forward' | 'ripple' | 'reject';

export type TimelineClipModel = TimelineClipRef & {
  projectId: string;
  trackId: string;
  trackKind: TimelineTrackKind;
  startMs: number;
  durationMs: number;
  locked: boolean;
};

export type PlacementResult = {
  accepted: boolean;
  startMs: number;
  pushedIds: string[];
  reason?: 'locked' | 'overlap' | 'missing-track' | 'missing-clip';
};

export function quantizeTimelineMs(value: number, stepMs = TIMELINE_SNAP_MS): number {
  return Math.max(0, Math.ceil(value / stepMs) * stepMs);
}

export function segmentTrackId(segment: Segment): string {
  return segment.trackId ?? segment.roleId;
}

export function mediaTrackId(asset: MediaAsset): string {
  return asset.id;
}

export function timelineClipModels(snapshot: WorkspaceSnapshot, projectId = snapshot.activeProjectId): TimelineClipModel[] {
  return [
    ...snapshot.segments
      .filter((segment) => segment.projectId === projectId)
      .map((segment) => ({
        kind: 'segment' as const,
        id: segment.id,
        projectId: segment.projectId,
        trackId: segmentTrackId(segment),
        trackKind: 'voice' as const,
        startMs: segment.startMs,
        durationMs: segment.durationMs,
        locked: isSegmentTimelineLocked(snapshot, segment),
      })),
    ...snapshot.media
      .filter((asset) => asset.projectId === projectId && isTimelineMediaClip(asset))
      .map((asset) => ({
        kind: 'media' as const,
        id: asset.id,
        projectId: asset.projectId,
        trackId: mediaTrackId(asset),
        trackKind: asset.kind === 'effect' ? 'effect' as const : 'music' as const,
        startMs: asset.startMs,
        durationMs: asset.durationMs ?? DEFAULT_MEDIA_DURATION_MS,
        locked: Boolean(asset.locked),
      })),
  ];
}

export function trackClips(snapshot: WorkspaceSnapshot, trackId: string, projectId = snapshot.activeProjectId, excludeIds = new Set<string>()): TimelineClipModel[] {
  return timelineClipModels(snapshot, projectId)
    .filter((clip) => clip.trackId === trackId && !excludeIds.has(clip.id))
    .sort((a, b) => a.startMs - b.startMs || a.id.localeCompare(b.id));
}

export function trackTailMs(snapshot: WorkspaceSnapshot, trackId: string, projectId = snapshot.activeProjectId, gapMs = TIMELINE_GAP_MS, excludeIds = new Set<string>()): number {
  return trackClips(snapshot, trackId, projectId, excludeIds).reduce((tail, clip) => Math.max(tail, clip.startMs + clip.durationMs + gapMs), 0);
}

export function resolveTrackPlacement(snapshot: WorkspaceSnapshot, input: {
  trackId: string;
  projectId?: string;
  desiredStartMs?: number;
  durationMs: number;
  mode?: CollisionMode;
  gapMs?: number;
  excludeIds?: Set<string>;
}): PlacementResult {
  const projectId = input.projectId ?? snapshot.activeProjectId;
  const gapMs = input.gapMs ?? TIMELINE_GAP_MS;
  const excludeIds = input.excludeIds ?? new Set<string>();
  const clips = trackClips(snapshot, input.trackId, projectId, excludeIds);
  const mode = input.mode ?? 'snap-forward';
  const desired = quantizeTimelineMs(input.desiredStartMs ?? 0);
  if (mode === 'append') return { accepted: true, startMs: trackTailMs(snapshot, input.trackId, projectId, gapMs, excludeIds), pushedIds: [] };

  let startMs = desired;
  const durationMs = Math.max(1, input.durationMs);
  const collides = (candidate: number) => clips.find((clip) => candidate < clip.startMs + clip.durationMs + gapMs && candidate + durationMs + gapMs > clip.startMs);
  let overlap = collides(startMs);
  if (!overlap) return { accepted: true, startMs, pushedIds: [] };
  if (mode === 'reject') return { accepted: false, startMs, pushedIds: [], reason: 'overlap' };
  if (mode === 'snap-forward') {
    const guard = clips.length + 1;
    for (let index = 0; overlap && index < guard; index += 1) {
      startMs = quantizeTimelineMs(overlap.startMs + overlap.durationMs + gapMs);
      overlap = collides(startMs);
    }
    return overlap ? { accepted: false, startMs, pushedIds: [], reason: 'overlap' } : { accepted: true, startMs, pushedIds: [] };
  }

  for (const clip of clips) {
    if (clip.startMs < startMs && startMs < clip.startMs + clip.durationMs + gapMs) {
      if (clip.locked) return { accepted: false, startMs, pushedIds: [], reason: 'locked' };
      startMs = quantizeTimelineMs(clip.startMs + clip.durationMs + gapMs);
    }
  }
  const pushedIds: string[] = [];
  let cursor = startMs + durationMs + gapMs;
  for (const clip of clips.filter((clip) => clip.startMs >= startMs).sort((a, b) => a.startMs - b.startMs || a.id.localeCompare(b.id))) {
    if (clip.startMs >= cursor) {
      cursor = clip.startMs + clip.durationMs + gapMs;
      continue;
    }
    if (clip.locked) return { accepted: false, startMs, pushedIds, reason: 'locked' };
    pushedIds.push(clip.id);
    cursor += clip.durationMs + gapMs;
  }
  return { accepted: true, startMs, pushedIds };
}

export function applyTrackPlacement(snapshot: WorkspaceSnapshot, clip: TimelineClipRef, input: {
  trackId?: string;
  desiredStartMs?: number;
  mode?: CollisionMode;
  gapMs?: number;
}): PlacementResult {
  const target = clip.kind === 'segment'
    ? snapshot.segments.find((segment) => segment.id === clip.id)
    : snapshot.media.find((asset) => asset.id === clip.id && isTimelineMediaClip(asset));
  if (!target) return { accepted: false, startMs: 0, pushedIds: [], reason: 'missing-clip' };
  const currentTrackId = clip.kind === 'segment' ? segmentTrackId(target as Segment) : mediaTrackId(target as MediaAsset);
  const trackId = input.trackId ?? currentTrackId;
  if (clip.kind === 'segment' && !snapshot.roles.some((role) => role.projectId === (target as Segment).projectId && role.id === trackId)) {
    return { accepted: false, startMs: target.startMs, pushedIds: [], reason: 'missing-track' };
  }
  if (clip.kind === 'media' && trackId !== currentTrackId) {
    return { accepted: false, startMs: target.startMs, pushedIds: [], reason: 'missing-track' };
  }
  const result = resolveTrackPlacement(snapshot, {
    trackId,
    projectId: target.projectId,
    desiredStartMs: input.desiredStartMs ?? target.startMs,
    durationMs: target.durationMs ?? DEFAULT_MEDIA_DURATION_MS,
    mode: input.mode,
    gapMs: input.gapMs,
    excludeIds: new Set([target.id]),
  });
  if (!result.accepted) return result;
  const deltaById = new Map<string, number>();
  let cursor = result.startMs + (target.durationMs ?? DEFAULT_MEDIA_DURATION_MS) + (input.gapMs ?? TIMELINE_GAP_MS);
  for (const pushed of trackClips(snapshot, trackId, target.projectId, new Set([target.id])).filter((item) => result.pushedIds.includes(item.id)).sort((a, b) => a.startMs - b.startMs)) {
    deltaById.set(pushed.id, Math.max(0, cursor - pushed.startMs));
    cursor = Math.max(cursor, pushed.startMs + (deltaById.get(pushed.id) ?? 0) + pushed.durationMs + (input.gapMs ?? TIMELINE_GAP_MS));
  }
  if (clip.kind === 'segment') (target as Segment).trackId = trackId;
  target.startMs = result.startMs;
  for (const [id, delta] of deltaById) {
    const segment = snapshot.segments.find((item) => item.id === id);
    if (segment) { segment.startMs += delta; continue; }
    const asset = snapshot.media.find((item) => item.id === id);
    if (asset) asset.startMs += delta;
  }
  return result;
}

export function pushTrackFollowersAfterResize(snapshot: WorkspaceSnapshot, clip: TimelineClipRef, gapMs = TIMELINE_GAP_MS): boolean {
  const target = clip.kind === 'segment'
    ? snapshot.segments.find((segment) => segment.id === clip.id)
    : snapshot.media.find((asset) => asset.id === clip.id && isTimelineMediaClip(asset));
  if (!target) return false;
  const trackId = clip.kind === 'segment' ? segmentTrackId(target as Segment) : mediaTrackId(target as MediaAsset);
  let cursor = target.startMs + (target.durationMs ?? DEFAULT_MEDIA_DURATION_MS) + gapMs;
  let blocked = false;
  for (const follower of trackClips(snapshot, trackId, target.projectId, new Set([target.id])).filter((item) => item.startMs >= target.startMs)) {
    if (follower.startMs < cursor) {
      if (follower.locked) blocked = true;
      else {
        const segment = snapshot.segments.find((item) => item.id === follower.id);
        if (segment) segment.startMs = cursor;
        else {
          const asset = snapshot.media.find((item) => item.id === follower.id);
          if (asset) asset.startMs = cursor;
        }
      }
    }
    cursor = Math.max(cursor, follower.startMs + follower.durationMs + gapMs);
  }
  return !blocked;
}
