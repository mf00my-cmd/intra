import { test, expect } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { readFileSync, copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase } from '../scripts/database.mjs';

const origin = 'http://localhost:4173';
const headers = { origin };
type Ref = { kind: 'entry' | 'section'; id: string };
const document = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

async function login(request: APIRequestContext) {
  const { password } = JSON.parse(readFileSync('test-results/server.json', 'utf8'));
  await request.post('/login', { form: { password }, headers });
  return async (data: Record<string, unknown>, status = 200) => {
    const response = await request.post('/api/space', { headers, data });
    expect(response.status()).toBe(status);
    return response.json();
  };
}

function contextPath(ref: Ref, options = '') {
  return '/api/knowledge?kind=' + ref.kind + '&id=' + ref.id + options;
}

test('серверный контекст, хронология и источники версий работают с едиными ID', async ({ request }) => {
  expect((await request.get('/api/knowledge?kind=section&id=notes')).status()).toBe(401);
  const call = await login(request);
  async function section(name: string, parent = 'notes'): Promise<Ref> {
    return { kind: 'section', ...(await call({ action: 'section', name, parent, icon: 'other' })) };
  }
  async function note(section: Ref): Promise<Ref> {
    return { kind: 'entry', ...(await call({ action: 'create', section: section.id })) };
  }
  const main = await section('Контекст исследования');
  const child = await section('Вложенный контекст', main.id);
  const entry = await note(child);
  const neighbor = await note(main);
  const saved = await call({ action: 'save', id: entry.id, revision: 0, title: 'История', document: document('Исходные данные'), finish: true });
  const changed = await call({ action: 'save', id: entry.id, revision: saved.revision, title: 'История', document: document('Первая правка') });
  const final = await call({ action: 'save', id: entry.id, revision: changed.revision, title: 'История', document: document('Текущая правка') });
  await call({ action: 'view', id: entry.id, position: 11 });
  await call({ action: 'connection', source: main, target: entry, relation: 'inclusion', linked: true });
  await call({ action: 'connection', source: entry, target: neighbor, relation: 'semantic', linked: true });
  await call({ action: 'connection', source: neighbor, target: entry, relation: 'semantic', linked: true });
  const initial = await request.get(contextPath(entry));
  expect(initial.ok()).toBe(true);
  const snapshot = await initial.json();
  const original = snapshot.objects.find((object: Ref) => object.id === entry.id);
  expect(original.content).toBe('Текущая правка');
  expect(original.versions[0].content).toBe('Исходные данные');
  expect(original.events.filter((event: { action: string }) => event.action === 'edited')).toHaveLength(1);
  expect(original.events.filter((event: { action: string }) => event.action === 'linked')).toHaveLength(2);
  await call({ action: 'save', id: entry.id, revision: final.revision, title: 'История', document: document('Текущая правка') });
  const unchanged = await (await request.get(contextPath(entry, '&view=events'))).json();
  expect(unchanged.items.slice(0, original.events.length)).toEqual(original.events);
  const version = original.versions[0].id;

  async function source(data: Record<string, unknown>, status = 201, originOverride = origin) {
    const response = await request.post('/api/knowledge', { headers: { origin: originOverride }, data });
    expect(response.status()).toBe(status);
    return response.json();
  }
  const input = { action: 'attach', object: entry, version, title: 'Источник версии', url: 'https://example.test/paper' };
  await source(input, 403, 'https://other.invalid');
  await source({ ...input, object: neighbor }, 404);
  await source({ ...input, url: 'javascript:alert(1)' }, 422);
  const pinnedSource = await source(input);
  await source({ action: 'attach', object: entry, title: 'Общий источник', citation: 'Полевой журнал, стр. 4' });
  await source({ action: 'attach', object: child, title: 'Источники темы', citation: 'Лабораторный отчёт' });
  const listed = await request.get(contextPath(entry, '&view=sources'));
  expect((await listed.json()).items).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: pinnedSource.id, version_id: version }),
    expect.objectContaining({ title: 'Общий источник', version_id: null })
  ]));
  await call({ action: 'version', id: entry.id, revision: final.revision, version });
  await call({ action: 'move', ids: [entry.id], section: main.id });
  await call({ action: 'state', ids: [neighbor.id], state: 'archive' });
  expect((await request.get(contextPath(neighbor))).status()).toBe(404);
  expect((await request.get(contextPath(neighbor, '&archive=1'))).status()).toBe(200);
  const visible = await (await request.get(contextPath(main, '&depth=3'))).json();
  expect(visible.objects.filter((object: Ref) => object.id === entry.id)).toHaveLength(1);
  expect(visible.objects.some((object: Ref) => object.id === neighbor.id)).toBe(false);
  const restored = visible.objects.find((object: Ref) => object.id === entry.id);
  expect(restored.content).toBe('Исходные данные');
  expect(restored.events.map((event: { action: string }) => event.action)).toEqual(expect.arrayContaining(['moved', 'version_restored']));
  await call({ action: 'state', ids: [entry.id], state: 'trash' });
  expect((await request.get(contextPath(entry, '&archive=1'))).status()).toBe(404);
  expect(await (await request.get(contextPath(main, '&archive=1'))).text()).not.toContain('Исходные данные');
  await call({ action: 'state', ids: [entry.id], state: 'active' });
  const history = await (await request.get(contextPath(entry))).json();
  expect(history.objects[0].events.map((event: { action: string }) => event.action)).toEqual(expect.arrayContaining(['deleted','restored']));
  await source({ action: 'detach', object: entry, source: pinnedSource.id }, 200);
  const remaining = await (await request.get(contextPath(entry, '&view=sources'))).json();
  expect(remaining.items.map((item: { title: string }) => item.title)).toEqual(['Общий источник']);
  await call({ action: 'state', ids: [entry.id], state: 'trash' });
  await call({ action: 'erase', id: entry.id, confirm: true });
  for (const view of ['context', 'sources', 'events', 'neighbors', 'content', 'versions']) {
    const deleted = await request.get(contextPath(entry, '&archive=1&view=' + view));
    expect(deleted.status()).toBe(404);
    expect(await deleted.text()).not.toContain('Источник');
  }
  const after = await (await request.get(contextPath(main))).json();
  expect(after.objects.some((object: Ref) => object.id === entry.id)).toBe(false);
  const timeline = await (await request.get(contextPath(main, '&view=events'))).json();
  expect(timeline.items.some((event: { action: string; related: Ref | null }) =>
    event.action === 'unlinked' && event.related === null)).toBe(true);
  expect(JSON.stringify(timeline)).not.toContain(entry.id);
  expect(JSON.stringify(after.edges)).not.toContain(entry.id);
});

