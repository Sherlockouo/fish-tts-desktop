/**
 * BatchStore — Batch TTS generation
 * Processes multiple lines sequentially, writes each to history
 */
import { makeAutoObservable, runInAction } from 'mobx';
import { generateTTS, type TTSParams } from '../lib/api';
import type { RootStore } from './index';
import type { HistoryEntry } from './HistoryStore';

export interface BatchResult {
  line: string;
  status: 'pending' | 'completed' | 'failed';
  filename?: string;
  error?: string;
}

export class BatchStore {
  lines = '';
  isRunning = false;
  results: BatchResult[] = [];
  currentIndex = 0;
  totalCount = 0;

  constructor(public rootStore: RootStore) {
    makeAutoObservable(this);
  }

  get progress(): string {
    if (!this.isRunning) return '';
    return `${this.currentIndex}/${this.totalCount}`;
  }

  /** Run batch generation — serial to avoid overloading server */
  async runBatch(): Promise<void> {
    const playground = this.rootStore.playgroundStore;
    const lineList = this.lines.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
    if (lineList.length === 0 || this.isRunning) return;

    runInAction(() => {
      this.isRunning = true;
      this.totalCount = lineList.length;
      this.currentIndex = 0;
      this.results = lineList.map((line) => ({ line, status: 'pending' }));
    });

    for (let i = 0; i < lineList.length; i++) {
      runInAction(() => { this.currentIndex = i + 1; });

      const params: TTSParams = {
        text: lineList[i],
        format: playground.format,
        reference_id: playground.voiceId || undefined,
        latency: playground.latency,
        seed: playground.seed,
        normalize: playground.normalize,
        streaming: false, // batch always non-streaming
        chunk_length: playground.chunkLength,
        max_new_tokens: playground.maxNewTokens,
        use_memory_cache: playground.useMemoryCache,
      };

      const id = crypto.randomUUID();
      const now = Date.now();

      const entry: HistoryEntry = {
        id,
        text: lineList[i],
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

        this.rootStore.historyStore.updateEntry(id, {
          audioPath: filename,
          status: 'completed',
        });

        runInAction(() => {
          this.results[i] = { line: lineList[i], status: 'completed', filename };
        });
      } catch (e) {
        const errMsg = e instanceof Error ? e.message : 'Failed';
        this.rootStore.historyStore.updateEntry(id, {
          status: 'failed',
          error: errMsg,
        });

        runInAction(() => {
          this.results[i] = { line: lineList[i], status: 'failed', error: errMsg };
        });
      }
    }

    runInAction(() => { this.isRunning = false; });
  }

  /** Export all completed results to a user-selected directory */
  async exportAll(): Promise<void> {
    const completed = this.results.filter((r) => r.status === 'completed' && r.filename);
    if (completed.length === 0) return;

    const dir = await window.api.pickExportDir();
    if (!dir) return;

    for (const result of completed) {
      if (result.filename) {
        await window.api.exportAudio(result.filename, dir);
      }
    }
  }
}
