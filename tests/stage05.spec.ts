import { test,expect,type APIRequestContext } from '@playwright/test';
import { copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { openDatabase } from '../scripts/database.mjs';

const origin = 'http://localhost:4173';
const headers = {origin};
async function enter(request:APIRequestContext) {
  const {password} = JSON.parse(readFileSync('test-results/server.json','utf8'));
  await request.post('/login',{headers,form:{password}});
  return async (data:Record<string,unknown>,status=200) => {
    const response = await request.post('/api/space',{headers,data});
    expect(response.status(),await response.text()).toBe(status);
    return response.json();
  };
}

test('сигил Затмение сохраняет геометрию и размеры плитки', async ({page}) => {
  await page.setViewportSize({width:393,height:820});
  await enter(page.request);
  await page.goto('/');
  const tile = page.getByRole('link',{name:'Вектор',exact:true});
  const svg = tile.locator('svg');
  await expect(svg).toHaveAttribute('viewBox','0 0 120 120');
  await expect(svg).toHaveAttribute('width','44');
  await expect(svg).toHaveAttribute('height','44');
  const tiles = await page.getByRole('navigation',{name:'Разделы',exact:true}).getByRole('link').evaluateAll(elements=>elements.map(element=>{const r=element.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};}));
  expect(tiles).toHaveLength(4);
  for(const box of tiles){expect(Math.abs(box.w-tiles[0].w)).toBeLessThan(1);expect(Math.abs(box.h-tiles[0].h)).toBeLessThan(1);}
  expect(Math.abs(tiles[0].y-tiles[1].y)).toBeLessThan(1);
  expect(Math.abs(tiles[2].y-tiles[3].y)).toBeLessThan(1);
  expect(Math.abs(tiles[0].x-tiles[2].x)).toBeLessThan(1);
  expect(Math.abs(tiles[1].x-tiles[3].x)).toBeLessThan(1);
  expect(Math.abs(tiles[1].x-tiles[0].x-tiles[0].w-16)).toBeLessThan(1);
  expect(Math.abs(tiles[2].y-tiles[0].y-tiles[0].h-16)).toBeLessThan(1);
  await expect(svg.locator('path[d="M60 41 V45"]')).toHaveCount(16);
  await expect(svg.locator('circle[cx="60"][cy="15"][r="1.6"]')).toHaveCount(5);
  await expect(svg.locator('path[d="M60 102 L35.3 26 L99.9 47 L20.1 47 L84.7 26Z"]')).toHaveCount(1);
  const fill = await svg.locator('circle[cy="25"]').evaluate((shape) => getComputedStyle(shape).fill);
  expect(fill).toBe(await tile.evaluate((element) => getComputedStyle(element).backgroundColor));
  if (process.env.INTRA_SCREENSHOTS) await page.screenshot({path:join(process.env.INTRA_SCREENSHOTS,'stage05-eclipse.png'),scale:'css'});
});

test('приватные материалы и Web Push закрыты без сессии', async ({request}) => {
  expect((await request.get('/materials',{maxRedirects:0})).status()).toBe(303);
  expect((await request.get('/materials/item/private',{maxRedirects:0})).status()).toBe(303);
  expect((await request.get('/media/9279fe84-6b59-4c62-9ea1-a6618a438639')).status()).toBe(401);
  expect((await request.get('/api/push')).status()).toBe(401);
  expect((await request.post('/api/push',{headers,data:{action:'disable'}})).status()).toBe(401);
  await enter(request);
  expect((await request.post('/api/push',{headers:{origin:'https://example.org'},data:{action:'disable'}})).status()).toBe(403);
});

