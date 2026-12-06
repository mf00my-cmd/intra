import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openDatabase() {
  const path = resolve(process.env.INTRA_DB || 'data/intra.sqlite');
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON');
  const migrations = resolve(process.env.INTRA_MIGRATIONS || 'migrations');
  transaction(db, () => {
    db.exec('CREATE TABLE IF NOT EXISTS migration (name TEXT PRIMARY KEY) STRICT');
    for (const name of readdirSync(migrations).filter((file) => /^\d{3}-.+\.sql$/.test(file)).sort()) {
      if (db.prepare('SELECT 1 FROM migration WHERE name = ?').get(name)) continue;
      db.exec(readFileSync(resolve(migrations, name), 'utf8'));
      db.prepare('INSERT INTO migration VALUES (?)').run(name);
    }
  });
  return db;
}
