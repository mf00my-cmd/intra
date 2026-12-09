import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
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

async function identityHeader(page: Page, header: Locator, width: number) {
  const identity=header.locator('.identity-row');
  await expect(identity).toHaveCount(1);
  await expect(identity.locator(':scope > *')).toHaveCount(1);
  await expect(identity.getByRole('button')).toHaveCount(0);
  const brand=identity.getByRole('link',{name:'INTRA — главная',exact:true});
  await expect(brand).toHaveCount(1);
  await expect(page.getByRole('link',{name:'INTRA — главная',exact:true})).toHaveCount(1);
  const b=(await brand.boundingBox())!, i=(await identity.boundingBox())!;
  expect(Math.abs(b.x+b.width/2-width/2)).toBeLessThan(2);
  expect(Math.abs(b.y+b.height/2-i.y-i.height/2)).toBeLessThan(2);
  return i;
}

async function entryHeader(page: Page, editing: boolean, width: number) {
  const header=page.locator('header.entry-top');
  await expect(header).toHaveCount(1);
  const i=await identityHeader(page,header,width);
  const nav=header.locator('.entry-nav-row');
  await expect(nav).toHaveCSS('display','flex');
  await expect(nav).toHaveCSS('flex-wrap','nowrap');
  const back=nav.locator('.entry-back');
  const done=nav.getByRole('button',{name:'Готово',exact:true});
  await expect(back).toHaveCount(1);
  await expect(done).toHaveCount(editing?1:0);
  await expect(header.getByRole('button')).toHaveCount(editing?1:0);
  const n=(await nav.boundingBox())!, a=(await back.boundingBox())!;
  expect(n.y).toBeGreaterThanOrEqual(i.y+i.height);
  expect(a.y).toBeGreaterThanOrEqual(i.y+i.height);
  if(editing){const d=(await done.boundingBox())!;expect(d.y).toBeGreaterThanOrEqual(i.y+i.height);expect(Math.abs(a.y+a.height/2-d.y-d.height/2)).toBeLessThan(2);expect(d.x).toBeGreaterThan(a.x+a.width);}
  if(width===393 && process.env.INTRA_SCREENSHOTS){
    mkdirSync(process.env.INTRA_SCREENSHOTS,{recursive:true});
    await page.evaluate(()=>document.fonts.ready);
    await header.screenshot({path:join(process.env.INTRA_SCREENSHOTS,editing?'header-edit.png':'header-read.png'),scale:'css'});
  }
}

async function insideViewport(page: Page, locator: Locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
}

