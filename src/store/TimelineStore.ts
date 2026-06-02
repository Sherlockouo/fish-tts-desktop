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
  status: TimelineClipStatus;
  error: string | null;
  generationRequestId: string | null;
  role?: string;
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
  playheadMs: number;
  selectedClipId: string | null;
}

const MIN_CLIP_DURATION_MS = 500;
const DEFAULT_GAP_MS = 0;
const DEFAULT_CLIP_TEXT = '输入这一段需要配音的文字...';
const SNAP_INTERVAL_MS = 250;

export class TimelineStore {
  tracks: TimelineTrack[] = [{ id: 'track-1', name: 'Track 1', muted: false }];
  clips: TimelineClip[] = [];
  selectedClipId: string | null = null;
  playheadMs = 0;
  isPreviewing = false;
  isExporting = false;
  zoom = 1;
  snapEnabled = true;
  error: string | null = null;

  constructor(public rootStore: RootStore) {
    makeAutoObservable(this);
    this.addClip();
  }

  get selectedClip(): TimelineClip | null {
    return this.clips.find((clip) => clip.id === this.selectedClipId) ?? null;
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

  addClip(afterClipId?: string): void {
    const afterClip = afterClipId
      ? this.clips.find((clip) => clip.id === afterClipId)
      : this.clips.at(-1);
    const targetTrackId = afterClip?.trackId ?? this.tracks[0]?.id ?? 'track-1';
    const lastTrackClip = this.clips
      .filter((clip) => clip.trackId === targetTrackId)
      .sort((a, b) => (a.startMs + a.durationMs) - (b.startMs + b.durationMs))
      .at(-1);
    const startMs = afterClip
      ? Math.max(
        afterClip.startMs + afterClip.durationMs + DEFAULT_GAP_MS,
        lastTrackClip ? lastTrackClip.startMs + lastTrackClip.durationMs + DEFAULT_GAP_MS : 0,
      )
      : 0;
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
      status: 'idle',
      error: null,
      generationRequestId: null,
    };

    this.clips.push(clip);
    this.selectedClipId = clip.id;
    this.persistTimelineDraft();
  }

  addClipFromText(
    text: string,
    voiceId = '',
    afterClipId?: string,
    metadata: { role?: string } = {},
  ): void {
    const afterClip = afterClipId
      ? this.clips.find((clip) => clip.id === afterClipId)
      : this.clips.at(-1);
    const startMs = afterClip
      ? afterClip.startMs + afterClip.durationMs + DEFAULT_GAP_MS
      : 0;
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
      status: 'idle',
      error: null,
      generationRequestId: null,
      role: metadata.role,
    };

