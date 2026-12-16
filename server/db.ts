import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const DATA_DIR = process.env.DATA_DIR ?? join(process.cwd(), 'data');
mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(join(DATA_DIR, 'vigilo.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

const migrations: string[] = [
  `CREATE TABLE users (
     id INTEGER PRIMARY KEY,
     username TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     role TEXT NOT NULL DEFAULT 'admin',
     totp_secret TEXT,
     totp_enabled INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at INTEGER NOT NULL
   );
   CREATE TABLE api_keys (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     prefix TEXT NOT NULL,
     key_hash TEXT NOT NULL UNIQUE,
     scopes TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     last_used_at INTEGER
   );
   CREATE TABLE monitors (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     type TEXT NOT NULL,
     config TEXT NOT NULL DEFAULT '{}',
     interval_s INTEGER NOT NULL DEFAULT 60,
     retries INTEGER NOT NULL DEFAULT 1,
     timeout_s INTEGER NOT NULL DEFAULT 10,
     group_name TEXT NOT NULL DEFAULT '',
     tags TEXT NOT NULL DEFAULT '[]',
     public INTEGER NOT NULL DEFAULT 1,
     active INTEGER NOT NULL DEFAULT 1,
     push_token TEXT UNIQUE,
     sort INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE heartbeats (
     id INTEGER PRIMARY KEY,
     monitor_id INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
     ts INTEGER NOT NULL,
     status INTEGER NOT NULL,
     latency_ms INTEGER,
     message TEXT
   );
   CREATE INDEX heartbeats_monitor_ts ON heartbeats(monitor_id, ts);
   CREATE TABLE events (
     id INTEGER PRIMARY KEY,
     monitor_id INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
     ts INTEGER NOT NULL,
     status INTEGER NOT NULL,
     message TEXT
   );
   CREATE INDEX events_ts ON events(ts);
   CREATE TABLE certs (
     monitor_id INTEGER PRIMARY KEY REFERENCES monitors(id) ON DELETE CASCADE,
     issuer TEXT,
     subject TEXT,
     valid_to INTEGER,
     checked_at INTEGER
   );
   CREATE TABLE settings (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL
   );`,
];

db.exec('CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)');
const row = db.prepare('SELECT v FROM schema_version').get() as { v: number } | undefined;
let version = row?.v ?? 0;
if (!row) db.prepare('INSERT INTO schema_version (v) VALUES (0)').run();
while (version < migrations.length) {
  db.exec('BEGIN');
  try {
    db.exec(migrations[version]);
    version++;
    db.prepare('UPDATE schema_version SET v = ?').run(version);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getSetting<T>(key: string, fallback: T): T {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return r ? (JSON.parse(r.value) as T) : fallback;
}

export function setSetting(key: string, value: unknown) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    JSON.stringify(value),
  );
}

export const now = () => Date.now();
