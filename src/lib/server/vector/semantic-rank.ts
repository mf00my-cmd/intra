import { db } from '../db';
import type { SourceRef } from '../../library/vector';

export function packVector(values:number[]) {
  const magnitude=Math.hypot(...values);
  if (!magnitude || !Number.isFinite(magnitude)) return;
  const bytes=Buffer.allocUnsafe(values.length*4);
  for(let i=0;i<values.length;i++) bytes.writeFloatLE(values[i]/magnitude,i*4);
  return bytes;
}

export function semanticMatches(root:SourceRef,offset=0,limit=5) {
  const preferred=db().prepare(`SELECT e.embedding,p.namespace FROM vector_embedding e JOIN vector_embedding_progress p USING(kind,object_id)
    WHERE e.kind=? AND e.object_id=? AND e.offset<=? ORDER BY e.offset DESC LIMIT 1`).get(root.kind,root.id,offset);
  if (!(preferred?.embedding instanceof Uint8Array)) return [];
  const needle=Buffer.from(preferred.embedding);
  const vector=Array.from({length:needle.length/4},(_,i)=>needle.readFloatLE(i*4));
  const result=new Map<string,SourceRef & {score:number;offset:number}>();
  // Iterate the index in SQLite order. Only the small top set is retained in RAM.
  const timeLimit=performance.now()+180;
  let scanned=0;
  for (const row of db().prepare(`SELECT e.kind,e.object_id id,e.offset,e.embedding FROM vector_embedding e
    JOIN vector_embedding_progress p USING(kind,object_id) WHERE p.namespace=? AND NOT(e.kind=? AND e.object_id=?)`)
    .iterate(preferred.namespace,root.kind,root.id)) {
    if (++scanned%128===0 && performance.now()>timeLimit) break;
    if (!(row.embedding instanceof Uint8Array) || row.embedding.length!==needle.length) continue;
    const candidate=Buffer.from(row.embedding.buffer,row.embedding.byteOffset,row.embedding.byteLength);
    let score=0;
    for(let i=0;i<vector.length;i++) score+=candidate.readFloatLE(i*4)*vector[i];
    if (score<0.35) continue;
    const key=row.kind+':'+row.id;
    if ((result.get(key)?.score ?? -1)>=score) continue;
    result.set(key,{kind:row.kind as SourceRef['kind'],id:String(row.id),score,offset:Number(row.offset)});
    if (result.size>limit) {
      let weakest=key;
      for(const [id,match] of result) if(match.score<result.get(weakest)!.score) weakest=id;
      result.delete(weakest);
    }
  }
  return [...result.values()].sort((a,b)=>b.score-a.score);
}
