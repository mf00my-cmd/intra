import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {readFileSync,mkdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';

for(const width of [360,393,412])test('единая лента и архив после учёта · '+width,async({page})=>{
  await page.setViewportSize({width,height:850});
  const {password,database}=JSON.parse(readFileSync('test-results/server.json','utf8'));
  await page.request.post('/login',{headers:{origin:'http://localhost:4173'},form:{password}});
  const sqlite=new DatabaseSync(database,{timeout:5000}),current=randomUUID(),old=randomUUID(),at=Date.now();
  sqlite.prepare(`INSERT INTO vector_item(id,kind,origin,title,state,created_at,updated_at,publication,edition)
    VALUES(?,'risk','ai',?,'new',?,?,1,?)`).run(current,'Синтетический риск · '+width,at,at,1);
  sqlite.prepare(`INSERT INTO vector_item(id,kind,origin,title,state,created_at,updated_at,publication,edition)
    VALUES(?,'risk','ai',?,'new',?,?,1,?)`).run(old,'Синтетическая старая карточка · '+width,at,at,0);
  const version=sqlite.prepare('INSERT INTO vector_version(item_id,at,payload) VALUES(?,?,?)');
  version.run(current,at,JSON.stringify({subject:'Синтетический проект',summary:'Даты двух важных действий расходятся.',
    narrative:'Точка принятия решения наступит раньше ожидаемых данных.',significance:'Пересмотр срока ещё возможен.',importance:'elevated'}));
  version.run(old,at,JSON.stringify({summary:'Содержимое предыдущей версии.'}));sqlite.close();
  await page.goto('/');
  const attention=page.locator('.home-tile[href="/vector"]');
  await expect(attention).toHaveClass(/vector-attention/);
  await expect(attention).toContainText('Требует внимания');
  if(width===393 && process.env.INTRA_EDITION_SCREENS){mkdirSync(process.env.INTRA_EDITION_SCREENS,{recursive:true});await page.screenshot({path:join(process.env.INTRA_EDITION_SCREENS,'home-attention.png'),scale:'css'});}
  await page.goto('/vector');
  await expect(page.getByRole('link',{name:/Синтетический риск/})).toBeVisible();
  await expect(page.getByText('Синтетическая старая карточка · '+width)).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Ручной анализ'})).toHaveCount(0);
  await expect(page.getByText(/Повышенная важность/)).toBeVisible();
  if(width===393 && process.env.INTRA_EDITION_SCREENS){
    mkdirSync(process.env.INTRA_EDITION_SCREENS,{recursive:true});
    await page.screenshot({path:join(process.env.INTRA_EDITION_SCREENS,'vector-home.png'),fullPage:true});
  }
  await page.getByRole('link',{name:/Синтетический риск/}).click();
  await expect(page.getByText('Точка принятия решения наступит раньше ожидаемых данных.')).toBeVisible();
  if(width===393 && process.env.INTRA_EDITION_SCREENS)
    await page.screenshot({path:join(process.env.INTRA_EDITION_SCREENS,'vector-reader.png'),fullPage:true});
  await page.getByRole('button',{name:'Обратная связь'}).click();
  await page.getByLabel('Ваша интерпретация').fill('Мнение владельца для проверки.');
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(page.getByText('Интерпретация сохранена.')).toBeVisible();
  await page.getByRole('button',{name:'Учтено'}).click();
  await expect(page).toHaveURL(/\/vector$/);
  await expect(page.getByRole('link',{name:'Открытия',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:new RegExp('Синтетический риск · '+width)})).toHaveCount(0);
  await page.getByRole('button',{name:'Меню',exact:true}).click();
  if(width===393 && process.env.INTRA_EDITION_SCREENS) await page.screenshot({path:join(process.env.INTRA_EDITION_SCREENS,'vector-menu.png'),scale:'css'});
  await page.getByRole('dialog',{name:'Меню INTRA'}).getByRole('link',{name:'История работы',exact:true}).click();
  await expect(page).toHaveURL(/tab=history$/);
  await expect(page.getByText('Синтетический риск · '+width)).toBeVisible();
  await expect(page.getByText('Синтетическая старая карточка · '+width)).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
