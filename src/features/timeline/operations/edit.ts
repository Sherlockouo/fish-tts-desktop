import type { MediaAsset, Segment, WorkspaceSnapshot } from '../../../types';
import { invalidateSegmentGeneration, isTimelineMediaClip } from '../../library-utils';
import { applyTrackPlacement, segmentTrackId } from '../engine';
import { reindexProjectSegments } from './segments';
import { isSelectionLocked, type TimelineSelection } from './selection';

export function deleteTimelineSelections(snapshot: WorkspaceSnapshot, selections: TimelineSelection[]): number {
  const targets = selections.filter((selection) => !isSelectionLocked(snapshot, selection));
  if (!targets.length) return 0;
  const deletedSegmentIds = new Set(targets.filter((item) => item.kind === 'segment').map((item) => item.id));
  for (const target of targets) {
    if (target.kind === 'segment') {
      snapshot.segments = snapshot.segments.filter((segment) => segment.id !== target.id);
      continue;
    }
    const asset = snapshot.media.find((item) => item.id === target.id);
    if (!asset) continue;
    snapshot.media = asset.sourceAssetId
      ? snapshot.media.filter((item) => item.id !== asset.id)
      : snapshot.media.map((item) => item.id === asset.id ? { ...item, visibleOnTimeline: false } : item);
  }
  snapshot.jobs = snapshot.jobs.filter((job) => !deletedSegmentIds.has(job.segmentId));
  for (const projectId of new Set(snapshot.projects.map((project) => project.id))) reindexProjectSegments(snapshot, projectId);
  const active = snapshot.segments.find((segment) => segment.projectId === snapshot.activeProjectId);
  snapshot.activeSegmentId = active?.id ?? '';
  return targets.length;
}

export function cloneSelectionsAtPlayhead(
  snapshot: WorkspaceSnapshot,
  selections: TimelineSelection[],
  playheadMs: number,
  makeId: (kind: TimelineSelection['kind']) => string,
): TimelineSelection[] {
  const entries = selections.flatMap((selection) => {
    if (isSelectionLocked(snapshot, selection)) return [];
    const item = selection.kind === 'segment'
      ? snapshot.segments.find((segment) => segment.id === selection.id)
      : snapshot.media.find((asset) => asset.id === selection.id && isTimelineMediaClip(asset));
    return item ? [{ selection, item, startMs: item.startMs }] : [];
  }).sort((a, b) => a.startMs - b.startMs);
  const origin = entries[0]?.startMs ?? playheadMs;
  const created: TimelineSelection[] = [];
  for (const entry of entries) {
    if (entry.selection.kind === 'segment') {
      const source = entry.item as Segment;
      const copy = structuredClone(source);
      copy.id = makeId('segment');
      copy.index = snapshot.segments.filter((segment) => segment.projectId === source.projectId).length + 1;
      copy.startMs = Math.max(0, playheadMs + source.startMs - origin);
      copy.locked = false;
      copy.sourceOffsetMs = undefined;
      invalidateSegmentGeneration(copy);
      snapshot.segments.push(copy);
      applyTrackPlacement(snapshot, { kind: 'segment', id: copy.id }, { trackId: segmentTrackId(copy), desiredStartMs: copy.startMs, mode: 'snap-forward' });
      created.push({ kind: 'segment', id: copy.id });
      continue;
    }
    const source = entry.item as MediaAsset;
    const copy: MediaAsset = {
      ...source,
      id: makeId('media'),
      sourceAssetId: source.sourceAssetId ?? source.id,
      startMs: Math.max(0, playheadMs + source.startMs - origin),
      visibleOnTimeline: true,
      locked: false,
      muted: false,
      solo: false,
    };
    snapshot.media.push(copy);
    applyTrackPlacement(snapshot, { kind: 'media', id: copy.id }, { desiredStartMs: copy.startMs, mode: 'snap-forward' });
    created.push({ kind: 'media', id: copy.id });
  }
  reindexProjectSegments(snapshot);
  const firstSegment = created.find((item) => item.kind === 'segment');
  if (firstSegment) snapshot.activeSegmentId = firstSegment.id;
  return created;
}

export function rippleDelete(snapshot: WorkspaceSnapshot, selections: TimelineSelection[]): number {
  let deleted = 0;
  const ordered = selections
    .filter((selection) => !isSelectionLocked(snapshot, selection))
    .map((selection) => ({ selection, startMs: selection.kind === 'segment'
      ? snapshot.segments.find((item) => item.id === selection.id)?.startMs ?? 0
      : snapshot.media.find((item) => item.id === selection.id)?.startMs ?? 0 }))
    .sort((a, b) => a.startMs - b.startMs);
  for (const { selection } of ordered) {
    if (selection.kind === 'media') {
      const asset = snapshot.media.find((item) => item.id === selection.id);
      if (!asset) continue;
      snapshot.media = asset.sourceAssetId ? snapshot.media.filter((item) => item.id !== asset.id) : snapshot.media.map((item) => item.id === asset.id ? { ...item, visibleOnTimeline: false } : item);
      deleted += 1;
      continue;
    }
    const target = snapshot.segments.find((item) => item.id === selection.id);
    if (!target) continue;
    const { projectId, startMs, durationMs } = target;
    const trackId = segmentTrackId(target);
    snapshot.segments = snapshot.segments.filter((item) => item.id !== target.id);
    snapshot.segments
      .filter((item) => item.projectId === projectId && segmentTrackId(item) === trackId && item.startMs > startMs)
      .forEach((item) => { item.startMs = Math.max(0, item.startMs - durationMs); });
    snapshot.segments
      .filter((item) => item.projectId === projectId)
      .sort((a, b) => a.startMs - b.startMs || a.index - b.index)
      .forEach((item, index) => { item.index = index + 1; });
    deleted += 1;
  }
  const first = snapshot.segments.find((item) => item.projectId === snapshot.activeProjectId);
  snapshot.activeSegmentId = first?.id ?? '';
  return deleted;
}

export function moveSelections(snapshot: WorkspaceSnapshot, selections: TimelineSelection[], deltaMs: number): number {
  let moved = 0;
  const delta = Math.round(deltaMs / 50) * 50;
  for (const selection of selections) {
    if (isSelectionLocked(snapshot, selection)) continue;
    const item = selection.kind === 'segment'
      ? snapshot.segments.find((entry) => entry.id === selection.id)
      : snapshot.media.find((entry) => entry.id === selection.id && isTimelineMediaClip(entry));
    if (!item) continue;
    item.startMs = Math.max(0, item.startMs + delta);
    applyTrackPlacement(snapshot, selection, { desiredStartMs: item.startMs, mode: 'snap-forward' });
    moved += 1;
  }
  return moved;
}
