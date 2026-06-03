/**
 * ScriptStore — DeepSeek-assisted script generation for timeline clips.
 */
import { makeAutoObservable, observable, runInAction } from 'mobx';
import { dbClient } from '../db/client';
import type { TimelineSnapshot } from './TimelineStore';
import type { RootStore } from './index';

export interface ScriptRole {
  name: string;
  type: 'character' | 'narrator';
  description: string;
  voiceId?: string;
}

export interface ScriptLine {
  id: string;
  role: string;
  text: string;
  emotion?: string;
  voiceId?: string;
}

export interface ScriptHistoryEntry {
  id: string;
  title: string;
  sourceText: string;
  style: string;
  roles: ScriptRole[];
  lines: ScriptLine[];
  timelineSnapshot: TimelineSnapshot | null;
  createdAt: number;
  updatedAt: number;
}

interface ScriptHistoryRow {
  id: string;
  title: string;
  source_text: string;
  style: string;
  roles_json: string;
  lines_json: string;
  timeline_json?: string;
  created_at: number;
  updated_at: number;
}

const DEFAULT_SCRIPT_STYLE = '自然、适合中文配音';
const SCRIPT_SAVE_DEBOUNCE_MS = 500;

export class ScriptStore {
  sourceText = '';
  style = DEFAULT_SCRIPT_STYLE;
  roles: ScriptRole[] = [];
  lines: ScriptLine[] = [];
  history = observable.array<ScriptHistoryEntry>([], { deep: false });
  currentDraftId: string | null = null;
  isGenerating = false;
  error: string | null = null;
  currentRequestId: string | null = null;
  private generatedLineIds = new Map<string, string>();
  private saveTimer: number | null = null;
  private isHydrating = false;

  constructor(public rootStore: RootStore) {
    makeAutoObservable(this);
    window.api.onScriptPartial((payload) => {
      if (payload.requestId !== this.currentRequestId) return;
      this.applyGeneratedScript(payload.result);
    });
    window.addEventListener('beforeunload', () => {
      this.flushPendingSave();
    });
  }

  get canGenerate(): boolean {
    return this.sourceText.trim().length > 0 && !this.isGenerating;
  }

  hydrate(rows: ScriptHistoryRow[]): void {
    this.isHydrating = true;
    const entries = rows.map(parseScriptHistoryRow).filter(Boolean) as ScriptHistoryEntry[];
    this.history.replace(entries);
    if (entries[0]) {
      this.loadHistory(entries[0].id, false);
    }
    this.isHydrating = false;
  }

  setSourceText(value: string): void {
    this.sourceText = value;
    this.scheduleSave();
  }

  setStyle(value: string): void {
    this.style = value;
    this.scheduleSave();
  }

  newDraft(): void {
    this.flushPendingSave();
    this.currentDraftId = crypto.randomUUID();
    this.sourceText = '';
    this.style = DEFAULT_SCRIPT_STYLE;
    this.roles = [];
    this.lines = [];
    this.generatedLineIds.clear();
    this.error = null;
    this.saveCurrentNow();
  }

  loadHistory(id: string, showToast = true): void {
    const entry = this.history.find((item) => item.id === id);
    if (!entry) return;
    this.flushPendingSave();
    this.currentDraftId = entry.id;
    this.sourceText = entry.sourceText;
    this.style = entry.style;
    this.roles = entry.roles.map((role) => ({ ...role }));
    this.lines = entry.lines.map((line) => ({ ...line }));
    if (entry.timelineSnapshot) {
      this.rootStore.timelineStore.restoreSnapshot(entry.timelineSnapshot);
    } else if (entry.lines.length > 0) {
      this.rootStore.timelineStore.replaceWithScriptLines(entry.lines);
    }
    this.generatedLineIds.clear();
    this.error = null;
    if (showToast) {
      this.rootStore.showToast('已恢复剧本草稿');
    }
  }

