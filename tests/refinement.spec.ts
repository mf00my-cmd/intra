import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const originForTest = 'http://localhost:4173';

async function login(page: Page) {
  const { password } = JSON.parse(readFileSync('test-results/server.json', 'utf8'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByLabel('Пароль владельца').fill(password);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page).toHaveURL('/');
}

async function shot(page: Page, name: string) {
  const dir = process.env.INTRA_SCREENSHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(dir, name + '.png'), scale: 'css' });
}

for (const width of [360, 393, 412]) {
  test('мобильный сценарий создания, перемещения и закрепления · ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await login(page);
    await page.getByRole('navigation', { name: 'Разделы', exact: true })
      .getByRole('link', { name: /^Темы/ }).click();
    for (const label of ['Полка ' + width, 'Папка ' + width]) {
      await page.getByRole('button', { name: 'Новая тема', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'Новая тема' });
      await expect(sheet.getByLabel('Название')).toBeFocused();
      await sheet.getByLabel('Название').fill(label);
      if (width === 393 && label.startsWith('Полка')) await shot(page, 'create-subsection');
      await sheet.getByRole('button', { name: 'Создать', exact: true }).click();
      await expect(page.getByRole('link', { name: new RegExp(label) })).toBeVisible();
    }
    await page.getByRole('link', { name: new RegExp('Полка ' + width) }).click();
    await expect(page.getByRole('navigation', { name: 'Путь к разделу' })).toContainText('Темы');
    await page.getByRole('button', { name: 'Дерево подтем' }).click();
    const tree = page.getByRole('dialog', { name: 'Дерево подтем' });
    await tree.getByRole('button', { name: 'Новая подтема', exact: true }).click();
    const createSubtopic = page.getByRole('dialog', { name: 'Новая подтема' });
    await createSubtopic.getByLabel('Название').fill('Внутри ' + width);
    await createSubtopic.getByRole('button', { name: 'Создать' }).click();
    await expect(createSubtopic).not.toBeVisible();
    if (width === 393) await shot(page, 'topic-tree');
    const subtopic = tree.getByRole('link', { name: 'Внутри ' + width });
    const subtopicPath = await subtopic.getAttribute('href');
    await subtopic.click();
    await expect(tree).not.toBeVisible();
    await expect(page).toHaveURL(originForTest + subtopicPath);
    await page.getByRole('link', { name: 'Темы', exact: true }).click();
    await page.getByRole('link', { name: new RegExp('Полка ' + width) }).click();
    await expect(page).toHaveURL(originForTest + subtopicPath);
    const header = page.getByRole('banner');
    await expect(header.getByRole('link', { name: 'Поиск в теме' })).toHaveCount(1);
    await expect(page.getByRole('link', { name: /Поиск/ })).toHaveCount(1);
    const wordmark = await header.getByRole('link', { name: 'INTRA — главная' }).boundingBox();
    expect(Math.abs(wordmark!.x + wordmark!.width / 2 - width / 2)).toBeLessThan(2);
    await page.getByRole('link', { name: 'Темы', exact: true }).click();
    const index = page.getByRole('navigation', { name: 'Каталог тем' });
    await index.getByRole('button', { name: 'Фильтры и вид дерева' }).click();
    await index.getByRole('button', { name: 'Развернуть всё' }).click();
    await expect(index.getByRole('link', { name: 'Внутри ' + width })).toBeVisible();
    await page.reload();
    await expect(index.getByRole('link', { name: 'Внутри ' + width })).toBeVisible();
    if (width === 393) await shot(page, 'topics-expanded');
    await index.getByRole('button', { name: 'Фильтры и вид дерева' }).click();
    await index.getByRole('searchbox', { name: 'Фильтр тем' }).fill('Внутри ' + width);
    await expect(index.getByRole('link', { name: 'Папка ' + width })).toHaveCount(0);
    await expect(index.getByRole('link', { name: 'Внутри ' + width })).toBeVisible();
    await index.getByRole('searchbox', { name: 'Фильтр тем' }).clear();
    await index.getByRole('button', { name: 'Свернуть всё' }).click();
    await expect(index.getByRole('link', { name: 'Внутри ' + width })).toHaveCount(0);
    await index.getByRole('button', { name: 'Фильтры и вид дерева' }).click();
    await index.getByRole('button', { name: 'Развернуть Полка ' + width }).click();
    await expect(page).toHaveURL('/notes');
    await index.getByRole('link', { name: 'Внутри ' + width }).click();
    await expect(page).toHaveURL(originForTest + subtopicPath);
    await page.getByRole('button', { name: 'Новая запись' }).click();
    const editor = page.getByRole('textbox', { name: 'Текст записи' });
    await expect(editor).toBeVisible();
    const hint = page.locator('.editor-hint');
    await expect(hint).toBeVisible();
    expect(await editor.textContent()).not.toContain('Начните писать');
    await editor.focus();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'Прив', selectionStart: 4, selectionEnd: 4 });
    await expect(hint).toHaveCount(0);
    await cdp.send('Input.insertText', { text: 'Привет' });
    await expect(editor).toHaveText('Привет');
    await editor.evaluate((element) => {
      const transfer = new DataTransfer();
      transfer.setData('text/plain', ' из библиотеки');
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
    });
    await expect(editor).toHaveText('Привет из библиотеки');
    await editor.press('Control+a');
    await editor.press('Backspace');
    await expect(hint).toBeVisible();
    await expect(editor).toHaveText('');
    await cdp.send('Input.insertText', { text: 'Новый текст' });
    await page.getByLabel('Заголовок записи').fill('Наблюдение ' + width);
    await expect(page.getByRole('status')).toHaveText('Сохранено');
    if (width === 393) await shot(page, 'editor');
    await page.getByRole('button', { name: 'Готово' }).click();
    await expect(page.getByRole('heading', { name: 'Наблюдение ' + width })).toBeVisible();
    await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
    await expect(editor).toHaveText('Новый текст');
    await expect(hint).toHaveCount(0);
    await page.getByRole('button', { name: 'Готово' }).click();
    await page.getByRole('link', { name: 'Внутри ' + width, exact: true }).click();

    const trigger = page.getByRole('button', { name: 'Действия «Наблюдение ' + width + '»' });
    await trigger.click();
    let sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Закрепить', exact: true }).click();
    for (const level of ['Главная страница', /Родительский раздел/, /Текущий подраздел/]) {
      await sheet.getByRole('checkbox', { name: level }).check();
    }
    if (width === 393) await shot(page, 'pin-levels');
    await sheet.getByRole('button', { name: 'Сохранить закрепление' }).click();
    await expect(page.getByRole('link', { name: /^Наблюдение/ })).toHaveCount(1);
    await trigger.click();
    await sheet.getByRole('button', { name: 'Изменить закрепление' }).click();
    await sheet.getByRole('checkbox', { name: /Текущий подраздел/ }).uncheck();
    await sheet.getByRole('button', { name: 'Сохранить закрепление' }).click();
    await expect(page.getByRole('heading', { name: 'Закреплённые' })).toHaveCount(0);
    await trigger.click();
    await sheet.getByRole('button', { name: 'Переместить', exact: true }).click();
    await sheet.getByLabel('Раздел назначения').selectOption({ label: 'Темы / Папка ' + width });
    await sheet.getByRole('button', { name: 'Переместить' }).click();
    await expect(trigger).toHaveCount(0);
    await page.getByRole('link', { name: 'Темы', exact: true }).first().click();
    const folder = page.getByRole('link', { name: new RegExp('Папка ' + width) });
    const path = await folder.getAttribute('href');
    await folder.click();
    await expect(page).toHaveURL(originForTest + path);
    await expect(trigger).toBeVisible();
    await page.getByRole('button', { name: 'Фильтры каталога' }).click();
    await expect(page.getByLabel('Сортировка')).toHaveValue('manual');
    await page.getByLabel('Сортировка').selectOption('old');
    await expect(page).toHaveURL(/sort=old/);
    await page.getByRole('dialog', { name: 'Фильтры каталога' }).getByRole('button', { name: 'Готово' }).click();
    await page.goto(path!);
    await expect(page).toHaveURL(/sort=old/);
    await shot(page, 'catalog-' + width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('изменённая запись показывает историю, удаление доступно из каталога и обратимо', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 820 });
  await login(page);
  await page.goto('/notes');
  await page.getByRole('button', { name: 'Новая запись' }).click();
  const editor = page.getByRole('textbox', { name: 'Текст записи' });
  await page.getByLabel('Заголовок записи').fill('Проверка корзины');
  await editor.fill('Первая версия');
  await expect(page.getByRole('status')).toHaveText('Сохранено');
  await page.getByRole('button', { name: 'Готово' }).click();
  await page.getByRole('button', { name: 'Редактировать' }).click();
  await editor.fill('Вторая версия');
  await expect(page.getByRole('status')).toHaveText('Сохранено');
  await page.getByRole('button', { name: 'Готово' }).click();
  const history = page.getByRole('link', { name: 'История версий' });
  await expect(history).toHaveText('ред.');
  await history.click();
  await page.getByRole('link', { name: /^Проверка корзины/ }).click();
  await expect(page.getByText('Первая версия')).toBeVisible();
  await page.getByRole('link', { name: 'Закрыть историю' }).click();

  await page.getByRole('link', { name: 'Темы', exact: true }).click();
  const actions = page.getByRole('button', { name: 'Действия «Проверка корзины»' });
  await actions.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(sheet.getByText(/можно восстановить/)).toBeVisible();
  await sheet.getByRole('button', { name: 'В корзину' }).click();
  await expect(actions).toHaveCount(0);
  await page.getByRole('link', { name: 'Открыть корзину' }).click();
  await page.getByRole('link', { name: /^Проверка корзины/ }).click();
  await page.getByRole('button', { name: 'Восстановить', exact: true }).click();
  await sheet.getByRole('button', { name: 'Восстановить', exact: true }).click();
  await expect(page.getByText('В корзине', { exact: true })).toHaveCount(0);

  await actions.click();
  await sheet.getByRole('button', { name: 'Удалить', exact: true }).click();
  await sheet.getByRole('button', { name: 'В корзину' }).click();
  await page.getByRole('link', { name: /^Проверка корзины/ }).click();
  await actions.click();
  await sheet.getByRole('button', { name: 'Удалить навсегда' }).click();
  await expect(sheet.getByRole('button', { name: 'Подтвердить удаление' })).toBeVisible();
  await shot(page, 'trash-confirm');
  await sheet.getByRole('button', { name: 'Подтвердить удаление' }).click();
  await expect(page).toHaveURL('/trash');
  await expect(page.getByRole('link', { name: /^Проверка корзины/ })).toHaveCount(0);
});

