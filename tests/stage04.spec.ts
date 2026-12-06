import { test, expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { mkdirSync, readFileSync, mkdtempSync, copyFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { openDatabase } from '../scripts/database.mjs';

const origin = 'http://localhost:4173';
const headers = { origin };
const password = () => JSON.parse(readFileSync('test-results/server.json', 'utf8')).password;
const doc = (text: string) => ({ type: 'doc', content:[{ type:'paragraph', content:[{ type:'text', text }] }] });
async function api(request: APIRequestContext) {
  await request.post('/login',{headers,form:{password:password()}});
  return async (data: Record<string,unknown>, status = 200) => {
    const response = await request.post('/api/space',{headers,data});
    expect(response.status(), await response.text()).toBe(status);
    return response.json();
  };
}
async function shot(page: Page, name: string) {
  if (!process.env.INTRA_SCREENSHOTS) return;
  mkdirSync(process.env.INTRA_SCREENSHOTS,{recursive:true});
  await page.screenshot({path:join(process.env.INTRA_SCREENSHOTS,name+'.png'),scale:'css'});
}

for (const width of [360,393,412]) {
  test('мобильный календарь и управление задачей · ' + width, async ({page}) => {
    await page.setViewportSize({width,height:820});
    await api(page.request);
    await page.goto('/tasks?mode=month&date=2026-12-06&tz=Asia%2FYekaterinburg');
    await expect(page.getByRole('heading',{name:'Задачи',level:1})).toHaveCount(0);
    await expect(page.getByRole('link',{name:'Месяц',exact:true})).toHaveAttribute('aria-current','page');
    await page.getByRole('link',{name:'Неделя',exact:true}).tap();
    await expect(page.locator('.task-calendar a')).toHaveCount(7);
    await page.getByRole('link',{name:'День',exact:true}).tap();
    await expect(page.locator('.task-calendar')).toHaveCount(0);
    await page.getByRole('button',{name:'Новая задача',exact:true}).tap();
    const editor = page.getByRole('dialog',{name:'Новая задача'});
    await expect(editor.getByLabel('Дата')).toHaveValue('2026-12-06');
    const title = editor.getByLabel('Название');
    await title.fill('Проверка календаря ' + width);
    await expect(title).toHaveCSS('box-shadow','none');
    const outlineOffset = await title.evaluate((input) => getComputedStyle(input).outlineOffset);
    expect(['0px','-1px']).toContain(outlineOffset);
    await editor.getByLabel('Время').fill('14:20');
    await editor.getByLabel('Приоритет').selectOption({ label:'Высокий' });
    if (width === 393) await shot(page,'stage04-task-editor');
    await editor.getByRole('button',{name:'Сохранить',exact:true}).tap();
    await expect(page.getByRole('heading',{name:'Проверка календаря ' + width})).toBeVisible();
    await expect(page.getByText('2026-12-06 · 14:20')).toBeVisible();
    await page.getByLabel('Статус').selectOption('done');
    await expect(page.getByLabel('Статус')).toHaveValue('done');
    await page.goto('/tasks?mode=month&date=2026-12-06');
    await expect(page.locator('.task-calendar a')).toHaveCount(42);
    await expect(page.locator('.task-calendar [aria-current=date]')).toHaveAttribute('data-indicator','0');
    await page.getByText(/^Выполненные ·/).tap();
    await expect(page.getByRole('link',{name:new RegExp('Проверка календаря ' + width)})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 393) await shot(page,'stage04-calendar');
  });
}

test('скрытие, порядок, таймер удаления и восстановление ветки', async ({page}) => {
  await page.setViewportSize({width:393,height:820});
  const call = await api(page.request);
  const make = async (name:string, parent='notes') => (await call({action:'section',name,parent,icon:'other'})).id as string;
  const parent = await make('Длинная основная тема для проверки строк');
  const first = await make('Первая ветвь',parent);
  const second = await make('Вторая ветвь',parent);
  const { id } = await call({action:'create',section:first});
  await call({action:'save',id,revision:0,title:'Вложенная запись для восстановления',document:doc('Исходное содержимое'),finish:true});
  await page.goto('/notes');
  await page.getByRole('button',{name:'Развернуть Длинная основная тема для проверки строк'}).tap();
  const tree = page.getByRole('navigation',{name:'Каталог тем'});
  await expect(tree.getByText('2 подтемы · 1 запись')).toBeVisible();
  await tree.getByRole('button',{name:'Действия раздела «Вторая ветвь»'}).tap();
  const submenu = page.getByRole('dialog',{name:'Вторая ветвь'});
  await expect(submenu.locator('.context-options button')).toHaveText([
    'Закрепить','Переименовать','Выше','Ниже','Переместить','Изменить иконку','Выделить','Скрыть','Удалить'
  ]);
  await shot(page,'stage04-topic-menu');
  await submenu.getByRole('button',{name:'Выше'}).tap();
  await expect(tree.getByRole('link',{name:/^(Первая|Вторая) ветвь$/}).locator('.topic-name'))
    .toHaveText(['Вторая ветвь','Первая ветвь']);
  await tree.getByRole('button',{name:'Действия раздела «Вторая ветвь»'}).tap();
  await submenu.getByRole('button',{name:'Скрыть'}).tap();
  await expect(tree.getByRole('link',{name:'Вторая ветвь'})).toHaveCount(0);
  expect(await (await page.request.get('/search?q=' + encodeURIComponent('Вторая ветвь'))).text()).not.toContain('/'+second+'"');
  await page.goto('/hidden');
  await page.getByRole('button',{name:'Показать «Вторая ветвь»'}).tap();
  await expect(page.getByText('Скрытых тем пока нет.')).toBeVisible();
  await page.goto('/notes');
  await shot(page,'stage04-tree');
  await page.clock.install();
  await tree.getByRole('button',{name:'Действия раздела «Длинная основная тема для проверки строк»'}).tap();
  const parentMenu = page.getByRole('dialog',{name:'Длинная основная тема для проверки строк'});
  await parentMenu.getByRole('button',{name:'Удалить',exact:true}).tap();
  await expect(parentMenu.getByRole('button',{name:/Удалить · /})).toBeDisabled();
  await expect(parentMenu.getByText(/разделы \(3\) и записи \(1\)/)).toBeVisible();
  await shot(page,'stage04-delete-countdown');
  await page.clock.fastForward(10_500);
  await expect(parentMenu.getByRole('button',{name:'Удалить',exact:true})).toBeEnabled();
  expect((await page.request.get('/' + parent)).status()).toBe(200);
  await parentMenu.getByRole('button',{name:'Удалить',exact:true}).tap();
  await page.goto('/trash');
  await page.getByRole('button',{name:'Очистить всё',exact:true}).tap();
  const clear = page.getByRole('dialog',{name:'Очистить корзину'});
  await expect(clear.getByRole('button',{name:/Очистить всё ·/})).toBeDisabled();
  await page.clock.fastForward(10_500);
  await expect(clear.getByRole('button',{name:'Очистить всё',exact:true})).toBeEnabled();
  await clear.getByRole('button',{name:'Отмена',exact:true}).tap();
  await page.getByRole('button',{name:'Восстановить «Длинная основная тема для проверки строк»'}).tap();
  await page.goto('/' + first);
  await expect(page.getByRole('link',{name:/Вложенная запись для восстановления/})).toBeVisible();
});

test('очистка ветки оставляет общий оригинал и вычищает эксклюзивные записи', async ({request}) => {
  const call = await api(request);
  const make = async (name:string, parent='notes') => (await call({action:'section',name,parent,icon:'other'})).id as string;
  const root = await make('Удаляемый раздел');
  const visible = await make('Оставшийся раздел');
  const shared = await make('Общая подтема',root);
  const {id: keep} = await call({action:'create',section:shared});
  const {id: remove} = await call({action:'create',section:root});
  const bytes = readFileSync('tests/fixtures/two-frames.gif');
  const upload = await request.post('/api/attachments', { data:bytes, headers:{
    ...headers,'content-type':'application/octet-stream','x-intra-filename':'shared.gif'
  } });
  expect(upload.status()).toBe(201);
  const asset = await upload.json();
  const attached = { type:'doc', content:[{ type:'attachment', attrs:{ id:asset.id,kind:'image',label:'shared.gif' } }] };
  await call({action:'save',id:keep,revision:0,title:'Общий файл',document:attached,finish:true});
  await call({action:'save',id:keep,revision:1,title:'Новая редакция',document:doc('Редакция без файла')});
  await call({action:'connection',source:{kind:'section',id:visible},target:{kind:'section',id:shared},relation:'inclusion',linked:true});
  await call({action:'state',ids:[remove],state:'trash'});
  await call({action:'sectionVisibility',id:root,visibility:'trash'});
  expect((await request.get('/'+root)).status()).toBe(404);
  expect((await request.get('/'+shared)).status()).toBe(200);
  await call({action:'emptyTrash',confirm:true});
  expect((await request.get('/entry/'+remove)).status()).toBe(404);
  expect((await request.get('/entry/'+keep)).status()).toBe(200);
  expect(await (await request.get('/media/'+asset.id)).body()).toEqual(bytes);
  expect(await (await request.get('/entry/'+keep+'?history=1')).text()).toContain('Общий файл');
  expect(await (await request.get('/'+visible)).text()).toContain('/'+shared);
  expect((await request.get('/'+root)).status()).toBe(404);
});

test('пустая тема удаляется, восстанавливается и очищается из корзины', async ({request}) => {
  const call = await api(request);
  const {id} = await call({action:'section',name:'Пустая тема',parent:'notes',icon:'other'});
  await call({action:'sectionVisibility',id,visibility:'trash'});
  expect((await request.get('/'+id)).status()).toBe(404);
  await call({action:'sectionVisibility',id,visibility:'visible'});
  expect((await request.get('/'+id)).status()).toBe(200);
  await call({action:'sectionVisibility',id,visibility:'trash'});
  await call({action:'emptyTrash',confirm:true});
  expect(await (await request.get('/trash')).text()).not.toContain('Пустая тема');
});

test('недельный повтор сохраняет местное время при переходе на летнее время', async ({page}) => {
  const request = page.request;
  const call = await api(request);
  const title = 'Часовой пояс при повторении';
  const {id} = await call({action:'taskSave',title,description:'',day:'2026-03-22',
    time:'09:15',timezone:'Europe/Berlin',priority:0,recurrence:'weekly'});
  const original = await (await request.get('/api/knowledge?kind=task&id='+id)).json();
  expect(original.objects[0].due_at).toBe(Date.parse('2026-03-22T08:15:00Z'));
  await call({action:'taskStatus',id,status:'done'});
  await page.goto('/tasks?mode=day&date=2026-03-29&tz=Europe%2FBerlin');
  const links = await page.getByRole('link',{name:new RegExp(title)})
    .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')));
  const destinations = [...new Set(links)];
  expect(destinations).toHaveLength(1);
  const href = destinations[0]!;
  expect(href).toMatch(/^\/tasks\//);
  expect(href).not.toBe('/tasks/'+id);
  const repeated = await (await request.get('/api/knowledge?kind=task&id='+new URL(href,origin).pathname.split('/').at(-1))).json();
  expect(repeated.objects[0].due_at).toBe(Date.parse('2026-03-29T07:15:00Z'));
});

test('задача связана с реестром, поиском и журналом, повтор создаётся один раз', async ({request}) => {
  const call = await api(request);
  const {id} = await call({action:'taskSave',title:'Проверка повторения',description:'Редкое слово ультрафиолет',day:'2026-12-06',
    time:'23:45',timezone:'Asia/Yekaterinburg',priority:2,recurrence:'daily',reminder:30});
  await call({action:'connection',source:{kind:'task',id},target:{kind:'section',id:'notes'},relation:'semantic',linked:true});
  const result = await (await request.get('/api/knowledge?kind=task&id='+id)).json();
  expect(result.objects[0].title).toBe('Проверка повторения');
  expect(result.objects[0].due_at).toBe(Date.parse('2026-12-06T18:45:00Z'));
  expect(result.edges.some((edge:{relation:string}) => edge.relation==='semantic')).toBe(true);
  expect(await (await request.get('/search?q='+encodeURIComponent('ультрафиолет'))).text()).toContain('/tasks/'+id);
  await call({action:'taskStatus',id,status:'done'});
  await call({action:'taskStatus',id,status:'done'});
  const next = await (await request.get('/tasks?mode=day&date=2026-12-07&tz=Asia%2FYekaterinburg')).text();
  expect(next).toContain('Проверка повторения');
  const {id: child} = await call({action:'taskSave',title:'Подзадача',description:'',day:null,time:null,timezone:'UTC',priority:0,parent:id});
  await call({action:'taskSave',id,title:'Проверка повторения',description:'',day:null,time:null,timezone:'UTC',priority:0,parent:child},409);
  await call({action:'taskState',id,state:'archive'});
  expect(await (await request.get('/archive')).text()).toContain('/tasks/'+id);
  await call({action:'taskState',id,state:'trash'});
  expect((await request.get('/api/knowledge?kind=task&id='+id+'&archive=1')).status()).toBe(404);
  await call({action:'taskState',id,state:'active'});
  expect((await (await request.get('/api/knowledge?kind=task&id='+id+'&archive=1')).json()).objects[0].state).toBe('archive');
});

test('миграции 007 и 008 с базы 03.2.1 сохраняют данные и допускают откат', () => {
  const dir=mkdtempSync(join(tmpdir(),'intra-stage04-restore-'));
  const priorDb=process.env.INTRA_DB;
  const priorMigrations=process.env.INTRA_MIGRATIONS;
  try {
    const path=join(dir,'migrations');
    mkdirSync(path);
    process.env.INTRA_MIGRATIONS=path;
    process.env.INTRA_DB=join(dir,'live.sqlite');
    for (const file of readdirSync('migrations').filter((file) => file < '007')) copyFileSync(join('migrations',file),join(path,file));
    const before=openDatabase();
    before.exec(`INSERT INTO owner VALUES(1,'old-hash');
      INSERT INTO entry(id,section_id,title,position,created_at,updated_at) VALUES('original','notes','Старая запись',1,12,12);
      INSERT INTO entry_version(entry_id,title,document,plain,saved_at) SELECT id,title,document,plain,13 FROM entry WHERE id='original';
      INSERT INTO entry(id,section_id,title,position,created_at,updated_at) VALUES('linked','notes','Связанная запись',2,14,14);
      INSERT INTO entry_link VALUES('linked','original');
      INSERT INTO knowledge_connection VALUES('entry','linked','entry','original','semantic');
      INSERT INTO attachment VALUES('file','original.jpg','image/jpeg','image',42,NULL);
      INSERT INTO entry_attachment VALUES('original','file');
      INSERT INTO version_attachment VALUES(1,'file');`);
    const tables = ['owner','section','entry','entry_version','entry_link','knowledge_object',
      'knowledge_connection','attachment','entry_attachment','version_attachment'];
    const columns = tables.map((table) => before.prepare('SELECT * FROM '+table).columns().map(({name}) => name).join(','));
    const snapshot = (db: ReturnType<typeof openDatabase>) => tables.map((table,i) =>
      db.prepare('SELECT '+columns[i]+' FROM '+table+' ORDER BY 1, 2').all());
    const expected = snapshot(before);
    before.close();
    const backup=spawnSync(process.execPath,['deploy/sqlite.mjs','backup']);
    expect(backup.status).toBe(0);
    process.env.INTRA_DB=join(dir,'restored.sqlite');
    expect(spawnSync(process.execPath,['deploy/sqlite.mjs','restore'],{input:backup.stdout}).status).toBe(0);
    const migrations = ['007-knowledge-foundation.sql','008-stage04.sql'];
    for (const migration of migrations) copyFileSync(join('migrations',migration),join(path,migration));
    const migrated=openDatabase();
    expect(snapshot(migrated)).toEqual(expected);
    expect(migrated.prepare("SELECT name FROM migration WHERE name >= '007' ORDER BY rowid").all())
      .toEqual(migrations.map((name) => ({name})));
    expect(migrated.prepare("SELECT id,title FROM entry WHERE id='original'").get()).toEqual({id:'original',title:'Старая запись'});
    expect(migrated.prepare('SELECT * FROM version_attachment').all()).toEqual([{version_id:1,attachment_id:'file'}]);
    expect(migrated.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(migrated.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
    migrated.exec("UPDATE section SET visibility='hidden' WHERE id='other'");
    migrated.exec("INSERT INTO task(id,title,timezone,created_at,updated_at) VALUES('survivor','Сохранённая задача','UTC',20,20)");
    const upgradedExpected = snapshot(migrated);
    migrated.close();
    const upgraded = spawnSync(process.execPath,['deploy/sqlite.mjs','backup']);
    expect(upgraded.status).toBe(0);
    process.env.INTRA_DB=join(dir,'upgraded.sqlite');
    expect(spawnSync(process.execPath,['deploy/sqlite.mjs','restore'],{input:upgraded.stdout}).status).toBe(0);
    const restored=openDatabase();
    expect(restored.prepare("SELECT visibility FROM section WHERE id='other'").get()?.visibility).toBe('hidden');
    expect(restored.prepare("SELECT object_id FROM knowledge_object WHERE kind='task'").get()?.object_id).toBe('survivor');
    expect(restored.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(snapshot(restored)).toEqual(upgradedExpected);
    restored.close();
    process.env.INTRA_DB=join(dir,'restored.sqlite');
    expect(spawnSync(process.execPath,['deploy/sqlite.mjs','restore'],{input:backup.stdout}).status).toBe(0);
    for (const migration of migrations) rmSync(join(path,migration));
    const rolledBack=openDatabase();
    expect(snapshot(rolledBack)).toEqual(expected);
    expect(rolledBack.prepare("SELECT name FROM migration WHERE name >= '007'").all()).toEqual([]);
    expect(rolledBack.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
    rolledBack.close();
  } finally {
    if (priorDb === undefined) delete process.env.INTRA_DB; else process.env.INTRA_DB=priorDb;
    if (priorMigrations === undefined) delete process.env.INTRA_MIGRATIONS; else process.env.INTRA_MIGRATIONS=priorMigrations;
    rmSync(dir,{recursive:true,force:true});
  }
});