for (const width of [360,393,412]) {
  test('мобильная библиотека и задача без срока · '+width, async ({page}) => {
    await page.setViewportSize({width,height:820});
    const call = await enter(page.request);
    const folderName = 'Коллекция ' + width;
    await page.goto('/materials');
    const collections = page.locator('.material-collections');
    const management = page.locator('.material-manage');
    await expect(page.getByRole('button',{name:'Добавить материал'})).toBeVisible();
    await expect(management).not.toHaveAttribute('open','');
    if (await collections.getByRole('link',{name:/Книги/}).count() === 0) {
      await expect(page.getByRole('link',{name:/Книги/})).toHaveCount(0);
    }
    await management.getByText('Управление папками',{exact:true}).tap();
    await expect(page.getByRole('link',{name:/Книги/})).toBeVisible();
    const books = page.getByRole('link',{name:/Книги/});
    const booksPath = await books.getAttribute('href');
    await books.tap();
    await expect(page).toHaveURL(new RegExp('folder=book'));
    await expect(page.getByRole('heading',{name:'Книги',exact:true})).toBeVisible();
    expect(booksPath).toBeTruthy();
    await page.getByRole('link',{name:'INTRA — главная',exact:true}).tap();
    await expect(page).toHaveURL('/');
    await page.getByRole('link',{name:'Материалы',exact:true}).tap();
    await expect(page).toHaveURL('/materials');
    if (!(await management.evaluate(element => (element as HTMLDetailsElement).open))) await management.getByText('Управление папками',{exact:true}).tap();
    if (width === 393 && process.env.INTRA_SCREENSHOTS) await page.screenshot({path:join(process.env.INTRA_SCREENSHOTS,'stage05-materials.png')});
    await page.getByRole('button',{name:'Новая папка',exact:true}).tap();
    const dialog = page.getByRole('dialog',{name:'Новая папка'});
    await dialog.getByLabel('Название').fill(folderName);
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).tap();
    await page.getByRole('link',{name:new RegExp(folderName)}).tap();
    await page.getByRole('button',{name:'Добавить материал'}).tap();
    const add = page.getByRole('dialog',{name:'Добавить материал'});
    await add.getByRole('button',{name:'Ссылка',exact:true}).tap();
    await add.getByLabel('Название').fill('Источник ' + width);
    await add.getByLabel('Адрес').fill('https://example.org/');
    await add.getByRole('button',{name:'Сохранить',exact:true}).tap();
    await page.getByRole('link',{name:'Источник '+width,exact:true}).tap();
    await expect(page.getByRole('link',{name:'https://example.org/'})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.goto('/tasks?mode=week&date=2026-12-06&tz=UTC');
    await page.getByRole('button',{name:'Новая задача без срока'}).tap();
    const task = page.getByRole('dialog',{name:'Новая задача'});
    await expect(task.getByLabel('Дата',{exact:true})).toHaveCount(0);
    await task.getByLabel('Название').fill('Рабочее пространство ' + width);
    await page.setViewportSize({width,height:470});
    await task.getByRole('button',{name:'Сохранить'}).tap();
    await page.setViewportSize({width,height:820});
    await expect(page.getByRole('heading',{name:'Рабочее пространство '+width})).toBeVisible();
    const id = new URL(page.url()).pathname.split('/').at(-1);
    await call({action:'taskSave',title:'Шаг один',description:'',day:null,time:null,timezone:'UTC',priority:0,parent:id});
    await page.reload();
    await page.getByRole('button',{name:'Завершить: Шаг один'}).tap();
    await expect(page.getByRole('heading',{name:'Подзадачи · 1/1'})).toBeVisible();
    if (width === 393 && process.env.INTRA_SCREENSHOTS) await page.screenshot({path:join(process.env.INTRA_SCREENSHOTS,'stage05-undated.png')});
    await page.getByRole('button',{name:'Действия с задачей'}).tap();
    const menu = page.getByRole('dialog',{name:'Действия с задачей'});
    await menu.getByRole('button',{name:'Удалить',exact:true}).tap();
    await expect(menu.getByRole('button',{name:'Удалить',exact:true})).toBeEnabled();
    await menu.getByRole('button',{name:'Удалить',exact:true}).tap();
    await expect(page).toHaveURL(/\/tasks\?mode=week&date=2026-12-06/);
    if (width === 393 && process.env.INTRA_SCREENSHOTS) await page.screenshot({path:join(process.env.INTRA_SCREENSHOTS,'stage05-calendar.png')});
  });
}

