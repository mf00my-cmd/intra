import { db } from '../db';
import { memoryDetail } from './memory';
import { KnowledgeError } from '../knowledge-objects';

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
