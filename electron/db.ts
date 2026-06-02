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

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE TABLE IF NOT EXISTS script_history (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      source_text TEXT NOT NULL,
      style TEXT NOT NULL,
      roles_json TEXT NOT NULL DEFAULT '[]',
      lines_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE INDEX IF NOT EXISTS idx_script_history_updated_at ON script_history(updated_at DESC);
  `);

  const scriptHistoryColumns = db.prepare('PRAGMA table_info(script_history)').all() as Array<{ name: string }>;
  if (!scriptHistoryColumns.some((column) => column.name === 'timeline_json')) {
    db.exec("ALTER TABLE script_history ADD COLUMN timeline_json TEXT NOT NULL DEFAULT '{}'");
  }
}

export function getDatabase(): Database.Database {
  return db;
}