test('контекст ограничивает глубину, число объектов и размер ответа UTF-8', async ({ request }) => {
  const call = await login(request);
  const { id } = await call({ action: 'section', name: 'Проверка лимитов контекста', parent: 'notes', icon: 'other' });
  const root: Ref = { kind: 'section', id };
  for (let index = 0; index < 27; index++) {
    const entry = await call({ action: 'create', section: id });
    await call({ action: 'save', id: entry.id, revision: 0, title: 'Экземпляр ' + index, document: document('漢'.repeat(1750)), finish: true });
    await call({ action: 'connection', source: root, target: { kind: 'entry', id: entry.id }, relation: 'semantic', linked: true });
  }
  const zero = await (await request.get(contextPath(root, '&depth=0'))).json();
  expect(zero.objects.map((object: Ref) => object.id)).toEqual([id]);
  expect(zero.truncated).toBe(true);
  expect((await request.get(contextPath(root, '&limit=25'))).status()).toBe(422);
  expect((await request.get(contextPath(root, '&depth=5'))).status()).toBe(422);
  const response = await request.get(contextPath(root, '&depth=4&limit=24'));
  expect(response.ok()).toBe(true);
  const body = await response.body();
  const data = JSON.parse(body.toString('utf8'));
  expect(data.objects[0].id).toBe(id);
  expect(data.objects.length).toBeLessThanOrEqual(24);
  expect(new Set(data.objects.map((object: Ref) => object.kind + object.id)).size).toBe(data.objects.length);
  expect(body.length).toBeLessThanOrEqual(65_536);
  const first = await (await request.get(contextPath(root, '&view=events'))).json();
  expect(first.items).toHaveLength(20);
  expect(first.next).toBe(first.items.at(-1).id);
  const next = await (await request.get(contextPath(root, '&view=events&before=' + first.next))).json();
  expect(next.items).toHaveLength(8);
  expect(next.items[0].id).toBeLessThan(first.next);
  expect(next.next).toBeNull();
  expect(data.truncated).toBe(true);
  const neighborIds = new Set<string>();
  for (let page = 1; page <= 4; page++) {
    const portion = await (await request.get(contextPath(root, '&view=neighbors&page=' + page))).json();
    for (const edge of portion.edges.filter((edge: { to: Ref; relation: string }) =>
      edge.relation === 'parent' && edge.to.kind === 'entry')) {
      expect(neighborIds.has(edge.to.id)).toBe(false);
      neighborIds.add(edge.to.id);
    }
    expect(portion.nextPage).toBe(page < 4 ? page + 1 : null);
  }
  expect(neighborIds.size).toBe(27);
  const note: Ref = { kind: 'entry', id: [...neighborIds][0] };
  const excerpt = await (await request.get(contextPath(note, '&depth=0'))).json();
  expect(excerpt.truncated).toBe(true);
  const part = await (await request.get(contextPath(note, '&view=content'))).json();
  const last = await (await request.get(contextPath(note, '&view=content&page=' + part.nextPage))).json();
  expect(part.content + last.content).toBe('漢'.repeat(1750));
  expect(last.nextPage).toBeNull();

});

