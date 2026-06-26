export const RULER_HEIGHT = 28;
export const TRACK_HEIGHT = 56;
export const CLIP_INSET = 6;
export const MIN_CLIP_MS = 500;

export type TimelineClipKind = 'segment' | 'media';
export type HitPart = 'body' | 'start' | 'end';

export interface TimelineTrackLayout {
  id: string;
  kind: 'role' | 'media';
  y: number;
}

export interface TimelineClipLayout {
  id: string;
  kind: TimelineClipKind;
  trackId: string;
  startMs: number;
  durationMs: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TimelineHit {
  clip: TimelineClipLayout;
  part: HitPart;
}

export interface Rect { x: number; y: number; width: number; height: number }

export const timeToX = (timeMs: number, durationMs: number, width: number) =>
  durationMs <= 0 ? 0 : (timeMs / durationMs) * width;

export const xToTime = (x: number, durationMs: number, width: number) =>
  width <= 0 ? 0 : Math.max(0, Math.min(durationMs, (x / width) * durationMs));

export function layoutClip(
  clip: Pick<TimelineClipLayout, 'id' | 'kind' | 'trackId' | 'startMs' | 'durationMs'>,
  trackIndex: number,
  durationMs: number,
  width: number,
): TimelineClipLayout {
  const x = timeToX(clip.startMs, durationMs, width);
  return {
    ...clip,
    x,
    y: RULER_HEIGHT + trackIndex * TRACK_HEIGHT + CLIP_INSET,
    width: Math.max(8, timeToX(clip.durationMs, durationMs, width)),
    height: TRACK_HEIGHT - CLIP_INSET * 2,
  };
}

export function hitTest(clips: TimelineClipLayout[], x: number, y: number, handleWidth = 7): TimelineHit | null {
  for (let index = clips.length - 1; index >= 0; index -= 1) {
    const clip = clips[index];
    if (x < clip.x || x > clip.x + clip.width || y < clip.y || y > clip.y + clip.height) continue;
    if (x - clip.x <= handleWidth) return { clip, part: 'start' };
    if (clip.x + clip.width - x <= handleWidth) return { clip, part: 'end' };
    return { clip, part: 'body' };
  }
  return null;
}

export function normalizeRect(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

export function clipsInRect(clips: TimelineClipLayout[], rect: Rect): TimelineClipLayout[] {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  return clips.filter((clip) => clip.x < right && clip.x + clip.width > rect.x && clip.y < bottom && clip.y + clip.height > rect.y);
}

export function trackAtY(tracks: TimelineTrackLayout[], y: number) {
  return tracks.find((track) => y >= track.y && y < track.y + TRACK_HEIGHT) ?? null;
}

export function snapTime(valueMs: number, candidatesMs: number[], pxPerMs: number, thresholdPx = 8, gridMs = 50) {
  const gridValue = Math.round(valueMs / gridMs) * gridMs;
  let best = Math.max(0, gridValue);
  let distance = Math.abs(best - valueMs) * pxPerMs;
  for (const candidate of candidatesMs) {
    const nextDistance = Math.abs(candidate - valueMs) * pxPerMs;
    if (nextDistance <= thresholdPx && nextDistance < distance) {
      best = candidate;
      distance = nextDistance;
    }
  }
  return Math.max(0, best);
}

export function moveStart(startMs: number, durationMs: number, deltaMs: number, candidates: number[], pxPerMs: number) {
  const rawStart = Math.max(0, startMs + deltaMs);
  const snappedStart = snapTime(rawStart, candidates, pxPerMs);
  const snappedEnd = snapTime(rawStart + durationMs, candidates, pxPerMs) - durationMs;
  return Math.max(0, Math.abs(snappedEnd - rawStart) < Math.abs(snappedStart - rawStart) ? snappedEnd : snappedStart);
}

export function trimStart(startMs: number, durationMs: number, deltaMs: number) {
  const endMs = startMs + durationMs;
  const nextStart = Math.max(0, Math.min(endMs - MIN_CLIP_MS, startMs + deltaMs));
  return { startMs: nextStart, durationMs: endMs - nextStart };
}

export const trimEnd = (durationMs: number, deltaMs: number) => Math.max(MIN_CLIP_MS, durationMs + deltaMs);
