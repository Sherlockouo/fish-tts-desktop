import Database from 'better-sqlite3';
import { app, safeStorage } from 'electron';
import path from 'node:path';
import { assertWorkspacePayload } from './validation';

let db: Database.Database;

export function initDatabase(): void {
  db = new Database(path.join(app.getPath('userData'), 'fish-tts-workshop.db'));
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS secrets (
      key TEXT PRIMARY KEY,
      value BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tts_cache (
      cache_key TEXT PRIMARY KEY,
      file_path TEXT NOT NULL,
      size INTEGER NOT NULL,
      metadata TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_accessed_at TEXT NOT NULL
    );
  `);
}

export function getCachedAudio(cacheKey: string): { filePath: string; size: number; metadata: string } | null {
  const row = db.prepare('SELECT file_path AS filePath, size, metadata FROM tts_cache WHERE cache_key = ?').get(cacheKey) as { filePath: string; size: number; metadata: string } | undefined;
  if (!row) return null;
  db.prepare('UPDATE tts_cache SET last_accessed_at = ? WHERE cache_key = ?').run(new Date().toISOString(), cacheKey);
  return row;
}

export function putCachedAudio(cacheKey: string, filePath: string, size: number, metadata: unknown): void {
  const now = new Date().toISOString();
  db.prepare(`INSERT OR REPLACE INTO tts_cache (cache_key, file_path, size, metadata, created_at, last_accessed_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(cacheKey, filePath, size, JSON.stringify(metadata), now, now);
}

export function cacheStats(): { entries: number; bytes: number } {
  const row = db.prepare('SELECT COUNT(*) AS entries, COALESCE(SUM(size), 0) AS bytes FROM tts_cache').get() as { entries: number; bytes: number };
  return row;
}

export function listCacheEntries(voice?: string): Array<{ cacheKey: string; filePath: string }> {
  const rows = db.prepare('SELECT cache_key AS cacheKey, file_path AS filePath, metadata FROM tts_cache').all() as Array<{ cacheKey: string; filePath: string; metadata: string }>;
  if (!voice) return rows;
  return rows.filter((row) => {
    try { return (JSON.parse(row.metadata) as { voice?: unknown }).voice === voice; }
    catch { return false; }
  });
}

export function deleteCacheRecords(cacheKeys: string[]): void {
  const remove = db.prepare('DELETE FROM tts_cache WHERE cache_key = ?');
  db.transaction(() => cacheKeys.forEach((cacheKey) => remove.run(cacheKey)))();
}

export function loadWorkspace(): unknown | null {
  const row = db.prepare('SELECT payload FROM workspace WHERE id = 1').get() as { payload: string } | undefined;
  if (!row) return null;
  let snapshot: { apiProfiles?: Array<{ id: string; apiKey?: string }> };
  try { snapshot = JSON.parse(row.payload) as typeof snapshot; assertWorkspacePayload(snapshot); }
  catch (error) { throw new Error(`Workspace database is corrupted: ${error instanceof Error ? error.message : 'invalid payload'}`); }
  for (const profile of snapshot.apiProfiles ?? []) {
    const secret = db.prepare('SELECT value FROM secrets WHERE key = ?').get(`api:${profile.id}`) as { value: Buffer } | undefined;
    if (secret) {
      const mode = secret.value[0];
      const payload = mode === 0 || mode === 1 ? secret.value.subarray(1) : secret.value;
      if (mode === 0) profile.apiKey = payload.toString('utf8');
      else if (safeStorage.isEncryptionAvailable()) profile.apiKey = safeStorage.decryptString(payload);
    }
  }
  return snapshot;
}

export function saveWorkspace(value: unknown): void {
  assertWorkspacePayload(value);
  const snapshot = structuredClone(value) as { apiProfiles?: Array<{ id: string; apiKey?: string }> };
  const saveSecret = db.prepare('INSERT OR REPLACE INTO secrets (key, value) VALUES (?, ?)');
  const removeSecret = db.prepare('DELETE FROM secrets WHERE key = ?');

  const transaction = db.transaction(() => {
    const activeKeys = new Set((snapshot.apiProfiles ?? []).map((profile) => `api:${profile.id}`));
    for (const row of db.prepare("SELECT key FROM secrets WHERE key LIKE 'api:%'").all() as Array<{ key: string }>) {
      if (!activeKeys.has(row.key)) removeSecret.run(row.key);
    }
    for (const profile of snapshot.apiProfiles ?? []) {
      const key = `api:${profile.id}`;
      if (profile.apiKey) {
        const secret = safeStorage.isEncryptionAvailable()
          ? Buffer.concat([Buffer.from([1]), safeStorage.encryptString(profile.apiKey)])
          : Buffer.concat([Buffer.from([0]), Buffer.from(profile.apiKey, 'utf8')]);
        saveSecret.run(key, secret);
      } else if (!profile.apiKey) {
        removeSecret.run(key);
      }
      delete profile.apiKey;
    }
    db.prepare(`
      INSERT INTO workspace (id, payload, updated_at) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
    `).run(JSON.stringify(snapshot), new Date().toISOString());
  });
  transaction();
}