test('библиотека сохраняет один оригинал при нескольких размещениях и удалении папки', async ({page}) => {
  const call = await enter(page.request);
  const bytes = readFileSync('tests/fixtures/two-frames.gif');
  const upload = await page.request.post('/api/attachments?library=1',{headers:{...headers,'content-type':'application/octet-stream',
    'x-intra-filename':'shared.gif'},data:bytes});
  expect(upload.status()).toBe(201);
  const asset = await upload.json();
  const first = await call({action:'folderSave',name:'Временная папка',icon:'other',parent:null});
  const second = await call({action:'folderSave',name:'Общая папка',icon:'other',parent:null});
  const saved = await call({action:'materialSave',asset:asset.id,folder:first.id,title:'Тестовый GIF',authors:'Автор',doi:'10.0/example'});
  expect(saved.id).toBe(asset.id);
  await call({action:'materialPlace',id:saved.id,folder:second.id,placed:true});
  await call({action:'connection',source:{kind:'material',id:saved.id},target:{kind:'section',id:'notes'},relation:'semantic',linked:true});
  const context = await (await page.request.get('/api/knowledge?kind=material&id=' + saved.id)).json();
  expect(context.objects[0].doi).toBe('10.0/example');
  expect(context.objects[0].attachments[0].id).toBe(asset.id);
  expect(context.edges).toEqual(expect.arrayContaining([expect.objectContaining({relation:'semantic'})]));
  await call({action:'folderState',id:first.id,state:'trash'});
  await call({action:'emptyTrash',confirm:true});
  await page.goto('/materials?folder=' + second.id);
  await page.getByRole('link',{name:/^Тестовый GIF/}).tap();
  await page.getByRole('button',{name:'Открыть на весь экран'}).tap();
  await page.getByRole('button',{name:'Увеличить'}).tap();
  await expect(page.getByRole('dialog',{name:'Тестовый GIF'})).toBeVisible();
  expect(await (await page.request.get('/media/' + asset.id)).body()).toEqual(bytes);
  expect(await (await page.request.get('/search?q=' + encodeURIComponent('Тестовый'))).text()).toContain('/materials/item/' + saved.id);
  const note = await call({action:'create',section:'notes'});
  const document = {type:'doc',content:[{type:'attachment',attrs:{id:asset.id,kind:'image',label:'shared.gif'}}]};
  await call({action:'save',id:note.id,revision:0,title:'Общий оригинал в истории',document,finish:true});
  await call({action:'save',id:note.id,revision:1,title:'Новая редакция',document:{type:'doc',content:[{type:'paragraph'}]}});
  await call({action:'materialState',id:saved.id,state:'trash'});
  await call({action:'materialErase',id:saved.id,confirm:true});
  expect((await page.request.get('/materials/item/' + saved.id)).status()).toBe(404);
  expect(await (await page.request.get('/media/' + asset.id)).body()).toEqual(bytes);
});

test('выделение темы и авторизованная подписка Web Push', async ({page}) => {
  const call = await enter(page.request);
  const {id} = await call({action:'section',name:'Выделенная тема',icon:'other',parent:'notes'});
  await page.goto('/notes');
  await page.getByRole('button',{name:'Действия раздела «Выделенная тема»'}).tap();
  await page.getByRole('button',{name:'Выделить',exact:true}).tap();
  await expect(page.locator('.topic-highlighted').getByRole('link',{name:'Выделенная тема',exact:true})).toBeVisible();
  const response = await page.request.get('/api/push');
  const key = (await response.json()).publicKey;
  expect(key).toMatch(/^[a-zA-Z0-9_-]{87}$/);
  const post = (data:Record<string,unknown>) => page.request.post('/api/push',{headers,data});
  const endpoint = 'https://fcm.googleapis.com/fcm/send/intra-stage05-test';
  const keys = {p256dh:'A'.repeat(87),auth:'A'.repeat(22)};
  expect((await post({action:'enable',endpoint:'https://127.0.0.1/',keys,lead:5})).status()).toBe(422);
  expect(await (await post({action:'enable',endpoint,keys,lead:5})).json()).toEqual({enabled:true,lead:5});
  expect(await (await post({action:'disable',endpoint})).json()).toEqual({enabled:false,lead:15});
});

