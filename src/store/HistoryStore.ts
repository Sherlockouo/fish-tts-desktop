/**
 * HistoryStore — TTS generation history with local persistence
 * §2: Optimistic write to store, then persist to DB
 */
import { makeAutoObservable, observable, action, runInAction } from 'mobx';
import { dbClient } from '../db/client';
import type { RootStore } from './index';

export interface HistoryEntry {
  id: string;
  text: string;
  params: string; // JSON string of TTSParams
  audioPath: string | null; // filename for app-audio:// protocol
  voiceId: string | null;
  createdAt: number;
  status: 'pending' | 'completed' | 'failed';
  error: string | null;
}

interface HistoryRow {
  id: string;
  text: string;
  params: string;
  audio_path: string | null;
  voice_id: string | null;
  created_at: number;
  status: string;
  error: string | null;
}

export class HistoryStore {
  entries = observable.array<HistoryEntry>([], { deep: false });

  constructor(public rootStore: RootStore) {
    makeAutoObservable(this, {
      hydrate: action,
      addEntry: action,
      updateEntry: action,
      removeEntry: action,
    });
  }

  /** §1: Hydrate from local DB */
  hydrate(rows: HistoryRow[]): void {
    const entries: HistoryEntry[] = rows.map((row) => ({
      id: row.id,
      text: row.text,
      params: row.params,
      audioPath: row.audio_path,
      voiceId: row.voice_id,
      createdAt: row.created_at,
      status: row.status as HistoryEntry['status'],
      error: row.error,
    }));
    this.entries.replace(entries);
  }

  /** §2: Optimistic create — entry appears instantly */
  addEntry(entry: HistoryEntry): void {
    this.entries.unshift(entry);

    // Persist to local DB
    dbClient.run(
      'INSERT INTO history (id, text, params, audio_path, voice_id, created_at, status, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [entry.id, entry.text, entry.params, entry.audioPath, entry.voiceId, entry.createdAt, entry.status, entry.error]
    );
  }

  /** Update an existing entry (e.g., after TTS completes or fails) */
  updateEntry(id: string, updates: Partial<Pick<HistoryEntry, 'audioPath' | 'status' | 'error'>>): void {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) return;

    const idx = this.entries.indexOf(entry);
    const updated = { ...entry, ...updates };

    runInAction(() => {
      this.entries[idx] = updated;
    });

    // Persist updates
    if (updates.audioPath !== undefined || updates.status !== undefined || updates.error !== undefined) {
      dbClient.run(
        'UPDATE history SET audio_path = ?, status = ?, error = ? WHERE id = ?',
        [updated.audioPath, updated.status, updated.error, id]
      );
    }
  }

  /** Remove a history entry */
  removeEntry(id: string): void {
    const idx = this.entries.findIndex((e) => e.id === id);
    if (idx !== -1) {
      runInAction(() => {
        this.entries.splice(idx, 1);
      });
      dbClient.run('DELETE FROM history WHERE id = ?', [id]);
    }
  }
}
