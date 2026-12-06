import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const origin = 'http://localhost:4173';
const gif = readFileSync('tests/fixtures/two-frames.gif');
const video = readFileSync('tests/fixtures/clip.webm');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2kAAAAASUVORK5CYII=', 'base64');
const fixture = () => JSON.parse(readFileSync('test-results/server.json', 'utf8')) as {
  password: string; database: string; media: string;
};

test('галерея, встроенные медиа, просмотр фото, отмена и удаление', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 820 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByLabel('Пароль владельца').fill(fixture().password);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page).toHaveURL('/');
  await page.getByRole('button', { name: 'Меню', exact: true }).click();
  await page.getByRole('link', { name: 'Записи без темы' }).click();
  await page.getByRole('button', { name: 'Новая запись' }).click();
  const body = page.getByRole('textbox', { name: 'Текст записи' });
  await body.fill('Заметка с оригиналами');
  await page.getByLabel('Заголовок записи').fill('Фотографии и видео');
  await page.getByRole('button', { name: 'Добавить вложение' }).click();
  await expect(page.getByRole('button', { name: 'Снять фото' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Снять видео' })).toBeVisible();
  await expect(page.locator('input[capture=environment]')).toHaveCount(2);
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Фото и видео из галереи' }).click();
  const files = await picker;
  expect(files.isMultiple()).toBe(true);
  await files.setFiles([
    { name: 'Фото.png', mimeType: 'image/png', buffer: png },
    { name: 'Два кадра.gif', mimeType: 'image/gif', buffer: gif },
    { name: 'Клип.webm', mimeType: 'video/webm', buffer: video }
  ]);
  await expect(body.locator('.note-asset')).toHaveCount(3);
  await expect(page.getByRole('status')).toHaveText('Сохранено');
  expect(await body.locator('video').getAttribute('autoplay')).toBeNull();
  expect(await body.locator('video').getAttribute('preload')).toBe('none');
  await body.locator('.note-asset').nth(1).locator('summary').click();
  await body.locator('.note-asset').nth(1).getByRole('button', { name: 'Выше' }).click();
  await expect(body.locator('.note-asset').first().locator('img')).toHaveAttribute('alt', 'Два кадра.gif');
  if (process.env.INTRA_SCREENSHOTS) {
    mkdirSync(process.env.INTRA_SCREENSHOTS, { recursive: true });
    await page.screenshot({ path: join(process.env.INTRA_SCREENSHOTS, 'media.png'), scale: 'css' });
  }

  await page.route('/api/attachments', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.abort().catch(() => undefined);
  });
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'Отмена.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('button', { name: 'Отменить загрузку Отмена.png' }).click();
  await expect(page.getByRole('list', { name: 'Загрузка вложений' })).toHaveCount(0);
  await page.unroute('/api/attachments');
  await page.getByRole('button', { name: 'Готово' }).click();
  await expect(page.locator('.note-asset')).toHaveCount(3);
  await page.getByRole('button', { name: /Открыть на весь экран · Фото/ }).click();
  const viewer = page.getByRole('dialog', { name: 'Фото.png' });
  await viewer.getByRole('button', { name: 'Увеличить' }).click();
  await expect(viewer.locator('img')).toHaveCSS('width', /px/);
  expect(await viewer.locator('img').evaluate((image) => image.style.width)).toBe('150%');
  await viewer.getByRole('button', { name: 'Закрыть' }).click();

  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  const original = page.locator('.note-asset').filter({ has: page.locator('img[alt="Фото.png"]') });
  await original.locator('summary').click();
  await original.getByRole('button', { name: 'Убрать вложение' }).click();
  await expect(page.locator('.note-asset')).toHaveCount(2);
  await expect(page.getByRole('status')).toHaveText('Сохранено');
  await page.getByRole('button', { name: 'Готово' }).click();
  await page.getByRole('link', { name: 'История версий' }).click();
  await page.getByRole('link', { name: /^Фотографии и видео/ }).click();
  await expect(page.locator('.version-comparison img[alt="Фото.png"]')).toBeVisible();
  await page.goto('/materials?kind=gif');
  const material = page.getByRole('img', { name: 'Два кадра.gif' });
  await expect(material).toBeVisible();
  const originalGif = await material.getAttribute('src');
  await page.goto('/root-notes');
  await page.getByRole('button', { name: 'Новая запись' }).click();
  await page.getByRole('button', { name: 'Добавить вложение' }).click();
  await page.getByRole('button', { name: 'Из материалов' }).click();
  await page.getByRole('dialog', { name: 'Из материалов' }).getByRole('button', { name: 'Два кадра.gif' }).click();
  await expect(body.getByRole('img', { name: 'Два кадра.gif' })).toHaveAttribute('src', originalGif!);
});

