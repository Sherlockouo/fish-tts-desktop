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
  Redo2,
  Square,
  Trash2,
  Undo2,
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
const TIMELINE_RIGHT_PADDING = 420;
const LONG_PRESS_DRAG_MS = 220;
const DRAG_START_THRESHOLD_PX = 5;
const TIMELINE_GAP_MS = 200;

type DragState =
  | {
      type: 'pending';
      clipId: string;
      edge: 'body' | 'end';
      pointerStartX: number;
      pointerStartY: number;
      clipStartMs: number;
      clipDurationMs: number;
      selectedClipIds: string[];
      groupStartMs: Record<string, number>;
      usedSelectionModifier: boolean;
    }
  | {
      type: 'move' | 'resize';
      clipId: string;
      pointerStartX: number;
      pointerStartY: number;
      clipStartMs: number;
      clipDurationMs: number;
      selectedClipIds: string[];
      groupStartMs: Record<string, number>;
    }
  | {
      type: 'seek';
    }
  | {
      type: 'marquee';
      startX: number;
      startY: number;
      currentX: number;
      currentY: number;
    }
  | null;

interface DragPreview {
  clipId: string;
  type: 'move' | 'resize';
  startMs: number;
  durationMs: number;
  trackId?: string;
  snapped: boolean;
  deltaMs?: number;
  group?: ClipLayoutPreview[];
}

interface ClipLayoutPreview {
  clipId: string;
  trackId: string;
  startMs: number;
  durationMs: number;
  isDragged: boolean;
}