  removeHistory(id: string): void {
    this.flushPendingSave();
    const index = this.history.findIndex((entry) => entry.id === id);
    if (index === -1) return;
    this.history.splice(index, 1);
    void dbClient.run('DELETE FROM script_history WHERE id = ?', [id]).catch(() => {
      this.rootStore.showToast('删除剧本历史失败');
    });
    if (this.currentDraftId === id) {
      const nextEntry = this.history[0];
      if (nextEntry) {
        this.loadHistory(nextEntry.id, false);
      } else {
        this.currentDraftId = null;
        this.sourceText = '';
        this.style = DEFAULT_SCRIPT_STYLE;
        this.roles = [];
        this.lines = [];
      }
    }
  }

  async generate(): Promise<void> {
    if (!this.canGenerate) return;
    this.isGenerating = true;
    this.error = null;
    const requestId = crypto.randomUUID();
    this.currentRequestId = requestId;
    this.generatedLineIds.clear();
    this.ensureCurrentDraft();
    this.saveCurrentNow();
    try {
      const result = await window.api.generateScript({
        requestId,
        sourceText: this.sourceText,
        style: this.style,
        model: this.rootStore.settingsStore.deepSeekModel,
      });
      runInAction(() => {
        if (this.currentRequestId === requestId) {
          this.applyGeneratedScript(result);
        }
      });
    } catch (error) {
      runInAction(() => {
        if (this.currentRequestId === requestId) {
          this.error = error instanceof Error ? error.message : 'Script generation failed';
        }
      });
    } finally {
      runInAction(() => {
        if (this.currentRequestId === requestId) {
          this.isGenerating = false;
          this.currentRequestId = null;
        }
      });
    }
  }

  applyGeneratedScript(result: GeneratedScript): void {
    this.roles = result.roles;
    this.lines = result.lines.map((line, index) => ({
      ...line,
      id: this.getStableLineId(line, index),
    }));
    this.scheduleSave();
  }

  private getStableLineId(line: GeneratedScriptLine, index: number): string {
    const key = `${index}:${line.role}:${line.text}`;
    const existing = this.generatedLineIds.get(key);
    if (existing) return existing;
    const id = crypto.randomUUID();
    this.generatedLineIds.set(key, id);
    return id;
  }

  updateLineText(id: string, text: string): void {
    const line = this.lines.find((item) => item.id === id);
    if (!line) return;
    line.text = text;
    this.scheduleSave();
  }

  updateLineRole(id: string, role: string): void {
    const line = this.lines.find((item) => item.id === id);
    if (!line) return;
    line.role = role;
    this.scheduleSave();
  }

  updateLineVoice(id: string, voiceId: string): void {
    const line = this.lines.find((item) => item.id === id);
    if (!line) return;
    line.voiceId = voiceId;
    this.scheduleSave();
  }

  updateLineEmotion(id: string, emotion: string): void {
    const line = this.lines.find((item) => item.id === id);
    if (!line) return;
    line.emotion = emotion.trim() || undefined;
    this.scheduleSave();
  }

  updateRoleVoice(roleName: string, voiceId: string): void {
    const role = this.roles.find((item) => item.name === roleName);
    if (!role) return;
    role.voiceId = voiceId;
    this.scheduleSave();
  }

  applyRoleVoice(roleName: string): void {
    const role = this.roles.find((item) => item.name === roleName);
    if (!role) return;
    const voiceId = role.voiceId || '';
    for (const line of this.lines) {
      if (line.role === roleName) {
        line.voiceId = voiceId;
      }
    }
    this.rootStore.timelineStore.applyVoiceToScriptRole(
      this.lines.filter((line) => line.text.trim()),
      roleName,
      voiceId,
    );
    this.scheduleSave();
    this.rootStore.showToast(`已同步 ${roleName} 的音色`);
  }

