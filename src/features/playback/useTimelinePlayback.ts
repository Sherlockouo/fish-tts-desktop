import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MediaAsset, Role, Segment } from '../../types';
import { DEFAULT_MEDIA_DURATION_MS, isTimelineMediaClip } from '../library-utils';
import { segmentTrackId } from '../timeline/engine';

type PlaybackInput = {
  segments: Segment[];
  roles: Role[];
  media: MediaAsset[];
  durationMs: number;
};

export type PlaybackClip = { id: string; url: string; startMs: number; durationMs: number; sourceOffsetMs: number; gain: number };

export function playbackSourceTimeSeconds(clip: Pick<PlaybackClip, 'startMs' | 'sourceOffsetMs'>, schedulePlayhead: number): number {
  const timelineAtAudioStart = Math.max(schedulePlayhead, clip.startMs);
  return Math.max(0, (clip.sourceOffsetMs + timelineAtAudioStart - clip.startMs) / 1000);
}

export function buildPlaybackClips({ segments, roles, media }: PlaybackInput): PlaybackClip[] {
  const roleSolo = roles.some((role) => role.solo);
  const mediaSolo = media.some((asset) => asset.solo);
  const voiceClips = segments.flatMap((segment) => {
    const role = roles.find((item) => item.id === segmentTrackId(segment));
    if (segment.status !== 'ready' || !segment.audioUrl || !role || role.muted || (roleSolo && !role.solo)) return [];
    return [{ id: segment.id, url: segment.audioUrl, startMs: segment.startMs, durationMs: segment.durationMs, sourceOffsetMs: segment.sourceOffsetMs ?? 0, gain: 1 }];
  });
  const mediaClips = media.flatMap((asset) => !isTimelineMediaClip(asset) || !asset.audioUrl || asset.muted || (mediaSolo && !asset.solo) ? [] : [{
    id: asset.id, url: asset.audioUrl, startMs: asset.startMs, durationMs: asset.durationMs ?? DEFAULT_MEDIA_DURATION_MS, sourceOffsetMs: asset.sourceOffsetMs ?? 0, gain: asset.gain,
  }]);
  return [...voiceClips, ...mediaClips];
}

export function useTimelinePlayback({ segments, roles, media, durationMs }: PlaybackInput) {
  const [playing, setPlaying] = useState(false);
  const [looping, setLooping] = useState(false);
  const [volume, setVolume] = useState(0.75);
  const [playheadMs, setPlayheadState] = useState(0);
  const playheadRef = useRef(0);
  const [revision, setRevision] = useState(0);
  const liveAudio = useRef<HTMLAudioElement[]>([]);
  const timers = useRef<number[]>([]);

  const clips = useMemo(() => buildPlaybackClips({ segments, roles, media, durationMs }), [durationMs, media, roles, segments]);

  const stopAudio = useCallback(() => {
    timers.current.forEach(window.clearTimeout); timers.current = [];
    liveAudio.current.forEach((audio) => { audio.pause(); audio.removeAttribute('src'); }); liveAudio.current = [];
  }, []);

  const seek = useCallback((value: number | ((current: number) => number)) => {
    setPlayheadState((current) => {
      const next = Math.max(0, Math.min(durationMs, typeof value === 'function' ? value(current) : value));
      playheadRef.current = next; return next;
    });
    setRevision((current) => current + 1);
  }, [durationMs]);

  useEffect(() => {
    stopAudio();
    if (!playing) return;
    const schedulePlayhead = playheadRef.current;
    const schedule = (clip: typeof clips[number]) => {
      const offset = clip.startMs - schedulePlayhead;
      const remaining = clip.startMs + clip.durationMs - schedulePlayhead;
      if (remaining <= 0) return;
      const audio = new Audio(clip.url); audio.volume = Math.max(0, Math.min(1, clip.gain * volume));
      liveAudio.current.push(audio);
      const start = () => {
        audio.currentTime = playbackSourceTimeSeconds(clip, schedulePlayhead);
        void audio.play().catch(() => undefined);
      };
      if (offset <= 0) start(); else timers.current.push(window.setTimeout(start, offset));
      timers.current.push(window.setTimeout(() => audio.pause(), Math.max(0, remaining)));
    };
    clips.forEach(schedule);
    return stopAudio;
  }, [clips, playing, revision, stopAudio, volume]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0; let previous = performance.now();
    const tick = (now: number) => {
      const delta = now - previous; previous = now;
      setPlayheadState((current) => {
        const next = current + delta;
        if (next < durationMs) { playheadRef.current = next; return next; }
        if (looping) { playheadRef.current = 0; setRevision((value) => value + 1); return 0; }
        playheadRef.current = durationMs; setPlaying(false); return durationMs;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [durationMs, looping, playing]);

  useEffect(() => stopAudio, [stopAudio]);

  const togglePlayback = useCallback(() => setPlaying((value) => !value), []);

  return { playing, setPlaying, looping, setLooping, volume, setVolume, playheadMs, setPlayheadMs: seek, togglePlayback };
}