test('копия 03.2.1 мигрирует без изменения оригиналов, версий, связей и вложений и восстанавливается', () => {
  const directory = mkdtempSync(join(tmpdir(), 'intra-033-migrate-'));
  const original = { db: process.env.INTRA_DB, migrations: process.env.INTRA_MIGRATIONS };
  try {
    const migrations = join(directory, 'migrations');
    mkdirSync(migrations);
    process.env.INTRA_MIGRATIONS = migrations;
    process.env.INTRA_DB = join(directory, 'original.sqlite');
    for (const name of ['001-auth.sql','002-library.sql','003-attachments.sql','004-topics.sql',
      '005-knowledge-connections.sql','006-section-created-at.sql']) {
      copyFileSync(join('migrations', name), join(migrations, name));
    }
    const before = openDatabase();
    before.exec(`
      INSERT INTO owner VALUES(1,'old-hash');
      INSERT INTO section(id,parent_id,name,icon,position,created_at) VALUES('research','notes','Архивный раздел','other',1,10);
      INSERT INTO entry(id,section_id,title,plain,state,position,created_at,updated_at)
        VALUES('original','research','Исходная запись','Личные данные','archive',1,11,12),
              ('reference','research','Вторая запись','Второй текст','active',2,14,15);
      INSERT INTO entry_version(entry_id,title,document,plain,saved_at) SELECT id,title,document,plain,13 FROM entry WHERE id='original';
      INSERT INTO knowledge_connection VALUES ('entry','original','entry','reference','semantic');
      INSERT INTO entry_link VALUES ('reference','original');
      INSERT INTO attachment VALUES ('file-id','test.png','image/png','image',10,NULL);
      INSERT INTO entry_attachment VALUES ('original','file-id');
      INSERT INTO version_attachment VALUES (1,'file-id');
    `);
    const tables = ['owner','section','entry','entry_version','entry_link','knowledge_object','knowledge_connection','attachment','entry_attachment','version_attachment'];
    const snapshot = (db: ReturnType<typeof openDatabase>) =>
      Object.fromEntries(tables.map((table) => [table, db.prepare('SELECT * FROM ' + table + ' ORDER BY 1').all()]));
    const expected = snapshot(before);
    before.close();
    const backup = spawnSync(process.execPath, ['deploy/sqlite.mjs', 'backup']);
    expect(backup.status).toBe(0);
    process.env.INTRA_DB = join(directory, 'restored.sqlite');
    const restore = () => spawnSync(process.execPath, ['deploy/sqlite.mjs', 'restore'], { input: backup.stdout });
    expect(restore().status).toBe(0);
    const migration = '007-knowledge-foundation.sql';
    copyFileSync(join('migrations', migration), join(migrations, migration));
    const migrated = openDatabase();
    expect(snapshot(migrated)).toEqual(expected);
    expect(migrated.prepare("SELECT action,at FROM knowledge_event WHERE object_id='original'").all())
      .toEqual([{ action: 'created', at: 11 }]);
    expect(migrated.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(migrated.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
    migrated.exec(`INSERT INTO knowledge_source VALUES ('citation','entry','original',1,'Источник',NULL,'Издание, стр. 3',16)`);
    const sourceRows = migrated.prepare('SELECT * FROM knowledge_source').all();
    const eventRows = migrated.prepare('SELECT * FROM knowledge_event ORDER BY id').all();
    migrated.close();
    const currentBackup = spawnSync(process.execPath, ['deploy/sqlite.mjs', 'backup']);
    expect(currentBackup.status).toBe(0);
    expect(restore().status).toBe(0);
    rmSync(join(migrations, migration));
    const rolledBack = openDatabase();
    expect(snapshot(rolledBack)).toEqual(expected);
    expect(rolledBack.prepare('SELECT 1 FROM migration WHERE name=?').get(migration)).toBeUndefined();
    rolledBack.close();
    const returnToNew = spawnSync(process.execPath, ['deploy/sqlite.mjs', 'restore'], { input: currentBackup.stdout });
    expect(returnToNew.status).toBe(0);
    copyFileSync(join('migrations', migration), join(migrations, migration));
    const restoredNew = openDatabase();
    expect(snapshot(restoredNew)).toEqual(expected);
    expect(restoredNew.prepare('SELECT * FROM knowledge_source').all()).toEqual(sourceRows);
    expect(restoredNew.prepare('SELECT * FROM knowledge_event ORDER BY id').all()).toEqual(eventRows);
    expect(restoredNew.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    restoredNew.close();
  } finally {
    if (original.db === undefined) delete process.env.INTRA_DB;
    else process.env.INTRA_DB = original.db;
    if (original.migrations === undefined) delete process.env.INTRA_MIGRATIONS;
    else process.env.INTRA_MIGRATIONS = original.migrations;
    rmSync(directory, { recursive: true, force: true });
  }
});

test('серверные пределы имеют безопасные границы и значения по умолчанию', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { contextLimits } from './src/lib/server/knowledge-limits.ts'; console.log(JSON.stringify(contextLimits));"], {
    encoding: 'utf8', env: { ...process.env, INTRA_CONTEXT_MAX_DEPTH: '90', INTRA_CONTEXT_MAX_OBJECTS: 'bad',
      INTRA_CONTEXT_MAX_BYTES: '1' }
  });
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({ depth: 6, objects: 24, bytes: 16_384 });
});
