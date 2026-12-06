import { backup, DatabaseSync } from 'node:sqlite';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

const command = process.argv.at(-1);
const livePath = process.env.INTRA_DB || '/data/intra.sqlite';
const directory = await mkdtemp(join(tmpdir(), 'intra-backup-'));
const snapshot = join(directory, 'snapshot.sqlite');

function readChecked(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db.prepare('PRAGMA integrity_check').all();
    if (rows.length !== 1 || rows[0].integrity_check !== 'ok') throw new Error('Проверка целостности SQLite не пройдена.');
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Найдены нарушенные связи в базе.');
    if (!db.prepare('SELECT 1 FROM owner WHERE id = 1').get()) throw new Error('В базе отсутствует владелец.');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

try {
  if (command === 'backup') {
    const live = new DatabaseSync(livePath, { readOnly: true });
    try { await backup(live, snapshot); }
    finally { live.close(); }
    readChecked(snapshot).close();
    await pipeline(createReadStream(snapshot), process.stdout);
  } else if (command === 'verify' || command === 'restore' || command === 'inventory') {
    await pipeline(process.stdin, createWriteStream(snapshot, { mode: 0o600 }));
    const saved = readChecked(snapshot);
    try {
      if (command === 'inventory' && saved.prepare("SELECT 1 FROM sqlite_schema WHERE name='attachment'").get()) {
        const materials = saved.prepare("SELECT 1 FROM sqlite_schema WHERE name='material'").get()
          ? 'OR EXISTS(SELECT 1 FROM material WHERE asset_id=attachment.id)' : '';
        const rows = saved.prepare(`SELECT id,size FROM attachment
          WHERE EXISTS(SELECT 1 FROM entry_attachment WHERE attachment_id=attachment.id)
             OR EXISTS(SELECT 1 FROM version_attachment WHERE attachment_id=attachment.id)
             ${materials}
          ORDER BY id`).all();
        for (const { id, size } of rows) console.log(id + ' ' + size);
      }
      if (command === 'restore') {
        await backup(saved, livePath);
        readChecked(livePath).close();
      }
    } finally { saved.close(); }
    if (command !== 'inventory') console.log(command === 'restore' ? 'База восстановлена.' : 'Резервная копия SQLite проверена.');
  } else {
    throw new Error('Неизвестная операция с базой.');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Операция с базой не выполнена.');
  process.exitCode = 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
