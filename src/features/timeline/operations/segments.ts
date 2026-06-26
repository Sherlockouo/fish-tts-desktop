import type { Segment, WorkspaceSnapshot } from '../../../types';
import { invalidateSegmentGeneration } from '../../library-utils';
import { applyTrackPlacement, pushTrackFollowersAfterResize, resolveTrackPlacement, segmentTrackId } from '../engine';
import { MIN_CLIP_MS } from '../geometry';
import { isSegmentTimelineLocked, isSelectionLocked } from './selection';

const DEFAULT_SEGMENT_PARAMS = { temperature: 0.8, topP: 0.8, repetitionPenalty: 1.1 };

export function estimateSegmentDuration(text: string, minimumMs = 2600): number {
  return Math.max(minimumMs, text.trim().length * 180);
}

export function projectSegmentsByIndex(snapshot: WorkspaceSnapshot, projectId = snapshot.activeProjectId): Segment[] {
  return snapshot.segments.filter((segment) => segment.projectId === projectId).sort((a, b) => a.index - b.index || a.startMs - b.startMs);
}

export function reindexProjectSegments(snapshot: WorkspaceSnapshot, projectId = snapshot.activeProjectId): void {
  projectSegmentsByIndex(snapshot, projectId).forEach((segment, index) => { segment.index = index + 1; });
}

export function insertDraftSegment(snapshot: WorkspaceSnapshot, input: {
  makeId: () => string;
  projectId?: string;
  index?: number;
  startMs?: number;
  durationMs?: number;
  text?: string;
  roleId?: string;
  trackId?: string;
  voiceId?: string;
  sourceSegmentId?: string;
  placement?: 'append' | 'snap-forward' | 'ripple';
}): Segment | null {
  const projectId = input.projectId ?? snapshot.activeProjectId;
  const ordered = projectSegmentsByIndex(snapshot, projectId);
  const source = input.sourceSegmentId ? snapshot.segments.find((segment) => segment.id === input.sourceSegmentId) : snapshot.segments.find((segment) => segment.id === snapshot.activeSegmentId);
  const role = snapshot.roles.find((item) => item.id === input.roleId)
    ?? snapshot.roles.find((item) => item.id === source?.roleId)
    ?? snapshot.roles.find((item) => item.projectId === projectId);
  if (!role) return null;
  const trackId = input.trackId
    ?? (source ? segmentTrackId(source) : undefined)
    ?? role.id;
  const trackRole = snapshot.roles.find((item) => item.projectId === projectId && item.id === trackId);
  if (!trackRole) return null;
  const index = input.index ?? (source ? source.index + 1 : ordered.length + 1);
  snapshot.segments.filter((segment) => segment.projectId === projectId && segment.index >= index).forEach((segment) => { segment.index += 1; });
  const text = input.text ?? '输入新的台词片段…';
  const durationMs = input.durationMs ?? estimateSegmentDuration(text);
  const placement = resolveTrackPlacement(snapshot, {
    trackId: trackRole.id,
    projectId,
    desiredStartMs: input.startMs,
    durationMs,
    mode: input.placement ?? (input.startMs === undefined ? 'append' : 'snap-forward'),
  });
  if (!placement.accepted) return null;
  const segment: Segment = {
    id: input.makeId(),
    projectId,
    index,
    text,
    roleId: role.id,
    trackId: trackRole.id,
    voiceId: input.voiceId ?? source?.voiceId ?? role.voiceId,
    startMs: placement.startMs,
    durationMs,
    status: 'draft',
    temperature: source?.temperature ?? DEFAULT_SEGMENT_PARAMS.temperature,
    topP: source?.topP ?? DEFAULT_SEGMENT_PARAMS.topP,
    repetitionPenalty: source?.repetitionPenalty ?? DEFAULT_SEGMENT_PARAMS.repetitionPenalty,
  };
  snapshot.segments.push(segment);
  if (input.placement === 'ripple') rippleInsertSegment(snapshot, segment.id);
  snapshot.activeSegmentId = segment.id;
  return segment;
}

export function insertSegmentAtPlayhead(snapshot: WorkspaceSnapshot, playheadMs: number, makeId: () => string, sourceSegmentId?: string): Segment | null {
  const ordered = projectSegmentsByIndex(snapshot);
  const insertAt = ordered.findIndex((segment) => segment.startMs >= playheadMs);
  return insertDraftSegment(snapshot, {
    makeId,
    sourceSegmentId,
    index: insertAt < 0 ? ordered.length + 1 : ordered[insertAt].index,
    startMs: Math.max(0, playheadMs),
    durationMs: 3200,
    placement: 'append',
  });
}

