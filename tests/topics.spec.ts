import { test, expect } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase } from '../scripts/database.mjs';

test('аддитивная миграция сохраняет пароль, прежний раздел, заметки и связи', () => {
  const temp = mkdtempSync(join(tmpdir(), 'intra-topics-migration-'));
  const originalDb = process.env.INTRA_DB;
  const originalMigrations = process.env.INTRA_MIGRATIONS;
  const migrations = join(temp, 'migrations');
  try {
    mkdirSync(migrations);
    process.env.INTRA_MIGRATIONS = migrations;
    process.env.INTRA_DB = join(temp, 'intra.sqlite');
    for (const name of ['001-auth.sql', '002-library.sql', '003-attachments.sql']) {
      copyFileSync(join('migrations', name), join(migrations, name));
    }
    const before = openDatabase();
    before.exec(`
      INSERT INTO owner VALUES(1,'test-hash');
      INSERT INTO section VALUES('legacy-folder','other','Старые сведения','other',1);
      INSERT INTO entry(id,section_id,title,plain,position,created_at,updated_at)
        VALUES('first','legacy-folder','Старая заметка','Поисковый текст',1,1,1),
              ('second','notes','Вторая заметка','Другой текст',1,1,1);
      INSERT INTO entry_pin VALUES ('legacy-folder','first',1);
      INSERT INTO entry_link VALUES ('first','second');
      INSERT INTO entry_version(entry_id,title,document,plain,saved_at) SELECT id,title,document,plain,2 FROM entry WHERE id='first';
    `);
    before.close();
    copyFileSync('migrations/004-topics.sql', join(migrations, '004-topics.sql'));
    const after = openDatabase();
    expect(after.prepare('SELECT password_hash FROM owner').get()?.password_hash).toBe('test-hash');
    expect(after.prepare("SELECT name FROM section WHERE id='notes'").get()?.name).toBe('Темы');
    expect(after.prepare("SELECT parent_id FROM section WHERE id='legacy-folder'").get()?.parent_id).toBe('other');
    expect(after.prepare("SELECT section_id FROM entry WHERE id='first'").get()?.section_id).toBe('legacy-folder');
    expect(after.prepare("SELECT count(*) n FROM entry_fts WHERE entry_fts MATCH 'Поисковый'").get()?.n).toBe(1);
    for (const table of ['entry_pin', 'entry_link', 'entry_version']) {
      expect(after.prepare('SELECT count(*) n FROM ' + table).get()?.n).toBe(1);
    }
    expect(after.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    after.close();
  } finally {
    if (originalDb === undefined) delete process.env.INTRA_DB;
    else process.env.INTRA_DB = originalDb;
    if (originalMigrations === undefined) delete process.env.INTRA_MIGRATIONS;
    else process.env.INTRA_MIGRATIONS = originalMigrations;
    rmSync(temp, { recursive: true, force: true });
  }
});

test('привязка показывает оригинал в другой теме и удаляется без потери заметки', async ({ request }) => {
  const { password } = JSON.parse(readFileSync('test-results/server.json', 'utf8'));
  const origin = 'http://localhost:4173';
  const headers = { origin };
  await request.post('/login', { form: { password }, headers });
  const change = async (data: Record<string, unknown>) => {
    const response = await request.post('/api/space', { data, headers });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const { id: topic } = await change({ action: 'section', name: 'Тема связей', icon: 'other', parent: 'notes' });
  const { id } = await change({ action: 'create', section: 'notes' });
  await change({ action: 'save', id, revision: 0, title: 'Оригинал для связи', document: { type: 'doc', content: [{ type: 'paragraph' }] }, finish: true });
  await change({ action: 'link', id, kind: 'topic', target: topic, linked: true });
  expect(await (await request.get('/' + topic)).text()).toContain('Оригинал для связи');
  await change({ action: 'link', id, kind: 'topic', target: topic, linked: false });
  expect(await (await request.get('/' + topic)).text()).not.toContain('Оригинал для связи');
  expect(await (await request.get('/entry/' + id)).text()).toContain('Оригинал для связи');
});

test('резервная копия Stage 03.1.1 восстанавливается и мигрирует со связями, версиями и ссылками на медиа', async () => {
  const { spawnSync } = await import('node:child_process');
  const temp = mkdtempSync(join(tmpdir(), 'intra-connections-restore-'));
  const previous = { ...process.env };
  const names = ['INTRA_MIGRATIONS', 'INTRA_DB'] as const;
  try {
    mkdirSync(join(temp, 'migrations'));
    process.env.INTRA_MIGRATIONS = join(temp, 'migrations');
    process.env.INTRA_DB = join(temp, 'before.sqlite');
    for (const migration of ['001-auth.sql', '002-library.sql', '003-attachments.sql', '004-topics.sql']) {
      copyFileSync(join('migrations', migration), join(temp, 'migrations', migration));
    }
    const before = openDatabase();
    before.exec(`
      INSERT INTO owner VALUES(1,'old-hash');
      INSERT INTO section VALUES('a','notes','Старая тема','other',1);
      INSERT INTO entry(id,section_id,title,position,created_at,updated_at)
        VALUES('first','notes','Первый оригинал',1,1,1),('second','a','Второй оригинал',2,1,1);
      INSERT INTO entry_section_link VALUES ('first','a');
      INSERT INTO entry_manual_link VALUES ('first','second');
      INSERT INTO entry_link VALUES ('first','second');
      INSERT INTO entry_version(entry_id,title,document,plain,saved_at) SELECT id,title,document,plain,2 FROM entry WHERE id='first';
      INSERT INTO attachment VALUES ('file-id','test.png','image/png','image',10,NULL);
      INSERT INTO entry_attachment VALUES ('first','file-id');
      INSERT INTO version_attachment VALUES (1,'file-id');
    `);
    const unchanged = ['owner', 'section', 'entry', 'entry_pin', 'entry_link', 'entry_version', 'attachment',
      'entry_attachment', 'version_attachment', 'entry_section_link', 'entry_manual_link'];
    const rows = (database: ReturnType<typeof openDatabase>, table: string) => database.prepare('SELECT * FROM ' + table + ' ORDER BY 1').all();
    const expected = Object.fromEntries(unchanged.map((table) => [table, rows(before, table)]));
    before.close();
    const snapshot = spawnSync(process.execPath, ['deploy/sqlite.mjs', 'backup']);
    expect(snapshot.status).toBe(0);
    process.env.INTRA_DB = join(temp, 'restored.sqlite');
    const restore = spawnSync(process.execPath, ['deploy/sqlite.mjs', 'restore'], { input: snapshot.stdout });
    expect(restore.status).toBe(0);
    copyFileSync('migrations/005-knowledge-connections.sql', join(temp, 'migrations', '005-knowledge-connections.sql'));
    const after = openDatabase();
    expect(after.prepare('SELECT password_hash FROM owner').get()?.password_hash).toBe('old-hash');
    expect(after.prepare('SELECT count(*) n FROM knowledge_connection').get()?.n).toBe(2);
    for (const table of unchanged) expect(rows(after, table)).toEqual(expected[table]);
    expect(after.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    after.close();

    const rollback = spawnSync(process.execPath, ['deploy/sqlite.mjs', 'restore'], { input: snapshot.stdout });
    expect(rollback.status).toBe(0);
    rmSync(join(temp, 'migrations', '005-knowledge-connections.sql'));
    const rolledBack = openDatabase();
    expect(rolledBack.prepare("SELECT name FROM migration WHERE name='005-knowledge-connections.sql'").get()).toBeUndefined();
    for (const table of unchanged) expect(rows(rolledBack, table)).toEqual(expected[table]);
    rolledBack.exec("DELETE FROM entry_section_link WHERE entry_id='first' AND section_id='a'");
    expect(rolledBack.prepare("SELECT id FROM entry WHERE id='first'").get()?.id).toBe('first');
    expect(rolledBack.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    rolledBack.close();
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
    rmSync(temp, { recursive: true, force: true });
  }
});

test('удаление связей и бывшего родителя сохраняет оригиналы с несколькими включениями', async ({ request }) => {
  const { password } = JSON.parse(readFileSync('test-results/server.json', 'utf8'));
  const origin = 'http://localhost:4173';
  const headers = { origin };
  await request.post('/login', { form: { password }, headers });
  const call = async (data: Record<string, unknown>, status = 200) => {
    const response = await request.post('/api/space', { data, headers });
    expect(response.status()).toBe(status);
    return response.json();
  };
  const make = async (name: string, parent = 'notes') =>
    ({ kind: 'section', ...(await call({ action: 'section', name, parent, icon: 'other' })) });
  const parent = await make('Родитель для проверки');
  const alternate = await make('Связанный раздел один');
  const third = await make('Связанный раздел два');
  const child = await make('Общий оригинал', parent.id);
  const connect = (source: object, target: object, relation = 'inclusion', linked = true, status = 200) =>
    call({ action: 'connection', source, target, relation, linked }, status);
  await connect(alternate, child);
  await connect(third, child);
  await connect(child, alternate, 'inclusion', true, 409);
  await connect(child, third, 'inclusion', true, 409);
  await call({ action: 'sectionDelete', id: parent.id }, 409);
  const { id } = await call({ action: 'create', section: child.id });
  const note = { kind: 'entry', id };
  await connect(parent, note, 'semantic');
  await connect(parent, note, 'semantic', false);
  await connect(alternate, child, 'inclusion', false);
  await call({ action: 'section', id: child.id, name: 'Общий оригинал', parent: alternate.id, icon: 'other' });
  await call({ action: 'sectionDelete', id: parent.id });
  expect((await request.get('/' + parent.id)).status()).toBe(404);
  expect(await (await request.get('/' + third.id)).text()).toContain('/' + child.id);
  expect((await request.get('/entry/' + id)).status()).toBe(200);
});
