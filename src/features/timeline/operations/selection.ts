import type { Segment, WorkspaceSnapshot } from '../../../types';
import { segmentTrackId } from '../engine';

export type TimelineSelection = { kind: 'segment' | 'media'; id: string };

export function isSelectionLocked(snapshot: WorkspaceSnapshot, selection: TimelineSelection): boolean {
  if (selection.kind === 'media') return Boolean(snapshot.media.find((item) => item.id === selection.id)?.locked);
  return isSegmentTimelineLocked(snapshot, selection.id);
}

export function isSegmentTimelineLocked(snapshot: WorkspaceSnapshot, segmentOrId: Segment | string): boolean {
  const segment = typeof segmentOrId === 'string' ? snapshot.segments.find((item) => item.id === segmentOrId) : segmentOrId;
  const role = segment ? snapshot.roles.find((item) => item.id === segmentTrackId(segment)) : undefined;
  return Boolean(segment?.locked || role?.locked);
}

export function syncTimelineSelectionWithActiveSegment(selection: TimelineSelection[], activeSegmentId?: string): TimelineSelection[] {
  if (!activeSegmentId) return selection;
  if (selection.some((item) => item.kind === 'segment' && item.id === activeSegmentId)) return selection;
  return selection.length <= 1 ? [{ kind: 'segment', id: activeSegmentId }] : selection;
}
