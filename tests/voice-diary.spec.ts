import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {readFileSync,mkdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';

test('голосовой черновик переживает сбой отправки и открытие редактора заново',async({page})=>{
  const {password,database}=JSON.parse(readFileSync('test-results/server.json','utf8'));
  const entry=randomUUID(),now=Date.now();
  const sqlite=new DatabaseSync(database);
  sqlite.prepare("INSERT INTO entry(id,section_id,title,position,created_at,updated_at) VALUES(?,'notes',?,1,?,?)")
    .run(entry,'Синтетический голосовой черновик',now,now);
  sqlite.close();
  await page.setViewportSize({width:393,height:850});
  await page.addInitScript(()=>{
    if(!navigator.mediaDevices)return;
    navigator.mediaDevices.getUserMedia=async ()=>{
      const context=new AudioContext(), oscillator=context.createOscillator(), destination=context.createMediaStreamDestination();
      oscillator.connect(destination);oscillator.start();
      await context.resume();
      return destination.stream;
    };
  });
  const uploads:string[]=[];
  await page.route('**/api/voice?**',async(route)=>{
    if(route.request().method()==='GET')await route.fulfill({json:{enabled:true,jobs:[]}});
    else {
      uploads.push(route.request().headers()['x-intra-voice-id']);
      await route.fulfill({status:503,json:{message:'Синтетический сбой отправки.'}});
    }
  });
  await page.request.post('/login',{headers:{origin:'http://localhost:4173'},form:{password}});
  const path='/entry/'+entry+'?edit=1';
  await page.goto(path);
  const open=async()=>{await page.getByRole('button',{name:'Добавить вложение'}).click();await page.getByRole('dialog',{name:'Источник вложения'}).getByRole('button',{name:'Голосовой дневник'}).click();};
  await open();
  await page.getByLabel('Отправить запись в Yandex SpeechKit для распознавания').check();
  await page.getByRole('button',{name:'Начать запись'}).click();
  await expect(page.getByRole('meter',{name:'Уровень звука'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Готово'})).toBeDisabled();
  await page.getByRole('button',{name:'Пауза'}).click();
  await page.getByRole('button',{name:'Продолжить'}).click();
  await expect(page.getByText(/Запись · 0:0[1-9]/)).toBeVisible({timeout:5000});
  await page.getByRole('button',{name:'Завершить'}).click();
  await expect(page.getByText('Синтетический сбой отправки.')).toBeVisible();
  expect(uploads[0]).toMatch(/^[a-f0-9-]{36}$/);
  await page.reload();
  await open();
  await expect(page.getByText('Аудио ещё в редакторе.')).toBeVisible();
  await page.getByLabel('Разрешить отправку восстановленной записи').check();
  await page.getByRole('button',{name:'Повторить отправку'}).click();
  await expect(page.getByText('Синтетический сбой отправки.')).toBeVisible();
  expect(uploads).toEqual([uploads[0],uploads[0]]);
  await expect(page.getByRole('textbox',{name:'Заголовок записи'})).toHaveCSS('text-overflow','ellipsis');
  if(process.env.INTRA_EDITION_SCREENS){
    mkdirSync(process.env.INTRA_EDITION_SCREENS,{recursive:true});
    await page.screenshot({path:join(process.env.INTRA_EDITION_SCREENS,'voice-diary.png'),fullPage:true});
  }
});
