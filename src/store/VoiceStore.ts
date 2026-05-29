/**
 * VoiceStore — Manages TTS voice references
 * §3: Granular reactive state with per-property observability
 */
import { makeAutoObservable, observable, action, runInAction } from 'mobx';
import { dbClient } from '../db/client';
import { listVoices, addVoice, deleteVoice, renameVoice } from '../lib/api';
import type { RootStore } from './index';

export interface VoiceEntry {
  id: string;
  description: string;
  createdAt: number;
}

export class VoiceStore {
  voices = observable.array<VoiceEntry>([], { deep: false });
  loading = false;
  error: string | null = null;

  constructor(public rootStore: RootStore) {
    makeAutoObservable(this, {
      hydrate: action,
      fetchFromServer: action,
      add: action,
      remove: action,
      rename: action,
    });
  }

  /** §1: Hydrate from local DB */
  hydrate(rows: Array<{ id: string; description: string; created_at: number }>): void {
    const entries: VoiceEntry[] = rows.map((row) => ({
      id: row.id,
      description: row.description,
      createdAt: row.created_at,
    }));
    this.voices.replace(entries);
  }

  /** Fetch voices from TTS server and sync to local DB */
  async fetchFromServer(): Promise<void> {
    this.loading = true;
    this.error = null;
    try {
      const ids = await listVoices();
      const now = Date.now();
      const entries: VoiceEntry[] = ids.map((id) => ({
        id,
        description: '',
        createdAt: now,
      }));

      runInAction(() => {
        this.voices.replace(entries);
        this.loading = false;
      });

      // Sync to local DB: clear and reinsert
      await dbClient.run('DELETE FROM voices', []);
      for (const entry of entries) {
        await dbClient.run(
          'INSERT OR REPLACE INTO voices (id, description, created_at) VALUES (?, ?, ?)',
          [entry.id, entry.description, entry.createdAt]
        );
      }
    } catch (e) {
      runInAction(() => {
        this.error = e instanceof Error ? e.message : 'Failed to fetch voices';
        this.loading = false;
      });
    }
  }

  /** Add a new voice reference */
  async add(id: string, audioFile: File, text: string): Promise<void> {
    try {
      await addVoice(id, audioFile, text);
      const now = Date.now();
      const entry: VoiceEntry = { id, description: text, createdAt: now };

      runInAction(() => {
        this.voices.push(entry);
      });

      await dbClient.run(
        'INSERT INTO voices (id, description, created_at) VALUES (?, ?, ?)',
        [id, text, now]
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to add voice';
      runInAction(() => { this.error = msg; });
      throw e;
    }
  }

  /** Delete a voice reference */
  async remove(id: string): Promise<void> {
    try {
      await deleteVoice(id);

      runInAction(() => {
        const idx = this.voices.findIndex((v) => v.id === id);
        if (idx !== -1) this.voices.splice(idx, 1);
      });

      await dbClient.run('DELETE FROM voices WHERE id = ?', [id]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to delete voice';
      runInAction(() => { this.error = msg; });
      throw e;
    }
  }

  /** Rename a voice reference */
  async rename(oldId: string, newId: string): Promise<void> {
    try {
      await renameVoice(oldId, newId);

      runInAction(() => {
        const voice = this.voices.find((v) => v.id === oldId);
        if (voice) {
          const idx = this.voices.indexOf(voice);
          this.voices[idx] = { ...voice, id: newId };
        }
      });

      await dbClient.run('UPDATE voices SET id = ? WHERE id = ?', [newId, oldId]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to rename voice';
      runInAction(() => { this.error = msg; });
      throw e;
    }
  }
}