  importToTimeline(): void {
    const roleVoiceByName = new Map(this.roles.map((role) => [role.name, role.voiceId || '']));
    const usableLines = this.lines
      .filter((line) => line.text.trim())
      .map((line) => ({
        ...line,
        voiceId: line.voiceId || roleVoiceByName.get(line.role) || '',
      }));
    this.rootStore.timelineStore.replaceWithScriptLines(usableLines);
    this.saveTimelineSnapshot();
    this.rootStore.setActivePage('studio');
    this.rootStore.showToast(`Imported ${usableLines.length} script lines to timeline`);
  }

  private scheduleSave(): void {
    if (this.isHydrating) return;
    if (!this.hasSaveableDraft()) return;
    this.ensureCurrentDraft();
    if (this.saveTimer != null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.saveCurrentNow();
    }, SCRIPT_SAVE_DEBOUNCE_MS);
  }

  flushPendingSave(): void {
    if (this.saveTimer != null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.saveCurrentNow();
    }
  }

  saveTimelineSnapshot(): void {
    if (this.isHydrating) return;
    if (!this.hasSaveableDraft()) return;
    this.saveCurrentNow();
  }

  private ensureCurrentDraft(): void {
    if (!this.currentDraftId) {
      this.currentDraftId = crypto.randomUUID();
    }
  }

  private hasSaveableDraft(): boolean {
    return this.sourceText.trim().length > 0 || this.roles.length > 0 || this.lines.length > 0;
  }

  private saveCurrentNow(): void {
    if (!this.hasSaveableDraft()) return;
    this.ensureCurrentDraft();
    const now = Date.now();
    const existing = this.history.find((entry) => entry.id === this.currentDraftId);
    const entry: ScriptHistoryEntry = {
      id: this.currentDraftId!,
      title: getScriptTitle(this.sourceText, this.lines),
      sourceText: this.sourceText,
      style: this.style,
      roles: this.roles.map((role) => ({ ...role })),
      lines: this.lines.map((line) => ({ ...line })),
      timelineSnapshot: this.rootStore.timelineStore.toSnapshot(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const existingIndex = this.history.findIndex((item) => item.id === entry.id);
    if (existingIndex >= 0) {
      this.history[existingIndex] = entry;
    } else {
      this.history.unshift(entry);
    }
    this.history.replace([...this.history].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 100));

    void dbClient.run(
      `INSERT INTO script_history (id, title, source_text, style, roles_json, lines_json, timeline_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         source_text = excluded.source_text,
         style = excluded.style,
         roles_json = excluded.roles_json,
         lines_json = excluded.lines_json,
         timeline_json = excluded.timeline_json,
         updated_at = excluded.updated_at`,
      [
        entry.id,
        entry.title,
        entry.sourceText,
        entry.style,
        JSON.stringify(entry.roles),
        JSON.stringify(entry.lines),
        JSON.stringify(entry.timelineSnapshot),
        entry.createdAt,
        entry.updatedAt,
      ],
    ).catch(() => {
      this.rootStore.showToast('保存剧本历史失败');
    });
  }
}

function parseScriptHistoryRow(row: ScriptHistoryRow): ScriptHistoryEntry | null {
  try {
    return {
      id: row.id,
      title: row.title,
      sourceText: row.source_text,
      style: row.style || DEFAULT_SCRIPT_STYLE,
      roles: JSON.parse(row.roles_json) as ScriptRole[],
      lines: JSON.parse(row.lines_json) as ScriptLine[],
      timelineSnapshot: parseTimelineSnapshot(row.timeline_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

function parseTimelineSnapshot(value: string | undefined): TimelineSnapshot | null {
  if (!value || value === '{}') return null;
  try {
    const snapshot = JSON.parse(value) as TimelineSnapshot;
    if (!Array.isArray(snapshot.tracks) || !Array.isArray(snapshot.clips)) return null;
    return snapshot;
  } catch {
    return null;
  }
}

function getScriptTitle(sourceText: string, lines: ScriptLine[]): string {
  const text = lines[0]?.text || sourceText;
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, 36) : '未命名剧本';
}
