import type { WorkspaceSnapshot } from '../../types';
import { quantizeTimelineMs, segmentTrackId } from './engine';
import { trimEnd, trimStart, type HitPart, type TimelineClipKind } from './geometry';

export interface TimelineGesture {
  id: string;
  clipKind: TimelineClipKind;
  part: HitPart;
  originX: number;
  startMs: number;
  durationMs: number;
  sourceOffsetMs: number;
  frozenDurationMs: number;
  frozenWidth: number;
  before: WorkspaceSnapshot;
}

export interface GestureMove {
  x: number;
  targetRoleId?: string;
  playheadMs: number;
}

export function beginTimelineGesture(
  snapshot: WorkspaceSnapshot,
  clip: { id: string; kind: TimelineClipKind; startMs: number; durationMs: number },
  part: HitPart,
  originX: number,
  durationMs: number,
  width: number,
): TimelineGesture {
  const source = clip.kind === 'segment'
    ? snapshot.segments.find((item) => item.id === clip.id)
    : snapshot.media.find((item) => item.id === clip.id);
  return {
    id: clip.id,
    clipKind: clip.kind,
    part,
    originX,
    startMs: clip.startMs,
    durationMs: clip.durationMs,
    sourceOffsetMs: source?.sourceOffsetMs ?? 0,
    frozenDurationMs: Math.max(1, durationMs),
    frozenWidth: Math.max(1, width),
    before: structuredClone(snapshot),
  };
}

export function reduceTimelineGesture(current: WorkspaceSnapshot, gesture: TimelineGesture, move: GestureMove) {
  const next = structuredClone(current);
  const deltaMs = ((move.x - gesture.originX) / gesture.frozenWidth) * gesture.frozenDurationMs;
  const roundedDelta = Math.round(deltaMs / 50) * 50;
  const target = gesture.clipKind === 'segment'
    ? next.segments.find((item) => item.id === gesture.id)
    : next.media.find((item) => item.id === gesture.id);
  if (!target) return next;
  if (gesture.clipKind === 'segment') {
    const role = next.roles.find((item) => item.id === segmentTrackId(target as typeof next.segments[number]));
    if (('locked' in target && target.locked) || role?.locked) return next;
  } else if ('locked' in target && target.locked) return next;
  if (gesture.part === 'start') {
    const trimmed = trimStart(gesture.startMs, gesture.durationMs, roundedDelta);
    target.startMs = trimmed.startMs;
    target.durationMs = trimmed.durationMs;
    target.sourceOffsetMs = Math.max(0, gesture.sourceOffsetMs + trimmed.startMs - gesture.startMs);
  } else if (gesture.part === 'end') {
    target.durationMs = trimEnd(gesture.durationMs, roundedDelta);
  } else {
    target.startMs = quantizeTimelineMs(gesture.startMs + deltaMs);
  }
  if (gesture.clipKind === 'segment' && move.targetRoleId) {
    const segment = next.segments.find((item) => item.id === gesture.id);
    const role = next.roles.find((item) => item.id === move.targetRoleId);
    if (segment && role && segmentTrackId(segment) !== role.id) segment.trackId = role.id;
  }
  return next;
}

export const cancelTimelineGesture = (gesture: TimelineGesture) => structuredClone(gesture.before);