    this.clips.push(clip);
    this.selectedClipId = clip.id;
    this.persistTimelineDraft();
  }

  replaceWithScriptLines(lines: Array<{ id?: string; role?: string; text: string; voiceId?: string }>): void {
    this.ensureDefaultTrack();
    this.clips = [];
    this.selectedClipId = null;
    for (const line of lines) {
      if (line.text.trim()) {
        this.addClipFromText(line.text.trim(), line.voiceId || '', undefined, {
          role: line.role,
        });
      }
    }
    this.compactTrack(this.tracks[0]?.id ?? 'track-1');
    this.playheadMs = 0;
    this.persistTimelineDraft();
  }

  addTrack(): void {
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
    track.name = name.trim() || track.name;
    this.persistTimelineDraft();
  }

  toggleTrackMute(id: string): void {
    const track = this.tracks.find((item) => item.id === id);
    if (!track) return;
    track.muted = !track.muted;
    this.persistTimelineDraft();
  }

  applyVoiceToScriptRole(lines: Array<{ id?: string; role: string; text: string }>, role: string, voiceId: string): void {
    for (const [index, line] of lines.entries()) {
      if (line.role !== role) continue;
      const clip = this.clips[index];
      if (!clip) continue;
      this.updateClipVoice(clip.id, voiceId);
    }
  }

  removeClip(id: string): void {
    const index = this.clips.findIndex((clip) => clip.id === id);
    if (index === -1) return;
    const trackId = this.clips[index].trackId;
    this.clips.splice(index, 1);
    this.compactTrack(trackId);
    if (this.selectedClipId === id) {
      this.selectedClipId = this.clips[index]?.id ?? this.clips[index - 1]?.id ?? null;
    }
    this.persistTimelineDraft();
  }

  selectClip(id: string): void {
    this.selectedClipId = id;
  }

  setPlayhead(ms: number): void {
    this.playheadMs = Math.max(0, Math.min(this.timelineDurationMs, Math.round(ms / 10) * 10));
  }

  setPreviewing(isPreviewing: boolean): void {
    this.isPreviewing = isPreviewing;
  }

  toggleSnap(): void {
    this.snapEnabled = !this.snapEnabled;
  }

  setZoom(zoom: number): void {
    this.zoom = Math.max(0.35, Math.min(4, Math.round(zoom * 100) / 100));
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
    clip.text = text;
    clip.audioFilename = null;
    clip.audioUrl = null;
    clip.generatedDurationMs = null;
    clip.status = 'idle';
    clip.error = null;
    clip.generationRequestId = null;
    this.persistTimelineDraft();
  }

  updateClipVoice(id: string, voiceId: string): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip) return;
    clip.voiceId = voiceId;
    clip.audioFilename = null;
    clip.audioUrl = null;
    clip.generatedDurationMs = null;
    clip.status = 'idle';
    clip.error = null;
    clip.generationRequestId = null;
    this.persistTimelineDraft();
  }

  moveClip(id: string, startMs: number, trackId?: string): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip) return;
    clip.startMs = this.snapMs(startMs, 50);
    if (trackId && this.tracks.some((track) => track.id === trackId)) {
      clip.trackId = trackId;
    }
    this.persistTimelineDraft();
  }

  resizeClip(id: string, durationMs: number): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip) return;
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
    clip.durationMs = Math.max(MIN_CLIP_DURATION_MS, roundDurationUp(clip.generatedDurationMs));
    this.rippleFrom(id);
    this.persistTimelineDraft();
  }

  rippleFrom(id: string): void {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip) return;
    this.compactTrack(clip.trackId);
    this.persistTimelineDraft();
  }

  toSnapshot(): TimelineSnapshot {
    return {
      tracks: this.tracks.map((track) => ({ ...track })),
      clips: this.clips.map((clip) => ({ ...clip })),
      zoom: this.zoom,
      playheadMs: this.playheadMs,
      selectedClipId: this.selectedClipId,
    };
  }

  restoreSnapshot(snapshot: TimelineSnapshot): void {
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
        generationRequestId: null,
      };
    });
    this.zoom = snapshot.zoom || 1;
    this.playheadMs = snapshot.playheadMs || 0;
    this.selectedClipId = snapshot.selectedClipId && this.clips.some((clip) => clip.id === snapshot.selectedClipId)
      ? snapshot.selectedClipId
      : this.clips[0]?.id ?? null;
  }

  private persistTimelineDraft(): void {
    this.rootStore.scriptStore?.saveTimelineSnapshot();
  }

  private compactTrack(trackId: string): void {
    const trackClips = this.clips
      .map((clip, clipIndex) => ({ clip, clipIndex }))
      .filter(({ clip }) => clip.trackId === trackId)
      .sort((a, b) => a.clip.startMs - b.clip.startMs || a.clipIndex - b.clipIndex);
    if (trackClips.length === 0) return;
    trackClips[0].clip.startMs = 0;
    for (let cursor = 1; cursor < trackClips.length; cursor += 1) {
      const previousClip = trackClips[cursor - 1].clip;
      trackClips[cursor].clip.startMs = previousClip.startMs + previousClip.durationMs + DEFAULT_GAP_MS;
    }
  }

  private ensureDefaultTrack(): void {
    if (this.tracks.length === 0) {
      this.tracks.push({ id: 'track-1', name: 'Track 1', muted: false });
    }
  }

  async generateClip(id: string): Promise<void> {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip || !clip.text.trim() || clip.status === 'generating') return;

    clip.status = 'generating';
    clip.error = null;
    this.error = null;
    const requestId = crypto.randomUUID();
    const requestText = clip.text;
    const requestVoiceId = clip.voiceId;
    clip.generationRequestId = requestId;

    const playground = this.rootStore.playgroundStore;
    const params: TTSParams = {
      text: requestText,
      format: 'wav',
      reference_id: requestVoiceId || undefined,
      latency: playground.latency,
      seed: playground.seed,
      normalize: playground.normalize,
      streaming: false,
      chunk_length: playground.chunkLength,
      max_new_tokens: playground.maxNewTokens,
      use_memory_cache: playground.useMemoryCache,
    };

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
        clip.audioFilename = filename;
        clip.audioUrl = `app-audio://${filename}`;
        clip.generatedDurationMs = Math.max(MIN_CLIP_DURATION_MS, Math.round(durationMs));
        clip.durationMs = Math.max(MIN_CLIP_DURATION_MS, roundDurationUp(durationMs));
        clip.status = 'ready';
        clip.generationRequestId = null;
        this.rippleFrom(clip.id);
        this.persistTimelineDraft();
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
    for (const clip of clips) {
      if (clip.text.trim()) {
        await this.generateClip(clip.id);
      }
    }
  }

  async exportMix(): Promise<void> {
    if (this.clips.length === 0 || this.isExporting) return;
    this.isExporting = true;
    this.error = null;

    try {
      const clipsNeedingAudio = this.audibleClips.some(
        (clip) => clip.text.trim() && clip.status !== 'ready',
      );
      if (clipsNeedingAudio) {
        await this.generateClips(this.audibleClips);
      }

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

  async exportClip(id: string): Promise<void> {
    const clip = this.clips.find((item) => item.id === id);
    if (!clip || this.isExporting) return;
    this.isExporting = true;
    this.error = null;

    try {
      if (clip.text.trim() && clip.status !== 'ready') {
        await this.generateClip(clip.id);
      }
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
  const normalized = value.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
  return (normalized || 'audio').slice(0, 80);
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
