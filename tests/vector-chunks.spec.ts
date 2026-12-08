import {test,expect} from '@playwright/test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {textWindows,coveredLength} from '../src/lib/server/vector/chunks';
import {db,resetDatabaseForTests} from '../src/lib/server/db';
import {mutate} from '../src/lib/server/library';
import {setPolicy} from '../src/lib/server/vector/context';
import {enqueue,previewJob,processVectorJob,resumeJob} from '../src/lib/server/vector/engine';
import {jobReadout} from '../src/lib/server/vector/memory';
import {VectorFault,type AiProvider} from '../src/lib/server/vector/provider';

test('windows cover the entire text once in the union, with exact Unicode offsets',()=>{
 const text=('Абзац с наблюдением. Второе предложение. 🌿\n\n').repeat(220)+'Последний уникальный фрагмент.';
 const windows=textWindows(text);
 expect(windows.length).toBeGreaterThan(4);
 expect(coveredLength(windows)).toBe(text.length);
 expect(windows[0].start).toBe(0);
 expect(windows.at(-1)?.end).toBe(text.length);
 for(const [i,w] of windows.entries()){
   expect(w.end-w.start).toBeLessThanOrEqual(1600);
   expect(text.slice(w.start,w.end)).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
   if(i)expect(w.start).toBeLessThan(windows[i-1].end);
 }
});

test('controlled long entry resumes saved extraction with zero duplicate calls',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'intra-chunks-'));const env={...process.env};
 try{
   Object.assign(process.env,{INTRA_DB:join(folder,'data.sqlite'),INTRA_VECTOR_ENDPOINT:'https://mock.invalid/v1/chat/completions',
     INTRA_VECTOR_KEY:'fake',INTRA_VECTOR_MODEL:'fake',INTRA_VECTOR_INPUT_RUB_PER_MILLION:'0',INTRA_VECTOR_OUTPUT_RUB_PER_MILLION:'0',
     INTRA_VECTOR_MONTHLY_RUB:'500',INTRA_VECTOR_MONTHLY_REQUESTS:'100',INTRA_VECTOR_CONTROLLED:'1'});
   resetDatabaseForTests();const d=db();d.exec('UPDATE vector_settings SET external=1,paused=1');
   d.prepare('INSERT INTO vector_control_trial VALUES(1,?)').run(Date.now()-1000);
   const entry=mutate({action:'create',section:'notes'});
   if(!('id' in entry)||!entry.id)throw Error('entry');
   const root={kind:'entry' as const,id:entry.id};
   const body=('Проверка последовательных сведений. Каждое сообщение описывает событие. ').repeat(85)+'Уникальный финальный факт.';
   mutate({action:'save',id:entry.id,revision:0,title:'Длинная запись',finish:true,document:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:body}]}]}});
   setPolicy(root,'full');
   const spec={root,question:'Сведения',selected:[],scope:'targeted' as const};
   const preview=previewJob(spec);
   expect(preview.packetized).toBe(true);
   expect(preview.truncated).toBe(false);
   expect(preview.fragments.at(-1)?.content).toContain('Уникальный финальный факт.');
   const job=enqueue(spec,preview.digest);
   let interrupted=false;
   const extracts:string[]=[];
   const provider:AiProvider={async complete({role,data}){
     if(role==='extract'){
       const source=(data as {sources:{key:string;content:string}[]}).sources[0];
       if(extracts.length===1&&!interrupted){interrupted=true;throw new VectorFault('budget');}
       extracts.push(source.key);
       const last=source.content.includes('Уникальный финальный факт.');
       const quote=last?'Уникальный финальный факт.':source.content.slice(0,30);
       return {usage:{input:1,output:1},content:{observations:[{title:last?'Финальный факт':'Фрагмент '+source.key,summary:quote,origin:'reported',evidence:[{key:source.key,quote,role:'basis'}]}]}};
     }
     return {usage:{input:1,output:1},content:role==='analyse'?{results:[]}:{reviews:[]}};
   }};
   await processVectorJob(provider,Date.now(),undefined,job.id);
   expect(jobReadout(job.id)?.state).toBe('blocked');
   expect(jobReadout(job.id)?.extraction?.completed).toBe(1);
   resumeJob(job.id);
   await processVectorJob(provider,Date.now(),undefined,job.id);
   const report=jobReadout(job.id)!;
   expect(report.state).toBe('done');
   expect(report.extraction?.covered).toBe(body.length);
   expect(report.extraction?.reused).toBe(1);
   expect(extracts).toEqual(preview.fragments.map(f=>f.key));
   expect(report.results.items.some(i=>i.title==='Финальный факт')).toBe(true);
   expect(d.prepare('SELECT paused FROM vector_settings WHERE id=1').get()?.paused).toBe(1);
 }finally{
   for(const k of Object.keys(process.env))if(env[k]===undefined)delete process.env[k];
   Object.assign(process.env,env);resetDatabaseForTests();rmSync(folder,{recursive:true,force:true});
 }
});
