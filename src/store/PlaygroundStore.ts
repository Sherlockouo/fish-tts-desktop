/**
 * PlaygroundStore — TTS generation playground state
 * §3: Reactive state for the main TTS panel
 */
import { makeAutoObservable, runInAction } from 'mobx';
import { generateTTS, type TTSParams } from '../lib/api';
import type { RootStore } from './index';
import type { HistoryEntry } from './HistoryStore';

export class PlaygroundStore {
  text = '';
  format: 'wav' | 'mp3' | 'pcm' | 'opus' = 'mp3';
  voiceId = '';
  latency: 'normal' | 'balanced' = 'normal';
  seed: number | undefined = undefined;
  normalize = true;
  streaming = false;
  chunkLength = 200;
  maxNewTokens: number | undefined = undefined;
  useMemoryCache: 'on' | 'off' = 'on';

  isGenerating = false;
  currentAudioUrl: string | null = null;
  currentAudioFilename: string | null = null;
  error: string | null = null;

  // Tab state
  activeTab: 'single' | 'batch' = 'single';

  constructor(public rootStore: RootStore) {
    makeAutoObservable(this);
  }

  setActiveTab(tab: 'single' | 'batch'): void {
    this.activeTab = tab;
  }

  /** Build TTSParams from current state */
  buildParams(): TTSParams {
    return {
      text: this.text,
      format: this.format,
      reference_id: this.voiceId || undefined,
      latency: this.latency,
      seed: this.seed,
      normalize: this.normalize,
      streaming: this.streaming,
      chunk_length: this.chunkLength,
      max_new_tokens: this.maxNewTokens,
      use_memory_cache: this.useMemoryCache,
    };
  }

  /** Generate TTS for current text */
  async generate(): Promise<void> {
    if (!this.text.trim() || this.isGenerating) return;

    this.isGenerating = true;
    this.error = null;

    const params = this.buildParams();
    const id = crypto.randomUUID();
    const now = Date.now();

    // §2: Optimistic — add pending entry to history
    const entry: HistoryEntry = {
      id,
      text: params.text,
      params: JSON.stringify(params),
      audioPath: null,
      voiceId: params.reference_id || null,
      createdAt: now,
      status: 'pending',
      error: null,
    };
    this.rootStore.historyStore.addEntry(entry);

    try {
      const audioBuffer = await generateTTS(params);
      const bytes = Array.from(new Uint8Array(audioBuffer));
      const filename = await window.api.saveAudio(bytes, params.format);

      runInAction(() => {
        this.currentAudioFilename = filename;
        this.currentAudioUrl = `app-audio://${filename}`;
        this.isGenerating = false;
      });

      // Update history with success
      this.rootStore.historyStore.updateEntry(id, {
        audioPath: filename,
        status: 'completed',
      });
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : 'Generation failed';
      runInAction(() => {
        this.error = errMsg;
        this.isGenerating = false;
      });

      // Update history with failure
      this.rootStore.historyStore.updateEntry(id, {
        status: 'failed',
        error: errMsg,
      });
    }
  }

  /** Load params from a history entry (reuse) */
  loadFromHistory(entry: HistoryEntry): void {
    try {
      const params = JSON.parse(entry.params) as TTSParams;
      this.text = params.text;
      this.format = params.format;
      this.voiceId = params.reference_id || '';
      this.latency = params.latency;
      this.seed = params.seed;
      this.normalize = params.normalize;
      this.streaming = params.streaming;
      this.chunkLength = params.chunk_length;
      this.maxNewTokens = params.max_new_tokens;
      this.useMemoryCache = params.use_memory_cache;
      if (entry.audioPath) {
        this.currentAudioFilename = entry.audioPath;
        this.currentAudioUrl = `app-audio://${entry.audioPath}`;
      }
    } catch {
      // ignore parse errors
    }
  }
}
