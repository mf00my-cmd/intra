import { test,expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync,mkdirSync,copyFileSync,readdirSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { db,resetDatabaseForTests } from '../src/lib/server/db';
import { mutate } from '../src/lib/server/library';
import { setPolicy,readVectorSource } from '../src/lib/server/vector/context';
import { enqueue,previewJob,syncJobSources } from '../src/lib/server/vector/engine';
import { writeCheckpoint,readCheckpoint } from '../src/lib/server/vector/checkpoints';
import { transaction } from '../scripts/database.mjs';

test('точечная инвалидация A/B и корзина — миграция 020 в тестовой базе',()=>{
  const directory=mkdtempSync(join(tmpdir(),'intra-checkpoint-invalidation-'));
  const saved={...process.env};
  try {
    Object.assign(process.env,{INTRA_DB:join(directory,'db.sqlite'),
      INTRA_VECTOR_ENDPOINT:'https://mock.invalid/v1/chat/completions',INTRA_VECTOR_KEY:'test-only-not-a-real-key',
      INTRA_VECTOR_MODEL:'test-model',INTRA_VECTOR_INPUT_RUB_PER_MILLION:'0',
      INTRA_VECTOR_OUTPUT_RUB_PER_MILLION:'0',INTRA_VECTOR_MONTHLY_RUB:'0',INTRA_VECTOR_MONTHLY_REQUESTS:'1000'});
    // Start with an already populated database at migration 019, then upgrade in place.
    const migrations=join(directory,'migrations');
    mkdirSync(migrations);
    for (const name of readdirSync('migrations').filter(name=>/^\d{3}-.+\.sql$/.test(name)&&name<'020')) {
      copyFileSync(join('migrations',name),join(migrations,name));
    }
    process.env.INTRA_MIGRATIONS=migrations;
    resetDatabaseForTests();
    let database=db();
    expect(database.prepare('PRAGMA database_list').all().find(row=>row.name==='main')?.file).toBe(process.env.INTRA_DB);
    database.exec('UPDATE vector_settings SET external=1 WHERE id=1');
    // enqueue validates configuration; no provider call is needed for seeded SQL checkpoints.
    expect(database.prepare("SELECT name FROM migration WHERE name='019-vector-stage-checkpoints.sql'").get()).toBeTruthy();
    expect(database.prepare("SELECT name FROM migration WHERE name='020-vector-invalidation.sql'").get()).toBeUndefined();
    const note=(text:string)=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text}]}]});
    const marker='MARKER_ERASE_TEST_'+randomUUID();
    const create=(title:string,body:string)=>{
      const result=mutate({action:'create',section:'notes'});
      if (!('id' in result)||!result.id) throw new Error('test note was not created');
      mutate({action:'save',id:result.id,revision:0,title,document:note(body),finish:true});
      const source={kind:'entry' as const,id:result.id};
      setPolicy(source,'full');
      return source;
    };
    const A=create('Независимый A','Независимое содержание A.');
    const B=create('Независимый B',marker);
    const stamp=(source:typeof A)=> {
      const row=readVectorSource(source);
      if (!row) throw new Error('source unavailable');
      return row.stamp;
    };
    const spec={root:A,question:'Независимые пакеты A/B',selected:[{source:B,start:0,length:100}]};
    const job=enqueue(spec,previewJob(spec).digest);
    const sources=()=>[A,B].map(source=>({source,stamp:stamp(source)}));
    const key=(packetId:string)=>({jobId:job.id,stage:'extract' as const,packetId,inputHash:'hash-'+packetId,formatVersion:1});
    const count=(packetId:string)=>Number(database.prepare('SELECT count(*) n FROM vector_stage_checkpoint WHERE job_id=? AND packet_id=?').get(job.id,packetId)?.n);
    const seed=()=>{
      transaction(database,()=>{
        syncJobSources(database,job.id,sources());
        writeCheckpoint(key('A'),{observations:[]},{observations:[]},[{source:A,stamp:stamp(A)}]);
        writeCheckpoint(key('B'),{marker},{marker},[{source:B,stamp:stamp(B)}]);
      });
      expect(count('A')).toBe(1);
      expect(count('B')).toBe(1);
    };
    seed();
    const beforeUpgrade={a:readCheckpoint(key('A')),b:readCheckpoint(key('B')),
      entries:database.prepare('SELECT id,revision,title,document FROM entry ORDER BY id').all(),
      jobs:database.prepare('SELECT * FROM vector_job ORDER BY id').all(),
      dependencies:database.prepare('SELECT * FROM vector_checkpoint_dependency ORDER BY job_id,stage,packet_id,input_hash,format_version,source_kind,source_id').all()};
    resetDatabaseForTests();
    copyFileSync('migrations/020-vector-invalidation.sql',join(migrations,'020-vector-invalidation.sql'));
    database=db();
    expect(database.prepare("SELECT name FROM migration WHERE name='020-vector-invalidation.sql'").get()).toBeTruthy();
    expect(database.prepare('SELECT id,revision,title,document FROM entry ORDER BY id').all()).toEqual(beforeUpgrade.entries);
    expect(database.prepare('SELECT * FROM vector_job ORDER BY id').all()).toEqual(beforeUpgrade.jobs);
    expect(database.prepare('SELECT * FROM vector_checkpoint_dependency ORDER BY job_id,stage,packet_id,input_hash,format_version,source_kind,source_id').all()).toEqual(beforeUpgrade.dependencies);
    expect(readCheckpoint(key('A'))).toEqual(beforeUpgrade.a);
    expect(readCheckpoint(key('B'))).toEqual(beforeUpgrade.b);
    const integrity=database.prepare('PRAGMA integrity_check').all();
    const foreignKeys=database.prepare('PRAGMA foreign_key_check').all();
    console.log(JSON.stringify({test:'migration-019-to-020',entries:beforeUpgrade.entries.length,jobs:beforeUpgrade.jobs.length,
      packet_A_after:count('A'),packet_B_after:count('B'),integrity,foreignKeyViolations:foreignKeys.length}));
    expect(integrity).toEqual([{integrity_check:'ok'}]);
    expect(foreignKeys).toEqual([]);
    const check=(scenario:string,action:()=>void)=>{
      seed();
      const before=readCheckpoint(key('A'));
      action();
      const a=count('A'),b=count('B');
      const violations=database.prepare('PRAGMA foreign_key_check').all();
      console.log(JSON.stringify({test:'checkpoint-invalidation-ab',scenario,packet_A_after:a,packet_B_after:b,foreignKeyViolations:violations.length}));
      expect(a).toBe(1);
      expect(b).toBe(0);
      expect(readCheckpoint(key('A'))).toEqual(before);
      expect(violations).toEqual([]);
    };
    check('job-source-update-B',()=>database.prepare("UPDATE vector_job_source SET source_stamp=? WHERE job_id=? AND kind='entry' AND source_id=?").run('changed-B',job.id,B.id));
    check('job-source-delete-B',()=>database.prepare("DELETE FROM vector_job_source WHERE job_id=? AND kind='entry' AND source_id=?").run(job.id,B.id));
    check('entry-revision-update-B',()=>{
      const revision=Number(database.prepare('SELECT revision FROM entry WHERE id=?').get(B.id)?.revision);
      mutate({action:'save',id:B.id,revision,title:'Независимый B',document:note(marker+' изменено'),finish:true});
    });
    check('context-refresh-B',()=>{
      const next=sources().map(item=>item.source.id===B.id?{...item,stamp:'new-B-fixture'}:item);
      transaction(database,()=>syncJobSources(database,job.id,next));
    });
    seed();
    const markerBefore=Number(database.prepare("SELECT count(*) n FROM vector_stage_checkpoint WHERE instr(raw_payload,?)>0 AND instr(normalized_payload,?)>0").get(marker,marker)?.n);
    expect(markerBefore).toBeGreaterThan(0);
    mutate({action:'state',ids:[B.id],state:'trash'});
    const inTrash=count('B');
    expect(inTrash).toBe(1);
    expect(readVectorSource(B)).toBeUndefined();
    mutate({action:'erase',id:B.id,confirm:true});
    const a=count('A'),b=count('B');
    const tables=database.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(row=>String(row.name));
    const identifier=(name:string)=>'"'+name.replaceAll('"','""')+'"';
    const leaked:string[]=[];
    for (const table of tables) for (const column of database.prepare('PRAGMA table_info('+identifier(table)+')').all()) {
      const name=String(column.name);
      if(database.prepare('SELECT 1 FROM '+identifier(table)+' WHERE instr(CAST('+identifier(name)+' AS TEXT),?)>0 LIMIT 1').get(marker)) leaked.push(table+'.'+name);
    }
    const violations=database.prepare('PRAGMA foreign_key_check').all();
    console.log(JSON.stringify({test:'checkpoint-candidate-trash-erase',markerBefore,inTrash,packet_A_after:a,packet_B_after:b,leaked,foreignKeyViolations:violations.length}));
    expect(leaked).toEqual([]);
    expect(a).toBe(1);
    expect(b).toBe(0);
    expect(violations).toEqual([]);
  } finally {
    for (const key of Object.keys(process.env)) if (saved[key]===undefined) delete process.env[key];
    Object.assign(process.env,saved);
    resetDatabaseForTests();
    rmSync(directory,{recursive:true,force:true});
  }
});
