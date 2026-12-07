import { test,expect } from '@playwright/test';
import { readFileSync,mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

for (const width of [360,393,412]) {
  test('Научная база, импорт и обезличенный предпросмотр · '+width,async ({page})=>{
    await page.setViewportSize({width,height:850});
    const {password,database}=JSON.parse(readFileSync('test-results/server.json','utf8'));
    await page.request.post('/login',{headers:{origin:'http://localhost:4173'},form:{password}});
    const fixture=new DatabaseSync(database);
    fixture.prepare(`INSERT OR IGNORE INTO vector_science_source(id,title,authors,year,venue,kind,url,registry,access,excerpt,verified_at)
      VALUES(?,?,?,2024,?,?,?,?,?,?,?)`).run('a'.repeat(64),'Синтетический пример · интервальное обучение',
      'Тестовая запись','Учебные данные','Обзор','https://example.org/','Синтетический реестр','abstract',
      'Синтетическая аннотация для проверки мобильной читабельности.',Date.now());
    fixture.close();
    await page.goto('/vector/research?view=library');
    await expect(page.getByText('Синтетический пример · интервальное обучение')).toBeVisible();
    await expect(page.getByRole('heading',{name:'Научная база'})).toBeVisible();
    const screenshots=process.env.INTRA_RESEARCH_SCREENS;
    if (screenshots) {
      mkdirSync(screenshots,{recursive:true});
      await page.screenshot({path:join(screenshots,'science-'+width+'.png'),fullPage:true});
    }
    await page.getByRole('navigation',{name:'Исследования Вектора'}).getByRole('link',{name:'Исследования'}).click();
    await page.getByText('Импортировать внешнее исследование').click();
    await page.getByLabel('Вопрос',{exact:true}).fill('Синтетический вопрос о практиках обучения');
    await page.getByLabel('Происхождение').fill('Демонстрационный импорт');
    await page.getByLabel('Результат',{exact:true}).fill('Синтетический результат. Проверка навыка требует повторного замера.');
    await page.getByRole('button',{name:'Сохранить для проверки'}).click();
    await expect(page.getByText('Ожидает проверки.',{exact:false}).first()).toBeVisible();
    await page.getByText('Передать контекст',{exact:true}).click();
    await page.getByRole('button',{name:'Предпросмотр'}).click();
    await expect(page.getByLabel('Предпросмотр контекста')).toHaveValue(/"redacted": true/);
    await expect(page.getByLabel('Предпросмотр контекста')).not.toHaveValue(/повторного замера/);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (screenshots) await page.screenshot({path:join(screenshots,'research-'+width+'.png'),fullPage:true});
  });
}
