import { statfs } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import { db } from '../db';
import { hash,readVectorSource,settings } from './context';
import { meteredCall,providerSettings,readBounded,VectorFault,type AiProvider } from './provider';
import { packVector } from './semantic-rank';
import type { SourceRef } from '../../library/vector';

const shape=z.object({data:z.array(z.object({embedding:z.array(z.number().finite()).min(8).max(4096)})).length(1),
  usage:z.object({prompt_tokens:z.number().int().nonnegative().max(10000000)}).optional()});
const nativeShape=z.object({embedding:z.array(z.number().finite()).min(8).max(4096),
  numTokens:z.union([z.number(),z.string()]).transform(Number).pipe(z.number().int().nonnegative().max(10000000)).optional()});
const block=1000;
export async function fetchEmbedding(options:ReturnType<typeof embeddingConfig>,input:string,request:typeof fetch=fetch) {
  if(!options.endpoint || !options.enabled)throw new VectorFault('configuration');
  const response=await request(options.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{authorization:(options.native?'Api-Key ':'Bearer ')+options.key,'content-type':'application/json','x-data-logging-enabled':'false'},
    body:JSON.stringify(options.native?{modelUri:options.model,text:input}:{model:options.model,input})});
  if(!response.ok){await response.body?.cancel();throw new VectorFault(response.status===429?'rate':'provider');}
  const body=await readBounded(response);
  if(options.native) {
    const parsed=nativeShape.safeParse(body);
    if(!parsed.success)throw new VectorFault('response');
    return {content:parsed.data.embedding,usage:parsed.data.numTokens===undefined?undefined:{input:parsed.data.numTokens,output:0}};
  }
  const parsed=shape.safeParse(body);
  if(!parsed.success)throw new VectorFault('response');
  const {data,usage}=parsed.data;
  return {content:data[0].embedding,usage:usage && {input:usage.prompt_tokens,output:0}};
}
let active=false, next=0;
export function embeddingConfig() {
  const model=process.env.INTRA_EMBEDDING_MODEL?.trim() ?? '';
  const price=process.env.INTRA_EMBEDDING_INPUT_RUB_PER_MILLION?.trim();
  let endpoint:URL|undefined;
  try {
    const candidate=new URL(process.env.INTRA_EMBEDDING_ENDPOINT ?? '');
    if(candidate.protocol==='https:' && !candidate.username && !candidate.password && !candidate.search && !candidate.hash)
      endpoint=candidate;
  } catch { /* Embeddings are optional. */ }
  const key=process.env.INTRA_EMBEDDING_KEY?.trim() ?? '';
  const input=Number(price);
  const native=endpoint?.pathname==='/foundationModels/v1/textEmbedding' &&
    ['llm.api.cloud.yandex.net','ai.api.cloud.yandex.net'].includes(endpoint.hostname);
  return {endpoint,key,model,input,native,enabled:Boolean(endpoint && key && (!native || /^emb:\/\/[a-z0-9-]+\//i.test(model)) && /^[\w./:-]{1,120}$/.test(model) && price && Number.isFinite(input) && input>=0 && input<=1e6),
    namespace:hash((endpoint?.href ?? '')+':'+model)};
}
export async function indexNextEmbedding(injected?:AiProvider,now=Date.now()) {
  const options=embeddingConfig(), consent=settings();
  if (active || now<next || !options.enabled || !consent.autonomy_at || !consent.external || consent.paused) return;
  if(db().prepare("SELECT 1 FROM vector_research WHERE state='running' UNION ALL SELECT 1 FROM vector_job WHERE state='running' LIMIT 1").get()) return;
  active=true;
  try {
    const disk=await statfs(dirname(process.env.INTRA_DB || 'data/intra.sqlite'));
    if(disk.bavail*disk.bsize<512*1024*1024) { next=now+300000;return; }
    const database=db();
    database.prepare('DELETE FROM vector_embedding_progress WHERE namespace<>?').run(options.namespace);
    const refs=database.prepare(`SELECT k.kind,k.object_id id,p.offset,p.stamp FROM knowledge_object k
      LEFT JOIN vector_embedding_progress p ON p.kind=k.kind AND p.object_id=k.object_id
      WHERE k.kind IN ('entry','task','material','section') AND coalesce(p.complete,0)=0
      ORDER BY k.rowid LIMIT 6`).all() as (SourceRef & {offset:number|null;stamp:string|null})[];
    for(const ref of refs) {
      const source=readVectorSource(ref,true);
      if (!source || source.mode!=='full' || !(source.title.trim() || source.text.trim())) {
        database.prepare('INSERT OR REPLACE INTO vector_embedding_progress VALUES(?,?,?,?,0,1)')
          .run(ref.kind,ref.id,options.namespace,'excluded');
        continue;
      }
      const offset=source.stamp===ref.stamp ? Number(ref.offset ?? 0) : 0;
      if (source.stamp!==ref.stamp) database.prepare('DELETE FROM vector_embedding_progress WHERE kind=? AND object_id=?').run(ref.kind,ref.id);
      const input=source.title.slice(0,130)+'\n'+source.text.slice(offset,offset+block);
      const before=()=>{
        const preference=settings();
        if(!preference.external || !preference.autonomy_at || preference.paused || readVectorSource(ref,true)?.stamp!==source.stamp)
          throw new VectorFault('context');
      };
      const backend:AiProvider=injected ?? {complete:()=>fetchEmbedding(options,input)};
      const combined=providerSettings();
      const raw=await meteredCall({...combined,configured:options.enabled,inputPrice:options.input,outputPrice:0},
        backend,{role:'embedding',model:options.model,maxOutput:0,system:'',data:{input}},null,before);
      const values=z.array(z.number().finite()).min(8).max(4096).safeParse(raw);
      const vector=values.success ? packVector(values.data) : undefined;
      if(!vector) throw new VectorFault('response');
      before();
      // Position advances only after the vector exists; retry after a crash is safe.
      database.prepare('INSERT OR IGNORE INTO vector_embedding_progress VALUES(?,?,?,?,?,0)')
        .run(ref.kind,ref.id,options.namespace,source.stamp,offset);
      database.prepare('INSERT OR REPLACE INTO vector_embedding VALUES(?,?,?,?)').run(ref.kind,ref.id,offset,vector);
      database.prepare('UPDATE vector_embedding_progress SET offset=?,complete=? WHERE kind=? AND object_id=?')
        .run(offset+block,Number(offset+block>=source.text.length),ref.kind,ref.id);
      break;
    }
    next=now+15000;
  } catch (error) {
    next=now+(error instanceof VectorFault && error.code==='budget'?300000:60000);
  } finally { active=false; }
}
