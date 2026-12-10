import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const fixture = () => JSON.parse(readFileSync('test-results/server.json', 'utf8')) as
  { database: string; password: string };

async function login(page: Page, password = fixture().password) {
  await page.goto('/login');
  await page.getByLabel('Пароль владельца').fill(password);
  await page.getByRole('button', { name: 'Войти' }).click();
}

function databaseAction(work: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(fixture().database);
  try { work(db); } finally { db.close(); }
}

test('сервер закрывает страницы, API и медиа, запрещает индексацию', async ({ request }) => {
  for (const route of ['/', '/notes', '/archive']) {
    const response = await request.get(route, { maxRedirects: 0 });
    expect(response.status()).toBe(303);
    expect(response.headers().location).toBe('/login');
  }
  for (const route of ['/api/entries', '/media/file.jpg']) {
    expect((await request.get(route)).status()).toBe(401);
  }
  const loginPage = await request.get('/login');
  expect(loginPage.headers()['cache-control']).toBe('no-store');
  expect(loginPage.headers()['x-robots-tag']).toContain('noindex');
  expect(loginPage.headers()['content-security-policy']).toContain("object-src 'none'");
  const crossOrigin = await request.post('/login', {
    headers: { origin: 'https://other.invalid' }, form: { password: fixture().password }
  });
  expect(crossOrigin.status()).toBe(403);
});

test('неверный пароль, заставка после входа и карточки на смартфоне', async ({ page }) => {
  test.setTimeout(60_000);
  await login(page, 'неверный пароль');
  await expect(page.getByRole('alert')).toHaveText('Неверный пароль.');
  await expect(page.getByRole('status', { name: 'Вход выполнен' })).toHaveCount(0);

  await login(page);
  await expect(page.getByRole('status', { name: 'Вход выполнен' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'INTRA', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => innerWidth));

  const modules = page.getByRole('navigation', { name: 'Разделы', exact: true });
  const items = modules.locator('.dock-item');
  await expect(modules.getByRole('link')).toHaveCount(3);
  await expect(items).toHaveCount(3);
  for (const label of ['Заметки', 'Календарь', 'Материалы']) {
    await expect(modules.getByRole('link', { name: label, exact: true })).toBeVisible();
  }
  const boxes = await items.evaluateAll((elements) => elements.map((element) => {
    const box = element.getBoundingClientRect();
    return { x: box.x, y: box.y, w: box.width, h: box.height };
  }));
  const [a, b, c] = boxes;
  expect(a.y).toBeLessThan(b.y);
  expect(b.y).toBeLessThan(c.y);
  for (const box of [a, b, c]) {
    expect(Math.abs(box.x - a.x)).toBeLessThan(1);
    expect(Math.abs(box.w - a.w)).toBeLessThan(1);
    // Зона большого пальца: цель не меньше 44px по высоте.
    expect(box.h).toBeGreaterThanOrEqual(44);
  }
  for (const label of ['Заметки', 'Календарь', 'Материалы', 'Вектор', 'Архив']) {
    if (label === 'Архив') await page.getByRole('button', { name: 'Меню' }).click();
    if (label === 'Вектор') await page.locator('.vector').click();
    else await page.getByRole('link', { name: new RegExp('^' + label) }).click();
    if (label === 'Календарь') await expect(page.getByRole('navigation', { name: 'Вид календаря' })).toBeVisible();
    else if (label === 'Заметки') await expect(page.getByRole('navigation', { name: 'Каталог тем' })).toBeVisible();
    else if (label === 'Вектор') await expect(page.getByRole('heading', { name: 'Вектор' })).toBeVisible();
    else await expect(page.getByRole('heading', { name: label, level: 1 })).toBeVisible();
    if (label === 'Архив') await expect(page.getByRole('navigation', { name: 'Хранилище' })).toBeVisible();
    await page.getByRole('link', { name: 'Главная', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Меню' }).click();
  await page.getByRole('button', { name: 'Заблокировать' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto('/notes');
  await expect(page).toHaveURL('/login');
});

test('настройки входа сохраняются и reduced motion отключает заставку', async ({ page }) => {
  await page.goto('/login');
  await page.getByText('Параметры входа').click();
  await page.getByLabel('Звук заставки').uncheck();
  await page.reload();
  await page.getByText('Параметры входа').click();
  await expect(page.getByLabel('Звук заставки')).not.toBeChecked();
  await page.getByLabel('Заставка', { exact: true }).uncheck();
  await login(page);
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('status', { name: 'Вход выполнен' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Меню' }).click();
  await page.getByText('Настройки', { exact: true }).click();
  await page.getByLabel('Заставка', { exact: true }).check();
  await page.getByRole('button', { name: 'Заблокировать' }).click();
  await expect(page).toHaveURL('/login');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page);
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('status', { name: 'Вход выполнен' })).toHaveCount(0);
});

test('SQLite хранит хеши, сессия истекает, сброс пароля отзывает доступ', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page);
  await expect(page).toHaveURL('/');
  const cookie = (await page.context().cookies()).find(({ name }) => name === 'intra_session');
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe('Strict');
  databaseAction((db) => {
    const row = db.prepare('SELECT password_hash FROM owner').get();
    expect(row?.password_hash).toMatch(/^[a-f0-9]{32}:[a-f0-9]{64}$/);
    const token = db.prepare('SELECT token_hash FROM session').get();
    expect(token?.token_hash).not.toBe(cookie?.value);
    db.prepare('UPDATE session SET touched_at = ?').run(Date.now() - 31 * 60 * 1000);
  });
  await page.goto('/archive');
  await expect(page).toHaveURL('/login');
  await login(page);
  await expect(page).toHaveURL('/');

  const next = randomBytes(24).toString('base64url');
  const reset = (password: string) => spawnSync(process.execPath, ['scripts/owner.mjs', 'reset'], {
    env: { ...process.env, INTRA_DB: fixture().database }, input: password
  });
  try {
    expect(reset(next).status).toBe(0);
    await page.goto('/notes');
    await expect(page).toHaveURL('/login');
    await login(page, next);
    await expect(page).toHaveURL('/');
  } finally {
    expect(reset(fixture().password).status).toBe(0);
  }
});

test('ограничение попыток сохраняется в базе', async ({ request }) => {
  const origin = 'http://localhost:4173';
  const attempt = (password: string) => request.post('/login', {
    form: { password }, headers: { origin, accept: 'text/html' }, maxRedirects: 0
  });
  try {
    for (let count = 0; count < 5; count++) expect((await attempt('неверный')).status()).toBe(401);
    expect((await attempt(fixture().password)).status()).toBe(429);
  } finally {
    databaseAction((db) => db.exec('DELETE FROM login_limit'));
  }
});

test('PWA кеширует оболочку без приватных страниц', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page);
  await expect(page).toHaveURL('/');
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).ok()).toBe(true);
  const paths = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const cache = await caches.open((await caches.keys()).find((name) => name.startsWith('intra-static-'))!);
    return (await cache.keys()).map(({ url }) => new URL(url).pathname);
  });
  expect(paths).toContain('/icon-192.png');
  for (const route of ['/', '/login', '/notes', '/archive']) expect(paths).not.toContain(route);
});
