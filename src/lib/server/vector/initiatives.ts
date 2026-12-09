import { randomUUID } from 'node:crypto';
import { db } from '../db';
import { transaction } from '../../../../scripts/database.mjs';
import { applyLibraryCommand } from '../library';
import { KnowledgeError } from '../knowledge-objects';
import { changeConnection } from '../connections';
import { hash,readVectorSource } from './context';
import type { SourceRef } from '../../library/vector';

const day = 86400000;
export type Value = {novelty:number;significance:number;timeliness:number;evidence:number;actionability:number};
export const worthPublishing = (value:Value|undefined) => Boolean(value && value.novelty>=2 && value.significance>=2 &&
  value.timeliness>=2 && value.evidence>=2 && value.actionability>=2);

export function priorUnderstanding(sources:SourceRef[],asOf:number) {
  return db().prepare(`SELECT v.id version,v.at formed,i.kind,json_extract(v.payload,'$.title') title,
    json_extract(v.payload,'$.summary') prediction,json_extract(v.payload,'$.verification') verification,
    json_extract(v.payload,'$.hypothesisStatus') hypothesisStatus,
    json_extract(v.payload,'$.limitations') limitations
    FROM vector_item i JOIN vector_version v ON v.id=(SELECT max(id) FROM vector_version
      WHERE item_id=i.id AND scrubbed=0 AND at<?
        AND (i.kind!='forecast' OR id=coalesce((SELECT version_id FROM vector_revisit WHERE item_id=i.id),id)))
    WHERE i.kind IN ('forecast','hypothesis','risk','opportunity','contradiction') AND EXISTS(SELECT 1 FROM vector_evidence d JOIN json_each(?) j
      ON d.source_kind||':'||d.source_id=j.value WHERE d.result_version=v.id)
    AND NOT EXISTS(SELECT 1 FROM vector_dependency d LEFT JOIN knowledge_object k
      ON k.kind=d.source_kind AND k.object_id=d.source_id WHERE d.result_version=v.id AND k.object_id IS NULL)
    ORDER BY (i.kind='forecast') DESC,v.at DESC LIMIT 8`).all(asOf,JSON.stringify(sources.map(({kind,id})=>kind+':'+id))).filter((row) =>
      db().prepare('SELECT source_kind,source_id FROM vector_dependency WHERE result_version=?').all(row.version)
        .every((ref) => readVectorSource({kind:ref.source_kind,id:ref.source_id} as SourceRef,true)?.mode==='full')).slice(0,3);
}

export function offerQuestion(item:string,version:number,topic:string,prompt:string,reason:string,now:number) {
  if (!db().prepare("SELECT 1 FROM vector_question WHERE created_at>?").get(now-day) &&
      !db().prepare("SELECT 1 FROM vector_question WHERE item_id=?").get(item)) {
    db().prepare(`INSERT OR IGNORE INTO vector_question(id,item_id,version_id,fingerprint,prompt,reason,created_at)
      VALUES(?,?,?,?,?,?,?)`).run(randomUUID(),item,version,hash(topic),prompt,reason,now);
  }
}
function questionSources(version:number) {
  return db().prepare('SELECT source_kind kind,source_id id FROM vector_dependency WHERE result_version=?').all(version) as SourceRef[];
}
export function availableQuestions(now=Date.now()) {
  return db().prepare(`SELECT q.id,q.prompt,q.reason,q.item_id,q.version_id FROM vector_question q JOIN vector_version v ON v.id=q.version_id
    WHERE v.scrubbed=0 AND (q.state='open' OR (q.state='later' AND q.due_at<=?)) ORDER BY q.created_at LIMIT 8`).all(now)
    .filter((item)=>questionSources(Number(item.version_id)).every((source)=>readVectorSource(source,true)?.mode==='full'));
}
export function respondToQuestion(id:string,action:'answer'|'later'|'dismiss',answer?:string) {
  return transaction(db(),() => {
    const item = availableQuestions().find((row)=>row.id===id);
    if (!item) throw new KnowledgeError(404,'Вопрос недоступен.');
    if (action!=='answer') {
      db().prepare('UPDATE vector_question SET state=?,due_at=? WHERE id=?')
        .run(action==='later'?'later':'dismissed',action==='later'?Date.now()+3*day:null,id);
      return {};
    }
    if (!answer?.trim()) throw new KnowledgeError(422,'Введите ответ.');
    const topics = questionSources(Number(item.version_id)).flatMap((source)=>{
      const original = readVectorSource(source,true);
      return original?.mode==='full' && original.section ? [original.section] : [];
    });
    const section = topics.find((topic)=>db().prepare('SELECT 1 FROM visible_section WHERE id=?').get(topic)) ?? 'notes';
    const draft = applyLibraryCommand({action:'create',section});
    if (!('id' in draft) || typeof draft.id!=='string') throw new KnowledgeError(500,'Не удалось создать запись.');
    applyLibraryCommand({action:'save',id:draft.id,revision:0,title:String(item.prompt).slice(0,180),finish:true,
      document:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:answer}]}]}});
    changeConnection({kind:'vector',id:String(item.item_id)},{kind:'entry',id:draft.id},'semantic',true);
    db().prepare("UPDATE vector_question SET state='answered',answer_id=?,due_at=NULL WHERE id=?").run(draft.id,id);
    return {href:'/entry/'+draft.id};
  });
}
