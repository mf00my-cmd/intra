import { test, expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const origin = 'http://localhost:4173';
const password = () => JSON.parse(readFileSync('test-results/server.json', 'utf8')).password as string;
const doc = (text: string) => ({
  type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
});

async function session(request: APIRequestContext) {
  const logged = await request.post('/login', {
    form: { password: password() }, headers: { origin, accept: 'text/html' }, maxRedirects: 0
  });
  expect(logged.status()).toBe(303);
}

const call = (request: APIRequestContext, payload: object) =>
  request.post('/api/space', { headers: { origin }, data: payload });

async function change(request: APIRequestContext, payload: object) {
  const response = await call(request, payload);
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

async function newEntry(request: APIRequestContext, title: string, section = 'notes') {
  const { id } = await change(request, { action: 'create', section });
  await change(request, { action: 'save', id, revision: 0, title, document: doc('Северный бестревожный ветер'), finish: true });
  return id as string;
}

async function login(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByLabel('Пароль владельца').fill(password());
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page).toHaveURL('/');
}

async function screenshot(page: Page, name: string) {
  const folder = process.env.INTRA_SCREENSHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(folder, name + '.png'), scale: 'css' });
}

test('миграция SQLite этапа 01 сохраняет пароль и активную сессию', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'intra-migration-'));
  try {
    const migrations = join(folder, 'migrations');
    mkdirSync(migrations);
    copyFileSync('migrations/001-auth.sql', join(migrations, '001-auth.sql'));
    const path = join(folder, 'db.sqlite');
    const config = { ...process.env, INTRA_DB: path, INTRA_MIGRATIONS: migrations };
    expect(spawnSync(process.execPath, ['scripts/owner.mjs', 'init'], { input: password(), env: config }).status).toBe(0);
    const database = new DatabaseSync(path);
    const owner = database.prepare('SELECT password_hash FROM owner').get()?.password_hash;
    database.prepare('INSERT INTO session VALUES(?,?,?)').run('preserved-session', Date.now(), Date.now() + 50000);
    expect(spawnSync(process.execPath, ['scripts/owner.mjs', 'status'], {
      env: { ...config, INTRA_MIGRATIONS: 'migrations' }
    }).status).toBe(0);
    expect(database.prepare('SELECT password_hash FROM owner').get()?.password_hash).toBe(owner);
    expect(database.prepare('SELECT token_hash FROM session').get()?.token_hash).toBe('preserved-session');
    expect(database.prepare('SELECT count(*) n FROM section').get()?.n).toBe(4);
    expect(database.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
    database.close();
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('дерево защищено от циклов и удаления содержимого, закрепления независимы', async ({ request }) => {
  await session(request);
  const { id: parent } = await change(request, { action: 'section', name: 'Рабочая библиотека', icon: 'notes', parent: null });
  const { id: child } = await change(request, { action: 'section', name: 'Подборка', icon: 'other', parent });
  const loop = await call(request, { action: 'section', id: parent, parent: child, name: 'Цикл', icon: 'notes' });
  expect(loop.status()).toBe(409);
  expect((await call(request, { action: 'sectionDelete', id: parent })).status()).toBe(409);

  const first = await newEntry(request, 'Полярная звезда', child);
  const second = await newEntry(request, 'Северное окно', child);
  for (const scope of ['', parent, child]) {
    await change(request, { action: 'pin', id: first, scope, pinned: true });
  }
  await change(request, { action: 'pin', id: second, scope: child, pinned: true });
  await change(request, { action: 'pinOrder', id: second, scope: child, direction: 'up' });
  const html = await (await request.get('/' + child)).text();
  expect(html.indexOf('Северное окно')).toBeLessThan(html.indexOf('Полярная звезда'));
  for (const path of ['/pinned', '/' + parent, '/' + child]) {
    expect(await (await request.get(path)).text()).toContain('Закреплённые');
  }
  expect((await call(request, { action: 'sectionDelete', id: child })).status()).toBe(409);
  await change(request, { action: 'section', id: child, parent: 'notes', name: 'Перенесённая подборка', icon: 'other' });
  await change(request, { action: 'sectionDelete', id: parent });
  await change(request, { action: 'move', ids: [first, second], section: 'notes' });
});

test('словоформы по префиксам, архив, корзина, связи и ревизии', async ({ request }) => {
  await session(request);
  const target = await newEntry(request, 'Ледяное зеркало');
  const id = await newEntry(request, 'Тихий мыс');
  const linked = {
    type: 'doc', content: [{ type: 'paragraph', content: [{
      type: 'text', text: 'Полярное сияние над озером',
      marks: [{ type: 'link', attrs: { href: '/entry/' + target } }]
    }] }]
  };
  await change(request, { action: 'save', id, revision: 1, title: 'Тихий мыс', document: linked });
  const collision = await call(request, { action: 'save', id, revision: 1, title: 'Чужая правка', document: doc('чужая') });
  expect(collision.status()).toBe(409);
  expect(await (await request.get('/entry/' + target)).text()).toContain('Связанные записи');
  expect(await (await request.get('/search?q=' + encodeURIComponent('полярн озер') + '&section=notes')).text()).toContain('Тихий мыс');
  const db = new DatabaseSync(JSON.parse(readFileSync('test-results/server.json','utf8')).database);
  const version = Number(db.prepare('SELECT id FROM entry_version WHERE entry_id=?').get(id)?.id);
  await change(request, { action: 'save', id, revision: 2, title: 'Тихий мыс', document: doc('Последняя полярная ночь') });
  expect(db.prepare('SELECT count(*) n FROM entry_version WHERE entry_id=?').get(id)?.n).toBe(1);
  await change(request, { action: 'version', id, revision: 3, version });
  expect(db.prepare('SELECT count(*) n FROM entry_version WHERE entry_id=?').get(id)?.n).toBe(2);

  await change(request, { action: 'state', ids: [id], state: 'archive' });
  expect(await (await request.get('/archive')).text()).toContain('Тихий мыс');
  expect(await (await request.get('/notes')).text()).not.toContain('Тихий мыс');
  expect(await (await request.get('/search?q=' + encodeURIComponent('бестревожный') + '&scope=archive')).text()).toContain('Тихий мыс');
  expect((await call(request, { action: 'erase', id, confirm: true })).status()).toBe(409);
  await change(request, { action: 'state', ids: [id], state: 'trash' });
  expect(await (await request.get('/search?q=' + encodeURIComponent('Тихий'))).text()).not.toContain('Тихий мыс');
  await change(request, { action: 'state', ids: [id], state: 'active' });
  expect(db.prepare('SELECT state FROM entry WHERE id=?').get(id)?.state).toBe('archive');
  await change(request, { action: 'state', ids: [id], state: 'active', section: 'other' });
  expect(db.prepare('SELECT section_id FROM entry WHERE id=?').get(id)?.section_id).toBe('other');
  await change(request, { action: 'state', ids: [id], state: 'trash' });
  expect((await call(request, { action: 'erase', id, confirm: false })).status()).toBe(422);
  await change(request, { action: 'erase', id, confirm: true });
  expect((await request.get('/entry/' + id)).status()).toBe(404);
  db.close();
});

test('мобильный редактор, локальный черновик после сбоя, публикация и поиск внутри', async ({ page }) => {
  await login(page);
  await page.goto('/root-notes');
  await page.getByRole('button', { name: 'Новая запись' }).click();
  const field = page.locator('.tiptap[contenteditable=true]');
  await expect(field).toBeVisible();
  await page.getByLabel('Заголовок записи').fill('Дневник на побережье');
  await field.fill('На горизонте виднелись огни маяка.');
  await expect(page.getByRole('status')).toHaveText('Сохранено');
  await page.route('/api/space', (route) => route.abort());
  await field.fill('На горизонте виднелись огни маяка. Ветер стих.');
  await expect(page.getByRole('status')).toHaveText('Не сохранено');
  await expect.poll(() => page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('intra-draft:')).length)).toBe(1);
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Ветер стих');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(field).toContainText('Ветер стих');
  await page.unroute('/api/space');
  await page.getByRole('button', { name: 'Форматирование' }).click();
  await field.evaluate((element) => {
    element.focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await field.press('Enter');
  await page.getByRole('button', { name: 'Заголовок 2' }).click();
  await page.keyboard.type('Прилив');
  await expect(field.getByRole('heading', { name: 'Прилив' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Сохранено');
  await screenshot(page, 'editor');
  const dock = page.locator('.editor-dock');
  const done = page.getByRole('button', { name: 'Готово' });
  await expect(dock).toBeVisible();
  await expect.poll(async () => {
    const panel = await dock.boundingBox();
    const button = await done.boundingBox();
    return !!panel && !!button && panel.y >= button.y + button.height;
  }).toBe(true);
  await done.click({ trial: true });
  await done.click();
  await expect(page.getByRole('heading', { name: 'Дневник на побережье' })).toBeVisible();
  await page.getByRole('button', { name: /^Действия «Дневник/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Поиск в записи' }).click();
  await page.getByRole('searchbox', { name: 'Поиск в записи' }).fill('маяка');
  await expect(page.getByText('Совпадения в блоках: 1')).toBeVisible();
  await page.getByRole('button', { name: 'Следующее' }).click();
  await expect(page.locator('.find-match')).toContainText('маяка');
  await screenshot(page, 'reading');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => innerWidth));

  await page.getByRole('link', { name: 'INTRA — главная' }).click();
  await expect(page.getByRole('heading', { name: 'INTRA', exact: true })).toBeVisible();
  await expect(page.getByText('Дневник на побережье', { exact: true })).toHaveCount(0);
  await screenshot(page, 'home');
  await page.getByRole('navigation', { name: 'Разделы', exact: true }).getByRole('link', { name: 'Заметки', exact: true }).click();
  await expect(page).toHaveURL('/notes');
  await page.getByRole('link', { name: 'Поиск', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Что найти' }).fill('маяк');
  await page.getByRole('button', { name: 'Найти' }).click();
  await expect(page.getByRole('link', { name: /^Дневник на побережье/ })).toBeVisible();
  await screenshot(page, 'search');
});

test('мобильное управление разделами и просмотр истории с восстановлением', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Меню' }).click();
  await page.getByText('Настройки', { exact: true }).click();
  await page.getByRole('link', { name: 'Управление разделами' }).click();
  await page.getByLabel('Название').fill('Личные материалы');
  await page.getByRole('button', { name: 'Создать раздел' }).click();
  await expect(page.getByRole('link', { name: 'Личные материалы' })).toBeVisible();
  await page.getByLabel('Название').fill('Конспекты');
  await page.getByLabel('Расположение').selectOption({ label: 'Личные материалы' });
  await page.getByRole('button', { name: 'Создать раздел' }).click();
  await expect(page.getByRole('link', { name: 'Конспекты' })).toBeVisible();
  await page.getByRole('button', { name: 'Свернуть Личные материалы' }).click();
  await expect(page.getByRole('link', { name: 'Конспекты' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Развернуть Личные материалы' }).click();
  await screenshot(page, 'sections');

  const id = await newEntry(page.request, 'Чтение у окна');
  await change(page.request, { action: 'save', id, revision: 1, title: 'Вечернее чтение', document: doc('Свет на странице') });
  await page.goto('/entry/' + id);
  await page.getByRole('link', { name: 'История версий' }).click();
  await page.getByRole('link', { name: /^Чтение у окна/ }).click();
  await page.getByRole('button', { name: 'Сравнить с текущей' }).click();
  await expect(page.locator('.version-comparison')).toContainText('Свет на странице');
  await expect(page.locator('.version-comparison')).toContainText('Северный бестревожный ветер');
  await screenshot(page, 'history');
  await page.getByRole('button', { name: 'Восстановить версию' }).click();
  await expect(page.getByRole('heading', { name: 'Чтение у окна', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Вечернее чтение/ })).toBeVisible();
});
