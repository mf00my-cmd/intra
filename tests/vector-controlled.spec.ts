import { test, expect } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { db,resetDatabaseForTests } from '../src/lib/server/db';
import { mutate } from '../src/lib/server/library';
import { setPolicy,contextPreview } from '../src/lib/server/vector/context';
import { enqueue, previewJob, processVectorJob, resumeJob } from '../src/lib/server/vector/engine';
import { priorUnderstanding } from '../src/lib/server/vector/initiatives';
import { feed, memoryIndex, jobReadout, memoryDetail } from '../src/lib/server/vector/memory';
import type { AiProvider } from '../src/lib/server/vector/provider';

test.use({launchOptions:{executablePath:process.env.INTRA_CHROMIUM,args:['--disable-dev-shm-usage','--no-first-run']}});

test('controlled trial: one job, deferred memory, daily budget and source quota',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'intra-controlled-test-'));
  const saved={...process.env};
  try {
    Object.assign(process.env,{INTRA_DB:join(directory,'db.sqlite'),INTRA_VECTOR_ENDPOINT:'https://mock.invalid/v1/chat/completions',
      INTRA_VECTOR_KEY:'fake',INTRA_VECTOR_MODEL:'fake',INTRA_VECTOR_INPUT_RUB_PER_MILLION:'0',
      INTRA_VECTOR_OUTPUT_RUB_PER_MILLION:'0',INTRA_VECTOR_MONTHLY_RUB:'500',INTRA_VECTOR_MONTHLY_REQUESTS:'50',INTRA_VECTOR_CONTROLLED:'1'});
    resetDatabaseForTests();
    const database=db();
    database.exec('UPDATE vector_settings SET external=1,paused=1');
    expect(database.prepare('SELECT * FROM vector_control_trial').all()).toHaveLength(0);
    database.prepare('INSERT INTO vector_control_trial VALUES(1,?)').run(Date.now()-1000);
    const quote='Поставщик перенёс дату подтверждения заказа.';
    const add=(name:string)=>{
      const entry=mutate({action:'create',section:'notes'});
      if (!('id' in entry) || !entry.id) throw new Error('Создание записи');
      const root={kind:'entry' as const,id:entry.id};
      mutate({action:'save',id:entry.id,revision:0,title:name,finish:true,
        document:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:quote}]}]}});
      setPolicy(root,'full');
      const spec={root,question:name,selected:[]};
      return {root,job:enqueue(spec,previewJob(spec).digest)};
    };
    const a=add('Поставка Альфа'), b=add('Поставка Бета');
    const isolated=contextPreview({root:a.root,question:'Поставка',selected:[],scope:'targeted'},12000);
    expect(isolated.fragments.map(f=>f.source)).toEqual([a.root]);
    const expanded=contextPreview({root:a.root,question:'Поставка',selected:[],scope:'expanded'},12000);
    expect(expanded.fragments.some(f=>f.source.id===b.root.id)).toBe(true);
    expect(expanded.fragments.every(f=>Boolean(f.reason))).toBe(true);
    const evidence={key:'S1',quote,role:'basis'};
    const statement={title:'Изменился срок подтверждения',summary:'Дату подтверждения перенесли.',origin:'direct',evidence:[evidence]};
    const candidate={...statement,kind:'hypothesis',strength:'tentative',relation:'unknown',
      grounds:'Отложенное подтверждение',alternatives:'Временная задержка',limitations:'Одно свидетельство',
      verification:'Получить письменное подтверждение'};
    const calls:string[]=[];
    const provider:AiProvider={async complete({role}){
      calls.push(role);
      return {usage:{input:1,output:1},content:role==='extract'?{observations:[statement]}:role==='analyse'?{results:[
        {...candidate,title:'Под риском дата согласования'},
        {...candidate,title:'Недостоверный вывод'}]}:{reviews:[
        {index:0,accept:false,defer:true,limitations:'Недостаточно данных',against:[]},
        {index:1,accept:false,defer:false,limitations:'Необоснованно',against:[]}]}};
    }};
    await processVectorJob(provider);
    expect(calls).toEqual([]);
    // The creation of b may change a's context. Re-preview the selected job explicitly.
    const spec={root:a.root,question:'Проверка Альфа',selected:[]};
    const selected=enqueue(spec,previewJob(spec).digest);
    await processVectorJob(provider,Date.now(),undefined,selected.id);
    expect(database.prepare('SELECT state FROM vector_job WHERE id=?').get(selected.id)?.state).toBe('done');
    expect(database.prepare('SELECT state FROM vector_job WHERE id=?').get(b.job.id)?.state).toBe('queued');
    expect(database.prepare('SELECT paused FROM vector_settings WHERE id=1').get()?.paused).toBe(1);
    expect(database.prepare("SELECT publication FROM vector_item WHERE title='Под риском дата согласования'").get()?.publication).toBe(0);
    expect(database.prepare("SELECT id FROM vector_item WHERE title='Недостоверный вывод'").get()).toBeUndefined();
    expect(priorUnderstanding([a.root],Date.now()+1000)).toContainEqual(expect.objectContaining({hypothesisStatus:'unconfirmed'}));
    expect(feed('new',1).items).toHaveLength(0);
    const report=jobReadout(selected.id)!;
    expect(report.total).toBeGreaterThan(0);
    expect(report.results.items).toContainEqual(expect.objectContaining({hypothesisStatus:'unconfirmed',publication:'memory'}));
    expect(report.usage.map(row=>row.role).sort()).toEqual(['analyse','critique','extract']);
    expect(jobReadout(b.job.id)?.total).toBe(0);
    expect(memoryIndex(1,'','hypotheses').items).toContainEqual(expect.objectContaining({title:'Под риском дата согласования'}));
    const hypothesis=report.results.items.find(item=>item.hypothesisStatus==='unconfirmed')!;
    expect(memoryDetail(hypothesis.id,hypothesis.version).evidence.some(e=>e.quote===quote)).toBe(true);
    expect(memoryIndex(1,'Под риском').items.some(item=>item.id===hypothesis.id)).toBe(true);
    expect(memoryIndex(1,'несуществующий запрос').items).toHaveLength(0);
    expect(jobReadout('unknown')).toBeNull();
    expect(memoryIndex(1,'ПОД РИСКОМ').items.some(item=>item.id===hypothesis.id)).toBe(true);
    setPolicy(a.root,'closed');
    const hidden=memoryDetail(hypothesis.id,hypothesis.version);
    expect(hidden.unavailable).toBe(true);
    expect(hidden.payload).toEqual({});
    expect(hidden.evidence).toEqual([]);
    expect(hidden.related).toEqual([]);
    expect(memoryIndex(1,'Под риском').items).toHaveLength(0);
    expect(jobReadout(selected.id)?.results.items.find(item=>item.id===hypothesis.id)).toMatchObject({title:'Источник недоступен',summary:'',unavailable:true,evidence:0});
    setPolicy(a.root,'masked');
    expect(memoryDetail(hypothesis.id,hypothesis.version).unavailable).toBe(true);
    setPolicy(a.root,'full');
    expect(memoryDetail(hypothesis.id,hypothesis.version).unavailable).toBe(false);
    const count=calls.length;
    const c=add('Гамма');
    database.prepare("INSERT INTO vector_usage(at,job_id,role,model,status,charged_micro) VALUES(?,NULL,'extract','fake','reserved',20000001)").run(Date.now());
    await processVectorJob(provider,Date.now(),undefined,c.job.id);
    expect(calls.length).toBe(count);
    expect(database.prepare('SELECT state,error FROM vector_job WHERE id=?').get(c.job.id)).toEqual({state:'blocked',error:'budget'});
    // Reset only synthetic charges in this isolated test DB, then test the fourth source.
    database.prepare("DELETE FROM vector_usage WHERE job_id IS NULL AND status='reserved'").run();
    const day=new Date();day.setUTCHours(0,0,0,0);
    for(const id of [a.root.id,b.root.id,c.root.id]) database.prepare('INSERT OR IGNORE INTO vector_control_daily_source(day,source_id) VALUES(?,?)').run(day.getTime(),id);
    const d=add('Дельта');
    await processVectorJob(provider,Date.now(),undefined,d.job.id);
    expect(calls.length).toBe(count);
    expect(database.prepare('SELECT state,error FROM vector_job WHERE id=?').get(d.job.id)).toEqual({state:'blocked',error:'budget'});
    // Accumulated trial spending from a prior UTC day must also block.
    database.prepare('UPDATE vector_control_trial SET started_at=? WHERE id=1').run(day.getTime()-86400000);
    database.prepare("INSERT INTO vector_usage(at,job_id,role,model,status,charged_micro) VALUES(?,NULL,'extract','fake','reserved',500000001)").run(day.getTime()-1000);
    // Adding the fourth entry can change the earlier approved context.
    // Use a freshly approved digest to reach the financial guard, not the context guard.
    const trialSpec={root:c.root,question:'Проверка месячного бюджета',selected:[]};
    const trialJob=enqueue(trialSpec,previewJob(trialSpec).digest);
    await processVectorJob(provider,Date.now(),undefined,trialJob.id);
    expect(calls.length).toBe(count);
    expect(database.prepare('SELECT state,error FROM vector_job WHERE id=?').get(trialJob.id)).toEqual({state:'blocked',error:'budget'});
    expect(database.prepare('SELECT paused FROM vector_settings WHERE id=1').get()?.paused).toBe(1);
  } finally {
    for (const key of Object.keys(process.env)) if (saved[key]===undefined) delete process.env[key];
    Object.assign(process.env,saved);
    resetDatabaseForTests();
    rmSync(directory,{recursive:true,force:true});
  }
});