for (const width of [360, 393, 412]) {
  test('мобильный сценарий создания, перемещения и закрепления · ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await login(page);
    await page.getByRole('navigation', { name: 'Разделы', exact: true })
      .getByRole('link', { name: /^Заметки/ }).click();
    for (const label of ['Полка ' + width, 'Папка ' + width]) {
      await page.getByRole('button', { name: 'Создать тему', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'Новая тема' });
      await expect(sheet.getByLabel('Название')).toBeFocused();
      await sheet.getByLabel('Название').fill(label);
      if (width === 393 && label.startsWith('Полка')) await shot(page, 'create-subsection');
      await sheet.getByRole('button', { name: 'Создать', exact: true }).click();
      await expect(page.getByRole('link', { name: new RegExp(label) })).toBeVisible();
    }
    await page.getByRole('link', { name: new RegExp('Полка ' + width) }).click();
    await expect(page.getByRole('navigation', { name: 'Путь к разделу' })).toContainText('Темы');
    const tree = page.getByRole('navigation', { name: 'Подтемы', exact: true });
    await expect(tree).toBeVisible();
    await expect(page.locator('.topic-drawer')).toHaveCount(0);
    await tree.getByRole('button', { name: 'Создать подтему', exact: true }).click();
    const createSubtopic = page.getByRole('dialog', { name: 'Новая подтема' });
    await createSubtopic.getByLabel('Название').fill('Внутри ' + width);
    await createSubtopic.getByRole('button', { name: 'Создать' }).click();
    await expect(createSubtopic).not.toBeVisible();
    if (width === 393) await shot(page, 'topic-tree');
    const subtopic = tree.getByRole('link', { name: 'Внутри ' + width });
    const subtopicPath = await subtopic.getAttribute('href');
    await subtopic.click();
    await expect(page).toHaveURL(originForTest + subtopicPath);
    await page.getByRole('link', { name: 'Темы', exact: true }).click();
    await page.getByRole('link', { name: new RegExp('Полка ' + width) }).click();
    await expect(page).toHaveURL(originForTest + subtopicPath);
    const header = page.getByRole('banner');
    const identity=await identityHeader(page,header,width);
    const back=(await header.getByRole('button',{name:'На шаг назад'}).boundingBox())!;
    expect(back.y).toBeGreaterThanOrEqual(identity.y+identity.height);
    await expect(page.getByRole('navigation', { name: 'Инструменты заметок' }).getByRole('link', { name: 'Поиск в теме' })).toHaveCount(1);
    await expect(page.getByRole('link', { name: /Поиск/ })).toHaveCount(1);
    const wordmark = await header.getByRole('link', { name: 'INTRA — главная' }).boundingBox();
    expect(Math.abs(wordmark!.x + wordmark!.width / 2 - width / 2)).toBeLessThan(2);
    await page.getByRole('link', { name: 'Темы', exact: true }).click();
    const index = page.getByRole('navigation', { name: 'Каталог тем' });
    await expect(page.getByRole('button', { name: 'Новая запись' })).toHaveCount(0);
    await expect(page.getByText('Записей пока нет.', { exact: true })).toHaveCount(0);
    const sectionMenu = index.getByRole('button', { name: 'Действия раздела «Полка ' + width + '»' });
    await sectionMenu.click();
    const sectionDialog = page.getByRole('dialog', { name: 'Полка ' + width });
    await insideViewport(page, sectionDialog);
    await sectionDialog.getByRole('button', { name: 'Закрепить', exact: true }).click();
    const pinnedOnly = index.getByRole('button', { name: 'Только закреплённые темы' });
    await pinnedOnly.click();
    await expect(pinnedOnly).toHaveAttribute('aria-pressed', 'true');
    await expect(index.getByRole('link', { name: 'Полка ' + width })).toBeVisible();
    await expect(index.getByRole('link', { name: 'Папка ' + width })).toHaveCount(0);
    await pinnedOnly.click();
    await sectionMenu.click();
    await sectionDialog.getByRole('button', { name: 'Изменить иконку' }).click();
    const picker = sectionDialog.getByRole('group', { name: 'Иконка' });
    await insideViewport(page, sectionDialog);
    expect(await picker.getByRole('button').count()).toBeGreaterThanOrEqual(48);
    await expect(picker.getByRole('button', { name: 'Папка', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await picker.getByRole('button', { name: 'Телескоп' }).click();
    await expect(picker.locator('output')).toHaveText('Телескоп');
    if (width === 393) await shot(page, 'icons');
    await sectionDialog.getByRole('button', { name: 'Сохранить' }).click();
    await index.getByRole('button', { name: 'Развернуть всё' }).click();
    await expect(index.getByRole('link', { name: 'Внутри ' + width })).toBeVisible();
    await page.reload();
    await expect(index.getByRole('link', { name: 'Внутри ' + width })).toBeVisible();
    await expect(index.getByRole('button',{name:'Создать тему',exact:true})).toHaveCount(1);
    const rootBranch=index.locator('.topic-branches').first().locator(':scope > li').filter({has:page.getByRole('link',{name:'Полка '+width,exact:true})});
    await expect(rootBranch.getByRole('button',{name:'Создать подтему',exact:true})).toHaveCount(1);
    await expect(rootBranch.locator('.tree-add')).toHaveCount(1);
    await expect(rootBranch.locator('.tree-add')).toHaveJSProperty('nextElementSibling',null);
    if (width === 393) await shot(page, 'topics-expanded');
    await rootBranch.getByRole('button',{name:'Свернуть Внутри '+width,exact:true}).click();
    await rootBranch.getByRole('button',{name:'Развернуть Внутри '+width,exact:true}).click();
    await expect(rootBranch.getByRole('button',{name:'Создать подтему',exact:true})).toHaveCount(1);
    await expect(rootBranch.locator('.tree-add')).toHaveAttribute('data-parent',subtopicPath!.slice(1));
    if(width===393)await shot(page,'topics-expanded-selected');
    await index.getByRole('button', { name: 'Сортировка тем', exact: true }).click();
    const sortDialog = page.getByRole('dialog', { name: 'Сортировка тем' });
    await insideViewport(page, sortDialog);
    await expect(sortDialog.getByRole('searchbox')).toHaveCount(0);
    const bounds = await sortDialog.boundingBox();
    const triggerBounds = await index.getByRole('button',{name:'Сортировка тем',exact:true}).boundingBox();
    expect(bounds!.width).toBeLessThanOrEqual(248);
    expect(bounds!.height).toBeLessThan(230);
    expect(Math.abs(bounds!.y - (triggerBounds!.y + triggerBounds!.height + 10))).toBeLessThan(2);
    await expect(sortDialog.getByRole('button',{name:'Готово',exact:true})).toHaveCount(0);
    if(width===393){
      await sortDialog.getByRole('button',{name:'По последней активности',exact:true}).click();
      await index.getByRole('button',{name:'Сортировка тем',exact:true}).click();
      await expect(sortDialog.getByRole('button',{name:'По последней активности',exact:true})).toHaveAttribute('aria-pressed','true');
      await shot(page,'topic-sort-catalog');
    }
    await expect(sortDialog.getByRole('button',{name:'По количеству подтем'})).toHaveCount(0);
    await expect(sortDialog.locator('.intra-choice-list > button')).toHaveText(['По дате','По последней активности','По количеству записей','По названию']);
    await expect(sortDialog.getByRole('button',{name:'Вручную',exact:true})).toHaveCount(0);
    await expect(sortDialog.getByRole('button',{name:/Сменить направление/})).toHaveCount(0);
    await sortDialog.getByRole('button', { name: 'По названию' }).click();
    await expect(sortDialog).not.toBeVisible();
    await expect(index.getByRole('link', { name: 'Папка ' + width })).toBeVisible();
    await index.getByRole('button', { name: 'Свернуть всё' }).click();
    await expect(index.getByRole('link', { name: 'Внутри ' + width })).toHaveCount(0);
    await index.getByRole('button', { name: 'Развернуть Полка ' + width }).click();
    await expect(page).toHaveURL('/notes');
    await index.getByRole('link', { name: 'Внутри ' + width }).click();
    await expect(page).toHaveURL(originForTest + subtopicPath);
    await expect(tree).toBeVisible();
    await expect(page.locator('.topic-drawer')).toHaveCount(0);
    await page.getByRole('button', { name: 'Новая запись' }).click();
    const editor = page.getByRole('textbox', { name: 'Текст записи' });
    await expect(editor).toBeVisible();
    await expect(page.getByRole('link',{name:'INTRA — главная',exact:true})).toHaveCount(1);
    await expect(page.getByLabel('На шаг назад',{exact:true})).toHaveCount(1);
    await expect(page.getByRole('button',{name:'Готово',exact:true})).toHaveCount(1);
    await expect(page.locator('.shell > .top')).toHaveCount(0);
    await expect(page.getByRole('navigation',{name:'Инструменты заметок'})).toHaveCount(0);
    await expect(page.locator('header.entry-top')).toHaveCount(1);
    await expect(page.locator('header.entry-top')).toBeVisible();
    await expect(page.locator('header.entry-top').getByRole('button',{name:'Меню',exact:true})).toHaveCount(0);
    await expect(page.locator('.entry-top .context-trigger')).toHaveCount(0);
    const editorBrand=await page.getByRole('link',{name:'INTRA — главная',exact:true}).boundingBox();
    expect(Math.abs(editorBrand!.x+editorBrand!.width/2-width/2)).toBeLessThan(2);
    await page.getByRole('button', { name: 'Добавить вложение' }).click();
    const sources = page.getByRole('dialog', { name: 'Источник вложения' });
    await insideViewport(page, sources);
    const sourceBounds = await sources.boundingBox();
    expect(sourceBounds!.y + sourceBounds!.height).toBe(820);
    if (width === 393) await shot(page, 'attachment-sheet');
    await sources.getByRole('button', { name: 'Из материалов' }).click();
    const materials = page.getByRole('dialog', { name: 'Из материалов' });
    await insideViewport(page, materials);
    await materials.getByRole('button', { name: 'Закрыть' }).click();
    await expect(page.getByRole('button', { name: 'Концентрация' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Форматирование' }).click();
    await insideViewport(page, page.getByRole('group', { name: 'Инструменты редактора' }));
    await page.getByRole('button', { name: 'Форматирование' }).click();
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
    await entryHeader(page,true,width);
    if (width === 393) await shot(page, 'editor-single-header');
    await page.getByRole('button', {name:'Вектор',exact:true}).click();
    const commands = page.getByRole('dialog',{name:'Что сделать?'});
    await insideViewport(page,commands);
    await expect(commands.getByRole('textbox',{name:'Поручение Вектору'})).toBeDisabled();
    await expect(commands.getByRole('button',{name:'Улучшить текст',exact:true})).toBeEnabled();
    for (const label of ['Выделить главное','Структурировать','Сформировать задачи','Проанализировать']) {
      await expect(commands.getByRole('button',{name:label,exact:true})).toBeDisabled();
    }
    if (width === 393) await shot(page,'editor-vector-sheet');
    await commands.getByRole('button',{name:'Закрыть',exact:true}).click();
    await expect(commands).not.toBeVisible();
    await expect(editor).toHaveText('Новый текст');
    await page.getByRole('button', { name: 'Готово' }).click();
    await expect(page.getByRole('heading', { name: 'Наблюдение ' + width })).toBeVisible();
    await expect(page.getByRole('link',{name:'INTRA — главная',exact:true})).toHaveCount(1);
    await expect(page.locator('.entry-top .context-trigger')).toHaveCount(0);
    await expect(page.locator('.entry-context-actions .context-trigger')).toBeVisible();
    await expect(page.locator('header.entry-top')).toHaveCount(1);
    const readingBrand=await page.getByRole('link',{name:'INTRA — главная',exact:true}).boundingBox();
    expect(Math.abs(readingBrand!.x+readingBrand!.width/2-width/2)).toBeLessThan(2);
    await expect(page.getByRole('button',{name:'Готово',exact:true})).toHaveCount(0);
    await entryHeader(page,false,width);
    if (width===393) await shot(page,'editor-reading-single-header');
    await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
    await expect(editor).toHaveText('Новый текст');
    await expect(hint).toHaveCount(0);
    await page.getByRole('button', { name: 'Готово' }).click();
    await expect(page.getByRole('heading', { name: 'Наблюдение ' + width })).toBeVisible();
    await page.getByRole('link', { name: 'Внутри ' + width, exact: true }).click();
    await expect(page).toHaveURL(originForTest + subtopicPath);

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
    const noteFilters = page.getByRole('dialog', { name: 'Фильтры каталога' });
    const noteSort = noteFilters.getByRole('combobox', { name: 'Сортировка', exact: true });
    await expect(noteSort).toHaveValue('manual');
    await noteSort.selectOption('old');
    await expect(page).toHaveURL(/sort=old/);
    await page.getByRole('dialog', { name: 'Фильтры каталога' }).getByRole('button', { name: 'Готово' }).click();
    await page.goto(path!);
    await expect(page).toHaveURL(/sort=old/);
    await shot(page, 'catalog-' + width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('изменённая запись показывает историю, удаление доступно из каталога и обратимо', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 393, height: 820 });
  await login(page);
  await page.goto('/root-notes');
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

  await page.getByRole('link', { name: 'Записи без темы', exact: true }).click();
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
  for (const label of ['Заметки','Календарь','Материалы','Вектор']) await expect(tiles.getByRole('link',{name:label,exact:true})).toBeVisible();
  await expect(page.getByText('Последние записи', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Архив', exact: true })).toHaveCount(0);
  const title = await page.getByRole('heading', { name: 'INTRA', exact: true }).boundingBox();
  expect(Math.abs(title!.x + title!.width / 2 - 393 / 2)).toBeLessThan(2);
  await shot(page, 'approved-home');
  await expect(page.getByRole('button', { name: 'Создать', exact: true })).toHaveCount(0);
  await expect(tiles.getByRole('link', { name: 'Прочее' })).toHaveCount(0);
  await tiles.getByRole('link', { name: 'Вектор' }).click();
  await expect(page).toHaveURL('/vector');
  await expect(page.getByRole('banner').getByRole('button',{name:'Меню',exact:true})).toHaveCount(0);
  await expect(page.locator('.global-menu-actions').getByRole('button',{name:'Меню',exact:true})).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Вектор' })).toBeVisible();
  const vectorNav = page.getByRole('navigation', { name: 'Пространства Вектора' });
  await expect(vectorNav.getByRole('link')).toHaveCount(2);
  await expect(vectorNav.getByRole('link', {name:'Открытия',exact:true})).toHaveAttribute('aria-current','page');
  await expect(page.getByText('Новых открытий пока нет.',{exact:true})).toBeVisible();
  await expect(page.locator('.vector-live')).toHaveCount(0);
  await page.getByRole('button',{name:'Меню',exact:true}).click();
  const vectorMenu=page.getByRole('dialog',{name:'Меню INTRA'});
  for(const [label,href] of [['Профили','/vector?tab=profiles'],['Ориентиры','/vector?tab=directions'],['Научная база','/vector/research?view=library'],['Диагностика','/vector?tab=diagnostics'],['Новый анализ','/vector?tab=run'],['Настройки Вектора','/vector?tab=settings']]){
    await expect(vectorMenu.getByRole('link',{name:label,exact:true})).toHaveAttribute('href',href);
  }
  await vectorMenu.getByRole('button',{name:'Закрыть меню'}).click();
  await page.getByRole('link',{name:'Память',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Интеллектуальная память'})).toBeVisible();
  await expect(page.getByRole('searchbox',{name:'Поиск по знаниям'})).toBeVisible();
  await page.getByRole('link',{name:'Открытия',exact:true}).click();
  await page.getByRole('link', { name: 'INTRA — главная', exact: true }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'INTRA', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Закреплённое' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Меню', exact: true }).click();
  await page.getByRole('link', { name: 'Закреплённое' }).click();
  await expect(page.getByRole('heading', { name: 'Закреплённые' })).toBeVisible();
  await expect(page.locator('.entry-preview')).toHaveCount(0);
  await shot(page, 'pinned');
});

test('корневая запись доступна через меню и перемещается без копирования', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 820 });
  await login(page);
  async function save(data: Record<string, unknown>) {
    const response = await page.request.post('/api/space', { headers: { origin: originForTest }, data });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const { id: topic } = await save({ action: 'section', name: 'Место для старой записи', icon: 'other', parent: 'notes' });
  const { id } = await save({ action: 'create', section: 'notes' });
  await save({ action: 'save', id, revision: 0, title: 'Старая корневая запись', finish: true,
    document: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Оригинал' }] }] } });
  await page.goto('/notes');
  await expect(page.getByRole('link', { name: /^Старая корневая запись/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Новая запись' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Меню', exact: true }).click();
  await insideViewport(page, page.getByRole('dialog', { name: 'Меню INTRA' }));
  await page.getByRole('link', { name: 'Записи без темы' }).click();
  await expect(page.getByRole('link', { name: /^Старая корневая запись/ })).toHaveAttribute('href', '/entry/' + id);
  await page.getByRole('button', { name: 'Действия «Старая корневая запись»' }).click();
  const menu = page.getByRole('dialog');
  await insideViewport(page, menu);
  await menu.getByRole('button', { name: 'Переместить' }).click();
  await menu.getByLabel('Раздел назначения').selectOption(topic);
  await menu.getByRole('button', { name: 'Переместить' }).click();
  await expect(page.getByRole('link', { name: /^Старая корневая запись/ })).toHaveCount(0);
  await page.goto('/' + topic);
  await page.getByRole('link', { name: /^Старая корневая запись/ }).click();
  await expect(page).toHaveURL(new RegExp('/entry/' + id));
  await expect(page.getByText('Оригинал')).toBeVisible();
  await expect(page.getByText('Размер текста', { exact: true })).toHaveCount(0);
});

test('глобальный поиск находит тему, внутренняя шапка без декоративной дуги', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 820 });
  await login(page);
  await expect(page.locator('.home-identity .planet')).toHaveCount(1);
  await shot(page, 'stage032-home');
  await page.getByRole('navigation', { name: 'Разделы', exact: true }).getByRole('link', { name: 'Заметки', exact: true }).tap();
  await expect(page).toHaveURL('/notes');
  await expect(page.locator('.top .brand-horizon')).toHaveCount(0);
  const wordmark=page.getByRole('link',{name:'INTRA — главная'});
  await expect(wordmark.locator('.brand')).toHaveCSS('letter-spacing',/^(normal|0px)$/);
  const catalog = page.getByRole('navigation', { name: 'Каталог тем' });
  await catalog.getByRole('button', { name: 'Создать тему' }).tap();
  const creation = page.getByRole('dialog', { name: 'Новая тема' });
  await creation.getByLabel('Название').fill('Найденная тема');
  await creation.getByRole('button', { name: 'Создать' }).tap();
  await expect(catalog.getByRole('link', { name: 'Найденная тема' })).toBeVisible();
  await expect(catalog.getByRole('button', { name: 'Фильтр тем', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Поиск', exact: true }).tap();
  await page.getByRole('searchbox', { name: 'Что найти' }).fill('Найденная');
  await page.getByRole('button', { name: 'Найти' }).tap();
  await expect(page.getByRole('link', { name: /Найденная тема/ })).toBeVisible();
});

test('подтема в нескольких пространствах, двусторонние связи и защита дерева', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 820 });
  await login(page);
  async function call(data: Record<string, unknown>, status = 200) {
    const response = await page.request.post('/api/space', { headers: { origin: originForTest }, data });
    expect(response.status()).toBe(status);
    return response.json();
  }
  const section = async (name: string, parent = 'notes') => {
    const { id } = await call({ action: 'section', name, parent, icon: 'other' });
    return { kind: 'section', id };
  };
  const left = await section('Родитель');
  const right = await section('Соседняя тема');
  const extra = await section('Третья тема');
  const child = await section('Общая подтема', left.id);
  const connect = (source: object, target: object, relation = 'inclusion', linked = true, status = 200) =>
    call({ action: 'connection', source, target, relation, linked }, status);
  await connect(extra, child);
  await connect(extra, child);
  await connect(child, left, 'inclusion', true, 409);
  await connect(child, child, 'semantic', true, 422);
  await call({ action: 'section', id: extra.id, name: 'Цикл', parent: child.id, icon: 'other' }, 409);

  await page.goto('/' + right.id);
  await page.getByRole('button', { name: 'Связи', exact: true }).tap();
  const links = page.getByRole('dialog', { name: 'Связи' });
  await insideViewport(page, links);
  await links.getByLabel('Действие').selectOption('include');
  await links.getByRole('searchbox', { name: 'Поиск объектов' }).fill('Общая подтема');
  await links.getByRole('button', { name: 'Найти' }).tap();
  await links.getByRole('button', { name: 'Общая подтема', exact: true }).tap();
  await expect(links.getByRole('link', { name: /Общая подтема/ })).toHaveAttribute('href', '/' + child.id);
  await shot(page, 'stage032-connections');
  await links.getByRole('link', { name: /Общая подтема/ }).tap();
  await expect(page).toHaveURL(originForTest + '/' + child.id);
  await expect(links).not.toBeVisible();

  await call({ action: 'section', id: child.id, name: 'Новое имя подтемы', parent: left.id, icon: 'other' });
  await page.goto('/' + extra.id);
  await expect(page.getByRole('navigation', { name: 'Подтемы', exact: true }).getByRole('link', { name: /Новое имя подтемы/ })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Новое имя подтемы' })).toHaveAttribute('href', '/' + child.id);
  const { id: entry } = await call({ action: 'create', section: child.id });
  await call({ action: 'save', id: entry, revision: 0, title: 'Оригинальная запись', finish: true, document: { type: 'doc', content: [{ type: 'paragraph' }] } });
  await call({ action: 'save', id: entry, revision: 1, title: 'Оригинальная запись после правки',
    document: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Обновлённое содержание' }] }] } });
  for (const workspace of [left, right, extra]) {
    const result = await page.request.get('/search?' + new URLSearchParams({ section: workspace.id, q: 'Обновлённое' }));
    expect(await result.text()).toContain('/entry/' + entry);
  }
  const history = await page.request.get('/entry/' + entry + '?history=1');
  expect(await history.text()).toContain('История версий');
  const note = { kind: 'entry', id: entry };
  await connect(note, left, 'semantic');
  await connect(left, note, 'semantic');
  const response = await page.request.get('/api/space?object=' + left.id + '&kind=section');
  expect((await response.json()).edges.filter((edge: { id: string }) => edge.id === entry)).toHaveLength(1);
  const noteResponse = await page.request.get('/api/space?object=' + entry + '&kind=entry');
  expect((await noteResponse.json()).edges.some((edge: { id: string }) => edge.id === left.id)).toBe(true);
  await call({ action: 'section', id: child.id, name: 'Новое имя подтемы', parent: right.id, icon: 'other' });
  await connect(extra, child, 'inclusion', false);
  await page.goto('/' + extra.id);
  await expect(page.getByRole('navigation', { name: 'Подтемы', exact: true }).getByRole('link', { name: /Новое имя подтемы/ })).toHaveCount(0);
  await page.goto('/' + child.id);
  await page.getByRole('link', { name: /^Оригинальная запись после правки/ }).click();
  await expect(page).toHaveURL(new RegExp('/entry/' + entry));
  await expect(page.getByText('Обновлённое содержание', { exact: true })).toBeVisible();
});

test('сортировка ветки сохраняет ручной порядок и считает уникальные связанные объекты', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 820 });
  await login(page);
  async function save(data: Record<string, unknown>) {
    const response = await page.request.post('/api/space', { headers: { origin: originForTest }, data });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  async function section(name: string, parent = 'notes') {
    const { id } = await save({ action: 'section', name, parent, icon: 'other' });
    return { kind: 'section', id };
  }
  const root = await section('Контроль сортировки');
  const first = await section('Янтарь', root.id);
  const second = await section('Агат', root.id);
  const pinned = await section('Булавка', root.id);
  const sub = await section('Подтема янтаря', first.id);
  const nested = await section('Ещё глубже', sub.id);
  await section('Подтема агата', second.id);
  await save({ action: 'sectionPin', id: pinned.id, pinned: true });
  const { id: shared } = await save({ action: 'create', section: nested.id });
  const { id: recent } = await save({ action: 'create', section: second.id });
  await save({ action: 'connection', source: first, target: nested, relation: 'inclusion', linked: true });
  await save({ action: 'connection', source: first, target: { kind: 'entry', id: shared }, relation: 'inclusion', linked: true });
  await save({ action: 'connection', source: sub, target: { kind: 'entry', id: shared }, relation: 'semantic', linked: true });

  await page.goto('/' + root.id);
  const tree = page.getByRole('navigation', { name: 'Подтемы', exact: true });
  await expect(tree).toBeVisible();
  await expect(page.locator('.topic-drawer')).toHaveCount(0);
  const branches = tree.getByRole('link', { name: /^(Булавка|Янтарь|Агат)$/ }).locator('.topic-name');
  const sort = page.getByRole('dialog', { name: 'Сортировка тем' });
  async function choose(label: string) {
    await tree.getByRole('button', { name: 'Сортировка тем', exact: true }).tap();
    await insideViewport(page, sort);
    await expect(sort.getByRole('searchbox')).toHaveCount(0);
    await sort.getByRole('button', { name: label, exact: true }).tap();
    await expect(sort).not.toBeVisible();
  }
  await expect(branches).toHaveText(['Булавка', 'Агат', 'Янтарь']);
  await choose('По количеству записей');
  await expect(branches).toHaveText(['Булавка', 'Агат', 'Янтарь']);
  await save({ action: 'create', section: second.id });
  await page.reload();
  await expect(branches).toHaveText(['Булавка', 'Агат', 'Янтарь']);
  await choose('По дате');
  await expect(branches).toHaveText(['Булавка', 'Агат', 'Янтарь']);
  await choose('По последней активности');
  await expect(branches).toHaveText(['Булавка', 'Агат', 'Янтарь']);
  await save({ action: 'view', id: shared, position: 100 });
  await page.reload();
  await expect(branches).toHaveText(['Булавка', 'Агат', 'Янтарь']);
  await save({ action: 'save', id: shared, revision: 0, title: 'Изменённая запись', finish: true,
    document: { type: 'doc', content: [{ type: 'paragraph' }] } });
  await page.reload();
  await expect(branches).toHaveText(['Булавка', 'Янтарь', 'Агат']);
  await choose('По названию');
  await expect(branches).toHaveText(['Булавка', 'Агат', 'Янтарь']);
  expect(recent).not.toBe(shared);
  await tree.getByRole('button', { name: 'Сортировка тем', exact: true }).tap();
  await sort.getByRole('button',{name:'По последней активности',exact:true}).tap();
  await tree.getByRole('button', { name: 'Сортировка тем', exact: true }).tap();
  await expect(sort.getByRole('button',{name:'По последней активности',exact:true})).toHaveAttribute('aria-pressed','true');
  await insideViewport(page,sort);
  const panelBounds=await sort.boundingBox();
  expect(panelBounds!.height).toBeLessThan(230);
  expect(panelBounds!.width).toBeLessThanOrEqual(248);
  await shot(page, 'topic-sort-subtopics');
  await page.goto('/notes');
  const catalog = page.getByRole('navigation',{name:'Каталог тем'});
  await expect(catalog).toBeVisible();
  await expect(page.locator('.topic-drawer')).toHaveCount(0);
  await catalog.getByRole('button',{name:'Сортировка тем',exact:true}).tap();
  await expect(sort.getByRole('button',{name:'По последней активности',exact:true})).toHaveAttribute('aria-pressed','true');
  await shot(page, 'topic-sort-panel');
});
