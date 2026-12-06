import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { openDatabase } from '../scripts/database.mjs';

const directory = mkdtempSync(join(tmpdir(), 'intra-tests-'));
process.env.INTRA_DB = join(directory, 'test.sqlite');
process.env.INTRA_MEDIA_DIR = join(directory, 'media');
process.env.BODY_SIZE_LIMIT = '200M';
const password = randomBytes(24).toString('base64url');
const fixtures = 'test-results/server.json';
mkdirSync("test-results", { recursive: true });
writeFileSync(fixtures, JSON.stringify({ database: process.env.INTRA_DB, media: process.env.INTRA_MEDIA_DIR, password }), { mode: 0o600 });
const result = spawnSync(process.execPath, ['scripts/owner.mjs', 'init'], { input: password, encoding: 'utf8' });
if (result.status !== 0) throw new Error(result.stderr);

function cleanup() {
  rmSync(directory, { recursive: true, force: true });
  rmSync(fixtures, { force: true });
}
process.on('exit', cleanup);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit());

const database = openDatabase();
if (!database.prepare('SELECT 1 FROM migration WHERE name = ?').get('001-auth.sql')) {
  throw new Error('Миграция авторизации не применена');
}
database.close();
await import('../build/index.js');