interface MarqueeSelection {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

const TimelineComposer: React.FC = observer(() => {
  const store = useStore();
  const { timelineStore } = store;
  const currentTheme = store.theme;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const audioRefsRef = useRef<Set<HTMLAudioElement>>(new Set());
  const playbackTimerRef = useRef<number | null>(null);
  const playbackStartedAtRef = useRef(0);
  const playbackStartMsRef = useRef(0);
  const playbackTokenRef = useRef(0);
  const dragRef = useRef<DragState>(null);
  const dragPreviewRef = useRef<DragPreview | null>(null);
  const dragStartTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const [hoveredClipId, setHoveredClipId] = useState<string | null>(null);
  const [activeEditorClipId, setActiveEditorClipId] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const [marqueeSelection, setMarqueeSelection] = useState<MarqueeSelection | null>(null);
  const [viewport, setViewport] = useState({ left: 0, width: 900 });

  const tracks = timelineStore.activeTracks;
  const pixelsPerMs = BASE_PIXELS_PER_MS * timelineStore.zoom;
  const editorClipId = activeEditorClipId;
  const editorClip = editorClipId
    ? timelineStore.clips.find((clip) => clip.id === editorClipId) ?? null
    : null;
  const baseCanvasWidth = Math.max(
    900,
    Math.ceil(timelineStore.timelineDurationMs * pixelsPerMs) + TIMELINE_RIGHT_PADDING,
  );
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

  const setZoomWithAnchor = (zoom: number, anchorClientX?: number): void => {
    const scrollElement = timelineScrollRef.current;
    const scrollRect = scrollElement?.getBoundingClientRect();
    const anchorX = scrollElement && scrollRect && anchorClientX != null
      ? anchorClientX - scrollRect.left
      : (scrollElement?.clientWidth ?? 0) / 2;
    const anchorMs = scrollElement
      ? (scrollElement.scrollLeft + anchorX) / pixelsPerMs
      : timelineStore.playheadMs;

    timelineStore.setZoom(zoom);

    window.requestAnimationFrame(() => {
      if (!scrollElement) return;
      const nextPixelsPerMs = BASE_PIXELS_PER_MS * timelineStore.zoom;
      scrollElement.scrollLeft = Math.max(
        0,
        anchorMs * nextPixelsPerMs - anchorX,
      );
    });
  };

  const fitTimelineToViewport = (): void => {
    const scrollElement = timelineScrollRef.current;
    const availableWidth = Math.max(320, scrollElement?.clientWidth ?? 900) - 160;
    const fitZoom = availableWidth / (Math.max(1, timelineStore.timelineDurationMs) * BASE_PIXELS_PER_MS);
    timelineStore.setZoom(fitZoom);
    window.requestAnimationFrame(() => {
      if (scrollElement) scrollElement.scrollLeft = 0;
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
    const updateViewport = (): void => {
      const scrollElement = timelineScrollRef.current;
      if (!scrollElement) return;
      setViewport({
        left: scrollElement.scrollLeft,
        width: scrollElement.clientWidth,
      });
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const context = canvas.getContext('2d');
    if (!context) return;

    const frameId = window.requestAnimationFrame(() => {
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawTimeline(
        context,
        timelineStore.clips,
        timelineStore.selectedClipIds,
        timelineStore.playheadMs,
        hoveredClipId,
        dragPreview,
        tracks,
        pixelsPerMs,
        canvasWidth,
        canvasHeight,
        marqueeSelection,
        viewport.left,
        viewport.width,
      );
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [
    canvasHeight,
    canvasSignature,
    canvasWidth,
    dragPreview,
    hoveredClipId,
    marqueeSelection,
    pixelsPerMs,
    trackSignature,
    tracks,
    timelineStore.playheadMs,
    timelineStore.selectedClipIds,
    currentTheme,
    viewport.left,
    viewport.width,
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

  const clearDragStartTimer = useCallback((): void => {
    if (dragStartTimerRef.current != null) {
      window.clearTimeout(dragStartTimerRef.current);
      dragStartTimerRef.current = null;
    }
  }, []);

  const updateDragPreview = useCallback((preview: DragPreview | null): void => {
    dragPreviewRef.current = preview;
    setDragPreview(preview);
  }, []);

  const beginPendingDrag = useCallback((): void => {
    if (!dragRef.current || dragRef.current.type !== 'pending') return;
    const pending = dragRef.current;
    dragRef.current = {
      type: pending.edge === 'end' ? 'resize' : 'move',
      clipId: pending.clipId,
      pointerStartX: pending.pointerStartX,
      pointerStartY: pending.pointerStartY,
      clipStartMs: pending.clipStartMs,
      clipDurationMs: pending.clipDurationMs,
      selectedClipIds: pending.selectedClipIds,
      groupStartMs: pending.groupStartMs,
    };
    setActiveEditorClipId(null);
    updateDragPreview({
      clipId: pending.clipId,
      type: pending.edge === 'end' ? 'resize' : 'move',
      startMs: pending.clipStartMs,
      durationMs: pending.clipDurationMs,
      trackId: undefined,
      snapped: timelineStore.snapEnabled,
      deltaMs: 0,
      group: getGroupDragPreview(
        timelineStore.clips,
        pending.selectedClipIds,
        pending.groupStartMs,
        0,
      ),
    });
  }, [timelineStore.clips, timelineStore.snapEnabled, updateDragPreview]);

  useEffect(() => () => {
    clearDragStartTimer();
    if (scrollRafRef.current != null) {
      window.cancelAnimationFrame(scrollRafRef.current);
    }
    stopPreview();
  }, [clearDragStartTimer, stopPreview]);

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
    if (!hit) {
      const point = getCanvasPoint(event, canvasRef.current);
      if (point && point.y >= RULER_HEIGHT) {
        event.currentTarget.setPointerCapture(event.pointerId);
        const marquee = {
          type: 'marquee' as const,
          startX: point.x,
          startY: point.y,
          currentX: point.x,
          currentY: point.y,
        };
        dragRef.current = marquee;
        setMarqueeSelection(marquee);
      } else {
        dragRef.current = null;
      }
      setActiveEditorClipId(null);
      setHoveredClipId(null);
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    const isSelectionModifier = event.shiftKey || event.metaKey || event.ctrlKey;
    if (isSelectionModifier) {
      timelineStore.toggleClipSelection(hit.clip.id);
      if (!timelineStore.selectedClipIds.includes(hit.clip.id)) {
        dragRef.current = null;
        setHoveredClipId(null);
        return;
      }
    } else if (!timelineStore.selectedClipIds.includes(hit.clip.id)) {
      timelineStore.selectClip(hit.clip.id);
    }
    const selectedClipIds = timelineStore.selectedClipIds.includes(hit.clip.id)
      ? [...timelineStore.selectedClipIds]
      : [hit.clip.id];
    const groupStartMs = Object.fromEntries(
      timelineStore.clips
        .filter((clip) => selectedClipIds.includes(clip.id))
        .map((clip) => [clip.id, clip.startMs]),
    );
    setHoveredClipId(hit.clip.id);
    clearDragStartTimer();
    dragRef.current = {
      type: 'pending',
      clipId: hit.clip.id,
      edge: hit.edge,
      pointerStartX: event.clientX,
      pointerStartY: event.clientY,
      clipStartMs: hit.clip.startMs,
      clipDurationMs: hit.clip.durationMs,
      selectedClipIds,
      groupStartMs,
      usedSelectionModifier: isSelectionModifier,
    };
    dragStartTimerRef.current = window.setTimeout(() => {
      dragStartTimerRef.current = null;
      beginPendingDrag();
    }, LONG_PRESS_DRAG_MS);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    if (!dragRef.current) {
    const hit = hitTest(event, timelineStore.clips, tracks, pixelsPerMs, canvasRef.current);
      setHoveredClipId(hit?.clip.id ?? null);
      return;
    }
    if (dragRef.current.type === 'pending') {
      const distancePx = Math.hypot(
        event.clientX - dragRef.current.pointerStartX,
        event.clientY - dragRef.current.pointerStartY,
      );
      if (distancePx < DRAG_START_THRESHOLD_PX) return;
      clearDragStartTimer();
      beginPendingDrag();
      if (!dragRef.current || dragRef.current.type === 'pending') return;
    }
    if (dragRef.current.type === 'seek') {
      setPlayheadFromPointer(event);
      return;
    }
    if (dragRef.current.type === 'marquee') {
      const point = getCanvasPoint(event, canvasRef.current);
      if (!point) return;
      const marquee = {
        ...dragRef.current,
        currentX: point.x,
        currentY: point.y,
      };
      dragRef.current = marquee;
      setMarqueeSelection(marquee);
      return;
    }

    const deltaMs = (event.clientX - dragRef.current.pointerStartX) / pixelsPerMs;
    if (dragRef.current.type === 'move') {
      const snappedStartMs = timelineStore.snapMs(Math.max(0, dragRef.current.clipStartMs + deltaMs));
      const groupMinStartMs = Math.min(...Object.values(dragRef.current.groupStartMs));
      const snappedDeltaMs = Math.max(snappedStartMs - dragRef.current.clipStartMs, -groupMinStartMs);
      updateDragPreview({
        clipId: dragRef.current.clipId,
        type: 'move',
        startMs: snappedStartMs,
        durationMs: dragRef.current.clipDurationMs,
        trackId: dragRef.current.selectedClipIds.length > 1
          ? undefined
          : getTrackIdFromPointer(event, tracks, canvasRef.current) ?? undefined,
        snapped: timelineStore.snapEnabled,
        deltaMs: snappedDeltaMs,
        group: getGroupDragPreview(
          timelineStore.clips,
          dragRef.current.selectedClipIds,
          dragRef.current.groupStartMs,
          snappedDeltaMs,
        ),
      });
    } else {
      const unsnappedDurationMs = Math.max(500, dragRef.current.clipDurationMs + deltaMs);
      updateDragPreview({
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
    const pointerState = dragRef.current;
    clearDragStartTimer();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const committedPreview = dragPreviewRef.current;
    if (pointerState?.type === 'marquee') {
      const selectedIds = getClipIdsInMarquee(
        timelineStore.clips,
        tracks,
        pixelsPerMs,
        pointerState,
      );
      timelineStore.setSelectedClips(selectedIds);
    } else if (committedPreview) {
      if (committedPreview.type === 'move') {
        if (committedPreview.group && committedPreview.group.length > 1) {
          timelineStore.moveSelectedClips(committedPreview.deltaMs ?? 0);
        } else {
          timelineStore.moveClip(committedPreview.clipId, committedPreview.startMs, committedPreview.trackId);
        }
      } else {
        timelineStore.resizeClip(committedPreview.clipId, committedPreview.durationMs);
        timelineStore.rippleFrom(committedPreview.clipId);
      }
    } else if (pointerState?.type === 'pending' && !pointerState.usedSelectionModifier) {
      timelineStore.selectClip(pointerState.clipId);
      setActiveEditorClipId(pointerState.clipId);
      setHoveredClipId(pointerState.clipId);
    }
    dragRef.current = null;
    updateDragPreview(null);
    setMarqueeSelection(null);
  };

  const handlePointerCancel = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    clearDragStartTimer();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    updateDragPreview(null);
    setMarqueeSelection(null);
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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (isShortcutTargetBlocked(event.target)) return;
      const key = event.key.toLowerCase();
      const isTimelineZoomCombo = (event.metaKey || event.ctrlKey) && (key === '=' || key === '+' || key === '-');
      const isUndoRedoCombo = (event.metaKey || event.ctrlKey) && key === 'z';
      if ((event.metaKey || event.ctrlKey || event.altKey) && !isTimelineZoomCombo && !isUndoRedoCombo) return;

      if (isUndoRedoCombo) {
        event.preventDefault();
        if (event.shiftKey) {
          timelineStore.redo();
        } else {
          timelineStore.undo();
        }
      } else if (key === ' ' || key === 'k') {
        event.preventDefault();
        if (timelineStore.isPreviewing) {
          stopPreview();
        } else {
          void playFrom(timelineStore.playheadMs);
        }
      } else if (key === 'escape') {
        event.preventDefault();
        stopPreview();
        setActiveEditorClipId(null);
        setHoveredClipId(null);
      } else if (key === 'j') {
        event.preventDefault();
        stopPreview();
        timelineStore.setPlayhead(timelineStore.playheadMs - (event.shiftKey ? 5_000 : 1_000));
      } else if (key === 'l') {
        event.preventDefault();
        if (!timelineStore.isPreviewing) void playFrom(timelineStore.playheadMs);
      } else if (key === 'home') {
        event.preventDefault();
        stopPreview();
        timelineStore.setPlayhead(0);
      } else if (key === 'end') {
        event.preventDefault();
        stopPreview();
        timelineStore.setPlayhead(timelineStore.timelineDurationMs);
      } else if (key === '=' || key === '+') {
        event.preventDefault();
        setZoomWithAnchor(timelineStore.zoom * 1.2);
      } else if (key === '-') {
        event.preventDefault();
        setZoomWithAnchor(timelineStore.zoom / 1.2);
      } else if (event.shiftKey && key === 'z') {
        event.preventDefault();
        fitTimelineToViewport();
      } else if (key === 'n') {
        event.preventDefault();
        timelineStore.toggleSnap();
      } else if (key === ',' || key === '.') {
        event.preventDefault();
        if (timelineStore.clips.length === 0) return;
        const currentIndex = selectedClipIndex >= 0 ? selectedClipIndex : 0;
        const nextIndex = key === ','
          ? Math.max(0, currentIndex - 1)
          : Math.min(timelineStore.clips.length - 1, currentIndex + 1);
        const nextClip = timelineStore.clips[nextIndex];
        timelineStore.selectClip(nextClip.id);
        timelineStore.setPlayhead(nextClip.startMs);
      } else if ((key === 'delete' || key === 'backspace') && selectedClip) {
        event.preventDefault();
        timelineStore.removeClip(selectedClip.id);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [
    fitTimelineToViewport,
    playFrom,
    selectedClip,
    selectedClipIndex,
    setZoomWithAnchor,
    stopPreview,
    timelineStore,
  ]);

  const handleTimelineWheel = useCallback((event: WheelEvent): void => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const zoomFactor = Math.exp(-event.deltaY * 0.0025);
    setZoomWithAnchor(timelineStore.zoom * zoomFactor, event.clientX);
  }, [setZoomWithAnchor, timelineStore.zoom]);

  useEffect(() => {
    const scrollElement = timelineScrollRef.current;
    if (!scrollElement) return;
    scrollElement.addEventListener('wheel', handleTimelineWheel, { passive: false });
    return () => scrollElement.removeEventListener('wheel', handleTimelineWheel);
  }, [handleTimelineWheel]);

  const handleTimelineScroll = (): void => {
    if (scrollRafRef.current != null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const scrollElement = timelineScrollRef.current;
      if (!scrollElement) return;
      setViewport({
        left: scrollElement.scrollLeft,
        width: scrollElement.clientWidth,
      });
    });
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
              Click clips to edit. Long press or drag clips to move them.
            </Card.Description>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Chip size="sm" variant="soft">
              {generatedCount}/{timelineStore.clips.length} generated
            </Chip>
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
          <Button
            size="sm"
            variant="outline"
            onPress={() => timelineStore.exportClips()}
            isDisabled={timelineStore.isExporting || timelineStore.clips.length === 0}
          >
            <Download size={14} />
            Export Clips
          </Button>
          </div>
        </div>
      </Card>

      <div className="tts-timeline-panel overflow-hidden rounded-2xl">
        <div className="tts-timeline-header flex border-b">
          <div
            className="tts-timeline-track-header flex shrink-0 items-center justify-between gap-2 border-r px-2 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted"
            style={{ width: TRACK_HEADER_WIDTH }}
          >
            <span>Tracks</span>
            <Button isIconOnly size="sm" variant="ghost" onPress={() => timelineStore.addTrack()} aria-label="Add track">
              <Plus size={14} />
            </Button>
          </div>
          <div className="relative min-w-0 flex-1 px-3 py-2">
            <div className="flex flex-wrap items-center justify-end gap-2">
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
                {timelineStore.isPreviewing ? 'Pause' : 'Play'}
              </Button>
              <Button isIconOnly size="sm" variant="ghost" onPress={stopPreview} aria-label="Stop preview">
                <Square size={14} />
              </Button>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={playSelectedClip}
                isDisabled={!selectedClip?.audioUrl || selectedClipMuted || timelineStore.isPreviewing}
                aria-label="Play selected clip"
              >
                <Play size={14} />
              </Button>
              <Chip className="w-[90px] justify-center text-center" size="sm" variant="soft" color="accent">
                {formatTime(timelineStore.playheadMs)}
              </Chip>
              <Button isIconOnly size="sm" variant="ghost" onPress={() => timelineStore.undo()} isDisabled={!timelineStore.canUndo} aria-label="Undo timeline action">
                <Undo2 size={14} />
              </Button>
              <Button isIconOnly size="sm" variant="ghost" onPress={() => timelineStore.redo()} isDisabled={!timelineStore.canRedo} aria-label="Redo timeline action">
                <Redo2 size={14} />
              </Button>
              <Button
                size="sm"
                variant={timelineStore.snapEnabled ? 'primary' : 'ghost'}
                onPress={() => timelineStore.toggleSnap()}
              >
                <Magnet size={14} />
                Snap
              </Button>
              <Button size="sm" variant="ghost" onPress={() => timelineStore.addClip(selectedClip?.id)}>
                <Plus size={14} />
                Clip
              </Button>
              <Button isIconOnly size="sm" variant="ghost" onPress={() => setZoomWithAnchor(timelineStore.zoom / 1.25)} aria-label="Zoom out timeline">
                <ZoomOut size={14} />
              </Button>
              <input
                className="h-1.5 w-36"
                style={{ accentColor: 'hsl(var(--heroui-accent))' }}
                type="range"
                min={0.001}
                max={4}
                step={0.005}
                value={timelineStore.zoom}
                onChange={(event) => setZoomWithAnchor(Number(event.target.value))}
                aria-label="Timeline zoom"
              />
              <span className="min-w-10 text-center text-xs tabular-nums text-muted">
                {Math.round(timelineStore.zoom * 100)}%
              </span>
              <Button isIconOnly size="sm" variant="ghost" onPress={() => setZoomWithAnchor(timelineStore.zoom * 1.25)} aria-label="Zoom in timeline">
                <ZoomIn size={14} />
              </Button>
              <Button size="sm" variant="ghost" onPress={fitTimelineToViewport}>
                Fit
              </Button>
            </div>
          </div>
        </div>
        <div className="flex max-h-[540px] min-h-[260px] overflow-y-auto">
          <div
            className="tts-timeline-track-header relative shrink-0 border-r"
            style={{ width: TRACK_HEADER_WIDTH, height: canvasHeight }}
          >
            <div className="border-b border-border px-3 text-[10px] text-muted" style={{ height: TRACK_TOP }}>
              <div className="flex h-full items-end pb-2">00:00</div>
            </div>
            {tracks.map((track) => (
              <div
                key={track.id}
                className="absolute flex items-center gap-2 border-b border-border px-2"
                style={{
                  top: getClipY(track.id, tracks),
                  width: TRACK_HEADER_WIDTH,
                  height: TRACK_HEIGHT,
                }}
              >
                <button
                  type="button"
                  className="tts-timeline-control grid h-7 w-7 place-items-center rounded-md transition-colors"
                  onClick={() => {
                    timelineStore.toggleTrackMute(track.id);
                    if (timelineStore.isPreviewing) stopPreview();
                  }}
                  aria-label={track.muted ? `Unmute ${track.name}` : `Mute ${track.name}`}
                >
                  {track.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
                <input
                  className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-foreground outline-none"
                  value={track.name}
                  onChange={(event) => timelineStore.renameTrack(track.id, event.target.value)}
                />
                <button
                  type="button"
                  className="tts-timeline-control grid h-7 w-7 place-items-center rounded-md transition-colors disabled:opacity-45"
                  onClick={() => {
                    void timelineStore.generateClips(timelineStore.clips.filter((clip) => clip.trackId === track.id));
                  }}
                  disabled={!timelineStore.clips.some((clip) => clip.trackId === track.id)}
                  aria-label={`Generate clips on ${track.name}`}
                >
                  <Wand2 size={14} />
                </button>
                <span className="tts-timeline-count rounded px-1.5 py-0.5 text-[10px] tabular-nums">
                  {timelineStore.clips.filter((clip) => clip.trackId === track.id).length}
                </span>
              </div>
            ))}
          </div>
          <div
            ref={timelineScrollRef}
            className="min-w-0 flex-1 overflow-x-auto bg-[hsl(var(--timeline-canvas))]"
            onScroll={handleTimelineScroll}
          >
            <div className="relative" style={{ width: canvasWidth, height: canvasHeight }}>
              <canvas
                ref={canvasRef}
                className="absolute left-0 top-0 cursor-crosshair"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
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
      className="absolute z-10 max-h-[180px] overflow-y-auto rounded-2xl border border-accent/70 bg-surface/95 p-2 text-foreground shadow-xl backdrop-blur"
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
        {clip.emotion && (
          <div className="rounded-xl bg-accent-soft px-3 py-1 text-xs text-accent">
            Emotion: {clip.emotion}
          </div>
        )}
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
  selectedClipIds: string[],
  playheadMs: number,
  hoveredClipId: string | null,
  dragPreview: DragPreview | null,
  tracks: TimelineTrack[],
  pixelsPerMs: number,
  width: number,
  height: number,
  marqueeSelection: MarqueeSelection | null,
  viewportLeft: number,
  viewportWidth: number,
): void {
  const visibleLeft = Math.max(0, viewportLeft - 240);
  const visibleRight = Math.min(width, viewportLeft + viewportWidth + 240);
  const visibleWidth = Math.max(0, visibleRight - visibleLeft);
  context.clearRect(visibleLeft, 0, visibleWidth, height);
  context.fillStyle = getCanvasColor('--timeline-canvas', '#eef1f5');
  context.fillRect(visibleLeft, 0, visibleWidth, height);

  drawGrid(context, tracks, pixelsPerMs, height, visibleLeft, visibleRight);

  clips.forEach((clip, index) => {
    const track = tracks.find((item) => item.id === clip.trackId);
    const x = clip.startMs * pixelsPerMs;
    const y = getClipY(clip.trackId, tracks);
    const clipWidth = Math.max(36, clip.durationMs * pixelsPerMs);
    if (x + clipWidth < visibleLeft || x > visibleRight) return;
    const isSelected = selectedClipIds.includes(clip.id);
    const isHovered = hoveredClipId === clip.id;
    const isBeingDragged = dragPreview?.clipId === clip.id;
    const clipFill = getClipFill(clip, index);
    const clipLabelColor = getReadableTextColor(clipFill);

    context.globalAlpha = isBeingDragged ? 0.35 : track?.muted ? 0.42 : 1;
    context.fillStyle = clipFill;
    roundRect(context, x, y + 2, clipWidth, TRACK_HEIGHT - 4, 4);
    context.fill();
    context.fillStyle = clip.status === 'ready' ? getCanvasColor('--heroui-accent', '#007aff') : getCanvasColor('--timeline-control-hover', '#d9dee7');
    roundRect(context, x, y + 2, clipWidth, 6, 4);
    context.fill();
    context.globalAlpha = 1;

    context.strokeStyle = isSelected
      ? getCanvasColor('--heroui-accent', '#007aff')
      : isHovered
        ? getCanvasColor('--timeline-text-muted', '#68707c')
        : getCanvasColor('--timeline-border', '#d5dbe5');
    context.lineWidth = isSelected || isHovered ? 2 : 1;
    context.stroke();

    context.fillStyle = getCanvasColor('--timeline-control-hover', '#d9dee7');
    roundRect(context, x + clipWidth - HANDLE_WIDTH, y + 9, 4, TRACK_HEIGHT - 18, 2);
    context.fill();

    context.save();
    roundRect(context, x, y + 2, clipWidth, TRACK_HEIGHT - 4, 4);
    context.clip();
    drawWaveform(
      context,
      clip,
      x + 6,
      y + 17,
      Math.max(0, clipWidth - 12),
      TRACK_HEIGHT - 21,
      visibleLeft,
      visibleRight,
    );
    context.fillStyle = clipLabelColor;
    context.font = '600 12px system-ui, sans-serif';
    context.fillText(clip.voiceId || clip.role || 'Default', x + 10, y + 17);
    context.font = '11px system-ui, sans-serif';
    context.fillStyle = toAlpha(clipLabelColor, 0.74);
    context.fillText(clip.text.slice(0, 48), x + 10, y + 32);
    context.restore();

    if (clip.generatedDurationMs != null) {
      const generatedX = x + clip.generatedDurationMs * pixelsPerMs;
      context.strokeStyle = getCanvasColor('--heroui-foreground-500', '#68707c');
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
    if (dragPreview.type === 'move' && dragPreview.group && dragPreview.group.length > 1) {
      dragPreview.group.forEach((preview) => {
        const previewX = preview.startMs * pixelsPerMs;
        const previewY = getClipY(preview.trackId, tracks);
        const previewWidth = Math.max(36, preview.durationMs * pixelsPerMs);
        context.fillStyle = preview.isDragged ? toAlpha(getCanvasColor('--heroui-accent', '#007aff'), 0.22) : toAlpha(getCanvasColor('--heroui-warning-500', '#f59e0b'), 0.12);
        context.strokeStyle = preview.isDragged ? getCanvasColor('--heroui-accent', '#007aff') : getCanvasColor('--heroui-warning-500', '#f59e0b');
        context.lineWidth = preview.isDragged ? 2 : 1.5;
        context.setLineDash(preview.isDragged ? [8, 5] : [5, 5]);
        roundRect(context, previewX, previewY + 2, previewWidth, TRACK_HEIGHT - 4, 4);
        context.fill();
        context.stroke();
        context.setLineDash([]);
      });
    } else if (dragPreview.type === 'move') {
      getMoveReflowPreview(clips, dragPreview).forEach((preview) => {
        const sourceClip = clips.find((clip) => clip.id === preview.clipId);
        if (!sourceClip) return;
        const previewX = preview.startMs * pixelsPerMs;
        const previewY = getClipY(preview.trackId, tracks);
        const previewWidth = Math.max(36, preview.durationMs * pixelsPerMs);
        context.fillStyle = preview.isDragged ? toAlpha(getCanvasColor('--heroui-accent', '#007aff'), 0.22) : toAlpha(getCanvasColor('--heroui-warning-500', '#f59e0b'), 0.12);
        context.strokeStyle = preview.isDragged ? getCanvasColor('--heroui-accent', '#007aff') : getCanvasColor('--heroui-warning-500', '#f59e0b');
        context.lineWidth = preview.isDragged ? 2 : 1.5;
        context.setLineDash(preview.isDragged ? [8, 5] : [5, 5]);
        roundRect(context, previewX, previewY + 2, previewWidth, TRACK_HEIGHT - 4, 4);
        context.fill();
        context.stroke();
        context.setLineDash([]);
      });
    }
    if (dragPreview.type === 'resize' && draggedClip) {
      getResizeReflowPreview(clips, draggedClip, dragPreview.durationMs).forEach((preview) => {
        const rippleX = preview.startMs * pixelsPerMs;
        const rippleY = getClipY(preview.trackId, tracks);
        const rippleWidth = Math.max(36, preview.durationMs * pixelsPerMs);
        context.fillStyle = preview.isDragged ? toAlpha(getCanvasColor('--heroui-accent', '#007aff'), 0.18) : toAlpha(getCanvasColor('--heroui-warning-500', '#f59e0b'), 0.12);
        context.strokeStyle = preview.isDragged ? getCanvasColor('--heroui-accent', '#007aff') : getCanvasColor('--heroui-warning-500', '#f59e0b');
        context.lineWidth = preview.isDragged ? 2 : 1.5;
        context.setLineDash([6, 5]);
        roundRect(context, rippleX, rippleY + 2, rippleWidth, TRACK_HEIGHT - 4, 4);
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
    if (dragPreview.type !== 'move') {
      context.fillStyle = toAlpha(getCanvasColor('--heroui-accent', '#007aff'), 0.18);
      context.strokeStyle = dragPreview.snapped ? getCanvasColor('--heroui-accent', '#007aff') : getCanvasColor('--heroui-primary-500', '#60a5fa');
      context.lineWidth = 2;
      context.setLineDash([8, 5]);
      roundRect(context, x, y + 2, clipWidth, TRACK_HEIGHT - 4, 4);
      context.fill();
      context.stroke();
      context.setLineDash([]);
    }

    context.strokeStyle = getCanvasColor('--heroui-accent', '#007aff');
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(x, RULER_HEIGHT);
    context.lineTo(x, height);
    context.stroke();
    context.fillStyle = getCanvasColor('--heroui-accent', '#007aff');
    context.font = '11px system-ui, sans-serif';
    context.fillText(`Drop ${formatTime(dragPreview.startMs)}`, x + 6, Math.max(18, y - 8));
  }

  if (marqueeSelection) {
    const rect = getNormalizedRect(
      marqueeSelection.startX,
      marqueeSelection.startY,
      marqueeSelection.currentX,
      marqueeSelection.currentY,
    );
    context.fillStyle = toAlpha(getCanvasColor('--heroui-accent', '#007aff'), 0.12);
    context.strokeStyle = getCanvasColor('--heroui-accent', '#007aff');
    context.lineWidth = 1.5;
    context.setLineDash([6, 4]);
    context.fillRect(rect.left, rect.top, rect.width, rect.height);
    context.strokeRect(rect.left, rect.top, rect.width, rect.height);
    context.setLineDash([]);
  }

  const playheadX = playheadMs * pixelsPerMs;
  if (playheadX >= visibleLeft && playheadX <= visibleRight) {
    context.strokeStyle = getCanvasColor('--heroui-accent', '#007aff');
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(playheadX, 0);
    context.lineTo(playheadX, height);
    context.stroke();

    context.fillStyle = getCanvasColor('--heroui-accent', '#007aff');
    context.beginPath();
    context.moveTo(playheadX, RULER_HEIGHT - 2);
    context.lineTo(playheadX - 6, RULER_HEIGHT - 12);
    context.lineTo(playheadX + 6, RULER_HEIGHT - 12);
    context.closePath();
    context.fill();
  }
}

function drawGrid(
  context: CanvasRenderingContext2D,
  tracks: TimelineTrack[],
  pixelsPerMs: number,
  height: number,
  visibleLeft: number,
  visibleRight: number,
): void {
  context.fillStyle = getCanvasColor('--timeline-ruler', '#ffffff');
  context.fillRect(visibleLeft, 0, visibleRight - visibleLeft, RULER_HEIGHT);
  context.strokeStyle = getCanvasColor('--timeline-border', '#d5dbe5');
  context.beginPath();
  context.moveTo(visibleLeft, RULER_HEIGHT);
  context.lineTo(visibleRight, RULER_HEIGHT);
  context.stroke();

  tracks.forEach((track) => {
    const y = getClipY(track.id, tracks);
    context.fillStyle = getCanvasColor(track.muted ? '--timeline-track-muted' : '--timeline-track', '#ffffff');
    context.fillRect(visibleLeft, y - TRACK_GAP / 2, visibleRight - visibleLeft, TRACK_HEIGHT + TRACK_GAP);
    context.strokeStyle = getCanvasColor('--timeline-border', '#d5dbe5');
    context.beginPath();
    context.moveTo(visibleLeft, y + TRACK_HEIGHT + TRACK_GAP / 2);
    context.lineTo(visibleRight, y + TRACK_HEIGHT + TRACK_GAP / 2);
    context.stroke();
  });

  context.strokeStyle = toAlpha(getCanvasColor('--timeline-text-muted', '#68707c'), 0.24);
  context.lineWidth = 1;
  context.fillStyle = getCanvasColor('--timeline-text-muted', '#68707c');
  context.font = '11px system-ui, sans-serif';

  const majorStepMs = getRulerStepMs(pixelsPerMs);
  const minorStepMs = majorStepMs / 4;
  const firstTickMs = Math.max(0, Math.floor((visibleLeft / pixelsPerMs) / minorStepMs) * minorStepMs);
  const lastTickMs = Math.ceil((visibleRight / pixelsPerMs) / minorStepMs) * minorStepMs;
  for (let tickMs = firstTickMs; tickMs <= lastTickMs; tickMs += minorStepMs) {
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
  visibleLeft: number,
  visibleRight: number,
): void {
  if (width <= 8 || height <= 4) return;
  const barCount = Math.max(8, Math.floor(width / 5));
  const barStep = width / barCount;
  const firstBarIndex = Math.max(0, Math.floor((visibleLeft - x) / barStep) - 1);
  const lastBarIndex = Math.min(barCount - 1, Math.ceil((visibleRight - x) / barStep) + 1);
  if (firstBarIndex > lastBarIndex) return;
  const centerY = y + height / 2;
  context.fillStyle = clip.status === 'ready'
    ? 'rgba(8, 24, 30, 0.46)'
    : 'rgba(255, 255, 255, 0.18)';
  for (let index = firstBarIndex; index <= lastBarIndex; index += 1) {
    const seed = Math.abs(hashString(`${clip.id}:${index}`));
    const amplitude = 0.24 + ((seed % 100) / 100) * 0.72;
    const barHeight = Math.max(2, height * amplitude);
    const barX = x + index * barStep;
    context.fillRect(barX, centerY - barHeight / 2, 2, barHeight);
  }
}

function getMoveReflowPreview(clips: TimelineClip[], dragPreview: DragPreview): ClipLayoutPreview[] {
  const draggedClip = clips.find((clip) => clip.id === dragPreview.clipId);
  if (!draggedClip) return [];
  const targetTrackId = dragPreview.trackId ?? draggedClip.trackId;
  const targetTrackClips = clips
    .filter((clip) => clip.trackId === targetTrackId && clip.id !== draggedClip.id)
    .sort((a, b) => a.startMs - b.startMs);
  const insertIndex = targetTrackClips.findIndex((clip) => (
    dragPreview.startMs < clip.startMs + clip.durationMs / 2
  ));
  const orderedClips = [...targetTrackClips];
  orderedClips.splice(
    insertIndex === -1 ? orderedClips.length : insertIndex,
    0,
    draggedClip,
  );

  let cursorMs = 0;
  return orderedClips.map((clip) => {
    const preferredStartMs = clip.id === draggedClip.id ? dragPreview.startMs : clip.startMs;
    const startMs = Math.max(cursorMs, preferredStartMs);
    const preview = {
      clipId: clip.id,
      trackId: targetTrackId,
      startMs,
      durationMs: clip.durationMs,
      isDragged: clip.id === draggedClip.id,
    };
    cursorMs = startMs + clip.durationMs + TIMELINE_GAP_MS;
    return preview;
  });
}

function getGroupDragPreview(
  clips: TimelineClip[],
  selectedClipIds: string[],
  groupStartMs: Record<string, number>,
  deltaMs: number,
): ClipLayoutPreview[] {
  if (selectedClipIds.length <= 1) return [];
  const selectedIds = new Set(selectedClipIds);
  return clips
    .filter((clip) => selectedIds.has(clip.id))
    .map((clip) => ({
      clipId: clip.id,
      trackId: clip.trackId,
      startMs: Math.max(0, (groupStartMs[clip.id] ?? clip.startMs) + deltaMs),
      durationMs: clip.durationMs,
      isDragged: true,
    }));
}

function getResizeReflowPreview(
  clips: TimelineClip[],
  draggedClip: TimelineClip,
  previewDurationMs: number,
): ClipLayoutPreview[] {
  const orderedClips = clips
    .map((clip, clipIndex) => ({ clip, clipIndex }))
    .sort((a, b) => a.clip.startMs - b.clip.startMs || a.clipIndex - b.clipIndex)
    .map(({ clip }) => clip);
  let cursorMs = 0;
  let hasReachedDraggedClip = false;

  return orderedClips.map((clip) => {
    const durationMs = clip.id === draggedClip.id ? previewDurationMs : clip.durationMs;
    let startMs: number;
    if (clip.id === draggedClip.id) {
      startMs = Math.max(cursorMs, clip.startMs);
      hasReachedDraggedClip = true;
    } else if (hasReachedDraggedClip) {
      startMs = cursorMs;
    } else {
      startMs = Math.max(cursorMs, clip.startMs);
    }
    cursorMs = startMs + durationMs + TIMELINE_GAP_MS;
    return {
      clipId: clip.id,
      trackId: clip.trackId,
      startMs,
      durationMs,
      isDragged: clip.id === draggedClip.id,
    };
  });
}

function getClipIdsInMarquee(
  clips: TimelineClip[],
  tracks: TimelineTrack[],
  pixelsPerMs: number,
  marquee: MarqueeSelection,
): string[] {
  const rect = getNormalizedRect(marquee.startX, marquee.startY, marquee.currentX, marquee.currentY);
  if (rect.width < DRAG_START_THRESHOLD_PX && rect.height < DRAG_START_THRESHOLD_PX) return [];
  return clips
    .filter((clip) => {
      const x = clip.startMs * pixelsPerMs;
      const y = getClipY(clip.trackId, tracks);
      const width = Math.max(36, clip.durationMs * pixelsPerMs);
      return rectsIntersect(rect, {
        left: x,
        top: y + 2,
        width,
        height: TRACK_HEIGHT - 4,
      });
    })
    .map((clip) => clip.id);
}

function getCanvasPoint(
  event: React.PointerEvent<HTMLCanvasElement>,
  canvas: HTMLCanvasElement | null,
): { x: number; y: number } | null {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function getNormalizedRect(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
): { left: number; top: number; width: number; height: number } {
  const left = Math.min(startX, currentX);
  const top = Math.min(startY, currentY);
  return {
    left,
    top,
    width: Math.abs(currentX - startX),
    height: Math.abs(currentY - startY),
  };
}

function rectsIntersect(
  a: { left: number; top: number; width: number; height: number },
  b: { left: number; top: number; width: number; height: number },
): boolean {
  return a.left < b.left + b.width
    && a.left + a.width > b.left
    && a.top < b.top + b.height
    && a.top + a.height > b.top;
}

function getClipFill(clip: TimelineClip, index: number): string {
  if (clip.status === 'failed') return getCanvasColor('--heroui-danger-500', '#ff3b30');
  if (clip.status === 'generating') return getCanvasColor('--heroui-warning-500', '#ff9500');
  if (clip.status === 'ready') return getCanvasColor('--heroui-accent', '#007aff');

  const palette = [
    '#007aff',
    '#5856d6',
    '#af52de',
    '#ff2d55',
    '#34c759',
    '#5ac8fa',
    '#ff9500',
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

function toAlpha(color: string, alpha: number): string {
  if (color.startsWith('hsl(')) {
    return color.replace(/^hsl\((.*)\)$/, `hsl($1 / ${alpha})`);
  }
  if (color.startsWith('rgb(')) {
    return color.replace(/^rgb\((.*)\)$/, `rgb($1 / ${alpha})`);
  }
  if (color.startsWith('#')) {
    const normalized = color.length === 4
      ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`
      : color;
    const red = Number.parseInt(normalized.slice(1, 3), 16);
    const green = Number.parseInt(normalized.slice(3, 5), 16);
    const blue = Number.parseInt(normalized.slice(5, 7), 16);
    return `rgb(${red} ${green} ${blue} / ${alpha})`;
  }
  return color;
}

function getReadableTextColor(background: string): string {
  const rgb = parseCssColor(background);
  if (!rgb) return '#ffffff';
  const luminance = getRelativeLuminance(rgb);
  const blackContrast = (luminance + 0.05) / 0.05;
  const whiteContrast = 1.05 / (luminance + 0.05);
  return blackContrast > whiteContrast ? '#111827' : '#ffffff';
}

function parseCssColor(color: string): { red: number; green: number; blue: number } | null {
  const trimmed = color.trim().toLowerCase();
  if (trimmed.startsWith('#')) {
    const normalized = trimmed.length === 4
      ? `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
      : trimmed;
    if (normalized.length !== 7) return null;
    return {
      red: Number.parseInt(normalized.slice(1, 3), 16),
      green: Number.parseInt(normalized.slice(3, 5), 16),
      blue: Number.parseInt(normalized.slice(5, 7), 16),
    };
  }

  const hslMatch = trimmed.match(/^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);
  if (!hslMatch) return null;
  return hslToRgb(Number(hslMatch[1]), Number(hslMatch[2]) / 100, Number(hslMatch[3]) / 100);
}

function hslToRgb(hue: number, saturation: number, lightness: number): { red: number; green: number; blue: number } {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const huePrime = ((hue % 360) + 360) % 360 / 60;
  const x = chroma * (1 - Math.abs((huePrime % 2) - 1));
  const [red1, green1, blue1] = huePrime < 1
    ? [chroma, x, 0]
    : huePrime < 2
      ? [x, chroma, 0]
      : huePrime < 3
        ? [0, chroma, x]
        : huePrime < 4
          ? [0, x, chroma]
          : huePrime < 5
            ? [x, 0, chroma]
            : [chroma, 0, x];
  const match = lightness - chroma / 2;
  return {
    red: Math.round((red1 + match) * 255),
    green: Math.round((green1 + match) * 255),
    blue: Math.round((blue1 + match) * 255),
  };
}

function getRelativeLuminance({ red, green, blue }: { red: number; green: number; blue: number }): number {
  const [linearRed, linearGreen, linearBlue] = [red, green, blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linearRed + 0.7152 * linearGreen + 0.0722 * linearBlue;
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

function isShortcutTargetBlocked(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  if (target.isContentEditable || tagName === 'input' || tagName === 'textarea' || tagName === 'select') {
    return true;
  }
  return Boolean(target.closest('button,a,[role="button"],[role="slider"],[contenteditable="true"]'));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export default TimelineComposer;