test('главная скрывает личный текст, показывает Вектор и не предлагает фиктивных действий', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 820 });
  await login(page);
  await expect(page.getByRole('heading', { name: 'INTRA', exact: true })).toBeVisible();
  const tiles = page.getByRole('navigation', { name: 'Разделы', exact: true });
  await expect(tiles.getByRole('link')).toHaveCount(4);
  await expect(page.getByText('Последние записи', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Архив', exact: true })).toHaveCount(0);
  const title = await page.getByRole('heading', { name: 'INTRA', exact: true }).boundingBox();
  expect(Math.abs(title!.x + title!.width / 2 - 393 / 2)).toBeLessThan(2);
  await shot(page, 'approved-home');
  await expect(page.getByRole('button', { name: 'Создать', exact: true })).toHaveCount(0);
  await expect(tiles.getByRole('link', { name: 'Прочее' })).toHaveCount(0);
  await tiles.getByRole('link', { name: 'Вектор' }).click();
  await expect(page).toHaveURL('/vector');
  await expect(page.getByRole('heading', { name: 'Вектор' })).toBeVisible();
  await expect(page.getByText('Раздел в разработке.')).toBeVisible();
  await page.getByRole('link', { name: 'Главная', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Закреплённое' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Меню', exact: true }).click();
  await page.getByRole('link', { name: 'Закреплённое' }).click();
  await expect(page.getByRole('heading', { name: 'Закреплённые' })).toBeVisible();
  await expect(page.locator('.entry-preview')).toHaveCount(0);
  await shot(page, 'pinned');
});