export function replaceProjectSegmentsFromLines(snapshot: WorkspaceSnapshot, projectId: string, lines: string[], makeId: () => string, gapMs = 200): Segment[] {
  const role = snapshot.roles.find((item) => item.projectId === projectId);
  if (!role) return [];
  const replacedIds = new Set(snapshot.segments.filter((segment) => segment.projectId === projectId).map((segment) => segment.id));
  snapshot.segments = snapshot.segments.filter((segment) => segment.projectId !== projectId);
  snapshot.jobs = snapshot.jobs.filter((job) => !replacedIds.has(job.segmentId));
  const created: Segment[] = [];
  let startMs = 0;
  for (const [index, text] of lines.entries()) {
    const durationMs = estimateSegmentDuration(text, 1800);
    const segment: Segment = {
      id: makeId(),
      projectId,
      index: index + 1,
      text,
      roleId: role.id,
      trackId: role.id,
      voiceId: role.voiceId,
      startMs,
      durationMs,
      status: 'draft',
      ...DEFAULT_SEGMENT_PARAMS,
    };
    snapshot.segments.push(segment);
    created.push(segment);
    startMs += durationMs + gapMs;
  }
  snapshot.activeSegmentId = created[0]?.id ?? '';
  return created;
}

export function appendProjectSegmentsFromLines(snapshot: WorkspaceSnapshot, projectId: string, lines: string[], makeId: () => string): Segment[] {
  const role = snapshot.roles.find((item) => item.projectId === projectId);
  if (!role) return [];
  const created: Segment[] = [];
  for (const text of lines) {
    const segment = insertDraftSegment(snapshot, {
      makeId,
      projectId,
      index: projectSegmentsByIndex(snapshot, projectId).length + 1,
      text,
      roleId: role.id,
      trackId: role.id,
      voiceId: role.voiceId,
      durationMs: estimateSegmentDuration(text),
      placement: 'append',
    });
    if (segment) created.push(segment);
  }
  packSegmentsByIndex(snapshot, projectId);
  if (created[0]) snapshot.activeSegmentId = created[0].id;
  return created;
}

export function splitSegmentAt(snapshot: WorkspaceSnapshot, segmentId: string, atMs: number, makeId: () => string): boolean {
  const segment = snapshot.segments.find((item) => item.id === segmentId);
  if (!segment || isSelectionLocked(snapshot, { kind: 'segment', id: segmentId })) return false;
  const offsetMs = Math.round(atMs - segment.startMs);
  if (offsetMs < MIN_CLIP_MS || segment.durationMs - offsetMs < MIN_CLIP_MS) return false;
  const tail = structuredClone(segment);
  tail.id = makeId();
  tail.index = segment.index + 1;
  tail.startMs = segment.startMs + offsetMs;
  tail.durationMs = segment.durationMs - offsetMs;
  tail.sourceOffsetMs = (segment.sourceOffsetMs ?? 0) + offsetMs;
  segment.durationMs = offsetMs;
  snapshot.segments
    .filter((item) => item.projectId === segment.projectId && item.index > segment.index)
    .forEach((item) => { item.index += 1; });
  snapshot.segments.push(tail);
  applyTrackPlacement(snapshot, { kind: 'segment', id: tail.id }, { trackId: segmentTrackId(tail), desiredStartMs: tail.startMs, mode: 'snap-forward' });
  snapshot.activeSegmentId = tail.id;
  return true;
}

export function splitSegmentText(snapshot: WorkspaceSnapshot, segmentId: string, makeId: () => string): boolean {
  const segment = snapshot.segments.find((item) => item.id === segmentId);
  if (!segment || isSelectionLocked(snapshot, { kind: 'segment', id: segmentId }) || segment.text.length < 4) return false;
  const pivot = Math.floor(segment.text.length / 2);
  const breakpoint = segment.text.indexOf('，', pivot) + 1 || segment.text.indexOf('。', pivot) + 1 || pivot;
  const firstText = segment.text.slice(0, breakpoint).trim();
  const secondText = segment.text.slice(breakpoint).trim();
  if (!firstText || !secondText) return false;
  const originalDuration = segment.durationMs;
  const headDuration = Math.max(MIN_CLIP_MS, Math.round(originalDuration * 0.55));
  const tailDuration = Math.max(MIN_CLIP_MS, originalDuration - headDuration);
  const tail = structuredClone(segment);
  tail.id = makeId();
  tail.text = secondText;
  tail.index = segment.index + 1;
  tail.startMs = segment.startMs + headDuration + 200;
  tail.durationMs = tailDuration;
  tail.sourceOffsetMs = undefined;
  invalidateSegmentGeneration(tail);
  segment.text = firstText;
  segment.durationMs = headDuration;
  invalidateSegmentGeneration(segment);
  snapshot.segments.filter((item) => item.projectId === segment.projectId && item.index > segment.index).forEach((item) => { item.index += 1; });
  snapshot.segments.push(tail);
  snapshot.activeSegmentId = tail.id;
  return true;
}

