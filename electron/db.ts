/**
 * Local Database — better-sqlite3 in main process
 * §1: Local-first data. The database lives in the client. The UI never waits.
 */
import Database from 'better-sqlite3';
import path from 'path';
import { app } from 'electron';

let db: Database.Database;

/**
 * §1: Open local database (<10ms, no network)
 * Schema migration on first run (additive migrations)
 */
export function initDatabase(): void {
  const dbPath = path.join(app.getPath('userData'), 'tts-workshop.db');
  db = new Database(dbPath);

  // WAL mode for better concurrent read performance
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  // §1: Additive migrations — create tables if not exist
  migrate();
}

function migrate(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS voices (
      id TEXT PRIMARY KEY,
      description TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE TABLE IF NOT EXISTS history (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      params TEXT NOT NULL DEFAULT '{}',
      audio_path TEXT,
      voice_id TEXT,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
      status TEXT NOT NULL DEFAULT 'pending',
      error TEXT
    );

    -- §1: Indexes on query columns — no full table scans
    CREATE INDEX IF NOT EXISTS idx_history_created_at ON history(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_history_voice_id ON history(voice_id);
  `);
}

export function getDatabase(): Database.Database {
  return db;
}
