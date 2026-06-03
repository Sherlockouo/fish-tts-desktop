/**
 * TimelineStore — Multi-clip TTS composition and WAV export
 */
import { makeAutoObservable, runInAction } from 'mobx';
import { generateTTS, type TTSParams } from '../lib/api';
import type { RootStore } from './index';

export type TimelineClipStatus = 'idle' | 'generating' | 'ready' | 'failed';

export interface TimelineClip {
  id: string;
  trackId: string;
  text: string;
  voiceId: string;
  startMs: number;
  durationMs: number;
  generatedDurationMs: number | null;
  audioFilename: string | null;
  audioUrl: string | null;
  audioCacheKey?: string | null;
  status: TimelineClipStatus;
  error: string | null;
  generationRequestId: string | null;
  role?: string;
  emotion?: string;
  scriptOrder?: number;
}

export interface TimelineTrack {
  id: string;
  name: string;
  muted: boolean;
}

export interface TimelineSnapshot {
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  zoom: number;
  snapEnabled?: boolean;
  playheadMs: number;
  selectedClipId: string | null;
  selectedClipIds?: string[];
}

const MIN_CLIP_DURATION_MS = 500;
const DEFAULT_GAP_MS = 200;
const RIPPLE_CHAIN_MAX_GAP_MS = 600;
const DEFAULT_CLIP_TEXT = '输入这一段需要配音的文字...';
const SNAP_INTERVAL_MS = 250;
const MIN_ZOOM = 0.001;
const MAX_ZOOM = 4;

export class TimelineStore {
  tracks: TimelineTrack[] = [{ id: 'track-1', name: 'Track 1', muted: false }];
  clips: TimelineClip[] = [];
  selectedClipId: string | null = null;
  selectedClipIds: string[] = [];
  playheadMs = 0;
  isPreviewing = false;
  isExporting = false;
  zoom = 1;
  snapEnabled = true;
  error: string | null = null;
  private undoStack: TimelineSnapshot[] = [];
  private redoStack: TimelineSnapshot[] = [];
  private isRestoringHistory = false;
  private isSuppressingHistory = false;
  private activeGenerationBatchCount = 0;
  private hasGenerationBatchHistory = false;
  private pendingGeneratedLayout = false;

  constructor(public rootStore: RootStore) {
    makeAutoObservable(this);
    this.isSuppressingHistory = true;
    this.addClip();
    this.isSuppressingHistory = false;
    this.undoStack = [];
    this.redoStack = [];
  }

  get selectedClip(): TimelineClip | null {
    return this.clips.find((clip) => clip.id === this.selectedClipId) ?? null;
  }

  get selectedClips(): TimelineClip[] {
    const ids = new Set(this.selectedClipIds);
    return this.clips.filter((clip) => ids.has(clip.id));
  }

  get timelineDurationMs(): number {
    const lastClipEnd = this.clips.reduce(
      (maxEnd, clip) => Math.max(maxEnd, clip.startMs + clip.durationMs),
      0,
    );
    return Math.max(10_000, lastClipEnd + 1_000);
  }

  get sortedClips(): TimelineClip[] {
    return [...this.clips].sort((a, b) => a.startMs - b.startMs);
  }

  get activeTracks(): TimelineTrack[] {
    return this.tracks.length > 0 ? this.tracks : [{ id: 'track-1', name: 'Track 1', muted: false }];
  }