export function mergeSegmentWithNext(snapshot: WorkspaceSnapshot, segmentId: string): boolean {
  const current = snapshot.segments.find((segment) => segment.id === segmentId);
  if (!current || isSelectionLocked(snapshot, { kind: 'segment', id: segmentId })) return false;
  const next = projectSegmentsByIndex(snapshot, current.projectId).find((segment) => segment.index === current.index + 1);
  if (!next || isSelectionLocked(snapshot, { kind: 'segment', id: next.id })) return false;
  current.text = `${current.text}\n${next.text}`;
  current.durationMs = Math.max(current.durationMs, next.startMs + next.durationMs - current.startMs);
  invalidateSegmentGeneration(current);
  snapshot.segments = snapshot.segments.filter((segment) => segment.id !== next.id);
  snapshot.jobs = snapshot.jobs.filter((job) => job.segmentId !== next.id);
  reindexProjectSegments(snapshot, current.projectId);
  snapshot.activeSegmentId = current.id;
  return true;
}

export function duplicateSegmentAfter(snapshot: WorkspaceSnapshot, segmentId: string, makeId: () => string, gapMs = 200): Segment | null {
  const current = snapshot.segments.find((segment) => segment.id === segmentId);
  if (!current || isSelectionLocked(snapshot, { kind: 'segment', id: segmentId })) return null;
  const copy = structuredClone(current);
  copy.id = makeId();
  copy.index = current.index + 1;
  copy.startMs = current.startMs + current.durationMs + gapMs;
  copy.sourceOffsetMs = undefined;
  invalidateSegmentGeneration(copy);
  snapshot.segments.filter((segment) => segment.projectId === current.projectId && segment.index > current.index).forEach((segment) => { segment.index += 1; });
  snapshot.segments.push(copy);
  applyTrackPlacement(snapshot, { kind: 'segment', id: copy.id }, { trackId: segmentTrackId(copy), desiredStartMs: copy.startMs, mode: 'snap-forward' });
  snapshot.activeSegmentId = copy.id;
  return copy;
}

export function insertSilenceAfter(snapshot: WorkspaceSnapshot, segmentId: string, makeId: () => string, durationMs = 1000): Segment | null {
  const current = snapshot.segments.find((segment) => segment.id === segmentId);
  if (!current || isSelectionLocked(snapshot, { kind: 'segment', id: segmentId })) return null;
  const segment = insertDraftSegment(snapshot, {
    makeId,
    projectId: current.projectId,
    index: current.index + 1,
    startMs: current.startMs + current.durationMs + 200,
    durationMs,
    text: `（静音 ${(durationMs / 1000).toFixed(1).replace(/\.0$/, '')} 秒）`,
    roleId: current.roleId,
    trackId: segmentTrackId(current),
    voiceId: current.voiceId,
    sourceSegmentId: current.id,
    placement: 'snap-forward',
  });
  if (segment) segment.status = 'ready';
  return segment;
}

export function rippleInsertSegment(snapshot: WorkspaceSnapshot, insertedId: string): void {
  const inserted = snapshot.segments.find((segment) => segment.id === insertedId);
  if (!inserted) return;
  applyTrackPlacement(snapshot, { kind: 'segment', id: inserted.id }, { trackId: segmentTrackId(inserted), desiredStartMs: inserted.startMs, mode: 'ripple' });
}

export function packSegmentsByIndex(snapshot: WorkspaceSnapshot, projectId: string, gapMs = 200): void {
  const cursors = new Map<string, number>();
  snapshot.segments
    .filter((segment) => segment.projectId === projectId)
    .sort((a, b) => a.index - b.index)
    .forEach((segment) => {
      const trackId = segmentTrackId(segment);
      const cursor = cursors.get(trackId) ?? 0;
      if (!isSegmentTimelineLocked(snapshot, segment)) segment.startMs = cursor;
      cursors.set(trackId, Math.max(cursor, segment.startMs + segment.durationMs + gapMs));
    });
}

export function findSegmentOverlaps(snapshot: WorkspaceSnapshot, projectId = snapshot.activeProjectId): Array<{ leftId: string; rightId: string }> {
  const byTrack = new Map<string, Segment[]>();
  for (const segment of snapshot.segments.filter((item) => item.projectId === projectId)) {
    const trackId = segmentTrackId(segment);
    byTrack.set(trackId, [...(byTrack.get(trackId) ?? []), segment]);
  }
  return [...byTrack.values()].flatMap((trackSegments) => {
    const ordered = trackSegments.sort((a, b) => a.startMs - b.startMs || a.index - b.index);
    return ordered.slice(1).flatMap((segment, index) => {
      const previous = ordered[index];
      return previous.startMs + previous.durationMs > segment.startMs ? [{ leftId: previous.id, rightId: segment.id }] : [];
    });
  });
}

export function setSegmentDurationAndPushFollowers(snapshot: WorkspaceSnapshot, segmentId: string, durationMs: number, gapMs = 200): boolean {
  const target = snapshot.segments.find((segment) => segment.id === segmentId);
  if (!target) return false;
  target.durationMs = Math.max(MIN_CLIP_MS, Math.round(durationMs));
  return pushTrackFollowersAfterResize(snapshot, { kind: 'segment', id: target.id }, gapMs);
}

export function invalidateRoleSegments(snapshot: WorkspaceSnapshot, roleId: string): void {
  snapshot.segments.filter((segment) => segment.roleId === roleId).forEach(invalidateSegmentGeneration);
}
