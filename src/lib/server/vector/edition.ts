import { db } from '../db';
import { KnowledgeError } from '../knowledge-objects';
import { readVectorSource } from './context';
import { memoryDetail } from './memory';
import type {SourceRef} from '../../library/vector';

export function addReaderComment(id:string,text:string) {
  const material=memoryDetail(id);
  if(material.item.origin!=='ai' || material.unavailable || material.scrubbed) throw new KnowledgeError(409,'Материал недоступен.');
  db().prepare('INSERT INTO vector_reader_comment(item_id,version_id,body,at) VALUES(?,?,?,?)')
    .run(id,material.selected,text,Date.now());
  return {};
}

export function deepenSource(id:string) {
  const item=memoryDetail(id);
  if(item.scrubbed || item.unavailable) throw new KnowledgeError(409,'Первичные источники недоступны.');
  const row=db().prepare(`SELECT source_kind kind,source_id id FROM vector_evidence
    WHERE result_version=? ORDER BY role='against',id LIMIT 20`).all(item.selected)
    .find((candidate)=>readVectorSource(candidate as SourceRef,true)?.mode==='full');
  if(!row) throw new KnowledgeError(409,'Для продолжения нужен доступный первичный источник.');
  return row as SourceRef;
}

export function editionActivity() {
  const database=db();
  return {
    job:database.prepare("SELECT stage,baseline FROM vector_job WHERE state='running' ORDER BY baseline LIMIT 1").get(),
    research:Boolean(database.prepare("SELECT 1 FROM vector_research WHERE state='running' LIMIT 1").get()),
    archive:Boolean(database.prepare("SELECT 1 FROM vector_study WHERE baseline=1 UNION ALL SELECT 1 FROM vector_scan WHERE baseline_done=0 LIMIT 1").get()),
    live:Boolean(database.prepare("SELECT 1 FROM vector_study WHERE baseline=0 UNION ALL SELECT 1 FROM vector_job WHERE baseline=0 AND state='queued' LIMIT 1").get()),
    embedded:Number(database.prepare("SELECT count(*) n FROM vector_embedding_progress WHERE complete=1 AND stamp!='excluded'").get()?.n ?? 0),
    comment(id:string) {return database.prepare('SELECT body,at FROM vector_reader_comment WHERE item_id=? ORDER BY id DESC LIMIT 20').all(id);}
  };
}
