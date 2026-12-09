import { test, expect } from '@playwright/test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { db } from '../src/lib/server/db';
import { mutate } from '../src/lib/server/library';
import { enqueue, processVectorJob, scheduleRevisit } from '../src/lib/server/vector/engine';
import { scheduleAutonomy } from '../src/lib/server/vector/autonomy';
import { nextSynthesis } from '../src/lib/server/vector/synthesis';
import { readVectorSource, synthesisQuestion } from '../src/lib/server/vector/context';
import { providerSettings, usageTotals, type AiProvider } from '../src/lib/server/vector/provider';
import { changeConnection } from '../src/lib/server/connections';

// A dedicated Playwright worker keeps the server module's SQLite singleton local to this suite.
test.use({launchOptions:{executablePath:process.env.INTRA_CHROMIUM,args:['--disable-dev-shm-usage']}});

const diary = [
  ['Маяк · редакция', 'Александр Ветров, редактор «Маяка», предложил перенести проверку макета на четверг. Команда согласилась.'],
  ['Маяк · встреча', 'Саша Ветров назвал себя редактором «Маяка» и попросил прислать список правок заранее.'],
  ['Маяк · противоречие', 'Ветров спокойно принял правки, когда получил список заранее. Это расходится с моим мнением, что он отвергает любую критику.'],
  ['Маяк · конфликт', 'Проверку перенесли второй раз, а типография ждёт утверждение в пятницу. Саша и координатор перестали отвечать друг другу напрямую.'],
  ['Маяк · срок', 'До четверга можно перенести слот типографии. Без подтверждения к четвергу пятничный выпуск рискует сорваться.'],
  ['Маяк · развязка', 'Резервный согласующий утвердил макет в среду. Пятничный выпуск вышел вовремя. Причиной задержки был доступ к файлу.'],
  ['Хор · репетиция', 'Александр Сомов ведёт репетицию хора и просит приходить за десять минут.'],
  ['Хор · афиша', 'Саша Сомов представился дирижёром хора и утвердил афишу.'],
  ['Обычный день · покупки', 'Купил хлеб по дороге домой.'],
  ['Обычный день · прогулка', 'Прошёл через парк. Погода была облачной.']
];

