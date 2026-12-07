import { db } from '../db';
import { readVectorSource } from './context';
import type { SourceRef } from '../../library/vector';

const matchWords = (value:string) => new Set(value.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
export function editorialHistory(sources:SourceRef[],text:string) {
  const allowed = new Set(sources.map(({kind,id})=>kind+':'+id));
  // Rank across every published item, then return only a small authorized shortlist.
  const rows = db().prepare(`SELECT i.id,i.kind,i.state,i.review,v.id version,v.at,v.payload,
    (SELECT count(*) FROM vector_dependency d WHERE d.result_version=v.id AND d.source_kind||':'||d.source_id IN
      (SELECT value FROM json_each(?))) overlap
    FROM vector_item i JOIN vector_version v ON v.id=(SELECT max(id) FROM vector_version WHERE item_id=i.id)
    WHERE i.publication=1 AND i.origin='ai' AND i.merged_into IS NULL AND v.scrubbed=0
    ORDER BY overlap DESC,v.at DESC`).iterate(JSON.stringify([...allowed]));
  const words = matchWords(text);
  const shortlist:{id:string;version:number;kind:string;state:string;changed:boolean;text:string;score:number}[] = [];
  const deps = db().prepare('SELECT source_kind kind,source_id id,stamp FROM vector_dependency WHERE result_version=?');
  for (const row of rows) {
    const refs = deps.all(row.version) as (SourceRef & {stamp:string})[];
    if (!refs.length) continue;
    const authorized = refs.map((ref)=>[ref,readVectorSource(ref,true)] as const);
    if (authorized.some(([,value])=>value?.mode!=='full')) continue;
    const payload = JSON.parse(String(row.payload)) as {title?:string;summary?:string};
    const description = [payload.title,payload.summary].filter(Boolean).join(' ').slice(0,360);
    const similarity = [...matchWords(description)].filter((word)=>words.has(word)).length;
    const score = Number(row.overlap)*5+similarity;
    if (!score && shortlist.length>=3) continue;
    shortlist.push({id:String(row.id),version:Number(row.version),kind:String(row.kind),state:String(row.state),
      changed:Boolean(row.review)||authorized.some(([ref,value])=>ref.stamp!==value?.stamp),text:description,score});
    shortlist.sort((a,b)=>b.score-a.score);
    if (shortlist.length>7) shortlist.pop();
  }
  return shortlist.map(({score,...item})=>item);
}