test('009 и 010 сохраняют Stage 04, инвентарь файлов и резервную копию', () => {
  const dir = mkdtempSync(join(tmpdir(),'intra-stage05-migration-'));
  const previous = {...process.env};
  try {
    const migrations = join(dir,'migrations');
    mkdirSync(migrations);
    process.env.INTRA_DB = join(dir,'live.sqlite');
    process.env.INTRA_MIGRATIONS = migrations;
    const files = readdirSync('migrations');
    for (const file of files.filter((file) => file < '009')) copyFileSync(join('migrations',file),join(migrations,file));
    const filename = '9279fe84-6b59-4c62-9ea1-a6618a438639';
    const before = openDatabase();
    before.exec(`INSERT INTO owner VALUES(1,'old');
      INSERT INTO entry(id,section_id,title,position,created_at,updated_at) VALUES('old','notes','Старая запись',1,12,12);
      INSERT INTO entry_version(entry_id,title,document,plain,saved_at) SELECT id,title,document,plain,13 FROM entry;
      INSERT INTO attachment VALUES('${filename}','image.gif','image/gif','image',24,NULL);
      INSERT INTO entry_attachment VALUES('old','${filename}');
      INSERT INTO version_attachment VALUES(1,'${filename}');
      INSERT INTO task(id,title,timezone,created_at,updated_at) VALUES('task','Старая задача','UTC',10,10);`);
    before.close();
    for (const file of files.filter((file) => file >= '009')) copyFileSync(join('migrations',file),join(migrations,file));
    const upgraded = openDatabase();
    expect(upgraded.prepare('SELECT id,asset_id FROM material').all()).toEqual([{id:filename,asset_id:filename}]);
    expect(upgraded.prepare('SELECT * FROM version_attachment').all()).toEqual([{version_id:1,attachment_id:filename}]);
    expect(upgraded.prepare('SELECT id FROM task').all()).toEqual([{id:'task'}]);
    expect(upgraded.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    upgraded.exec(`INSERT INTO push_subscription VALUES ('endpoint','key','auth',15,0);
      INSERT OR IGNORE INTO push_attempt VALUES ('endpoint','task','due','claimed');
      INSERT OR IGNORE INTO push_attempt VALUES ('endpoint','task','due','claimed');`);
    expect(upgraded.prepare('SELECT count(*) n FROM push_attempt').get()?.n).toBe(1);
    upgraded.close();
    const backup = spawnSync(process.execPath,['deploy/sqlite.mjs','backup']);
    expect(backup.status).toBe(0);
    const inventory = spawnSync(process.execPath,['deploy/sqlite.mjs','inventory'],{input:backup.stdout});
    expect(inventory.stdout.toString().trim()).toBe(filename + ' 24');
    process.env.INTRA_DB = join(dir,'restore.sqlite');
    expect(spawnSync(process.execPath,['deploy/sqlite.mjs','restore'],{input:backup.stdout}).status).toBe(0);
    const restored = openDatabase();
    expect(restored.prepare('SELECT asset_id FROM material').get()?.asset_id).toBe(filename);
    expect(restored.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
    restored.close();
  } finally {
    for (const key of ['INTRA_DB','INTRA_MIGRATIONS']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    rmSync(dir,{recursive:true,force:true});
  }
});