test('архивный синтез хранит профиль и прогноз с первичными цитатами и рисует мобильный профиль', async ({page})=>{
  test.setTimeout(360000);
  const live=process.env.INTRA_LIVE_SYNTHESIS==='1';
  const directory=mkdtempSync(join(tmpdir(),'intra-synthesis-'));
  const saved={...process.env};
  const fixturePath=join(directory,'db.sqlite');
  try {
    Object.assign(process.env,{INTRA_DB:fixturePath,INTRA_MEDIA_DIR:join(directory,'media'),
      INTRA_VECTOR_MONTHLY_REQUESTS:live ? '30' : '100000',INTRA_VECTOR_INPUT_BYTES:live ? '16000' : '12000',
      INTRA_VECTOR_OUTPUT_TOKENS:live ? '3000' : '1600'});
    if (!live) Object.assign(process.env,{INTRA_VECTOR_ENDPOINT:'https://mock.invalid/v1/chat/completions',
      INTRA_VECTOR_KEY:'test-only-not-a-real-key',INTRA_VECTOR_MODEL:'test-model',
      INTRA_VECTOR_INPUT_RUB_PER_MILLION:'0',INTRA_VECTOR_OUTPUT_RUB_PER_MILLION:'0',INTRA_VECTOR_MONTHLY_RUB:'0'});
    if (live) {
      expect(Number(saved.INTRA_VECTOR_MONTHLY_RUB)).toBeGreaterThan(0);
      expect(Number(saved.INTRA_VECTOR_MONTHLY_RUB)).toBeLessThanOrEqual(2000);
      expect(providerSettings().configured).toBe(true);
    } else expect(providerSettings().requests).toBe(100000);

    const database=db();
    database.prepare('UPDATE vector_settings SET automatic=1,external=1,autonomy_at=?').run(Date.now()+60000);
    const slots:number[]=[];
    const diagnostics:Parameters<NonNullable<Parameters<typeof processVectorJob>[2]>>[0][]=[];
    const diagnose=(event:typeof diagnostics[number])=>diagnostics.push(event);
    if (live) process.env.INTRA_VECTOR_ADAPTIVE_REASONING='1';
    const publish={novelty:3,significance:3,timeliness:3,evidence:3,actionability:3};
    const provider:AiProvider={async complete({role,data}) {
      const input=data as {sources:{key:string;content:string}[];question?:string;memory?:{id:string;kind:string;title:string;sections?:unknown[]}[];proposed?:{kind:string}[];priorForecasts?:{version:number}[]};
      const refs = (needle:string,role='support') => {
        const source=input.sources.find(({content})=>content.includes(needle));
        return source ? [{key:source.key,quote:needle,role}] : [];
      };
      if (role==='extract') {
        const original=input.sources[0];
        return {content:{observations:original?.content.trim() ? [{title:original.content.slice(0,55),
          summary:original.content,origin:'direct',evidence:[{key:original.key,quote:original.content.slice(0,120),role:'basis'}]}] : []}};
      }
      if (role==='critique') return {content:{reviews:input.proposed?.map(({kind},index)=>({
        index,accept:true,limitations:'Вывод ограничен доступными записями.',against:[],value:publish,cluster:'маяк: '+kind,
        editorial:{action:kind==='profile'||kind==='conclusion'?'memory':'new',reason:'Синтез первичных свидетельств'},revisitDays:2,
        ...(kind==='conclusion' && input.priorForecasts?.[0] ?
          {outcome:{version:input.priorForecasts[0].version,status:'mixed'}} : {})
      }))}};
      const result = (kind:string,title:string,evidence:unknown[],summary:string) => ({
        kind,title,summary,origin:'inference',occurred:null,evidence,strength:'tentative',relation:'unknown',
        grounds:'Последовательность решений в журнале.',alternatives:'Временный сбой доступа.',
        limitations:'Мало наблюдений вне проекта.',verification:'Проверить дату выхода выпуска.'
      });
      const first=refs('Александр Ветров, редактор «Маяка»');
      const alias=refs('Саша Ветров назвал себя редактором');
      const against=refs('Ветров спокойно принял правки','against');
      const choir=refs('Александр Сомов ведёт репетицию');
      const choirAlias=refs('Саша Сомов представился дирижёром');
      const conflict=refs('координатор перестали отвечать друг другу напрямую');
      const signal=refs('До четверга можно перенести слот типографии');
      const outcome=refs('Пятничный выпуск вышел вовремя');
      if (input.question?.startsWith('Проверь, появились') && outcome.length && input.sources.some(({content})=>content.includes('слот типографии'))) return {content:{results:[
        {...result('conclusion','Сверка выпуска',outcome,'Выпуск состоялся после вмешательства резервного согласующего.'),
          alternatives:'Риск был условным. Резервный согласующий изменил условия.'}
      ]}};
      if (!input.memory?.length) return {content:{results:[]}};
      slots.push(input.memory.length);
      const results=[];
      const update=refs('Ветров попросил разделить проверку фактов и правки стиля');
      const oldProfile=input.memory.find(({kind,title})=>kind==='profile' && title==='Александр Ветров');
      if (first.length && alias.length && update.length && oldProfile?.sections?.length) {
        return {content:{results:[{...result('profile','Александр Ветров',[...first,...alias,...update],
          'Редактор охотнее обсуждает правки, если фактическую проверку согласовать отдельно.'),
          profile:{type:'person',identity:'редактор проекта Маяк',aliases:['Саша Ветров','Александр Петрович'],prior:oldProfile.id},
          sections:[{heading:'Мотивация и ценности',text:'Возможно, ему важно разделять точность и редакционные решения.',basis:'observation'}]}]}};
      }
      if (first.length && alias.length) results.push({...result('profile','Александр Ветров',[...first,...alias,...against],
        'Редактор «Маяка» принимает правки, когда получает их заранее. Мотивы остаются неопределёнными.'),
        profile:{type:'person',identity:'редактор проекта Маяк',aliases:['Саша Ветров']},
        sections:[{heading:'Стратегии взаимодействия',text:'Отправлять список правок до созвона и письменно уточнять срок.',basis:'inference'}]});
      if (choir.length && choirAlias.length) results.push({...result('profile','Александр Сомов',[...choir,...choirAlias],
        'Дирижёр ведёт репетиции и согласует афишу. Предпочтения за пределами хора неизвестны.'),
        profile:{type:'person',identity:'дирижёр местного хора',aliases:['Саша Сомов']}});
      if (conflict.length && signal.length) results.push({...result('forecast','Риск переноса выпуска',[...conflict,...signal],
        'Если согласование не закроется к четвергу, пятничный выпуск под угрозой.'),
        subject:'Типография проекта «Маяк»',significance:'Резервный согласующий или перенос слота ещё доступны.',
        narrative:'Два переноса проверки и разрыв прямой коммуникации совпали с приближением срока типографии.',
        horizon:'До пятницы',conditions:'К четвергу отсутствует подтверждение.',scenarios:[
          {path:'Выпуск переносится',signal:'Нет подтверждения к четвергу',window:'До четверга'},
          {path:'Выпуск по плану',signal:'Резервный согласующий подтверждает макет',window:'До четверга'}]});
      return {content:{results}};
    }};

    const save = ([title,text]:string[])=>{
      const entry=mutate({action:'create',section:'notes'});
      if (!('id' in entry) || !entry.id) throw new Error('Создание синтетической записи');
      mutate({action:'save',id:entry.id,revision:0,title,finish:true,
        document:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text}]}]}});
      return {kind:'entry' as const,id:entry.id};
    };
    const refs=diary.filter((_,index)=>index!==5).map(save);
    for (const [left,right] of [[0,1],[0,2],[0,3],[3,4],[5,6],[7,8]])
      changeConnection(refs[left],refs[right],'semantic',true);
    async function run(limit:number) {
      for (let index=0;index<limit;index++) {
        let queued=false;
        nextSynthesis((spec,seed)=>{enqueue(spec,'',true,false,true,seed);queued=true;});
        if (!queued) break;
        await processVectorJob(live ? undefined : provider,Date.now(),diagnose);
      }
    }
    if (live) {
      // One real extraction plus reusable, exact observations for the other notes.
      const real=refs[0];
      enqueue({root:real,question:'',selected:[{source:real,start:0,length:200}]},'',true,true,true);
      await processVectorJob(undefined,Date.now(),diagnose);
      for (const ref of refs.slice(1)) {
        const original=readVectorSource(ref,true)!;
        const id='fixture-'+ref.id;
        database.prepare(`INSERT INTO vector_item(id,kind,origin,title,state,created_at,updated_at,publication)
          VALUES(?,'observation','ai',?,'new',?,?,0)`).run(id,original.title,original.time,original.time);
        const version=database.prepare('INSERT INTO vector_version(item_id,at,payload) VALUES(?,?,?)').run(
          id,original.time,JSON.stringify({title:original.title,summary:original.text})).lastInsertRowid;
        database.prepare("INSERT INTO vector_dependency VALUES(?,'entry',?,?)").run(version,ref.id,original.stamp);
        database.prepare("INSERT INTO vector_evidence VALUES(?,?,'entry',?,NULL,0,?,'basis')")
          .run(id,version,ref.id,original.text.length);
      }
      // Cover each scenario once, independently of UUID order and unrelated diary topics.
      for (const [anchor,...related] of [[4,3,0,1,2],[5,6],[7,8]]) {
        if (database.prepare("SELECT 1 FROM vector_job WHERE state='blocked' LIMIT 1").get()) break;
        const root=refs[anchor];
        const seed=database.prepare(`SELECT max(result_version) id FROM vector_evidence
          WHERE source_kind='entry' AND source_id=?`).get(root.id)?.id;
        if (!seed) throw new Error('В синтетическом архиве нет опорного наблюдения.');
        const selected=[root,...related.map((index)=>refs[index])].map((source)=>({source,start:0,length:200}));
        enqueue({root,question:synthesisQuestion,selected},'',true,false,true,Number(seed));
        await processVectorJob(undefined,Date.now(),diagnose);
      }
    } else {
      for (let index=0;index<16;index++) {
        let queued=false;
        scheduleAutonomy(true,(spec,baseline)=>{enqueue(spec,'',true,baseline,true);queued=true;});
        if (!queued) break;
        await processVectorJob(provider,Date.now(),diagnose);
      }
      expect(database.prepare('SELECT baseline_done FROM vector_scan').get()?.baseline_done).toBe(1);
      expect(database.prepare('SELECT count(*) n FROM vector_study').get()?.n).toBe(0);
      expect(database.prepare("SELECT count(*) n FROM vector_usage WHERE role!='extract'").get()?.n).toBe(0);
      await run(9);
    }
    const before=database.prepare(`SELECT i.id,i.kind,i.edition,v.id version,v.payload FROM vector_item i
      JOIN vector_version v ON v.id=coalesce((SELECT version_id FROM vector_revisit WHERE item_id=i.id AND i.kind='forecast'),
        (SELECT max(id) FROM vector_version WHERE item_id=i.id))
      WHERE i.kind IN ('forecast','profile') ORDER BY v.id`).all();
    const later=save(diary[5]);
    changeConnection(later,refs[4],'semantic',true);
    database.exec('UPDATE vector_revisit SET due=0');
    scheduleRevisit();
    await processVectorJob(live ? undefined : provider,Date.now(),diagnose);
    const after=database.prepare(`SELECT i.id,i.kind,i.edition,v.id version,v.payload FROM vector_item i
      JOIN vector_version v ON v.item_id=i.id WHERE i.kind!='observation' ORDER BY v.id`).all();
    if (live) {
      const report=process.env.INTRA_LIVE_REPORT;
      if (!report) throw new Error('Задайте INTRA_LIVE_REPORT вне рабочего дерева.');
      const jobs=database.prepare('SELECT state,stage,error,count(*) n FROM vector_job GROUP BY state,stage,error').all();
      const names=before.filter(({kind})=>kind==='profile').map(({payload})=>JSON.parse(String(payload)).title);
      const forecast=before.find(({kind,edition})=>kind==='forecast' && edition===1);
      const checks={modelExtraction:Boolean(database.prepare(`SELECT 1 FROM vector_evidence e JOIN vector_version v ON v.id=e.result_version
          JOIN vector_job j ON j.id=v.job_id WHERE j.baseline=1 AND e.source_id=?`).get(refs[0].id)),
        names:names.includes('Александр Ветров') && names.includes('Александр Сомов'),
        forecast:Boolean(forecast),forecastReview:Boolean(forecast && database.prepare(
          'SELECT 1 FROM vector_forecast_review WHERE version_id=?').get(forecast.version)),
        quiet:!database.prepare(`SELECT 1 FROM vector_item i JOIN vector_version v ON v.item_id=i.id
          JOIN vector_synthesis s ON s.job_id=v.job_id JOIN vector_job j ON j.id=s.job_id
          WHERE i.publication=1 AND j.root_id=?`).get(refs[7].id)};
      const outcome=diagnostics.some(({code})=>code==='budget') ? 'budget_incomplete' :
        jobs.some(({state})=>state!=='done') ? 'pipeline_error' :
        Object.values(checks).every(Boolean) ? 'passed' : 'criteria_failed';
      writeFileSync(report,JSON.stringify({outcome,checks,before,after,usage:usageTotals(),jobs,diagnostics,
        usageByRole:database.prepare('SELECT role,status,count(*) requests,sum(charged_micro) charged_micro FROM vector_usage GROUP BY role,status').all()},
        null,2),{flag:'wx',mode:0o600});
      expect(outcome).toBe('passed');
      return;
    }
    const update=save(['Маяк · редакция и обратная связь','Александр Ветров попросил разделить проверку фактов и правки стиля. Согласовал оба списка по отдельности.']);
    changeConnection(update,refs[0],'semantic',true);
    changeConnection(update,refs[1],'semantic',true);
    enqueue({root:update,question:'',selected:[{source:update,start:0,length:220}]},'',true,true,true);
    await processVectorJob(provider);
    await run(9);
    expect(slots.length).toBeGreaterThan(0);
    const profiles=before.filter(({kind})=>kind==='profile');
    expect(profiles.map(({payload})=>JSON.parse(String(payload)).title).sort()).toEqual(['Александр Ветров','Александр Сомов']);
    const profile=profiles.find(({payload})=>JSON.parse(String(payload)).title==='Александр Ветров')!;
    expect(database.prepare("SELECT count(*) n FROM vector_evidence WHERE result_version=? AND role='against'").get(profile.version)?.n).toBeGreaterThan(0);
    expect(database.prepare("SELECT count(*) n FROM vector_item WHERE publication=1 AND title LIKE '%Обычный день%'").get()?.n).toBe(0);
    const updated=database.prepare('SELECT payload FROM vector_version WHERE item_id=? ORDER BY id DESC LIMIT 1').get(profile.id);
    expect(JSON.parse(String(updated?.payload))).toMatchObject({
      summary:expect.stringContaining('фактическую проверку'),
      aliases:['Саша Ветров'],sections:[{heading:'Мотивация и ценности',basis:'inference'}]
    });
    const forecast=before.find(({kind,edition})=>kind==='forecast' && edition===1)!;
    expect(profile).toBeTruthy();
    expect(forecast).toBeTruthy();
    expect(after.find(({version})=>version===forecast.version)?.payload).toBe(forecast.payload);
    expect(database.prepare('SELECT outcome FROM vector_forecast_review WHERE version_id=?').get(forecast.version)?.outcome).toBe('mixed');
    expect(database.prepare("SELECT count(*) n FROM vector_job WHERE state!='done'").get()?.n).toBe(0);
    const count=usageTotals().requests;
    await run(1);
    expect(usageTotals().requests).toBe(count);

    const fixtures=JSON.parse(readFileSync('test-results/server.json','utf8'));
    await page.request.post('/login',{headers:{origin:'http://localhost:4173'},form:{password:fixtures.password}});
    const { DatabaseSync } = await import('node:sqlite');
    const web=new DatabaseSync(fixtures.database,{timeout:5000});
    web.prepare(`INSERT INTO vector_item(id,kind,origin,title,state,created_at,updated_at,publication)
      VALUES(?,'profile','ai',?,'new',?,?,0)`).run(profile.id,'Александр Ветров',Date.now(),Date.now());
    const webVersion=web.prepare('INSERT INTO vector_version(item_id,at,payload) VALUES(?,?,?)')
      .run(profile.id,Date.now(),profile.payload).lastInsertRowid;
    web.prepare('ATTACH DATABASE ? AS fixture').run(fixturePath);
    const citations=web.prepare(`SELECT e.*,d.stamp FROM fixture.vector_evidence e JOIN fixture.vector_dependency d
      ON d.result_version=e.result_version AND d.source_kind=e.source_kind AND d.source_id=e.source_id
      WHERE e.result_version=? AND e.source_kind='entry'`).all(profile.version);
    for (const citation of citations) {
      web.prepare('INSERT OR IGNORE INTO entry SELECT * FROM fixture.entry WHERE id=?').run(citation.source_id);
      web.prepare("INSERT OR IGNORE INTO vector_policy VALUES('entry',?,'full')").run(citation.source_id);
      web.prepare("INSERT OR IGNORE INTO vector_dependency VALUES(?,'entry',?,?)").run(webVersion,citation.source_id,citation.stamp);
      const original=web.prepare(`INSERT INTO entry_version(entry_id,title,document,plain,saved_at)
        SELECT entry_id,title,document,plain,saved_at FROM fixture.entry_version WHERE id=?`).run(citation.entry_version_id);
      web.prepare("INSERT INTO vector_evidence VALUES(?,?,'entry',?,?,?,?,?)").run(citation.id,webVersion,citation.source_id,
        original.changes ? original.lastInsertRowid : null,citation.fragment_start,citation.fragment_end,citation.role);
    }
    web.close();
    for (const width of [360,393,412]) {
      await page.setViewportSize({width,height:850});
      await page.goto('/vector/item/'+profile.id);
      await expect(page.getByRole('heading',{name:'Александр Ветров',exact:true})).toBeVisible();
      await expect(page.getByRole('heading',{name:'Стратегии взаимодействия'})).toHaveCount(0);
      if (process.env.INTRA_PROFILE_SCREENS) {
        mkdirSync(process.env.INTRA_PROFILE_SCREENS,{recursive:true});
        await page.screenshot({path:join(process.env.INTRA_PROFILE_SCREENS,'profile-compact-'+width+'.png'),scale:'css'});
      }
      await page.getByRole('button',{name:'Подробности',exact:true}).click();
      const detail=page.getByRole('dialog',{name:'Подробности'});
      await expect(detail).toBeVisible();
      await expect(detail.getByRole('heading',{name:'Стратегии взаимодействия'})).toBeVisible();
      const evidence=page.locator('details#primary');
      await expect(evidence.locator('summary')).toContainText('Свидетельства');
      await expect(evidence).not.toHaveAttribute('open','');
      await evidence.locator('summary').click();
      await expect(evidence.locator('blockquote').first()).toBeVisible();
      await expect(evidence.locator('a').first()).toHaveAttribute('href',/\/entry\//);
      await expect(page.getByRole('heading',{name:'Научные основания'})).toHaveCount(0);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (process.env.INTRA_PROFILE_SCREENS) {
        mkdirSync(process.env.INTRA_PROFILE_SCREENS,{recursive:true});
        await page.screenshot({path:join(process.env.INTRA_PROFILE_SCREENS,'profile-'+width+'.png'),fullPage:true});
      }
      await detail.getByRole('button',{name:'Закрыть',exact:true}).click();
      await expect(detail).not.toBeVisible();
    }
  } finally {
    for (const key of Object.keys(process.env)) if (saved[key]===undefined) delete process.env[key];
    Object.assign(process.env,saved);
    rmSync(directory,{recursive:true,force:true});
  }
});
