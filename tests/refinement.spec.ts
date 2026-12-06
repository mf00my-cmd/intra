import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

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
      .getByRole('link', { name: /^Записи/ }).click();
    for (const label of ['Полка ' + width, 'Папка ' + width]) {
      await page.getByRole('button', { name: 'Подраздел', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'Новый подраздел' });
      await sheet.getByLabel('Название').fill(label);
      if (width === 393 && label.startsWith('Полка')) await shot(page, 'create-subsection');
      await sheet.getByRole('button', { name: 'Создать подраздел' }).click();
      await expect(page.getByRole('link', { name: new RegExp(label) })).toBeVisible();
    }
    await page.getByRole('link', { name: new RegExp('Полка ' + width) }).click();
    await expect(page.getByRole('navigation', { name: 'Путь к разделу' })).toContainText('Записи');
    await page.locator('main').getByRole('button', { name: 'Новая запись' }).click();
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
    await page.getByRole('link', { name: 'Полка ' + width, exact: true }).click();

    const trigger = page.getByRole('button', { name: 'Действия «Наблюдение ' + width + '»' });
    await trigger.click();
    let sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Закрепить', exact: true }).click();
    for (const level of ['Главная страница', /Родительский раздел/, /Текущий подраздел/]) {
      await sheet.getByRole('checkbox', { name: level }).check();
    }
    if (width === 393) await shot(page, 'pin-levels');
    await sheet.getByRole('button', { name: 'Сохранить закрепление' }).click();
    await expect(page.getByRole('heading', { name: 'Закреплённые' })).toBeVisible();
    await trigger.click();
    await sheet.getByRole('button', { name: 'Изменить закрепление' }).click();
    await sheet.getByRole('checkbox', { name: /Текущий подраздел/ }).uncheck();
    await sheet.getByRole('button', { name: 'Сохранить закрепление' }).click();
    await expect(page.getByRole('heading', { name: 'Закреплённые' })).toHaveCount(0);
    await trigger.click();
    await sheet.getByRole('button', { name: 'Переместить', exact: true }).click();
    await sheet.getByLabel('Раздел назначения').selectOption({ label: 'Записи / Папка ' + width });
    await sheet.getByRole('button', { name: 'Переместить' }).click();
    await expect(trigger).toHaveCount(0);
    await page.getByRole('link', { name: 'Записи', exact: true }).first().click();
    await page.getByRole('link', { name: new RegExp('Папка ' + width) }).click();
    await expect(trigger).toBeVisible();
    await page.getByLabel('Сортировка').selectOption('new');
    await expect(page).toHaveURL(/sort=new/);
    if (width === 393) await shot(page, 'catalog');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
