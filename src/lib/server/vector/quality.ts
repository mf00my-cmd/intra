import { db } from '../db';
import { memoryDetail } from './memory';
import { KnowledgeError } from '../knowledge-objects';
import { readVectorSource, sourceKey } from './context';
import type { SourceRef } from '../../library/vector';

export const verdicts=['useful','obvious','incorrect','timely','late','missed','insightful'] as const;
export function recordQuality(id:string,version:number,verdict:typeof verdicts[number]) {
  const item=memoryDetail(id,version);
  if(item.item.origin!=='ai' || item.scrubbed || item.unavailable) throw new KnowledgeError(409,'Вывод недоступен.');
  db().prepare('INSERT OR IGNORE INTO vector_quality_feedback(item_id,version_id,verdict,at) VALUES(?,?,?,?)')
    .run(id,version,verdict,Date.now());
  return {};
}
export function qualitySignals(items:string[]) {
  return db().prepare(`SELECT q.item_id,q.verdict,q.at FROM vector_quality_feedback q JOIN vector_version v ON v.id=q.version_id
    WHERE v.scrubbed=0 AND q.item_id IN (SELECT value FROM json_each(?)) ORDER BY q.at DESC LIMIT 8`).all(JSON.stringify(items));
}

// Owner feedback is not evidence that a claim is false. Use only a bounded,
// source-scoped reminder; never transmit feedback about an unrelated record.
export function scopedErrorSignals(sources:SourceRef[],asOf:number) {
  const keys=new Set(sources.map(sourceKey));
  const rows=db().prepare(`SELECT DISTINCT q.version_id version,q.at,
    json_extract(v.payload,'$.title') title,json_extract(v.payload,'$.summary') summary
    FROM vector_quality_feedback q JOIN vector_version v ON v.id=q.version_id
    WHERE q.verdict='incorrect' AND q.at<=? AND v.scrubbed=0
    AND EXISTS(SELECT 1 FROM vector_dependency d JOIN json_each(?) j
      ON d.source_kind||':'||d.source_id=j.value WHERE d.result_version=v.id)
    ORDER BY q.at DESC LIMIT 20`).all(asOf,JSON.stringify([...keys]));
  return rows.filter(row=>{
    const refs=db().prepare('SELECT source_kind kind,source_id id FROM vector_dependency WHERE result_version=?').all(row.version) as SourceRef[];
    return refs.length>0 && refs.every(ref=>keys.has(sourceKey(ref)) && readVectorSource(ref)?.mode==='full');
  }).slice(0,2).map(row=>({version:Number(row.version),title:String(row.title??'').slice(0,120),summary:String(row.summary??'').slice(0,240),signal:'owner_reported_error_unverified'}));
}
