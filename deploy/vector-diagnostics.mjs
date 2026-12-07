import { DatabaseSync } from 'node:sqlite';
import { accessSync, constants } from 'node:fs';

const database = new DatabaseSync(process.env.INTRA_DB || '/data/intra.sqlite',{readOnly:true,timeout:5000});
database.exec('PRAGMA query_only=ON; BEGIN');
const all = (sql,...args)=>database.prepare(sql).all(...args);
const one = (sql,...args)=>database.prepare(sql).get(...args);
const preferences=one('SELECT external,automatic,paused,autonomy_at,probe_status,probe_at FROM vector_settings WHERE id=1');
const endpoint=(name)=>{
  const raw=process.env[name];
  if (!raw) return 'missing';
  try {
    const url=new URL(raw);
    if(url.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname)) return 'loopback-disabled';
    return url.protocol==='https:' && !url.username && !url.password && !url.search && !url.hash ? 'https' : 'invalid';
  } catch { return 'invalid'; }
};
let keyFile=false;
try { accessSync(process.env.INTRA_VECTOR_KEY_FILE || '/data/vector-provider.key',constants.R_OK);keyFile=true; } catch {}
const limit=(name,min,max,fallback)=>{
  const raw=process.env[name]?.trim();
  const value=Number(raw);
  return raw && Number.isFinite(value) && value>=min && value<=max ? value : fallback;
};
const now=new Date();
const month=Date.UTC(now.getUTCFullYear(),now.getUTCMonth());
const columns=all('PRAGMA table_info(vector_job)').map(({name})=>name);
const hasSynthesis=Boolean(one("SELECT 1 FROM sqlite_schema WHERE name='vector_synthesis'"));
const config={
  endpoint:endpoint('INTRA_VECTOR_ENDPOINT'),embeddingEndpoint:endpoint('INTRA_EMBEDDING_ENDPOINT'),
  keyPresent:Boolean(process.env.INTRA_VECTOR_KEY?.trim() || keyFile),modelPresent:Boolean(process.env.INTRA_VECTOR_MODEL?.trim()),
  budgetRub:limit('INTRA_VECTOR_MONTHLY_RUB',0,2000,0),requestLimit:limit('INTRA_VECTOR_MONTHLY_REQUESTS',1,100000,100000),
  inputRubPerMillion:limit('INTRA_VECTOR_INPUT_RUB_PER_MILLION',0,1000000,null),
  outputRubPerMillion:limit('INTRA_VECTOR_OUTPUT_RUB_PER_MILLION',0,1000000,null),
  inputBytes:limit('INTRA_VECTOR_INPUT_BYTES',4096,24000,12000)
};
const sourceCounts=all(`WITH RECURSIVE candidates(kind,id,section,body) AS (
  SELECT 'entry',id,section_id,length(trim(substr(plain,1,65601)))>0 FROM entry
    WHERE draft=0 AND state IN ('active','archive') AND id IN (SELECT id FROM live_entry)
  UNION ALL SELECT 'section',id,id,0 FROM live_section
  UNION ALL SELECT 'task',id,NULL,length(trim(substr(description,1,65601)))>0 FROM task WHERE state IN ('active','archive')
  UNION ALL SELECT 'material',id,NULL,length(trim(substr(description,1,65601)))>0 FROM material WHERE state='active'
  UNION ALL SELECT 'vector',i.id,NULL,length(trim(coalesce(json_extract(v.payload,'$.summary'),'')))>0
    FROM vector_item i JOIN vector_version v ON v.id=(SELECT max(id) FROM vector_version WHERE item_id=i.id)
    WHERE i.kind='direction' AND i.origin='owner' AND i.merged_into IS NULL
), parents(kind,id,ancestor,depth) AS (
  SELECT kind,id,section,0 FROM candidates WHERE section IS NOT NULL
  UNION ALL SELECT p.kind,p.id,s.parent_id,p.depth+1 FROM parents p JOIN section s ON s.id=p.ancestor
    WHERE s.parent_id IS NOT NULL AND p.depth<100
), modes AS (
  SELECT c.kind,c.body,coalesce(min(CASE v.mode WHEN 'closed' THEN 0 WHEN 'masked' THEN 1 WHEN 'selected' THEN 2 WHEN 'full' THEN 3 END),
    CASE WHEN ? THEN 3 ELSE 0 END) mode
  FROM candidates c LEFT JOIN vector_policy v ON (v.kind=c.kind AND v.object_id=c.id) OR
    (v.kind='section' AND v.object_id IN (SELECT ancestor FROM parents p WHERE p.kind=c.kind AND p.id=c.id))
  GROUP BY c.kind,c.id
)
SELECT kind,count(*) source_count,sum(mode=3) full_count,sum(mode=3 AND body) eligible_baseline
FROM modes GROUP BY kind`,Number(Boolean(preferences.autonomy_at)));
const output={
  sqlite:{quickCheck:all('PRAGMA quick_check').every((row)=>row.quick_check==='ok'),foreignKeyViolations:all('PRAGMA foreign_key_check').length,
    migrations:all('SELECT name FROM migration ORDER BY name').map(({name})=>name)},
  config,preferences,sourceCounts,
  entries:all('SELECT state,draft,count(*) n FROM entry GROUP BY state,draft'),
  scan:one('SELECT baseline_done,baseline_cursor,event_cursor,(SELECT max(id) FROM knowledge_event) latest_event FROM vector_scan WHERE id=1'),
  pending:all('SELECT baseline,count(*) n FROM vector_study GROUP BY baseline'),
  jobs:all('SELECT automatic,baseline,state,stage,error,count(*) n,max(updated_at) last FROM vector_job GROUP BY automatic,baseline,state,stage,error'),
  usage:all('SELECT role,status,count(*) requests,sum(charged_micro) charged_micro FROM vector_usage WHERE at>=? GROUP BY role,status',month),
  memory:all(`SELECT kind,publication,edition,state,count(*) n FROM vector_item WHERE merged_into IS NULL GROUP BY kind,publication,edition,state`),
  feed:one(`SELECT count(*) n FROM vector_item WHERE merged_into IS NULL AND kind NOT IN ('profile','direction','observation')
    AND publication=1 AND edition=1 AND (state IN ('new','focus','working','disagree') OR (state='later' AND due_at<=?))`,Date.now()),
  stored:one(`SELECT (SELECT count(*) FROM vector_version WHERE scrubbed=0) versions,
    (SELECT count(*) FROM vector_evidence) citations,${hasSynthesis ? '(SELECT count(*) FROM vector_synthesis)' : 'NULL'} synthesis,
    (SELECT count(*) FROM vector_forecast_review) forecast_reviews`),
  diagnostics:columns.includes('diagnostics') ? all(`SELECT json_extract(e.value,'$.stage') stage,
    json_extract(e.value,'$.code') code,count(*) n FROM vector_job j,json_each(j.diagnostics) e GROUP BY stage,code`) : []
};
database.exec('COMMIT');
database.close();
console.log(JSON.stringify(output,null,2));
