import { FileAudio, Pause, Play, Plus, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { formatTime, useWorkbench } from '../../state/WorkbenchContext';
import type { WorkspaceSnapshot } from '../../types';
import { DEFAULT_MEDIA_DURATION_MS, isTimelineMediaClip } from '../library-utils';
import {
  RULER_HEIGHT,
  TRACK_HEIGHT,
  clipsInRect,
  hitTest,
  layoutClip,
  normalizeRect,
  timeToX,
  trackAtY,
  xToTime,
  type Rect,
  type TimelineClipLayout,
  type TimelineTrackLayout,
} from './geometry';
import { beginTimelineGesture, cancelTimelineGesture, reduceTimelineGesture, type TimelineGesture } from './gesture';
import { cloneSelectionsAtPlayhead, deleteTimelineSelections, insertSegmentAtPlayhead, isSelectionLocked, moveSelections, moveTrackTo, placeMediaOnTimeline, rippleDelete, splitSegmentAt, syncTimelineSelectionWithActiveSegment, type TimelineSelection } from './operations';
import { applyTrackPlacement, segmentTrackId } from './engine';
import { TimelineToolbar } from './TimelineToolbar';
import { useWaveforms, type WaveformData } from './waveform';

type Selection = TimelineSelection;
type Drag =
  | { kind: 'clip'; gesture: TimelineGesture; moved: boolean }
  | { kind: 'group'; before: WorkspaceSnapshot; selections: Selection[]; originX: number; frozenDurationMs: number; frozenWidth: number; moved: boolean }
  | { kind: 'marquee'; origin: { x: number; y: number }; append: boolean }
  | { kind: 'scrub'; frozenDurationMs: number; frozenWidth: number };

function colorWithAlpha(color: string, alpha: string) {
  return /^#[\da-f]{6}$/i.test(color) ? `${color}${alpha}` : '#e8e3f2';
}

function drawWaveform(ctx: CanvasRenderingContext2D, clip: TimelineClipLayout, data: WaveformData, sourceOffsetMs: number) {
  const startRatio = Math.min(1, sourceOffsetMs / data.durationMs);
  const endRatio = Math.min(1, (sourceOffsetMs + clip.durationMs) / data.durationMs);
  ctx.beginPath();
  for (let x = clip.x + 7; x < clip.x + clip.width - 5; x += 4) {
    const ratio = (x - clip.x) / clip.width;
    const index = Math.min(data.peaks.length - 1, Math.floor((startRatio + (endRatio - startRatio) * ratio) * data.peaks.length));
    const height = Math.max(1, data.peaks[index] * 21);
    const middle = clip.y + clip.height - 12;
    ctx.moveTo(x, middle - height / 2);
    ctx.lineTo(x, middle + height / 2);
  }
  ctx.stroke();
}

export function CanvasTimeline() {
  const app = useWorkbench();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const snapshotRef = useRef(app.snapshot);
  const [viewportWidth, setViewportWidth] = useState(700);
  const [scrollTop, setScrollTop] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [selection, setSelection] = useState<Selection[]>(() => app.activeSegment ? [{ kind: 'segment', id: app.activeSegment.id }] : []);
  const [clipboard, setClipboard] = useState<Selection[]>([]);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [undoStack, setUndoStack] = useState<WorkspaceSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<WorkspaceSnapshot[]>([]);
  snapshotRef.current = app.snapshot;

  const zoom = app.snapshot.preferences.zoom;
  const naturalDuration = Math.max(1, app.timelineDuration);
  const roles = app.projectRoles;
  const segments = app.projectSegments;
  const voices = app.snapshot.voices;
  const media = app.snapshot.media.filter((asset) => asset.projectId === app.activeProject.id && isTimelineMediaClip(asset));
  const sourceAssets = app.snapshot.media.filter((asset) => asset.projectId === app.activeProject.id && !asset.sourceAssetId && ['music', 'effect'].includes(asset.kind));
  const selected = selection.at(-1) ?? null;
  const selectedKeys = useMemo(() => new Set(selection.map((item) => `${item.kind}:${item.id}`)), [selection]);
  const waveforms = useWaveforms([
    ...segments.map((segment) => ({ id: segment.id, url: segment.audioUrl })),
    ...media.map((asset) => ({ id: asset.id, url: asset.audioUrl })),
  ]);
  const naturalContentWidth = Math.max(700, viewportWidth * zoom);
  const activeGesture = dragging && dragRef.current?.kind === 'clip' ? dragRef.current.gesture : null;
  const floatingClipKey = activeGesture?.part === 'body' ? `${activeGesture.clipKind}:${activeGesture.id}` : '';
  const duration = activeGesture?.frozenDurationMs ?? naturalDuration;
  const contentWidth = activeGesture?.frozenWidth ?? naturalContentWidth;
  const canvasHeight = RULER_HEIGHT + (roles.length + media.length) * TRACK_HEIGHT;

  const tracks = useMemo<TimelineTrackLayout[]>(() => [
    ...roles.map((role, index) => ({ id: role.id, kind: 'role' as const, y: RULER_HEIGHT + index * TRACK_HEIGHT })),
    ...media.map((asset, index) => ({ id: asset.id, kind: 'media' as const, y: RULER_HEIGHT + (roles.length + index) * TRACK_HEIGHT })),
  ], [roles, media]);

  const clips = useMemo<TimelineClipLayout[]>(() => [
    ...segments.flatMap((segment) => {
      const trackId = segmentTrackId(segment);
      const trackIndex = roles.findIndex((role) => role.id === trackId);
      return trackIndex < 0 ? [] : [layoutClip({ id: segment.id, kind: 'segment', trackId, startMs: segment.startMs, durationMs: segment.durationMs }, trackIndex, duration, contentWidth)];
    }),
    ...media.map((asset, index) => layoutClip({ id: asset.id, kind: 'media', trackId: asset.id, startMs: asset.startMs, durationMs: asset.durationMs ?? DEFAULT_MEDIA_DURATION_MS }, roles.length + index, duration, contentWidth)),
  ], [segments, roles, media, duration, contentWidth]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(([entry]) => setViewportWidth(Math.max(1, entry.contentRect.width)));
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setSelection((items) => syncTimelineSelectionWithActiveSegment(items, app.activeSegment?.id));
  }, [app.activeSegment?.id]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.ceil(contentWidth * ratio);
    canvas.height = Math.ceil(canvasHeight * ratio);
    canvas.style.width = `${contentWidth}px`;
    canvas.style.height = `${canvasHeight}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, contentWidth, canvasHeight);
    ctx.fillStyle = '#fbfaf9';
    ctx.fillRect(0, 0, contentWidth, RULER_HEIGHT);
    ctx.strokeStyle = '#e8e6e2';
    ctx.lineWidth = 1;
    ctx.font = '9px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    for (let index = 0; index <= 10; index += 1) {
      const x = (contentWidth / 10) * index;
      const time = (duration / 10) * index;
      ctx.beginPath(); ctx.moveTo(x + .5, 18); ctx.lineTo(x + .5, canvasHeight); ctx.stroke();
      ctx.fillStyle = '#77736e'; ctx.fillText(formatTime(time), x + 4, 6);
    }
    tracks.forEach((track, index) => {
      ctx.fillStyle = index % 2 ? '#fdfcfb' : '#ffffff';
      ctx.fillRect(0, track.y, contentWidth, TRACK_HEIGHT);
      ctx.beginPath(); ctx.moveTo(0, track.y + TRACK_HEIGHT - .5); ctx.lineTo(contentWidth, track.y + TRACK_HEIGHT - .5); ctx.stroke();
    });
    const roleSolo = roles.some((role) => role.solo);
    const mediaSolo = media.some((asset) => asset.solo);
    const orderedClips = floatingClipKey
      ? [...clips.filter((clip) => `${clip.kind}:${clip.id}` !== floatingClipKey), ...clips.filter((clip) => `${clip.kind}:${clip.id}` === floatingClipKey)]
      : clips;
    orderedClips.forEach((clip) => {
      const segment = clip.kind === 'segment' ? segments.find((item) => item.id === clip.id) : undefined;
      const asset = clip.kind === 'media' ? media.find((item) => item.id === clip.id) : undefined;
      const role = segment ? roles.find((item) => item.id === segmentTrackId(segment)) : undefined;
      const voice = segment ? voices.find((item) => item.id === segment.voiceId) : undefined;
      const job = segment ? app.snapshot.jobs.find((item) => item.segmentId === segment.id && ['queued', 'running'].includes(item.status)) : undefined;
      const muted = role ? role.muted || (roleSolo && !role.solo) : asset ? asset.muted || (mediaSolo && !asset.solo) : false;
      const color = role?.color ?? (asset?.kind === 'effect' ? '#c89d66' : '#6c9ab3');
      const floating = `${clip.kind}:${clip.id}` === floatingClipKey;
      ctx.globalAlpha = muted ? .3 : 1;
      ctx.fillStyle = colorWithAlpha(color, '28');
      const isSelected = selectedKeys.has(`${clip.kind}:${clip.id}`);
      ctx.strokeStyle = isSelected ? '#4d3a88' : color;
      ctx.lineWidth = isSelected || floating ? 2 : 1;
      if (floating) {
        ctx.save();
        ctx.shadowColor = '#0000002f';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 8;
        ctx.globalAlpha = .88;
      }
      ctx.beginPath(); ctx.roundRect(clip.x + .5, clip.y + .5, clip.width - 1, clip.height - 1, 6); ctx.fill(); ctx.stroke();
      if (floating) ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(clip.x + 5, clip.y + 2, Math.max(0, clip.width - 10), clip.height - 4); ctx.clip();
      ctx.fillStyle = '#3f3b43'; ctx.font = '600 9px system-ui, sans-serif';
      ctx.fillText(segment ? `${String(segment.index).padStart(3, '0')} · ${segment.text}` : asset?.name ?? '', clip.x + 8, clip.y + 6);
      if (segment) {
        ctx.fillStyle = segment.status === 'error' ? '#d34a4a' : job ? '#9b6a00' : '#6c6761';
        ctx.font = '500 8px system-ui, sans-serif';
        ctx.fillText(job ? `${job.status === 'running' ? '生成中' : '排队中'} ${Math.round(job.progress * 100)}%` : voice?.name ?? voice?.providerId ?? '未绑定音色', clip.x + 8, clip.y + 19);
      }
      const waveform = waveforms[clip.id];
      if (waveform) { ctx.strokeStyle = color; ctx.lineWidth = 1; drawWaveform(ctx, clip, waveform, segment?.sourceOffsetMs ?? asset?.sourceOffsetMs ?? 0); }
      ctx.restore();
      if (isSelected) {
        ctx.fillStyle = '#4d3a88'; ctx.fillRect(clip.x, clip.y, 5, clip.height); ctx.fillRect(clip.x + clip.width - 5, clip.y, 5, clip.height);
      }
      if (segment?.locked || role?.locked || asset?.locked) {
        ctx.fillStyle = '#4d3a88'; ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillText('🔒', clip.x + clip.width - 8, clip.y + 5); ctx.textAlign = 'left';
      }
      ctx.globalAlpha = 1;
    });
    const playheadX = timeToX(app.playheadMs, duration, contentWidth);
    ctx.strokeStyle = '#171717'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(playheadX + .5, 18); ctx.lineTo(playheadX + .5, canvasHeight); ctx.stroke();
    ctx.fillStyle = '#171717'; ctx.beginPath(); ctx.moveTo(playheadX - 5, 18); ctx.lineTo(playheadX + 5, 18); ctx.lineTo(playheadX, 25); ctx.closePath(); ctx.fill();
    if (marquee) {
      ctx.fillStyle = '#7157b722'; ctx.strokeStyle = '#7157b7'; ctx.setLineDash([4, 3]);
      ctx.strokeRect(marquee.x + .5, marquee.y + .5, marquee.width, marquee.height); ctx.fillRect(marquee.x, marquee.y, marquee.width, marquee.height); ctx.setLineDash([]);
    }
  }, [app.playheadMs, app.snapshot.jobs, canvasHeight, clips, contentWidth, duration, floatingClipKey, marquee, media, roles, segments, selectedKeys, tracks, voices, waveforms]);

  const remember = (snapshot = snapshotRef.current) => {
    setUndoStack((items) => [...items.slice(-49), structuredClone(snapshot)]);
    setRedoStack([]);
  };
  const undo = () => {
    const previous = undoStack.at(-1);
    if (!previous) return;
    setRedoStack((items) => [...items.slice(-49), structuredClone(snapshotRef.current)]);
    setUndoStack((items) => items.slice(0, -1));
    app.setSnapshot(structuredClone(previous));
  };
  const redo = () => {
    const next = redoStack.at(-1);
    if (!next) return;
    setUndoStack((items) => [...items.slice(-49), structuredClone(snapshotRef.current)]);
    setRedoStack((items) => items.slice(0, -1));
    app.setSnapshot(structuredClone(next));
  };
  const commit = (change: (draft: WorkspaceSnapshot) => void) => { remember(); app.update(change); };
  const select = (kind: Selection['kind'], id: string, append = false) => {
    setSelection((items) => {
      if (!append) return [{ kind, id }];
      const exists = items.some((item) => item.kind === kind && item.id === id);
      return exists ? items.filter((item) => item.kind !== kind || item.id !== id) : [...items, { kind, id }];
    });
    if (kind === 'segment') app.update((draft) => { draft.activeSegmentId = id; });
  };
  const pointFrom = (target: HTMLCanvasElement, clientX: number, clientY: number) => {
    const rect = target.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };
  const point = (event: ReactPointerEvent<HTMLCanvasElement>) => pointFrom(event.currentTarget, event.clientX, event.clientY);
  const seek = (x: number, seekDuration = duration, seekWidth = contentWidth) => app.setPlayheadMs(xToTime(x, seekDuration, seekWidth));

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.focus();
    const { x, y } = point(event);
    if (y < RULER_HEIGHT) {
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = { kind: 'scrub', frozenDurationMs: duration, frozenWidth: contentWidth };
      seek(x, duration, contentWidth);
      setDragging(true);
      return;
    }
    const hit = hitTest(clips, x, y);
    if (!hit) {
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = { kind: 'marquee', origin: { x, y }, append: event.metaKey || event.ctrlKey || event.shiftKey };
      setMarquee(normalizeRect({ x, y }, { x, y }));
      return;
    }
    const append = event.metaKey || event.ctrlKey || event.shiftKey;
    select(hit.clip.kind, hit.clip.id, append);
    if (isSelectionLocked(snapshotRef.current, { kind: hit.clip.kind, id: hit.clip.id })) { app.notify('轨道或片段已锁定'); return; }
    event.currentTarget.setPointerCapture(event.pointerId);
    const hitSelection = { kind: hit.clip.kind, id: hit.clip.id };
    const selectedAlready = selection.some((item) => item.kind === hitSelection.kind && item.id === hitSelection.id);
    const movingSelections = (selectedAlready ? selection : [hitSelection]).filter((item) => !isSelectionLocked(snapshotRef.current, item));
    dragRef.current = hit.part === 'body' && movingSelections.length > 1
      ? { kind: 'group', before: structuredClone(snapshotRef.current), selections: movingSelections, originX: x, frozenDurationMs: duration, frozenWidth: contentWidth, moved: false }
      : { kind: 'clip', gesture: beginTimelineGesture(snapshotRef.current, hit.clip, hit.part, x, duration, contentWidth), moved: false };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { x, y } = point(event);
    if (drag.kind === 'scrub') { seek(x, drag.frozenDurationMs, drag.frozenWidth); return; }
    if (drag.kind === 'marquee') { setMarquee(normalizeRect(drag.origin, { x, y })); return; }
    if (drag.kind === 'group') {
      const next = structuredClone(drag.before);
      moveSelections(next, drag.selections, ((x - drag.originX) / drag.frozenWidth) * drag.frozenDurationMs);
      app.setSnapshot(next); drag.moved = true; return;
    }
    const track = trackAtY(tracks, y);
    app.setSnapshot(reduceTimelineGesture(snapshotRef.current, drag.gesture, { x, targetRoleId: track?.kind === 'role' ? track.id : undefined, playheadMs: app.playheadMs }));
    drag.moved = true;
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag?.kind === 'clip' && drag.moved) {
      remember(drag.gesture.before);
      let accepted = true;
      app.update((draft) => {
        const target = drag.gesture.clipKind === 'segment'
          ? draft.segments.find((item) => item.id === drag.gesture.id)
          : draft.media.find((item) => item.id === drag.gesture.id && isTimelineMediaClip(item));
        if (!target) { accepted = false; return; }
        const trackId = drag.gesture.clipKind === 'segment'
          ? segmentTrackId(target as typeof draft.segments[number])
          : undefined;
        const result = applyTrackPlacement(draft, { kind: drag.gesture.clipKind, id: drag.gesture.id }, { trackId, desiredStartMs: target.startMs, mode: 'ripple' });
        accepted = result.accepted;
      });
      if (!accepted) {
        app.setSnapshot(cancelTimelineGesture(drag.gesture));
        app.notify('落点被锁定片段阻挡');
      }
    }
    if (drag?.kind === 'group' && drag.moved) remember(drag.before);
    if (drag?.kind === 'marquee' && marquee) {
      const tinyDrag = marquee.width < 3 && marquee.height < 3;
      if (tinyDrag) seek(drag.origin.x);
      else {
        const hits = clipsInRect(clips, marquee).map((clip) => ({ kind: clip.kind, id: clip.id }));
        setSelection((items) => drag.append ? [...items, ...hits.filter((hit) => !items.some((item) => item.kind === hit.kind && item.id === hit.id))] : hits);
        const firstSegment = hits.find((hit) => hit.kind === 'segment');
        if (firstSegment) app.update((draft) => { draft.activeSegmentId = firstSegment.id; });
      }
    }
    dragRef.current = null;
    setMarquee(null);
    setDragging(false);
  };

  const onPointerCancel = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag?.kind === 'clip') app.setSnapshot(cancelTimelineGesture(drag.gesture));
    if (drag?.kind === 'group') app.setSnapshot(structuredClone(drag.before));
    dragRef.current = null;
    setMarquee(null);
    setDragging(false);
  };

  const deleteItems = (items: Selection[]) => {
    const targets = items.filter((item) => !isSelectionLocked(snapshotRef.current, item));
    if (!targets.length) { app.notify('所选内容已锁定'); return; }
    remember();
    app.update((draft) => {
      deleteTimelineSelections(draft, targets);
    });
    setSelection([]);
  };
  const deleteSelected = () => { if (selection.length) deleteItems(selection); };
  const nudge = (deltaMs: number) => {
    if (!selection.length) return;
    const targets = selection.filter((item) => !isSelectionLocked(snapshotRef.current, item));
    if (!targets.length) { app.notify('所选内容已锁定'); return; }
    commit((draft) => { moveSelections(draft, targets, deltaMs); });
  };
  const splitSelected = () => {
    if (selected?.kind !== 'segment') return;
    let split = false;
    commit((draft) => { split = splitSegmentAt(draft, selected.id, app.playheadMs, () => `segment-${crypto.randomUUID()}`); });
    if (!split) app.notify('播放头不在可切割范围内');
  };
  const rippleDeleteSelected = () => {
    if (!selection.length) return;
    let count = 0;
    commit((draft) => { count = rippleDelete(draft, selection); });
    if (!count) app.notify('所选内容已锁定');
    setSelection([]);
  };
  const insertAtPlayhead = () => {
    let nextSelection: Selection[] = [];
    commit((draft) => {
      const segment = insertSegmentAtPlayhead(draft, app.playheadMs, () => `segment-${crypto.randomUUID()}`, selected?.kind === 'segment' ? selected.id : undefined);
      if (segment) nextSelection = [{ kind: 'segment', id: segment.id }];
    });
    if (nextSelection.length) setSelection(nextSelection);
    else app.notify('当前项目没有可用角色');
  };
  const copySelected = () => {
    if (!selection.length) return;
    setClipboard(selection.filter((item) => item.kind === 'segment'
      ? Boolean(snapshotRef.current.segments.find((segment) => segment.id === item.id))
      : Boolean(snapshotRef.current.media.find((asset) => asset.id === item.id))));
    app.notify(`已复制 ${selection.length} 个时间线片段`);
  };
  const pasteAtPlayhead = () => {
    if (!clipboard.length) return;
    let created: Selection[] = [];
    commit((draft) => {
      created = cloneSelectionsAtPlayhead(draft, clipboard, app.playheadMs, (kind) => `${kind}-${crypto.randomUUID()}`);
    });
    if (created.length) setSelection(created);
    else app.notify('剪贴板中的片段已不存在');
  };
  const onKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); return; }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') { event.preventDefault(); copySelected(); return; }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') { event.preventDefault(); pasteAtPlayhead(); return; }
    if (event.key.toLowerCase() === 'b') { event.preventDefault(); splitSelected(); return; }
    if ((event.key === 'Delete' || event.key === 'Backspace') && event.shiftKey) { event.preventDefault(); rippleDeleteSelected(); return; }
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelected(); return; }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); nudge((event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 500 : 50)); }
  };

  const toggleRole = (id: string, key: 'muted' | 'solo') => commit((draft) => {
    const role = draft.roles.find((item) => item.id === id); if (role) role[key] = !role[key];
  });
  const toggleMedia = (id: string, key: 'muted' | 'solo') => commit((draft) => {
    const asset = draft.media.find((item) => item.id === id); if (asset) asset[key] = !asset[key];
  });
  const toggleRoleLock = (id: string) => commit((draft) => {
    const role = draft.roles.find((item) => item.id === id); if (role) role.locked = !role.locked;
  });
  const toggleMediaLock = (id: string) => commit((draft) => {
    const asset = draft.media.find((item) => item.id === id); if (asset) asset.locked = !asset.locked;
  });
  const generateRoleTrack = (roleId: string) => {
    const trackClipIds = new Set(clips.filter((clip) => clip.kind === 'segment' && clip.trackId === roleId).map((clip) => clip.id));
    const trackSegments = app.projectSegments.filter((segment) => trackClipIds.has(segment.id));
    const ids = trackSegments.filter((segment) => !['ready', 'queued', 'generating'].includes(segment.status)).map((segment) => segment.id);
    const running = trackSegments.filter((segment) => ['queued', 'generating'].includes(segment.status)).length;
    if (!ids.length) {
      app.notify(running ? `当前轨道已有 ${running} 个片段在队列中` : '当前轨道没有待生成片段');
      return;
    }
    void app.generate(ids);
  };
  const setAssetDragData = (event: DragEvent<HTMLElement>, mediaId: string) => {
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData('application/x-fish-media-id', mediaId);
    event.dataTransfer.setData('text/plain', `fish-media:${mediaId}`);
  };
  const canPlaceAsset = (mediaId: string) => {
    const asset = snapshotRef.current.media.find((item) => item.id === mediaId);
    return Boolean(asset && !asset.locked && ['music', 'effect'].includes(asset.kind));
  };
  const addAssetAtPlayhead = (mediaId: string) => {
    if (!canPlaceAsset(mediaId)) { app.notify('这个素材不能加入时间线'); return; }
    const createdId = `media-${crypto.randomUUID()}`;
    commit((draft) => {
      placeMediaOnTimeline(draft, mediaId, app.playheadMs, () => createdId);
    });
    setSelection([{ kind: 'media', id: createdId }]);
    app.notify('素材已加入当前播放头');
  };
  const moveRoleTrack = (id: string, targetId: string) => commit((draft) => {
    const active = draft.roles.filter((role) => role.projectId === draft.activeProjectId);
    if (!moveTrackTo(active, id, targetId)) return;
    const activeIds = new Set(active.map((role) => role.id));
    draft.roles = [...draft.roles.filter((role) => !activeIds.has(role.id)), ...active];
  });
  const moveMediaTrack = (id: string, targetId: string) => commit((draft) => {
    const active = draft.media.filter((asset) => asset.projectId === draft.activeProjectId && isTimelineMediaClip(asset));
    if (!moveTrackTo(active, id, targetId)) return;
    const activeIds = new Set(active.map((asset) => asset.id));
    draft.media = [...draft.media.filter((asset) => !activeIds.has(asset.id)), ...active];
  });
  const onTrackDragStart = (event: DragEvent<HTMLDivElement>, kind: 'role' | 'media', id: string) => {
    event.dataTransfer.setData('application/x-fish-track', `${kind}:${id}`);
  };
  const onTrackDrop = (event: DragEvent<HTMLDivElement>, kind: 'role' | 'media', targetId: string) => {
    const [sourceKind, sourceId] = event.dataTransfer.getData('application/x-fish-track').split(':');
    if (sourceKind !== kind || !sourceId || sourceId === targetId) return;
    kind === 'role' ? moveRoleTrack(sourceId, targetId) : moveMediaTrack(sourceId, targetId);
  };
  const onDropAsset = (event: DragEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const mediaId = event.dataTransfer.getData('application/x-fish-media-id') || event.dataTransfer.getData('text/plain').replace(/^fish-media:/, '');
    if (!mediaId) return;
    if (!canPlaceAsset(mediaId)) { app.notify('这个素材不能加入时间线'); return; }
    const { x } = pointFrom(event.currentTarget, event.clientX, event.clientY);
    const createdId = `media-${crypto.randomUUID()}`;
    commit((draft) => {
      placeMediaOnTimeline(draft, mediaId, xToTime(x, duration, contentWidth), () => createdId);
    });
    setSelection([{ kind: 'media', id: createdId }]);
    app.notify('素材已拖入时间线');
  };

  return <section className={`timeline-pane canvas-timeline ${dragging ? 'is-dragging' : ''}`} aria-label="多轨时间线">
    <TimelineToolbar zoom={zoom} canUndo={Boolean(undoStack.length)} canRedo={Boolean(redoStack.length)} selectionCount={selection.length} canSplit={selection.length === 1 && selected?.kind === 'segment'} onInsert={insertAtPlayhead} onSplit={splitSelected} onRippleDelete={rippleDeleteSelected} onZoom={(value) => app.update((draft) => { draft.preferences.zoom = value; })} onLocate={() => app.setPlayheadMs(app.activeSegment?.startMs ?? 0)} onUndo={undo} onRedo={redo} />
    <div className="timeline-asset-shelf" aria-label="可拖入时间线的素材">
      <span>素材拖拽</span>
      {sourceAssets.length ? sourceAssets.map((asset) => <button key={asset.id} type="button" draggable onDragStart={(event) => setAssetDragData(event, asset.id)} onClick={() => addAssetAtPlayhead(asset.id)} title="拖到时间线，或点击加入播放头"><FileAudio size={13} /> {asset.name}</button>) : <em>素材库导入音乐/音效后可拖到时间线</em>}
    </div>
    <div className="timeline-body">
      <div className="track-labels">
        <div className="ruler-label"><span>轨道</span><button type="button" onClick={app.addRole} aria-label="新增角色轨道"><Plus size={13} />轨道</button></div>
        <div className="track-label-scroll" style={{ transform: `translateY(${-scrollTop}px)` }}>
          {roles.map((role) => {
            const voice = app.snapshot.voices.find((item) => item.id === role.voiceId);
            return <div className="track-label" key={role.id} draggable onDragStart={(event) => onTrackDragStart(event, 'role', role.id)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => onTrackDrop(event, 'role', role.id)}><img src={role.avatar} alt="" /><div><b>{role.name}</b><span>{voice ? '默认：' + voice.name : '角色轨道'}</span></div><button className="track-generate" type="button" aria-label={`生成 ${role.name} 轨道音频`} title="生成当前轨道" onClick={() => generateRoleTrack(role.id)}><Sparkles size={11} /></button><button className={role.locked ? 'active' : ''} type="button" aria-pressed={Boolean(role.locked)} aria-label={`${role.name} 锁定`} onClick={() => toggleRoleLock(role.id)}>L</button><button className={role.solo ? 'active' : ''} type="button" aria-pressed={role.solo} aria-label={`${role.name} 独奏`} onClick={() => toggleRole(role.id, 'solo')}>S</button><button className={role.muted ? 'active' : ''} type="button" aria-pressed={role.muted} aria-label={`${role.name} 静音`} onClick={() => toggleRole(role.id, 'muted')}>M</button></div>;
          })}
          {media.map((asset) => <div className="track-label media" key={asset.id} draggable onDragStart={(event) => onTrackDragStart(event, 'media', asset.id)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => onTrackDrop(event, 'media', asset.id)}><span className="track-icon">♪</span><div><b>{asset.kind === 'effect' ? '音效' : asset.kind === 'music' ? '背景音乐' : '音频素材'}</b><span>{asset.name}</span></div><span className="track-button-spacer" /><button className={asset.locked ? 'active' : ''} type="button" aria-pressed={Boolean(asset.locked)} aria-label={`${asset.name} 锁定`} onClick={() => toggleMediaLock(asset.id)}>L</button><button className={asset.solo ? 'active' : ''} type="button" aria-pressed={asset.solo} aria-label={`${asset.name} 独奏`} onClick={() => toggleMedia(asset.id, 'solo')}>S</button><button className={asset.muted ? 'active' : ''} type="button" aria-pressed={asset.muted} aria-label={`${asset.name} 静音`} onClick={() => toggleMedia(asset.id, 'muted')}>M</button></div>)}
        </div>
      </div>
      <div ref={viewportRef} className="tracks-viewport" onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
        <canvas ref={canvasRef} className="timeline-canvas" tabIndex={0} aria-label="可编辑时间线画布。方向键移动，Shift 加速，B 切割，Delete 删除，Command Z 撤销。" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onKeyDown={onKeyDown} onDragOver={(event) => event.preventDefault()} onDrop={onDropAsset} />
      </div>
    </div>
    <button className="mini-play" type="button" onClick={app.togglePlayback} aria-label={app.playing ? '暂停' : '播放'}>{app.playing ? <Pause size={16} /> : <Play size={16} />}</button>
  </section>;
}