  get audibleClips(): TimelineClip[] {
    const mutedTrackIds = new Set(this.tracks.filter((track) => track.muted).map((track) => track.id));
    return this.clips.filter((clip) => !mutedTrackIds.has(clip.trackId));
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  addClip(afterClipId?: string): void {
    this.recordHistory();
    const afterClip = afterClipId
      ? this.clips.find((clip) => clip.id === afterClipId)
      : this.clips.at(-1);
    const targetTrackId = afterClip?.trackId ?? this.tracks[0]?.id ?? 'track-1';
    const lastGlobalEndMs = getLastClipEndMs(this.clips);
    const startMs = afterClip
      ? Math.max(
        afterClip.startMs + afterClip.durationMs + DEFAULT_GAP_MS,
        lastGlobalEndMs + DEFAULT_GAP_MS,
      )
      : lastGlobalEndMs > 0 ? lastGlobalEndMs + DEFAULT_GAP_MS : 0;
    const clip: TimelineClip = {
      id: crypto.randomUUID(),
      trackId: targetTrackId,
      text: DEFAULT_CLIP_TEXT,
      voiceId: this.rootStore.playgroundStore.voiceId,
      startMs,
      durationMs: 2_400,
      generatedDurationMs: null,
      audioFilename: null,
      audioUrl: null,
      audioCacheKey: null,
      status: 'idle',
      error: null,
      generationRequestId: null,
    };

    this.clips.push(clip);
    this.setSelectedClips([clip.id]);
    this.persistTimelineDraft();
  }

  addClipFromText(
    text: string,
    voiceId = '',
    afterClipId?: string,
    metadata: { role?: string; emotion?: string } = {},
  ): void {
    this.recordHistory();
    const afterClip = afterClipId
      ? this.clips.find((clip) => clip.id === afterClipId)
      : this.clips.at(-1);
    const lastGlobalEndMs = getLastClipEndMs(this.clips);
    const startMs = afterClip
      ? Math.max(afterClip.startMs + afterClip.durationMs + DEFAULT_GAP_MS, lastGlobalEndMs + DEFAULT_GAP_MS)
      : lastGlobalEndMs > 0 ? lastGlobalEndMs + DEFAULT_GAP_MS : 0;
    const clip: TimelineClip = {
      id: crypto.randomUUID(),
      trackId: afterClip?.trackId ?? this.tracks[0]?.id ?? 'track-1',
      text,
      voiceId,
      startMs,
      durationMs: Math.max(1_800, Math.min(6_000, text.length * 120)),
      generatedDurationMs: null,
      audioFilename: null,
      audioUrl: null,
      audioCacheKey: null,
      status: 'idle',
      error: null,
      generationRequestId: null,
      role: metadata.role,
      emotion: metadata.emotion,
    };

    this.clips.push(clip);
    this.setSelectedClips([clip.id]);
    this.persistTimelineDraft();
  }

  replaceWithScriptLines(lines: Array<{ id?: string; role?: string; text: string; emotion?: string; voiceId?: string }>): void {
    this.recordHistory();
    const usableLines = lines.filter((line) => line.text.trim());
    const roleNames = Array.from(new Set(
      usableLines.map((line) => normalizeRoleName(line.role)),
    ));
    this.tracks = (roleNames.length > 0 ? roleNames : ['旁白']).map((roleName) => ({
      id: crypto.randomUUID(),
      name: roleName,
      muted: false,
    }));
    const trackIdByRole = new Map(this.tracks.map((track) => [track.name, track.id]));
    this.clips = [];
    this.selectedClipId = null;
    this.isSuppressingHistory = true;
    let cursorMs = 0;
    for (const [scriptOrder, line] of usableLines.entries()) {
      const roleName = normalizeRoleName(line.role);
      const durationMs = Math.max(1_800, Math.min(6_000, line.text.trim().length * 120));
      const clip: TimelineClip = {
        id: crypto.randomUUID(),
        trackId: trackIdByRole.get(roleName) ?? this.tracks[0]?.id ?? 'track-1',
        text: line.text.trim(),
        voiceId: line.voiceId || '',
        startMs: cursorMs,
        durationMs,
        generatedDurationMs: null,
        audioFilename: null,
        audioUrl: null,
        audioCacheKey: null,
        status: 'idle',
        error: null,
        generationRequestId: null,
        role: roleName,
        emotion: line.emotion?.trim() || undefined,
        scriptOrder,
      };
      this.clips.push(clip);
      cursorMs += durationMs + DEFAULT_GAP_MS;
    }
    this.isSuppressingHistory = false;
    this.setSelectedClips(this.clips[0] ? [this.clips[0].id] : []);
    this.repairGlobalOverlaps();
    this.playheadMs = 0;
    this.persistTimelineDraft();
  }

  addTrack(): void {
    this.recordHistory();
    const track: TimelineTrack = {
      id: crypto.randomUUID(),
      name: `Track ${this.tracks.length + 1}`,
      muted: false,
    };
    this.tracks.push(track);
    this.persistTimelineDraft();
  }

  renameTrack(id: string, name: string): void {
    const track = this.tracks.find((item) => item.id === id);
    if (!track) return;
    this.recordHistory();
    track.name = name.trim() || track.name;
    this.persistTimelineDraft();
  }

  toggleTrackMute(id: string): void {
    const track = this.tracks.find((item) => item.id === id);
    if (!track) return;
    this.recordHistory();
    track.muted = !track.muted;
    this.persistTimelineDraft();
  }

  applyVoiceToScriptRole(_lines: Array<{ id?: string; role: string; text: string }>, role: string, voiceId: string): void {
    for (const clip of this.clips) {
      if (clip.role !== role) continue;
      this.updateClipVoice(clip.id, voiceId);
    }
  }

  removeClip(id: string): void {
    const index = this.clips.findIndex((clip) => clip.id === id);
    if (index === -1) return;
    const removedClip = this.clips[index];
    this.recordHistory();
    this.clips.splice(index, 1);
    this.rippleGlobalAfterRemoval(removedClip);
    if (this.selectedClipIds.includes(id)) {
      this.setSelectedClips([this.clips[index]?.id ?? this.clips[index - 1]?.id ?? ''].filter(Boolean));
    }
    this.persistTimelineDraft();
  }

  selectClip(id: string): void {
    this.setSelectedClips([id]);
  }

  toggleClipSelection(id: string): void {
    if (!this.clips.some((clip) => clip.id === id)) return;
    if (this.selectedClipIds.includes(id)) {
      const nextIds = this.selectedClipIds.filter((clipId) => clipId !== id);
      this.setSelectedClips(nextIds.length > 0 ? nextIds : [id]);
    } else {
      this.setSelectedClips([...this.selectedClipIds, id]);
    }
  }

  setSelectedClips(ids: string[]): void {
    const validIds = ids.filter((id, index) => (
      ids.indexOf(id) === index && this.clips.some((clip) => clip.id === id)
    ));
    this.selectedClipIds = validIds;
    this.selectedClipId = validIds.at(-1) ?? null;
  }

  setPlayhead(ms: number): void {
    this.playheadMs = Math.max(0, Math.min(this.timelineDurationMs, Math.round(ms / 10) * 10));
  }

  setPreviewing(isPreviewing: boolean): void {
    this.isPreviewing = isPreviewing;
  }

  toggleSnap(): void {
    this.recordHistory();
    this.snapEnabled = !this.snapEnabled;
  }

  setZoom(zoom: number): void {
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom * 1_000) / 1_000));
  }

  zoomIn(): void {
    this.setZoom(this.zoom * 1.25);
  }

  zoomOut(): void {
    this.setZoom(this.zoom / 1.25);
  }

  snapMs(ms: number, interval = SNAP_INTERVAL_MS): number {
    if (!this.snapEnabled) return Math.max(0, Math.round(ms));
    return Math.max(0, Math.round(ms / interval) * interval);
  }

  updateClipText(id: string, text: string): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip) return;
    this.recordHistory();
    clip.text = text;
    clip.audioFilename = null;
    clip.audioUrl = null;
    clip.audioCacheKey = null;
    clip.generatedDurationMs = null;
    clip.status = 'idle';
    clip.error = null;
    clip.generationRequestId = null;
    this.persistTimelineDraft();
  }

  updateClipVoice(id: string, voiceId: string): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip) return;
    this.recordHistory();
    clip.voiceId = voiceId;
    clip.audioFilename = null;
    clip.audioUrl = null;
    clip.audioCacheKey = null;
    clip.generatedDurationMs = null;
    clip.status = 'idle';
    clip.error = null;
    clip.generationRequestId = null;
    this.persistTimelineDraft();
  }

  moveClip(id: string, startMs: number, trackId?: string): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip) return;
    this.recordHistory();
    const originalTrackId = clip.trackId;
    const targetTrackId = trackId && this.tracks.some((track) => track.id === trackId)
      ? trackId
      : clip.trackId;
    const targetStartMs = this.snapMs(startMs, 50);
    const targetTrackClips = this.clips
      .filter((item) => item.trackId === targetTrackId && item.id !== id)
      .sort((a, b) => a.startMs - b.startMs);
    const insertIndex = targetTrackClips.findIndex((item) => (
      targetStartMs < item.startMs + item.durationMs / 2
    ));
    const orderedTrackClips = [...targetTrackClips];

    clip.trackId = targetTrackId;
    orderedTrackClips.splice(
      insertIndex === -1 ? orderedTrackClips.length : insertIndex,
      0,
      clip,
    );

    if (originalTrackId !== targetTrackId) {
      this.rippleTrackFromPosition(originalTrackId, clip.startMs);
    }
    this.reflowTrack(targetTrackId, orderedTrackClips, {
      anchorClipId: clip.id,
      anchorStartMs: targetStartMs,
    });
    this.repairGlobalOverlaps();
    this.setSelectedClips([clip.id]);
    this.persistTimelineDraft();
  }

  moveSelectedClips(deltaMs: number): void {
    const selectedClips = this.selectedClips;
    if (selectedClips.length === 0) return;
    this.recordHistory();
    const minStartMs = Math.min(...selectedClips.map((clip) => clip.startMs));
    const safeDeltaMs = Math.max(deltaMs, -minStartMs);
    for (const clip of selectedClips) {
      clip.startMs = Math.max(0, Math.round(clip.startMs + safeDeltaMs));
    }
    this.repairGlobalOverlaps(this.isContiguousSelection(this.selectedClipIds) ? this.selectedClipIds : []);
    this.persistTimelineDraft();
  }

  resizeClip(id: string, durationMs: number): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip) return;
    this.recordHistory();
    clip.durationMs = Math.max(MIN_CLIP_DURATION_MS, this.snapMs(durationMs, 50));
    this.persistTimelineDraft();
  }

  adjustClipDuration(id: string, deltaMs: number): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip) return;
    this.resizeClip(id, clip.durationMs + deltaMs);
    this.rippleFrom(id);
    this.persistTimelineDraft();
  }

  fitClipToGeneratedDuration(id: string): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip?.generatedDurationMs) return;
    this.recordHistory();
    clip.durationMs = Math.max(MIN_CLIP_DURATION_MS, roundDurationUp(clip.generatedDurationMs));
    this.rippleFrom(id);
    this.persistTimelineDraft();
  }

  rippleFrom(id: string): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip) return;
    this.rippleGlobalFromClip(clip);
    this.persistTimelineDraft();
  }

  toSnapshot(): TimelineSnapshot {
    return {
      tracks: this.tracks.map((track) => ({ ...track })),
      clips: this.clips.map((clip) => ({ ...clip })),
      zoom: this.zoom,
      snapEnabled: this.snapEnabled,
      playheadMs: this.playheadMs,
      selectedClipId: this.selectedClipId,
      selectedClipIds: [...this.selectedClipIds],
    };
  }

  restoreSnapshot(snapshot: TimelineSnapshot): void {
    this.applySnapshot(snapshot, true);
  }

  undo(): void {
    const snapshot = this.undoStack.pop();
    if (!snapshot) return;
    this.redoStack.push(this.toSnapshot());
    this.restoreHistorySnapshot(snapshot);
  }

  redo(): void {
    const snapshot = this.redoStack.pop();
    if (!snapshot) return;
    this.undoStack.push(this.toSnapshot());
    this.restoreHistorySnapshot(snapshot);
  }

  private applySnapshot(snapshot: TimelineSnapshot, compactOverlaps: boolean): void {
    this.tracks = snapshot.tracks.length > 0
      ? snapshot.tracks.map((track) => ({ ...track }))
      : [{ id: 'track-1', name: 'Track 1', muted: false }];
    this.clips = snapshot.clips.map((clip) => {
      const correctedDurationMs = clip.audioFilename && clip.generatedDurationMs != null
        ? Math.max(MIN_CLIP_DURATION_MS, roundDurationUp(clip.generatedDurationMs))
        : clip.durationMs;
      return {
        ...clip,
        durationMs: correctedDurationMs,
        audioUrl: clip.audioFilename ? `app-audio://${clip.audioFilename}` : null,
        audioCacheKey: clip.audioCacheKey ?? null,
        generationRequestId: null,
      };
    });
    this.zoom = snapshot.zoom || 1;
    this.snapEnabled = snapshot.snapEnabled ?? true;
    this.playheadMs = snapshot.playheadMs || 0;
    this.selectedClipId = snapshot.selectedClipId && this.clips.some((clip) => clip.id === snapshot.selectedClipId)
      ? snapshot.selectedClipId
      : this.clips[0]?.id ?? null;
    this.selectedClipIds = (snapshot.selectedClipIds ?? [this.selectedClipId])
      .filter((id): id is string => Boolean(id) && this.clips.some((clip) => clip.id === id));
    if (this.selectedClipId && !this.selectedClipIds.includes(this.selectedClipId)) {
      this.selectedClipIds.push(this.selectedClipId);
    }
    if (compactOverlaps) {
      this.repairGlobalOverlaps();
    }
  }

  private persistTimelineDraft(): void {
    this.rootStore.scriptStore?.saveTimelineSnapshot();
  }

  private recordHistory(): void {
    if (this.isRestoringHistory || this.isSuppressingHistory) return;
    this.undoStack.push(this.toSnapshot());
    if (this.undoStack.length > 100) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  private recordGenerationHistory(): void {
    if (this.activeGenerationBatchCount === 0) {
      this.recordHistory();
      return;
    }
    if (this.hasGenerationBatchHistory || this.isRestoringHistory || this.isSuppressingHistory) return;
    this.recordHistory();
    this.hasGenerationBatchHistory = true;
  }

  private flushPendingGeneratedLayout(): void {
    if (!this.pendingGeneratedLayout) {
      this.hasGenerationBatchHistory = false;
      return;
    }
    this.reflowAllClipsLinear();
    this.pendingGeneratedLayout = false;
    this.hasGenerationBatchHistory = false;
    this.persistTimelineDraft();
  }

  private restoreHistorySnapshot(snapshot: TimelineSnapshot): void {
    this.isRestoringHistory = true;
    this.applySnapshot(snapshot, false);
    this.isRestoringHistory = false;
    this.persistTimelineDraft();
  }

  private repairGlobalOverlaps(groupClipIds: string[] = []): void {
    const groupIds = new Set(groupClipIds);
    const groupClips = this.clips.filter((clip) => groupIds.has(clip.id));
    if (groupClips.length > 1) {
      const groupStartMs = Math.min(...groupClips.map((clip) => clip.startMs));
      const groupEndMs = Math.max(...groupClips.map((clip) => clip.startMs + clip.durationMs));
      const items = [
        ...this.clips
          .filter((clip) => !groupIds.has(clip.id))
          .map((clip, clipIndex) => ({ type: 'clip' as const, clip, clipIndex, startMs: clip.startMs, endMs: clip.startMs + clip.durationMs })),
        { type: 'group' as const, clipIndex: -1, startMs: groupStartMs, endMs: groupEndMs },
      ].sort((a, b) => a.startMs - b.startMs || a.clipIndex - b.clipIndex);
      let cursorMs = 0;
      for (const item of items) {
        if (item.type === 'group') {
          const shiftMs = Math.max(0, cursorMs - item.startMs);
          if (shiftMs > 0) {
            for (const clip of groupClips) {
              clip.startMs += shiftMs;
            }
          }
          cursorMs = item.endMs + shiftMs + DEFAULT_GAP_MS;
        } else {
          item.clip.startMs = Math.max(item.clip.startMs, cursorMs);
          cursorMs = item.clip.startMs + item.clip.durationMs + DEFAULT_GAP_MS;
        }
      }
      return;
    }

    const orderedClips = this.clips
      .map((clip, clipIndex) => ({ clip, clipIndex }))
      .sort((a, b) => a.clip.startMs - b.clip.startMs || a.clipIndex - b.clipIndex)
      .map(({ clip }) => clip);
    let cursorMs = 0;
    for (const clip of orderedClips) {
      clip.startMs = Math.max(clip.startMs, cursorMs);
      cursorMs = clip.startMs + clip.durationMs + DEFAULT_GAP_MS;
    }
  }

  private reflowTrack(
    trackId: string,
    orderedClips: TimelineClip[],
    anchor?: { anchorClipId: string; anchorStartMs: number },
  ): void {
    let cursorMs = 0;
    orderedClips
      .filter((clip) => clip.trackId === trackId)
      .forEach((clip) => {
        const preferredStartMs = anchor
          ? (anchor.anchorClipId === clip.id ? anchor.anchorStartMs : clip.startMs)
          : cursorMs;
        clip.startMs = Math.max(cursorMs, preferredStartMs);
        cursorMs += clip.durationMs + DEFAULT_GAP_MS;
      });
  }

  private rippleGlobalFromClip(anchorClip: TimelineClip): void {
    const orderedClips = this.clips
      .map((clip, clipIndex) => ({ clip, clipIndex }))
      .sort((a, b) => a.clip.startMs - b.clip.startMs || a.clipIndex - b.clipIndex)
      .map(({ clip }) => clip);
    let cursorMs = 0;
    let hasReachedAnchor = false;

    for (const clip of orderedClips) {
      if (clip.id === anchorClip.id) {
        clip.startMs = Math.max(cursorMs, clip.startMs);
        cursorMs = clip.startMs + clip.durationMs + DEFAULT_GAP_MS;
        hasReachedAnchor = true;
      } else if (hasReachedAnchor) {
        clip.startMs = cursorMs;
        cursorMs = clip.startMs + clip.durationMs + DEFAULT_GAP_MS;
      } else {
        clip.startMs = Math.max(cursorMs, clip.startMs);
        cursorMs = clip.startMs + clip.durationMs + DEFAULT_GAP_MS;
      }
    }
  }

  private rippleGlobalAfterRemoval(removedClip: TimelineClip): void {
    const orderedClips = this.clips
      .map((clip, clipIndex) => ({ clip, clipIndex }))
      .sort((a, b) => a.clip.startMs - b.clip.startMs || a.clipIndex - b.clipIndex)
      .map(({ clip }) => clip);
    let cursorMs = 0;
    let hasPassedRemoval = false;

    for (const clip of orderedClips) {
      if (!hasPassedRemoval && clip.startMs >= removedClip.startMs) {
        cursorMs = removedClip.startMs;
        hasPassedRemoval = true;
      }
      if (hasPassedRemoval) {
        clip.startMs = cursorMs;
      } else {
        clip.startMs = Math.max(cursorMs, clip.startMs);
      }
      cursorMs = clip.startMs + clip.durationMs + DEFAULT_GAP_MS;
    }
  }

  private reflowAllClipsLinear(): void {
    const orderedClips = this.clips
      .map((clip, clipIndex) => ({ clip, clipIndex }))
      .sort((a, b) => a.clip.startMs - b.clip.startMs || a.clipIndex - b.clipIndex)
      .map(({ clip }) => clip);
    let cursorMs = 0;
    for (const clip of orderedClips) {
      clip.startMs = cursorMs;
      cursorMs += clip.durationMs + DEFAULT_GAP_MS;
    }
  }

  private isContiguousSelection(selectedClipIds: string[]): boolean {
    if (selectedClipIds.length <= 1) return false;
    const selectedIds = new Set(selectedClipIds);
    const orderedClips = this.clips
      .map((clip, clipIndex) => ({ clip, clipIndex }))
      .sort((a, b) => a.clip.startMs - b.clip.startMs || a.clipIndex - b.clipIndex)
      .map(({ clip }) => clip);
    const selectedIndexes = orderedClips
      .map((clip, index) => (selectedIds.has(clip.id) ? index : -1))
      .filter((index) => index !== -1);
    if (selectedIndexes.length !== selectedIds.size) return false;
    const minIndex = Math.min(...selectedIndexes);
    const maxIndex = Math.max(...selectedIndexes);
    return maxIndex - minIndex + 1 === selectedIndexes.length;
  }

  private rippleTrackFromPosition(trackId: string, startMs: number): void {
    const trackClips = this.clips
      .map((clip, clipIndex) => ({ clip, clipIndex }))
      .filter(({ clip }) => clip.trackId === trackId && clip.startMs >= startMs)
      .sort((a, b) => a.clip.startMs - b.clip.startMs || a.clipIndex - b.clipIndex)
      .map(({ clip }) => clip);
    let cursorMs = startMs;
    let shouldRippleTail = true;

    for (const clip of trackClips) {
      const gapMs = clip.startMs - cursorMs;
      if (shouldRippleTail && gapMs <= RIPPLE_CHAIN_MAX_GAP_MS) {
        clip.startMs = cursorMs;
      } else {
        shouldRippleTail = false;
        clip.startMs = Math.max(clip.startMs, cursorMs);
      }
      cursorMs = clip.startMs + clip.durationMs + DEFAULT_GAP_MS;
    }
  }

  async generateClip(id: string): Promise<void> {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip || !clip.text.trim() || clip.status === 'generating') return;

    const playground = this.rootStore.playgroundStore;
    const params: TTSParams = {
      text: clip.text,
      format: 'wav',
      reference_id: clip.voiceId || undefined,
      latency: playground.latency,
      seed: playground.seed,
      normalize: playground.normalize,
      streaming: false,
      chunk_length: playground.chunkLength,
      max_new_tokens: playground.maxNewTokens,
      use_memory_cache: playground.useMemoryCache,
    };
    const cacheKey = createAudioCacheKey(params);
    if (clip.status === 'ready' && clip.audioFilename && clip.audioCacheKey === cacheKey) {
      return;
    }

    clip.status = 'generating';
    clip.error = null;
    this.error = null;
    const requestId = crypto.randomUUID();
    const requestText = clip.text;
    const requestVoiceId = clip.voiceId;
    clip.generationRequestId = requestId;

    try {
      const audioBuffer = await generateTTS(params);
      const durationMs = await decodeAudioDurationMs(audioBuffer.slice(0));
      if (
        clip.generationRequestId !== requestId ||
        clip.text !== requestText ||
        clip.voiceId !== requestVoiceId
      ) {
        return;
      }
      const filename = await window.api.saveAudio(Array.from(new Uint8Array(audioBuffer)), 'wav');

      runInAction(() => {
        if (
          clip.generationRequestId !== requestId ||
          clip.text !== requestText ||
          clip.voiceId !== requestVoiceId
        ) {
          return;
        }
        this.recordGenerationHistory();
        clip.audioFilename = filename;
        clip.audioUrl = `app-audio://${filename}`;
        clip.audioCacheKey = cacheKey;
        clip.generatedDurationMs = Math.max(MIN_CLIP_DURATION_MS, Math.round(durationMs));
        clip.durationMs = Math.max(MIN_CLIP_DURATION_MS, roundDurationUp(durationMs));
        clip.status = 'ready';
        clip.generationRequestId = null;
        this.pendingGeneratedLayout = true;
        if (this.activeGenerationBatchCount === 0) {
          this.flushPendingGeneratedLayout();
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Generation failed';
      runInAction(() => {
        if (clip.generationRequestId !== requestId) {
          return;
        }
        clip.status = 'failed';
        clip.error = message;
        this.error = message;
        clip.generationRequestId = null;
      });
    }
  }

  async generateAll(): Promise<void> {
    await this.generateClips(this.clips);
  }

  async generateClips(clips: TimelineClip[]): Promise<void> {
    this.activeGenerationBatchCount += 1;
    try {
      for (const clip of clips) {
        if (clip.text.trim()) {
          await this.generateClip(clip.id);
        }
      }
    } finally {
      this.activeGenerationBatchCount = Math.max(0, this.activeGenerationBatchCount - 1);
      if (this.activeGenerationBatchCount === 0) {
        runInAction(() => {
          this.flushPendingGeneratedLayout();
        });
      }
    }
  }

  async exportMix(): Promise<void> {
    if (this.clips.length === 0 || this.isExporting) return;
    this.isExporting = true;
    this.error = null;

    try {
      await this.generateClips(this.audibleClips);

      const incompleteClip = this.audibleClips.find((clip) => clip.text.trim() && clip.status !== 'ready');
      if (incompleteClip) {
        throw new Error(incompleteClip.error || 'Generate every timeline clip before export');
      }

      const readyClips = this.audibleClips.filter(
        (clip): clip is TimelineClip & { audioFilename: string } => Boolean(clip.audioFilename),
      );
      if (readyClips.length === 0) {
        throw new Error('No generated audio clips to export');
      }

      const renderedBytes = await renderTimelineToWav(readyClips);
      const filename = await window.api.saveAudio(renderedBytes, 'wav');
      const dir = await window.api.pickExportDir();
      if (dir) {
        await window.api.exportAudioAs(filename, dir, 'timeline-mix.wav');
        this.rootStore.showToast('Timeline exported as WAV');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Export failed';
      runInAction(() => {
        this.error = message;
      });
    } finally {
      runInAction(() => {
        this.isExporting = false;
      });
    }
  }

  async exportTracks(): Promise<void> {
    if (this.tracks.length === 0 || this.isExporting) return;
    this.isExporting = true;
    this.error = null;

    try {
      const dir = await window.api.pickExportDir();
      if (!dir) return;

      for (const track of this.tracks) {
        const trackClips = this.clips.filter((clip) => clip.trackId === track.id);
        await this.generateClips(trackClips);
        const incompleteClip = trackClips.find((clip) => clip.text.trim() && clip.status !== 'ready');
        if (incompleteClip) {
          throw new Error(`${track.name}: ${incompleteClip.error || 'Generate every clip before export'}`);
        }
        const readyClips = trackClips.filter(
          (clip): clip is TimelineClip & { audioFilename: string } => (
            Boolean(clip.audioFilename)
          ),
        );
        if (readyClips.length === 0) continue;
        const renderedBytes = await renderTimelineToWav(readyClips);
        const filename = await window.api.saveAudio(renderedBytes, 'wav');
        await window.api.exportAudioAs(filename, dir, `${sanitizeFilename(track.name)}.wav`);
      }
      this.rootStore.showToast('Tracks exported as WAV files');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Track export failed';
      runInAction(() => {
        this.error = message;
      });
    } finally {
      runInAction(() => {
        this.isExporting = false;
      });
    }
  }

  async exportClips(): Promise<void> {
    if (this.clips.length === 0 || this.isExporting) return;
    this.isExporting = true;
    this.error = null;

    try {
      const dir = await window.api.pickExportDir();
      if (!dir) return;

      const clipsToExport = [...this.clips]
        .filter((clip) => clip.text.trim())
        .sort((a, b) => a.startMs - b.startMs || this.tracks.findIndex((track) => track.id === a.trackId) - this.tracks.findIndex((track) => track.id === b.trackId));
      await this.generateClips(clipsToExport);

      const incompleteClip = clipsToExport.find((clip) => clip.status !== 'ready' || !clip.audioFilename);
      if (incompleteClip) {
        throw new Error(incompleteClip.error || 'Generate every clip before batch export');
      }

      const roleCounts = new Map<string, number>();
      for (const clip of clipsToExport) {
        if (!clip.audioFilename) continue;
        const roleName = sanitizeFilename(clip.role || this.tracks.find((track) => track.id === clip.trackId)?.name || 'clip');
        const nextCount = (roleCounts.get(roleName) ?? 0) + 1;
        roleCounts.set(roleName, nextCount);
        const exportName = `${roleName}-${String(nextCount).padStart(2, '0')}.wav`;
        const renderedBytes = await renderTimelineToWav([{ ...clip, startMs: 0, audioFilename: clip.audioFilename }]);
        const filename = await window.api.saveAudio(renderedBytes, 'wav');
        await window.api.exportAudioAs(filename, dir, exportName);
      }

      this.rootStore.showToast(`Exported ${clipsToExport.length} clip audio files`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Clip batch export failed';
      runInAction(() => {
        this.error = message;
      });
    } finally {
      runInAction(() => {
        this.isExporting = false;
      });
    }
  }

  async exportClip(id: string): Promise<void> {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip || this.isExporting) return;
    this.isExporting = true;
    this.error = null;

    try {
      await this.generateClip(clip.id);
      if (!clip.audioFilename) {
        throw new Error('Generate this clip before export');
      }
      const renderedBytes = await renderTimelineToWav([{ ...clip, startMs: 0, audioFilename: clip.audioFilename }]);
      const filename = await window.api.saveAudio(renderedBytes, 'wav');
      const dir = await window.api.pickExportDir();
      if (dir) {
        await window.api.exportAudioAs(filename, dir, `${sanitizeFilename(clip.role || clip.text || 'clip')}.wav`);
        this.rootStore.showToast('Clip audio exported');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Clip export failed';
      runInAction(() => {
        this.error = message;
      });
    } finally {
      runInAction(() => {
        this.isExporting = false;
      });
    }
  }
}

function sanitizeFilename(value: string): string {
  const normalized = value.replace(/[\\/:*?"<>|.]+/g, '-').replace(/\s+/g, ' ').trim();
  return (normalized || 'audio').slice(0, 80);
}

function getLastClipEndMs(clips: TimelineClip[]): number {
  return clips.reduce((maxEndMs, clip) => Math.max(maxEndMs, clip.startMs + clip.durationMs), 0);
}

function createAudioCacheKey(params: TTSParams): string {
  return JSON.stringify({
    text: params.text,
    referenceId: params.reference_id || '',
    latency: params.latency,
    seed: params.seed ?? null,
    normalize: params.normalize,
    streaming: params.streaming,
    chunkLength: params.chunk_length,
    maxNewTokens: params.max_new_tokens ?? null,
    useMemoryCache: params.use_memory_cache,
    format: params.format,
  });
}

function normalizeRoleName(role: string | undefined): string {
  return role?.trim() || '旁白';
}

function roundDurationUp(durationMs: number, stepMs = 50): number {
  return Math.ceil(durationMs / stepMs) * stepMs;
}

async function decodeAudioDurationMs(buffer: ArrayBuffer): Promise<number> {
  const audioContext = new AudioContext();
  try {
    const decoded = await audioContext.decodeAudioData(buffer);
    return decoded.duration * 1_000;
  } finally {
    await audioContext.close();
  }
}

async function renderTimelineToWav(
  clips: Array<TimelineClip & { audioFilename: string }>,
): Promise<number[]> {
  const audioContext = new AudioContext();
  const decodedClips = await Promise.all(
    clips.map(async (clip) => {
      const bytes = await window.api.readAudio(clip.audioFilename);
      const buffer = new Uint8Array(bytes).buffer;
      const audio = await audioContext.decodeAudioData(buffer.slice(0));
      return { clip, audio };
    }),
  );
  await audioContext.close();

  const sampleRate = decodedClips[0]?.audio.sampleRate ?? 44_100;
  const durationSeconds = decodedClips.reduce(
    (maxDuration, { clip }) => Math.max(maxDuration, (clip.startMs + clip.durationMs) / 1_000),
    1,
  );
  const offlineContext = new OfflineAudioContext(
    2,
    Math.ceil(durationSeconds * sampleRate),
    sampleRate,
  );

  for (const { clip, audio } of decodedClips) {
    const source = offlineContext.createBufferSource();
    const gain = offlineContext.createGain();
    source.buffer = audio;
    gain.gain.value = 0.95;
    source.connect(gain);
    gain.connect(offlineContext.destination);
    const startSeconds = clip.startMs / 1_000;
    source.start(startSeconds);
    source.stop(startSeconds + Math.min(clip.durationMs / 1_000, audio.duration));
  }

  const rendered = await offlineContext.startRendering();
  normalizeAudioBuffer(rendered);
  return encodeWav(rendered);
}

function normalizeAudioBuffer(audioBuffer: AudioBuffer): void {
  let peak = 0;
  for (let channel = 0; channel < audioBuffer.numberOfChannels; channel += 1) {
    const data = audioBuffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) {
      peak = Math.max(peak, Math.abs(data[i]));
    }
  }
  if (peak <= 1) return;

  const scale = 1 / peak;
  for (let channel = 0; channel < audioBuffer.numberOfChannels; channel += 1) {
    const data = audioBuffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) {
      data[i] *= scale;
    }
  }
}

function encodeWav(audioBuffer: AudioBuffer): number[] {
  const channelCount = Math.min(2, audioBuffer.numberOfChannels);
  const sampleRate = audioBuffer.sampleRate;
  const frameCount = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = channelCount * bytesPerSample;
  const dataSize = frameCount * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  const left = audioBuffer.getChannelData(0);
  const right = channelCount > 1 ? audioBuffer.getChannelData(1) : left;
  let offset = 44;
  for (let i = 0; i < frameCount; i += 1) {
    writeSample(view, offset, left[i]);
    offset += 2;
    if (channelCount > 1) {
      writeSample(view, offset, right[i]);
      offset += 2;
    }
  }

  return Array.from(new Uint8Array(buffer));
}

function writeSample(view: DataView, offset: number, sample: number): void {
  const clamped = Math.max(-1, Math.min(1, sample));
  view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
}

function writeString(view: DataView, offset: number, value: string): void {
  for (let i = 0; i < value.length; i += 1) {
    view.setUint8(offset + i, value.charCodeAt(i));
  }
}
