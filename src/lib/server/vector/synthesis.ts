import { db } from '../db';
import type { SourceRef } from '../../library/vector';
import { readVectorSource, sourceKey, synthesisQuestion, type AnalysisSpec, type VectorFragment } from './context';


type Seed = SourceRef & {version:number;position:number};
type Memory = {sections?:{heading:string;text:string}[];id:string;version:number;kind:string;at:number;title:string;summary:string;aliases:string|null;keys:string[]};

export function nextSynthesis(enqueue:(spec:AnalysisSpec,seed:number)=>unknown) {
  const database = db();
  if (!database.prepare('SELECT baseline_done FROM vector_scan WHERE id=1').get()?.baseline_done ||
      database.prepare('SELECT 1 FROM vector_study WHERE baseline=1 OR ready_at<=? LIMIT 1').get(Date.now()) ||
      database.prepare("SELECT 1 FROM vector_job WHERE automatic=1 AND state IN ('queued','running','blocked') LIMIT 1").get()) return;
  const seeds = database.prepare(`WITH anchors AS (
    SELECT v.id version,e.source_kind kind,e.source_id id,max(0,e.fragment_start) position,
      row_number() OVER (PARTITION BY e.source_kind,e.source_id ORDER BY v.id DESC,e.id) rank
    FROM vector_item i JOIN vector_version v ON v.item_id=i.id
    JOIN vector_evidence e ON e.result_version=v.id
    WHERE i.kind='observation' AND i.state!='irrelevant' AND v.scrubbed=0 AND e.source_kind!='vector'
      AND NOT EXISTS (SELECT 1 FROM vector_synthesis s WHERE s.job_id=v.job_id)
  )
  SELECT a.version,a.kind,a.id,a.position FROM anchors a
  WHERE a.rank=1 AND NOT EXISTS (SELECT 1 FROM vector_synthesis s WHERE s.seed_version=a.version)
  ORDER BY a.version DESC`).iterate() as Iterable<Seed>;
  for (const seed of seeds) {
    const root = {kind:seed.kind,id:seed.id};
    if (readVectorSource(root,true)?.mode!=='full') continue;
    const siblings = database.prepare(`SELECT source_kind kind,source_id id,max(0,min(fragment_start)) position
      FROM vector_evidence WHERE result_version=? AND (source_kind!=? OR source_id!=?)
      GROUP BY source_kind,source_id ORDER BY source_kind,source_id LIMIT 2`)
      .all(seed.version,seed.kind,seed.id) as Omit<Seed,'version'>[];
    const selected = [seed,...siblings].filter((ref)=>readVectorSource(ref,true)?.mode==='full')
      .map(({kind,id,position})=>({source:{kind,id},start:Math.min(64000,Math.max(0,position-80)),length:290}));
    enqueue({root,question:synthesisQuestion,selected},seed.version);
    return;
  }
}

export function synthesisMemory(fragments:VectorFragment[]):Memory[] {
  const database = db();
  const keys = new Map(fragments.map(({key,source})=>[sourceKey(source),key]));
  const rows = database.prepare(`SELECT i.id,i.kind,v.id version,v.at,
    substr(json_extract(v.payload,'$.title'),1,120) title,
    substr(json_extract(v.payload,'$.summary'),1,340) summary,
    json_extract(v.payload,'$.aliases') aliases,json_extract(v.payload,'$.sections') sections
    FROM vector_item i JOIN vector_version v ON v.id=(SELECT max(id) FROM vector_version WHERE item_id=i.id)
    WHERE i.merged_into IS NULL AND i.state!='irrelevant' AND v.scrubbed=0 AND EXISTS (
      SELECT 1 FROM vector_evidence e WHERE e.result_version=v.id
      AND e.source_kind||':'||e.source_id IN (SELECT value FROM json_each(?)))
    ORDER BY CASE i.kind WHEN 'profile' THEN 0 WHEN 'forecast' THEN 1 WHEN 'hypothesis' THEN 2
      WHEN 'observation' THEN 3 ELSE 4 END,v.id DESC LIMIT 48`).all(JSON.stringify([...keys.keys()]));
  return rows.flatMap((row)=>{
    const dependencies = database.prepare('SELECT source_kind kind,source_id id,stamp FROM vector_dependency WHERE result_version=?')
      .all(row.version) as (SourceRef & {stamp:string})[];
    if (!dependencies.length || dependencies.some((ref)=>readVectorSource(ref,true)?.mode!=='full')) return [];
    const refs = database.prepare('SELECT DISTINCT source_kind kind,source_id id FROM vector_evidence WHERE result_version=?')
      .all(row.version) as SourceRef[];
    const sections = row.kind==='profile' && typeof row.sections==='string'
      ? (JSON.parse(row.sections) as {heading:string;text:string}[]).slice(0,11)
          .map(({heading,text})=>({heading,text:text.slice(0,130)})) : undefined;
    return [{sections,id:String(row.id),kind:String(row.kind),version:Number(row.version),at:Number(row.at),
      title:String(row.title ?? ''),summary:String(row.summary ?? ''),aliases:typeof row.aliases==='string' ? row.aliases.slice(0,300) : null,
      keys:refs.flatMap((ref)=>keys.get(sourceKey(ref)) ?? [])}];
  });
}
