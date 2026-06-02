/**
 * TimelineComposer — canvas-based multi-voice TTS timeline editor
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Button, Card, Chip } from '@heroui/react';
import {
  Download,
  Magnet,
  Minus,
  Pause,
  Play,
  Plus,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useStore } from '../store';
import type { TimelineClip, TimelineTrack } from '../store/TimelineStore';

const BASE_PIXELS_PER_MS = 0.035;
const RULER_HEIGHT = 44;
const TRACK_TOP = RULER_HEIGHT;
const TRACK_HEIGHT = 42;
const TRACK_GAP = 18;
const HANDLE_WIDTH = 10;
const CLIP_EDITOR_WIDTH = 480;
const TRACK_HEADER_WIDTH = 152;

type DragState =
  | {
      type: 'move' | 'resize';
      clipId: string;
      pointerStartX: number;
      clipStartMs: number;
      clipDurationMs: number;
    }
  | {
      type: 'seek';
    }
  | null;

interface DragPreview {
  clipId: string;
  type: 'move' | 'resize';
  startMs: number;
  durationMs: number;
  trackId?: string;
  snapped: boolean;
}

const TimelineComposer: React.FC = observer(() => {
  const store = useStore();
  const { timelineStore } = store;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const audioRefsRef = useRef<Set<HTMLAudioElement>>(new Set());
  const playbackTimerRef = useRef<number | null>(null);
  const playbackStartedAtRef = useRef(0);
  const playbackStartMsRef = useRef(0);
  const playbackTokenRef = useRef(0);
  const dragRef = useRef<DragState>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const [hoveredClipId, setHoveredClipId] = useState<string | null>(null);
  const [activeEditorClipId, setActiveEditorClipId] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);

  const tracks = timelineStore.activeTracks;
  const pixelsPerMs = BASE_PIXELS_PER_MS * timelineStore.zoom;
  const editorClipId = activeEditorClipId ?? hoveredClipId;
  const editorClip = editorClipId
    ? timelineStore.clips.find((clip) => clip.id === editorClipId) ?? null
    : null;
  const baseCanvasWidth = Math.max(900, Math.ceil(timelineStore.timelineDurationMs * pixelsPerMs));
  const editorRequiredWidth = editorClip
    ? Math.ceil((editorClip.startMs + editorClip.durationMs) * pixelsPerMs) + CLIP_EDITOR_WIDTH + 24
    : 0;
  const canvasWidth = Math.max(baseCanvasWidth, editorRequiredWidth);
  const selectedClip = timelineStore.selectedClip;
  const selectedClipIndex = selectedClip
    ? timelineStore.clips.findIndex((clip) => clip.id === selectedClip.id)
    : -1;
  const editorClipIndex = editorClip
    ? timelineStore.clips.findIndex((clip) => clip.id === editorClip.id)
    : -1;
  const trackAreaHeight = TRACK_TOP
    + tracks.length * (TRACK_HEIGHT + TRACK_GAP)
    + 24;
  const canvasHeight = Math.max(
    260,
    trackAreaHeight,
  );

  const generatedCount = timelineStore.clips.filter((clip) => clip.audioFilename).length;
  const selectedClipMuted = selectedClip
    ? tracks.find((track) => track.id === selectedClip.trackId)?.muted ?? false
    : false;
  const editorStyle = editorClip && editorClipIndex >= 0
    ? getClipEditorStyle(editorClip, tracks, pixelsPerMs, canvasWidth)
    : null;

  const setZoomWithAnchor = (zoom: number): void => {
    const scrollElement = timelineScrollRef.current;
    const anchorMs = scrollElement
      ? (scrollElement.scrollLeft + scrollElement.clientWidth / 2) / pixelsPerMs
      : timelineStore.playheadMs;

    timelineStore.setZoom(zoom);

    window.requestAnimationFrame(() => {
      if (!scrollElement) return;
      const nextPixelsPerMs = BASE_PIXELS_PER_MS * timelineStore.zoom;
      scrollElement.scrollLeft = Math.max(
        0,
        anchorMs * nextPixelsPerMs - scrollElement.clientWidth / 2,
      );
    });
  };

  const canvasSignature = timelineStore.clips
    .map((clip) => [
      clip.id,
      clip.text,
      clip.voiceId,
      clip.startMs,
      clip.durationMs,
      clip.trackId,
      clip.status,
      clip.generatedDurationMs,
    ].join(':'))
    .join('|');
  const trackSignature = tracks
    .map((track) => `${track.id}:${track.name}:${track.muted}`)
    .join('|');

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (!target) return;
      if (editorRef.current?.contains(target) || canvasRef.current?.contains(target)) return;
      setActiveEditorClipId(null);
      setHoveredClipId(null);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const clearHoverCloseTimer = useCallback((): void => {
    if (hoverCloseTimerRef.current != null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const closeHoverSoon = useCallback((): void => {
    clearHoverCloseTimer();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      if (!activeEditorClipId) setHoveredClipId(null);
      hoverCloseTimerRef.current = null;
    }, 140);
  }, [activeEditorClipId, clearHoverCloseTimer]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ratio = window.devicePixelRatio || 1;
    canvas.width = canvasWidth * ratio;
    canvas.height = canvasHeight * ratio;
    canvas.style.width = `${canvasWidth}px`;
    canvas.style.height = `${canvasHeight}px`;
  }, [canvasHeight, canvasWidth]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const context = canvas.getContext('2d');
    if (!context) return;

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawTimeline(
      context,
      timelineStore.clips,
      timelineStore.selectedClipId,
      timelineStore.playheadMs,
      hoveredClipId,
      dragPreview,
      tracks,
      pixelsPerMs,
      canvasWidth,
      canvasHeight,
    );
  }, [
    canvasHeight,
    canvasSignature,
    canvasWidth,
    dragPreview,
    hoveredClipId,
    pixelsPerMs,
    trackSignature,
    tracks,
    timelineStore.playheadMs,
    timelineStore.selectedClipId,
  ]);

  const clearPlaybackTimer = useCallback((): void => {
    if (playbackTimerRef.current != null) {
      window.clearInterval(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
  }, []);

  const stopPreview = useCallback((): void => {
    playbackTokenRef.current += 1;
    clearPlaybackTimer();
    audioRefsRef.current.forEach((audio) => audio.pause());
    audioRefsRef.current.clear();
    timelineStore.setPreviewing(false);
  }, [clearPlaybackTimer, timelineStore]);

  const playClipAudio = useCallback(async (
    clip: TimelineClip,
    offsetMs = 0,
    token = playbackTokenRef.current,
  ): Promise<void> => {
    if (!clip.audioUrl) return;
    if (token !== playbackTokenRef.current) return;

    const audio = new Audio(clip.audioUrl);
    audioRefsRef.current.add(audio);
    audio.currentTime = Math.max(0, offsetMs / 1_000);

    await new Promise<void>((resolve, reject) => {
      let stopTimer: number | null = null;
      const cleanup = (): void => {
        audioRefsRef.current.delete(audio);
        if (stopTimer != null) {
          window.clearTimeout(stopTimer);
        }
        audio.onended = null;
        audio.onpause = null;
        audio.onerror = null;
      };
      const finish = (): void => {
        cleanup();
        resolve();
      };
      audio.onended = finish;
      audio.onpause = finish;
      audio.onerror = () => {
        cleanup();
        reject(new Error('Failed to play clip audio'));
      };
      const remainingMs = Math.max(0, clip.durationMs - offsetMs);
      stopTimer = window.setTimeout(() => {
        audio.pause();
      }, remainingMs);
      audio.play().catch((error) => {
        cleanup();
        reject(error);
      });
    });
  }, []);

  const playFrom = useCallback(async (startMs: number): Promise<void> => {
    stopPreview();
    const token = playbackTokenRef.current + 1;
    playbackTokenRef.current = token;
    timelineStore.setPlayhead(startMs);
    timelineStore.setPreviewing(true);
    playbackStartedAtRef.current = performance.now();
    playbackStartMsRef.current = startMs;
    playbackTimerRef.current = window.setInterval(() => {
      const elapsedMs = performance.now() - playbackStartedAtRef.current;
      timelineStore.setPlayhead(playbackStartMsRef.current + elapsedMs);
    }, 50);

    try {
      const clipsToPlay = timelineStore.audibleClips
        .slice()
        .sort((a, b) => a.startMs - b.startMs)
        .filter(
        (clip) => clip.audioUrl && clip.startMs + clip.durationMs > startMs,
      );

      await Promise.all(clipsToPlay.map(async (clip) => {
        if (token !== playbackTokenRef.current) return;
        const waitMs = Math.max(0, clip.startMs - startMs);
        if (waitMs > 0) {
          await delay(waitMs);
        }
        if (token !== playbackTokenRef.current) return;
        const offsetMs = Math.max(0, startMs - clip.startMs);
        timelineStore.selectClip(clip.id);
        await playClipAudio(clip, offsetMs, token);
      }));
    } catch (error) {
      if (token === playbackTokenRef.current) {
        timelineStore.error = error instanceof Error ? error.message : 'Preview failed';
      }
    } finally {
      if (token === playbackTokenRef.current) {
        stopPreview();
      }
    }
  }, [playClipAudio, stopPreview, timelineStore]);

  useEffect(() => () => stopPreview(), [stopPreview]);

  const playOneClip = useCallback(async (clip: TimelineClip): Promise<void> => {
    if (!clip.audioUrl) return;
    if (tracks.find((track) => track.id === clip.trackId)?.muted) return;
    stopPreview();
    const token = playbackTokenRef.current + 1;
    playbackTokenRef.current = token;
    timelineStore.selectClip(clip.id);
    timelineStore.setPlayhead(clip.startMs);
    timelineStore.setPreviewing(true);
    playbackStartedAtRef.current = performance.now();
    playbackStartMsRef.current = clip.startMs;
    playbackTimerRef.current = window.setInterval(() => {
      const elapsedMs = performance.now() - playbackStartedAtRef.current;
      timelineStore.setPlayhead(playbackStartMsRef.current + elapsedMs);
    }, 50);
    try {
      await playClipAudio(clip, 0, token);
    } finally {
      if (token === playbackTokenRef.current) {
        stopPreview();
      }
    }
  }, [playClipAudio, stopPreview, timelineStore, tracks]);

  const playSelectedClip = useCallback(async (): Promise<void> => {
    const selectedClip = timelineStore.selectedClip;
    if (!selectedClip?.audioUrl) return;
    await playOneClip(selectedClip);
  }, [playOneClip, timelineStore]);

  const setPlayheadFromPointer = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    timelineStore.setPlayhead((event.clientX - rect.left) / pixelsPerMs);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    if (isRulerPointer(event, canvasRef.current)) {
      event.currentTarget.setPointerCapture(event.pointerId);
      stopPreview();
      setPlayheadFromPointer(event);
      dragRef.current = { type: 'seek' };
      setActiveEditorClipId(null);
      return;
    }

    const hit = hitTest(event, timelineStore.clips, tracks, pixelsPerMs, canvasRef.current);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!hit) {
      stopPreview();
      setPlayheadFromPointer(event);
      dragRef.current = { type: 'seek' };
      setActiveEditorClipId(null);
      return;
    }

    timelineStore.selectClip(hit.clip.id);
    setActiveEditorClipId(hit.clip.id);
    setHoveredClipId(hit.clip.id);
    dragRef.current = {
      type: hit.edge === 'end' ? 'resize' : 'move',
      clipId: hit.clip.id,
      pointerStartX: event.clientX,
      clipStartMs: hit.clip.startMs,
      clipDurationMs: hit.clip.durationMs,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    if (!dragRef.current) {
    const hit = hitTest(event, timelineStore.clips, tracks, pixelsPerMs, canvasRef.current);
      setHoveredClipId(hit?.clip.id ?? null);
      return;
    }
    if (dragRef.current.type === 'seek') {
      setPlayheadFromPointer(event);
      return;
    }

    const deltaMs = (event.clientX - dragRef.current.pointerStartX) / pixelsPerMs;
    if (dragRef.current.type === 'move') {
      const unsnappedStartMs = Math.max(0, dragRef.current.clipStartMs + deltaMs);
      setDragPreview({
        clipId: dragRef.current.clipId,
        type: 'move',
        startMs: timelineStore.snapMs(unsnappedStartMs),
        durationMs: dragRef.current.clipDurationMs,
        trackId: getTrackIdFromPointer(event, tracks, canvasRef.current) ?? undefined,
        snapped: timelineStore.snapEnabled,
      });
    } else {
      const unsnappedDurationMs = Math.max(500, dragRef.current.clipDurationMs + deltaMs);
      setDragPreview({
        clipId: dragRef.current.clipId,
        type: 'resize',
        startMs: dragRef.current.clipStartMs,
        durationMs: timelineStore.snapMs(unsnappedDurationMs),
        trackId: undefined,
        snapped: timelineStore.snapEnabled,
      });
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    if (dragRef.current) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (dragPreview) {
      if (dragPreview.type === 'move') {
        timelineStore.moveClip(dragPreview.clipId, dragPreview.startMs, dragPreview.trackId);
      } else {
        timelineStore.resizeClip(dragPreview.clipId, dragPreview.durationMs);
        timelineStore.rippleFrom(dragPreview.clipId);
      }
    }
    dragRef.current = null;
    setDragPreview(null);
  };

  const handleCanvasKeyDown = (event: React.KeyboardEvent<HTMLCanvasElement>): void => {
    if (timelineStore.clips.length === 0) return;
    const currentIndex = selectedClipIndex >= 0 ? selectedClipIndex : 0;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      const nextClip = timelineStore.clips[Math.min(timelineStore.clips.length - 1, currentIndex + 1)];
      timelineStore.selectClip(nextClip.id);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      const previousClip = timelineStore.clips[Math.max(0, currentIndex - 1)];
      timelineStore.selectClip(previousClip.id);
    } else if (event.key === 'Enter' && selectedClip?.audioUrl && !timelineStore.isPreviewing) {
      event.preventDefault();
      void playOneClip(selectedClip);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      if (selectedClip) {
        timelineStore.removeClip(selectedClip.id);
      }
    }
  };

  const handleCanvasBlur = (event: React.FocusEvent<HTMLCanvasElement>): void => {
    const nextTarget = event.relatedTarget as Node | null;
    if (nextTarget && editorRef.current?.contains(nextTarget)) return;
    setActiveEditorClipId(null);
  };

  return (
    <div className="space-y-4">
      <Card variant="secondary" className="gap-3 p-4 tts-soft-card">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <Card.Title className="text-base">Voice Timeline</Card.Title>
            <Card.Description className="text-xs">
              Drag clips to arrange them. Click or drag on empty timeline to seek.
            </Card.Description>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={timelineStore.isPreviewing ? 'secondary' : 'primary'}
              onPress={() => {
                if (timelineStore.isPreviewing) {
                  stopPreview();
                } else {
                  void playFrom(timelineStore.playheadMs);
                }
              }}
              isDisabled={!timelineStore.clips.some((clip) => clip.audioUrl)}
            >
              {timelineStore.isPreviewing ? <Pause size={14} /> : <Play size={14} />}
              {timelineStore.isPreviewing ? 'Pause' : 'Play from Seek'}
            </Button>
            <Button size="sm" variant="ghost" onPress={stopPreview}>
              <Square size={14} />
              Stop
            </Button>
            <Button
              size="sm"
              variant="outline"
              onPress={playSelectedClip}
              isDisabled={!selectedClip?.audioUrl || selectedClipMuted || timelineStore.isPreviewing}
            >
              <Play size={14} />
              Play Clip
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip size="sm" variant="soft">
            {generatedCount}/{timelineStore.clips.length} generated
          </Chip>
          <Chip size="sm" variant="soft" color="accent">
            Seek {formatTime(timelineStore.playheadMs)}
          </Chip>
          <Button
            size="sm"
            variant={timelineStore.snapEnabled ? 'primary' : 'outline'}
            onPress={() => timelineStore.toggleSnap()}
          >
            <Magnet size={14} />
            Snap {timelineStore.snapEnabled ? 'On' : 'Off'}
          </Button>
          <Button size="sm" variant="ghost" onPress={() => timelineStore.addTrack()}>
            <Plus size={14} />
            Add Track
          </Button>
          <Button size="sm" variant="ghost" onPress={() => timelineStore.addClip(selectedClip?.id)}>
            <Plus size={14} />
            Add Clip
          </Button>
          <Button size="sm" variant="outline" onPress={() => timelineStore.generateAll()}>
            <Wand2 size={14} />
            Generate All
          </Button>
          <Button
            size="sm"
            variant="primary"
            onPress={() => timelineStore.exportMix()}
            isDisabled={timelineStore.isExporting || timelineStore.clips.length === 0}
          >
            <Download size={14} />
            {timelineStore.isExporting ? 'Exporting...' : 'Export Full Audio'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onPress={() => timelineStore.exportTracks()}
            isDisabled={timelineStore.isExporting || timelineStore.clips.length === 0}
          >
            <Download size={14} />
            Export Tracks
          </Button>
        </div>
      </Card>

      <div className="overflow-hidden rounded-2xl border border-[#30343a] bg-[#15171b] shadow-[0_18px_60px_rgba(0,0,0,0.28)]">
        <div className="flex border-b border-[#2a2e35] bg-[#111317]">
          <div
            className="shrink-0 border-r border-[#2a2e35] bg-[#171a1f] px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8d96a3]"
            style={{ width: TRACK_HEADER_WIDTH }}
          >
            Tracks
          </div>
          <div className="relative min-w-0 flex-1 px-3 py-2">
            <div className="flex items-center justify-end gap-2">
              <Button isIconOnly size="sm" variant="ghost" onPress={() => setZoomWithAnchor(timelineStore.zoom / 1.25)} aria-label="Zoom out timeline">
                <ZoomOut size={14} />
              </Button>
              <input
                className="h-1.5 w-36 accent-[#36d1e0]"
                type="range"
                min={0.35}
                max={4}
                step={0.05}
                value={timelineStore.zoom}
                onChange={(event) => setZoomWithAnchor(Number(event.target.value))}
                aria-label="Timeline zoom"
              />
              <span className="min-w-10 text-center text-xs tabular-nums text-[#9aa4b2]">
                {Math.round(timelineStore.zoom * 100)}%
              </span>
              <Button isIconOnly size="sm" variant="ghost" onPress={() => setZoomWithAnchor(timelineStore.zoom * 1.25)} aria-label="Zoom in timeline">
                <ZoomIn size={14} />
              </Button>
            </div>
          </div>
        </div>
        <div className="flex max-h-[540px] min-h-[260px] overflow-y-auto">
          <div
            className="relative shrink-0 border-r border-[#2a2e35] bg-[#171a1f]"
            style={{ width: TRACK_HEADER_WIDTH, height: canvasHeight }}
          >
            <div className="border-b border-[#2a2e35] px-3 text-[10px] text-[#76808d]" style={{ height: TRACK_TOP }}>
              <div className="flex h-full items-end pb-2">00:00</div>
            </div>
            {tracks.map((track) => (
              <div
                key={track.id}
                className="absolute flex items-center gap-2 border-b border-[#252931] px-2"
                style={{
                  top: getClipY(track.id, tracks),
                  width: TRACK_HEADER_WIDTH,
                  height: TRACK_HEIGHT,
                }}
              >
                <button
                  type="button"
                  className="grid h-7 w-7 place-items-center rounded-md bg-[#22262d] text-[#a7b0be] transition-colors hover:bg-[#2d333c] hover:text-white"
                  onClick={() => {
                    timelineStore.toggleTrackMute(track.id);
                    if (timelineStore.isPreviewing) stopPreview();
                  }}
                  aria-label={track.muted ? `Unmute ${track.name}` : `Mute ${track.name}`}
                >
                  {track.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
                <input
                  className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-[#c9d1dc] outline-none"
                  value={track.name}
                  onChange={(event) => timelineStore.renameTrack(track.id, event.target.value)}
                />
                <span className="rounded bg-[#252b33] px-1.5 py-0.5 text-[10px] tabular-nums text-[#8d96a3]">
                  {timelineStore.clips.filter((clip) => clip.trackId === track.id).length}
                </span>
              </div>
            ))}
          </div>
          <div ref={timelineScrollRef} className="min-w-0 flex-1 overflow-x-auto bg-[#15171b]">
            <div className="relative" style={{ width: canvasWidth, height: canvasHeight }}>
              <canvas
                ref={canvasRef}
                className="absolute left-0 top-0 cursor-crosshair"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onPointerLeave={() => {
                  if (!activeEditorClipId && !dragRef.current) closeHoverSoon();
                }}
                onKeyDown={handleCanvasKeyDown}
                onBlur={handleCanvasBlur}
                tabIndex={0}
                role="listbox"
                aria-activedescendant={selectedClip ? `timeline-clip-option-${selectedClip.id}` : undefined}
                aria-owns={timelineStore.clips.map((clip) => `timeline-clip-option-${clip.id}`).join(' ')}
                aria-label="TTS timeline editor canvas"
              />
              <div className="sr-only">
                {timelineStore.clips.map((clip, index) => (
                  <div
                    id={`timeline-clip-option-${clip.id}`}
                    key={clip.id}
                    role="option"
                    aria-selected={timelineStore.selectedClipId === clip.id}
                  >
                    Clip {index + 1}. {clip.voiceId || 'Default voice'}. {clip.status}. {clip.text}
                  </div>
                ))}
              </div>
              <div className="sr-only" aria-live="polite">
                {selectedClip
                  ? `Selected clip ${selectedClipIndex + 1}: ${selectedClip.text}`
                  : 'No timeline clip selected'}
              </div>
              {editorClip && editorStyle && (
                <TimelineClipCanvasEditor
                  ref={editorRef}
                  clip={editorClip}
                  index={editorClipIndex}
                  isPreviewing={timelineStore.isPreviewing}
                  isMuted={tracks.find((track) => track.id === editorClip.trackId)?.muted ?? false}
                  isPinned={activeEditorClipId === editorClip.id}
                  style={editorStyle}
                  onClose={() => {
                    setActiveEditorClipId(null);
                    setHoveredClipId(null);
                  }}
                  onFocusEditor={() => setActiveEditorClipId(editorClip.id)}
                  onEnterEditor={() => {
                    clearHoverCloseTimer();
                    setHoveredClipId(editorClip.id);
                  }}
                  onLeaveEditor={() => {
                    if (activeEditorClipId !== editorClip.id) setHoveredClipId(null);
                  }}
                  onPlay={() => { void playOneClip(editorClip); }}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      {timelineStore.error && (
        <Chip color="danger" size="sm" variant="soft">
          {timelineStore.error}
        </Chip>
      )}
    </div>
  );
});

const TimelineClipCanvasEditor = observer(React.forwardRef<HTMLDivElement, {
  clip: TimelineClip;
  index: number;
  isPreviewing: boolean;
  isMuted: boolean;
  isPinned: boolean;
  style: React.CSSProperties;
  onClose: () => void;
  onFocusEditor: () => void;
  onEnterEditor: () => void;
  onLeaveEditor: () => void;
  onPlay: () => void;
}>(({ clip, index, isPreviewing, isMuted, isPinned, style, onClose, onFocusEditor, onEnterEditor, onLeaveEditor, onPlay }, ref) => {
  const store = useStore();
  const { timelineStore, voiceStore } = store;

  return (
    <div
      id={`timeline-clip-${clip.id}`}
      ref={ref}
      className="absolute z-10 max-h-[118px] overflow-y-auto rounded-2xl border border-accent/70 bg-surface/95 p-2 text-foreground shadow-xl backdrop-blur"
      style={style}
      tabIndex={-1}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onMouseEnter={onEnterEditor}
      onFocus={onFocusEditor}
      onMouseLeave={onLeaveEditor}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget as Node | null;
        if (nextTarget && event.currentTarget.contains(nextTarget)) return;
        onClose();
      }}
    >
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold tabular-nums">#{index + 1}</span>
          <span className="truncate text-sm font-semibold">{clip.voiceId || 'Default voice'}</span>
          {!isPinned && <Chip size="sm" variant="soft">hover</Chip>}
          <Chip size="sm" variant="soft" color={clip.status === 'failed' ? 'danger' : 'default'}>
            {clip.status}
          </Chip>
          <span className="ml-auto text-xs text-muted">
            {formatTime(clip.startMs)} · {formatTime(clip.durationMs)}
          </span>
          <Button isIconOnly size="sm" variant="ghost" onPress={onClose} aria-label="Close clip editor">
            <X size={13} />
          </Button>
        </div>
        <textarea
          className="block w-full resize-none rounded-xl border border-border/70 bg-background/80 px-3 py-1.5 text-sm leading-5 text-foreground outline-none transition-colors placeholder:text-muted focus:border-accent"
          rows={1}
          value={clip.text}
          placeholder="输入这一段需要配音的文字..."
          onChange={(event) => timelineStore.updateClipText(clip.id, event.target.value)}
        />
        {clip.error && (
          <Chip color="danger" size="sm" variant="soft">
            {clip.error}
          </Chip>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            isDisabled={!clip.audioUrl || isMuted || isPreviewing}
            onPress={onPlay}
            aria-label={`Play clip ${index + 1}`}
          >
            <Play size={13} />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={() => timelineStore.adjustClipDuration(clip.id, -250)}
            aria-label={`Shorten clip ${index + 1}`}
          >
            <Minus size={13} />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={() => timelineStore.adjustClipDuration(clip.id, 250)}
            aria-label={`Lengthen clip ${index + 1}`}
          >
            <Plus size={13} />
          </Button>
          {clip.generatedDurationMs != null && (
            <Button
              size="sm"
              variant="outline"
              onPress={() => timelineStore.fitClipToGeneratedDuration(clip.id)}
            >
              Fit {formatTime(clip.generatedDurationMs)}
            </Button>
          )}
          <select
            className="min-w-[140px] flex-1 rounded-xl border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none transition-colors focus:border-accent"
            value={clip.voiceId}
            onChange={(event) => timelineStore.updateClipVoice(clip.id, event.target.value)}
          >
            <option value="">Default</option>
            {voiceStore.voices.map((voice) => (
              <option key={voice.id} value={voice.id}>
                {voice.id}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="primary"
            onPress={() => timelineStore.generateClip(clip.id)}
            isDisabled={clip.status === 'generating' || !clip.text.trim()}
          >
            <Wand2 size={14} />
            {clip.status === 'generating' ? 'Generating...' : 'Generate'}
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={() => timelineStore.exportClip(clip.id)}
            isDisabled={isPreviewing || timelineStore.isExporting}
            aria-label={`Export clip ${index + 1}`}
          >
            <Download size={14} />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            className="text-danger"
            onPress={() => timelineStore.removeClip(clip.id)}
            aria-label={`Delete clip ${index + 1}`}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      </div>
    </div>
  );
}));

TimelineClipCanvasEditor.displayName = 'TimelineClipCanvasEditor';

function getClipEditorStyle(
  clip: TimelineClip,
  tracks: TimelineTrack[],
  pixelsPerMs: number,
  canvasWidth: number,
): React.CSSProperties {
  const clipX = clip.startMs * pixelsPerMs;
  const clipWidth = Math.max(36, clip.durationMs * pixelsPerMs);
  const clipY = getClipY(clip.trackId, tracks);
  const editorWidth = Math.min(CLIP_EDITOR_WIDTH, Math.max(360, canvasWidth - 16));
  const left = clamp(clipX + clipWidth + 8, 8, Math.max(8, canvasWidth - editorWidth - 8));

  return {
    left,
    top: clipY,
    width: editorWidth,
  };
}

function drawTimeline(
  context: CanvasRenderingContext2D,
  clips: TimelineClip[],
  selectedClipId: string | null,
  playheadMs: number,
  hoveredClipId: string | null,
  dragPreview: DragPreview | null,
  tracks: TimelineTrack[],
  pixelsPerMs: number,
  width: number,
  height: number,
): void {
  context.clearRect(0, 0, width, height);
  context.fillStyle = '#15171b';
  context.fillRect(0, 0, width, height);

  drawGrid(context, tracks, pixelsPerMs, width, height);

  clips.forEach((clip, index) => {
    const track = tracks.find((item) => item.id === clip.trackId);
    const x = clip.startMs * pixelsPerMs;
    const y = getClipY(clip.trackId, tracks);
    const clipWidth = Math.max(36, clip.durationMs * pixelsPerMs);
    const isSelected = selectedClipId === clip.id;
    const isHovered = hoveredClipId === clip.id;
    const isBeingDragged = dragPreview?.clipId === clip.id;

    context.globalAlpha = isBeingDragged ? 0.35 : track?.muted ? 0.42 : 1;
    context.fillStyle = getClipFill(clip, index);
    roundRect(context, x, y + 2, clipWidth, TRACK_HEIGHT - 4, 4);
    context.fill();
    context.fillStyle = clip.status === 'ready' ? '#25e0df' : 'rgba(255,255,255,0.20)';
    roundRect(context, x, y + 2, clipWidth, 6, 4);
    context.fill();
    context.globalAlpha = 1;

    context.strokeStyle = isSelected
      ? '#f4c542'
      : isHovered
        ? 'rgba(255,255,255,0.72)'
        : 'rgba(255,255,255,0.18)';
    context.lineWidth = isSelected || isHovered ? 2 : 1;
    context.stroke();

    context.fillStyle = 'rgba(255,255,255,0.42)';
    roundRect(context, x + clipWidth - HANDLE_WIDTH, y + 9, 4, TRACK_HEIGHT - 18, 2);
    context.fill();

    context.save();
    roundRect(context, x, y + 2, clipWidth, TRACK_HEIGHT - 4, 4);
    context.clip();
    drawWaveform(context, clip, x + 6, y + 17, Math.max(0, clipWidth - 12), TRACK_HEIGHT - 21);
    context.fillStyle = '#e8fbff';
    context.font = '600 12px system-ui, sans-serif';
    context.fillText(clip.voiceId || clip.role || 'Default', x + 10, y + 17);
    context.font = '11px system-ui, sans-serif';
    context.fillStyle = 'rgba(232,251,255,0.76)';
    context.fillText(clip.text.slice(0, 48), x + 10, y + 32);
    context.restore();

    if (clip.generatedDurationMs != null) {
      const generatedX = x + clip.generatedDurationMs * pixelsPerMs;
      context.strokeStyle = 'rgba(255,255,255,0.65)';
      context.lineWidth = 1;
      context.setLineDash([3, 3]);
      context.beginPath();
      context.moveTo(generatedX, y + 4);
      context.lineTo(generatedX, y + TRACK_HEIGHT - 4);
      context.stroke();
      context.setLineDash([]);
    }
  });

  if (dragPreview) {
    const index = Math.max(0, clips.findIndex((clip) => clip.id === dragPreview.clipId));
    const draggedClip = clips[index];
    if (dragPreview.type === 'resize' && draggedClip) {
      const rippleDeltaMs = dragPreview.durationMs - draggedClip.durationMs;
      clips
        .filter((clip) => clip.trackId === draggedClip.trackId && clip.startMs > draggedClip.startMs)
        .forEach((clip) => {
        const rippleX = (clip.startMs + rippleDeltaMs) * pixelsPerMs;
        const rippleY = getClipY(clip.trackId, tracks);
        const rippleWidth = Math.max(36, clip.durationMs * pixelsPerMs);
        context.fillStyle = 'rgba(59, 130, 246, 0.10)';
        context.strokeStyle = 'rgba(96, 165, 250, 0.75)';
        context.lineWidth = 1.5;
        context.setLineDash([6, 5]);
        roundRect(context, rippleX, rippleY, rippleWidth, TRACK_HEIGHT, 10);
        context.fill();
        context.stroke();
        context.setLineDash([]);
        });
    }
    const previewClip = clips[index];
    const previewTrackId = dragPreview.trackId ?? previewClip?.trackId ?? tracks[0]?.id ?? 'track-1';
    const x = dragPreview.startMs * pixelsPerMs;
    const y = getClipY(previewTrackId, tracks);
    const clipWidth = Math.max(36, dragPreview.durationMs * pixelsPerMs);
    context.fillStyle = 'rgba(59, 130, 246, 0.18)';
    context.strokeStyle = dragPreview.snapped ? getCanvasColor('--heroui-accent', '#8a4b16') : '#60a5fa';
    context.lineWidth = 2;
    context.setLineDash([8, 5]);
    roundRect(context, x, y, clipWidth, TRACK_HEIGHT, 10);
    context.fill();
    context.stroke();
    context.setLineDash([]);

    context.strokeStyle = getCanvasColor('--heroui-accent', '#8a4b16');
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(x, RULER_HEIGHT);
    context.lineTo(x, height);
    context.stroke();
    context.fillStyle = getCanvasColor('--heroui-accent', '#8a4b16');
    context.font = '11px system-ui, sans-serif';
    context.fillText(`Drop ${formatTime(dragPreview.startMs)}`, x + 6, Math.max(18, y - 8));
  }

  const playheadX = playheadMs * pixelsPerMs;
  context.strokeStyle = getCanvasColor('--heroui-accent', '#8a4b16');
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(playheadX, 0);
  context.lineTo(playheadX, height);
  context.stroke();

  context.fillStyle = getCanvasColor('--heroui-accent', '#8a4b16');
  context.beginPath();
  context.moveTo(playheadX, RULER_HEIGHT - 2);
  context.lineTo(playheadX - 6, RULER_HEIGHT - 12);
  context.lineTo(playheadX + 6, RULER_HEIGHT - 12);
  context.closePath();
  context.fill();
}

function drawGrid(
  context: CanvasRenderingContext2D,
  tracks: TimelineTrack[],
  pixelsPerMs: number,
  width: number,
  height: number,
): void {
  context.fillStyle = '#101217';
  context.fillRect(0, 0, width, RULER_HEIGHT);
  context.strokeStyle = '#2a2e35';
  context.beginPath();
  context.moveTo(0, RULER_HEIGHT);
  context.lineTo(width, RULER_HEIGHT);
  context.stroke();

  tracks.forEach((track) => {
    const y = getClipY(track.id, tracks);
    context.fillStyle = track.muted ? '#171a20' : '#1b1f26';
    context.fillRect(0, y - TRACK_GAP / 2, width, TRACK_HEIGHT + TRACK_GAP);
    context.strokeStyle = '#2a2e35';
    context.beginPath();
    context.moveTo(0, y + TRACK_HEIGHT + TRACK_GAP / 2);
    context.lineTo(width, y + TRACK_HEIGHT + TRACK_GAP / 2);
    context.stroke();
  });

  context.strokeStyle = 'rgba(124, 134, 148, 0.24)';
  context.lineWidth = 1;
  context.fillStyle = '#8d96a3';
  context.font = '11px system-ui, sans-serif';

  const majorStepMs = getRulerStepMs(pixelsPerMs);
  const minorStepMs = majorStepMs / 4;
  for (let tickMs = 0; tickMs * pixelsPerMs < width; tickMs += minorStepMs) {
    const x = tickMs * pixelsPerMs;
    const isMajor = Math.round(tickMs) % majorStepMs === 0;
    context.beginPath();
    context.moveTo(x, isMajor ? RULER_HEIGHT - 14 : RULER_HEIGHT - 6);
    context.lineTo(x, isMajor ? height : RULER_HEIGHT);
    context.stroke();
    if (isMajor) {
      context.fillText(formatRulerTime(tickMs), x + 6, 20);
    }
  }
}

function getRulerStepMs(pixelsPerMs: number): number {
  const minLabelSpacingPx = 72;
  const preferredSteps = [100, 250, 500, 1_000, 2_000, 5_000, 10_000, 30_000, 60_000];
  return preferredSteps.find((stepMs) => stepMs * pixelsPerMs >= minLabelSpacingPx)
    ?? preferredSteps[preferredSteps.length - 1];
}

function formatRulerTime(ms: number): string {
  if (ms < 60_000) {
    const seconds = ms / 1_000;
    return Number.isInteger(seconds) ? `${seconds}s` : `${seconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1_000).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function drawWaveform(
  context: CanvasRenderingContext2D,
  clip: TimelineClip,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  if (width <= 8 || height <= 4) return;
  const barCount = Math.max(8, Math.floor(width / 5));
  const centerY = y + height / 2;
  context.fillStyle = clip.status === 'ready'
    ? 'rgba(8, 24, 30, 0.46)'
    : 'rgba(255, 255, 255, 0.18)';
  for (let index = 0; index < barCount; index += 1) {
    const seed = Math.abs(hashString(`${clip.id}:${index}`));
    const amplitude = 0.24 + ((seed % 100) / 100) * 0.72;
    const barHeight = Math.max(2, height * amplitude);
    const barX = x + index * (width / barCount);
    context.fillRect(barX, centerY - barHeight / 2, 2, barHeight);
  }
}

function getClipFill(clip: TimelineClip, index: number): string {
  if (clip.status === 'failed') return '#9f2b35';
  if (clip.status === 'generating') return '#a46c1b';
  if (clip.status === 'ready') return '#168ca5';

  const palette = [
    '#2c6f9f',
    '#5d4d9f',
    '#8c4b80',
    '#9a6a2f',
    '#247d86',
    '#3f5f9f',
    '#3f7d5a',
  ];
  const key = clip.voiceId || clip.role || clip.id;
  return palette[Math.abs(hashString(key)) % palette.length] ?? palette[index % palette.length];
}

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
  }
  return hash;
}

function hitTest(
  event: React.PointerEvent<HTMLCanvasElement>,
  clips: TimelineClip[],
  tracks: TimelineTrack[],
  pixelsPerMs: number,
  canvas: HTMLCanvasElement | null,
): { clip: TimelineClip; edge: 'body' | 'end' } | null {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;

  for (let index = clips.length - 1; index >= 0; index -= 1) {
    const clip = clips[index];
    const clipX = clip.startMs * pixelsPerMs;
    const clipY = getClipY(clip.trackId, tracks);
    const clipWidth = Math.max(36, clip.durationMs * pixelsPerMs);
    const isInsideX = x >= clipX && x <= clipX + clipWidth;
    const isInsideY = y >= clipY && y <= clipY + TRACK_HEIGHT;
    if (isInsideX && isInsideY) {
      return {
        clip,
        edge: x >= clipX + clipWidth - HANDLE_WIDTH * 1.5 ? 'end' : 'body',
      };
    }
  }
  return null;
}

function getTrackIdFromPointer(
  event: React.PointerEvent<HTMLCanvasElement>,
  tracks: TimelineTrack[],
  canvas: HTMLCanvasElement | null,
): string | null {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const y = event.clientY - rect.top;
  const track = tracks.find((item) => {
    const trackY = getClipY(item.id, tracks);
    return y >= trackY - TRACK_GAP / 2 && y <= trackY + TRACK_HEIGHT + TRACK_GAP / 2;
  });
  return track?.id ?? null;
}

function getClipY(trackId: string, tracks: TimelineTrack[]): number {
  const index = Math.max(0, tracks.findIndex((track) => track.id === trackId));
  return TRACK_TOP + index * (TRACK_HEIGHT + TRACK_GAP);
}

function isRulerPointer(
  event: React.PointerEvent<HTMLCanvasElement>,
  canvas: HTMLCanvasElement | null,
): boolean {
  if (!canvas) return false;
  const rect = canvas.getBoundingClientRect();
  return event.clientY - rect.top <= TRACK_TOP;
}

function formatTime(ms: number): string {
  return `${(ms / 1_000).toFixed(2)}s`;
}

function getCanvasColor(variableName: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(variableName).trim();
  if (!value) return fallback;
  if (value.startsWith('#') || value.startsWith('rgb') || value.startsWith('hsl')) return value;
  if (/^\d+(\.\d+)?\s+\d+(\.\d+)?%\s+\d+(\.\d+)?%/.test(value)) {
    return `hsl(${value})`;
  }
  return fallback;
}

function roundRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export default TimelineComposer;