test('сервер защищает файлы, проверяет сигнатуру и воспроизводит оригинал после перезапуска', async ({ request }) => {
  const anonymous = await request.post('/api/attachments', {
    data: gif, headers: { origin, 'content-type': 'application/octet-stream' }
  });
  expect(anonymous.status()).toBe(401);
  const dir = mkdtempSync(join(tmpdir(), 'intra-media-restart-'));
  const host = 'http://localhost:4178';
  const env = { ...process.env, HOST: 'localhost', PORT: '4178', ORIGIN: host,
    INTRA_DB: join(dir, 'database.sqlite'), INTRA_MEDIA_DIR: join(dir, 'originals'), BODY_SIZE_LIMIT: '200M' };
  const secret = fixture().password;
  expect(spawnSync(process.execPath, ['scripts/owner.mjs', 'init'], { input: secret, env }).status).toBe(0);
  const start = () => spawn(process.execPath, ['build'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  const ready = (server: ReturnType<typeof start>) => new Promise<void>((resolve, reject) => {
    server.stdout.once('data', () => resolve());
    server.once('error', reject);
    server.once('exit', reject);
  });
  const stop = (server: ReturnType<typeof start>) => new Promise<void>((resolve) => {
    server.once('exit', () => resolve());
    server.kill();
  });
  let server = start();
  try {
    await ready(server);
    const login = await request.post(host + '/login', {
      form: { password: secret }, headers: { origin: host, accept: 'text/html' }, maxRedirects: 0
    });
    expect(login.status()).toBe(303);
    const incoming = { origin: host, 'content-type': 'application/octet-stream', 'x-intra-filename': 'clip.webm' };
    const upload = await request.post(host + '/api/attachments', { data: video, headers: incoming });
    expect(upload.status()).toBe(201);
    const id = (await upload.json()).id;
    const rejected = await request.post(host + '/api/attachments', { data: Buffer.from('<svg></svg>'), headers: incoming });
    expect(rejected.status()).toBe(415);
    expect(readdirSync(env.INTRA_MEDIA_DIR)).toEqual([id]);
    await stop(server);
    server = start();
    await ready(server);
    const media = host + '/media/' + id;
    const ranged = await request.get(media, { headers: { range: 'bytes=0-31' } });
    expect(ranged.status()).toBe(206);
    expect(ranged.headers()['content-range']).toBe('bytes 0-31/' + video.length);
    expect(await ranged.body()).toEqual(video.subarray(0, 32));
    expect((await request.get(media, { headers: { range: 'bytes=100000-' } })).status()).toBe(416);
    const full = await request.get(media);
    expect(full.headers()['content-type']).toBe('video/webm');
    expect(full.headers()['cache-control']).toBe('no-store');
    expect(await full.body()).toEqual(video);
    await request.post(host + '/logout', { headers: { origin: host }, form: {}, maxRedirects: 0 });
    expect((await request.get(media)).status()).toBe(401);
  } finally {
    if (server.exitCode === null && server.signalCode === null) await stop(server);
    rmSync(dir, { recursive: true, force: true });
  }
});
