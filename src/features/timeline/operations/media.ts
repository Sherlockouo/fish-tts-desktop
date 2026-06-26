import type { MediaAsset, WorkspaceSnapshot } from '../../../types';
import { applyTrackPlacement, resolveTrackPlacement } from '../engine';

export function placeMediaOnTimeline(snapshot: WorkspaceSnapshot, mediaId: string, startMs: number | undefined, makeId: () => string): string | null {
  const asset = snapshot.media.find((item) => item.id === mediaId);
  if (!asset || asset.locked || !['music', 'effect'].includes(asset.kind)) return null;
  const source = asset.sourceAssetId ? snapshot.media.find((item) => item.id === asset.sourceAssetId) ?? asset : asset;
  const clipId = makeId();
  const placement = resolveTrackPlacement(snapshot, {
    trackId: clipId,
    projectId: source.projectId,
    desiredStartMs: startMs,
    durationMs: source.durationMs ?? 30000,
    mode: startMs === undefined ? 'append' : 'snap-forward',
  });
  if (!placement.accepted) return null;
  const copy: MediaAsset = {
    ...source,
    id: clipId,
    sourceAssetId: source.id,
    name: source.name,
    startMs: placement.startMs,
    visibleOnTimeline: true,
    muted: false,
    solo: false,
    locked: false,
  };
  snapshot.media.push(copy);
  applyTrackPlacement(snapshot, { kind: 'media', id: copy.id }, { desiredStartMs: copy.startMs, mode: 'snap-forward' });
  return copy.id;
}
