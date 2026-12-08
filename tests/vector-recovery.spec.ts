import { test, expect } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { db,resetDatabaseForTests } from '../src/lib/server/db';
import { mutate } from '../src/lib/server/library';
import { setPolicy } from '../src/lib/server/vector/context';
import { enqueue, previewJob, processVectorJob, resumeJob } from '../src/lib/server/vector/engine';
import { feed } from '../src/lib/server/vector/memory';
import type { AiProvider } from '../src/lib/server/vector/provider';

test.use({launchOptions:{executablePath:process.env.INTRA_CHROMIUM,args:['--disable-dev-shm-usage','--no-first-run']}});

test('подтверждённое извлечение переживает отказ критика и повтор не оплачивает его заново',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'intra-recovery-test-'));
  const saved={...process.env};
  try {
    Object.assign(process.env,{INTRA_DB:join(directory,'db.sqlite'),INTRA_VECTOR_ENDPOINT:'https://mock.invalid/v1/chat/completions',
      INTRA_VECTOR_KEY:'synthetic-secret-marker',INTRA_VECTOR_MODEL:'fake',INTRA_VECTOR_INPUT_RUB_PER_MILLION:'0',
      INTRA_VECTOR_OUTPUT_RUB_PER_MILLION:'0',INTRA_VECTOR_MONTHLY_RUB:'0',INTRA_VECTOR_MONTHLY_REQUESTS:'50'});
    resetDatabaseForTests();
    const database=db();
    expect(database.prepare('PRAGMA database_list').all().find(row=>row.name==='main')?.file).toBe(process.env.INTRA_DB);
    database.exec('UPDATE vector_settings SET external=1');
    const entry=mutate({action:'create',section:'notes'});
    if (!('id' in entry) || !entry.id) throw new Error('Создание записи');
    const root={kind:'entry' as const,id:entry.id};
    const quote='Поставщик перенёс дату подтверждения заказа.';
    mutate({action:'save',id:entry.id,revision:0,title:'Тестовая поставка',finish:true,
      document:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:quote}]}]}});
    setPolicy(root,'full');
    const spec={root,question:'Сверь сроки',selected:[]};
    const job=enqueue(spec,previewJob(spec).digest);
    const evidence={key:'S1',quote,role:'basis'};
    const statement={title:'Изменился срок подтверждения',summary:'Дату подтверждения перенесли.',origin:'direct',evidence:[evidence]};
    const analysis={results:[{...statement,kind:'hypothesis',strength:'tentative',relation:'unknown',
      title:'Под риском дата согласования',grounds:'Отложенное подтверждение',alternatives:'Временная задержка',
      limitations:'Одно свидетельство',verification:'Получить письменное подтверждение',
      subject:'Поставка',significance:'Можно уточнить дату до согласования.',narrative:'Перенос подтверждения ограничивает время на согласование.'}]};
    let reviewsValid=false, badQuote=false;
    const calls:string[]=[];
    const provider:AiProvider={async complete({role,data}){
      calls.push(role);
      if (role==='extract') return {content:{observations:[{...statement,evidence:[{...evidence,quote:badQuote?'Несуществующая цитата':quote}]}]}};
      if (role==='analyse') {
        expect(data).toMatchObject({observations:[expect.objectContaining({sources:['S1']})]});
        return {content:analysis};
      }
      return {content:{reviews:reviewsValid ? [{index:0,accept:true,limitations:'Проверяемая гипотеза',against:[]}] : []}};
    }};
    process.env.INTRA_VECTOR_ENDPOINT='http://127.0.0.1:1';
    await processVectorJob(provider);
    expect(calls).toEqual([]);
    expect(database.prepare('SELECT state,attempts FROM vector_job WHERE id=?').get(job.id)).toEqual({state:'queued',attempts:0});
    process.env.INTRA_VECTOR_ENDPOINT='https://mock.invalid/v1/chat/completions';
    await processVectorJob(provider);
    const failed=database.prepare('SELECT state,error,extraction_checkpoint,diagnostics FROM vector_job WHERE id=?').get(job.id);
    expect(failed).toMatchObject({state:'failed',error:'response'});
    expect(JSON.parse(String(failed?.extraction_checkpoint)).versions).toHaveLength(1);
    expect(JSON.parse(String(failed?.diagnostics))).toContainEqual(expect.objectContaining({stage:'critique',code:'review_indexes'}));
    expect(database.prepare("SELECT count(*) n FROM vector_item WHERE kind='observation'").get()?.n).toBe(1);
    expect(feed('new',1).items).toHaveLength(0);
    calls.length=0;
    reviewsValid=true;
    resumeJob(job.id);
    await processVectorJob(provider);
    expect(calls).toEqual(['critique']);
    expect(database.prepare('SELECT state FROM vector_job WHERE id=?').get(job.id)?.state).toBe('done');
    expect(feed('new',1).items[0]?.title).toBe('Под риском дата согласования');

    badQuote=true;
    const wrong={...spec,question:'Проверка недостоверной цитаты'};
    const rejected=enqueue(wrong,previewJob(wrong).digest);
    await processVectorJob(provider);
    expect(database.prepare('SELECT state,error FROM vector_job WHERE id=?').get(rejected.id)).toEqual({state:'failed',error:'evidence'});
    const report=spawnSync(process.execPath,['deploy/vector-diagnostics.mjs'],{encoding:'utf8'});
    expect(report.status,report.stderr).toBe(0);
    const aggregate=JSON.parse(report.stdout);
    expect(aggregate).toMatchObject({sqlite:{quickCheck:true,foreignKeyViolations:0},feed:{n:1},
      sourceCounts:expect.arrayContaining([{kind:'entry',source_count:1,full_count:1,eligible_baseline:1}])});
    expect(report.stdout).not.toContain('synthetic-secret-marker');
    expect(report.stdout).not.toContain(quote);
  } finally {
    for (const key of Object.keys(process.env)) if (saved[key]===undefined) delete process.env[key];
    Object.assign(process.env,saved);
    resetDatabaseForTests();
    rmSync(directory,{recursive:true,force:true});
  }
});
