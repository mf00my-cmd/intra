import { randomUUID } from 'node:crypto';
import { transaction } from '../../../../scripts/database.mjs';
import { db } from '../db';
import { applyLibraryCommand } from '../library';
import { changeConnection, connectionsFor } from '../connections';
import { KnowledgeError } from '../knowledge-objects';
import { readVectorSource, settings, sourceHref } from './context';
import { origins, vectorKinds, type SourceRef, type feedbackActions } from '../../library/vector';
import type { ObjectRef } from '../../library/connections';

export type MemoryItem = {
  id:string; kind:typeof vectorKinds[number]; origin:'owner'|'ai'; title:string; state:string;
  created_at:number;updated_at:number;review:number;publication:number;edition:number; merged_into:string|null; due_at:number|null;
};
type MemoryPayload = {
  title?:string;subject?:string;significance?:string;importance?:'ordinary'|'elevated'|'critical';sections?:{heading:string;text:string;basis:string}[];revisionReason?:string;summary?:string;narrative?:string;horizon?:string;conditions?:string;origin?:typeof origins[number];occurred?:string|null;profileType?:string;aliases?:string[];
  scenarios?:{path:string;signal:string;window:string}[];grounds?:string;alternatives?:string;limitations?:string;verification?:string;
  strength?:'tentative'|'supported'|'strong';relation?:'unknown'|'correlation'|'causation'|'coincidence';truncated?:boolean;hypothesisStatus?:string;
};
type Version = {id:number;at:number;payload:string;scrubbed:number};
type Evidence = {id:string;source_kind:SourceRef['kind'];source_id:string;entry_version_id:number|null;
  fragment_start:number;fragment_end:number;role:'basis'|'support'|'against'};
export const getMemory = (id:string) => db().prepare('SELECT * FROM vector_item WHERE id=?').get(id) as MemoryItem|undefined;
const requireMemory = (id:string) => {
  const item = getMemory(id);
  if (!item) throw new KnowledgeError(404,'Объект не найден.');
  return item;
};
const readSource = (ref:SourceRef) => readVectorSource(ref,Boolean(settings().autonomy_at));
function sourceState(version:number) {
  const refs = db().prepare('SELECT source_kind,source_id,stamp FROM vector_dependency WHERE result_version=?').all(version);
  let unavailable = false;
  let changed = false;
  for (const row of refs) {
    const ref = {kind:row.source_kind,id:row.source_id} as SourceRef;
    const source = readSource(ref);
    if (!source || source.mode==='closed') unavailable = true;
    else if (source.stamp!==row.stamp) {
      changed = true;
      // A narrower policy cannot authorize historical derived content.
      if(source.mode!=='full') unavailable=true;
    }
  }
  return {unavailable,changed};
}
function contentOf(version:Version) {
  const status = sourceState(version.id);
  return {...status, scrubbed:Boolean(version.scrubbed),
    payload:(status.unavailable || version.scrubbed ? {} : JSON.parse(version.payload)) as MemoryPayload};
}
// Home attention is derived from accessible current findings, never queue activity.
export function hasImportantFinding(now=Date.now()) {
  const candidates=db().prepare(`SELECT v.id,v.at,v.payload,v.scrubbed FROM vector_item i
    JOIN vector_version v ON v.id=(SELECT max(id) FROM vector_version WHERE item_id=i.id)
    WHERE i.merged_into IS NULL AND i.origin='ai' AND i.publication=1 AND i.edition=1
      AND i.kind NOT IN ('profile','direction','observation') AND v.scrubbed=0
      AND (i.state='new' OR (i.state='later' AND i.due_at<=?))
      AND json_extract(v.payload,'$.importance') IN ('critical','elevated')`).all(now) as Version[];
  return candidates.some(version=>!sourceState(version.id).unavailable);
}

export function feed(tab:string,page:number) {
  const condition = tab==='profiles' ? "kind='profile'" : tab==='directions' ? "kind='direction'" :
    "kind NOT IN ('profile','direction') AND publication=1 AND " + (
      tab==='focus' ? "state='focus'" : tab==='working' ? "state IN ('working','disagree')" :
      tab==='history' ? "(edition=0 OR state IN ('later','accounted','irrelevant') OR kind='observation')" : "(edition=1 AND kind!='observation' AND (state IN ('new','focus','working','disagree') OR (state='later' AND due_at<=?)))"
    );
  const filter = tab === 'new' ? [Date.now()] : [];
  const rows = db().prepare(`SELECT i.*,v.id version_id,v.at,v.payload,v.scrubbed FROM vector_item i
    JOIN vector_version v ON v.id=(SELECT max(id) FROM vector_version WHERE item_id=i.id)
    WHERE i.merged_into IS NULL AND ${condition} ORDER BY i.updated_at DESC,i.id LIMIT 21 OFFSET ?`).all(...filter,(page-1)*20) as
    (MemoryItem & {version_id:number;at:number;payload:string;scrubbed:number})[];
  return {items:rows.slice(0,20).map(({version_id,at,payload,scrubbed,...row}) => {
    const content = contentOf({id:version_id,at,payload,scrubbed});
    const citations = db().prepare('SELECT * FROM vector_evidence WHERE result_version=? ORDER BY id LIMIT 3')
      .all(version_id) as Evidence[];
    return {...row,...content,sourceCount:Number(db().prepare("SELECT count(DISTINCT source_kind||':'||source_id) n FROM vector_evidence WHERE result_version=?").get(version_id)?.n ?? 0),title:content.unavailable || content.scrubbed ? 'Источник недоступен' : row.title,
      sources:content.unavailable || content.scrubbed ? [] : citations.flatMap((evidence) => {
        const ref = {kind:evidence.source_kind,id:evidence.source_id};
        return readSource(ref) ? [{href:sourceHref(ref,evidence.entry_version_id),label:'Источник'}] : [];
      })};
  }),more:rows.length>20};
}

export function memoryDetail(id:string,versionId?:number) {
  const item = requireMemory(id);
  const versions = db().prepare('SELECT id,at,scrubbed FROM vector_version WHERE item_id=? ORDER BY id DESC LIMIT 50').all(id) as Pick<Version,'id'|'at'|'scrubbed'>[];
  const version = db().prepare('SELECT id,at,payload,scrubbed FROM vector_version WHERE id=? AND item_id=?')
    .get(versionId ?? versions[0]?.id ?? 0,id) as Version|undefined;
  if (!version) throw new KnowledgeError(404,'Версия не найдена.');
  const detail = contentOf(version);
  const rows = detail.unavailable || detail.scrubbed ? [] :
    db().prepare('SELECT * FROM vector_evidence WHERE result_version=? ORDER BY id').all(version.id) as Evidence[];
  const evidence = rows.map((row) => {
    const ref = {kind:row.source_kind,id:row.source_id};
    const source = readSource(ref);
    const snapshot = row.entry_version_id ?
      db().prepare('SELECT plain,title,saved_at FROM entry_version WHERE id=? AND entry_id=?').get(row.entry_version_id,ref.id) : undefined;
    const fragment = snapshot ? String(snapshot.plain) : source?.text ?? '';
    // Current non-note records may have changed since they were cited.
    const quote = row.fragment_start>=0 && (snapshot || !detail.changed) ? fragment.slice(row.fragment_start,row.fragment_end) : '';
    return {id:row.id,when:snapshot?.saved_at===undefined ? source?.time : Number(snapshot.saved_at),title:String(snapshot?.title ?? source?.title ?? 'Источник'),role:row.role,quote,
      href:source ? sourceHref(ref,row.entry_version_id)+(quote && ref.kind==='entry' && row.entry_version_id ? '&find='+encodeURIComponent(quote.slice(0,120)) : '') : '',version:row.entry_version_id};
  });
  const related = detail.unavailable || detail.scrubbed ? [] : connectionsFor({kind:'vector',id}).filter(edge=>{
    if(edge.kind!=='vector')return true;
    const latest=db().prepare('SELECT id,scrubbed FROM vector_version WHERE item_id=? ORDER BY id DESC LIMIT 1').get(edge.id);
    return Boolean(latest && !latest.scrubbed && !sourceState(Number(latest.id)).unavailable);
  });
  const profileItems = item.kind==='profile' ? related.filter((edge) => edge.kind==='vector').map((edge) => {
    const linked = getMemory(edge.id);
    return {...edge,category:linked?.kind ?? 'connection'};
  }) : [];
  const history = db().prepare('SELECT id,at,action FROM vector_feedback WHERE item_id=? ORDER BY id DESC LIMIT 50').all(id) as
    {id:number;at:number;action:string}[];
  const assessments = detail.unavailable || detail.scrubbed ? [] : db().prepare(`
    SELECT r.id,r.outcome,r.at,v.item_id,v.id version_id FROM vector_forecast_review r
    JOIN vector_version v ON v.id=r.finding_version AND v.scrubbed=0 WHERE r.version_id=? ORDER BY r.at DESC LIMIT 20`)
    .all(version.id).filter((row)=>!sourceState(Number(row.version_id)).unavailable);
  return {assessments,item:{...item,title:detail.unavailable || detail.scrubbed ? 'Источник недоступен' : detail.payload.title ?? item.title},...detail,versions,
    selected:version.id,evidence,related,profileItems,history};
}

export function changeMemoryState(id:string,action:typeof feedbackActions[number],due?:number) {
  return transaction(db(),() => {
    requireMemory(id);
    const now = Date.now();
    const update = db().prepare(`UPDATE vector_item SET state=?,due_at=?,updated_at=?
      WHERE id=? AND merged_into IS NULL AND (state!=? OR due_at IS NOT ?)`);
    const date = action==='later' ? due ?? now+86400000 : null;
    if (date!==null && (date<=now || date>now+90*86400000)) throw new KnowledgeError(422,'Выберите дату в пределах 90 дней.');
    if (update.run(action,date,now,id,action,date).changes) {
      db().prepare('INSERT INTO vector_feedback(item_id,at,action) VALUES(?,?,?)').run(id,now,action);
      db().prepare("INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES('vector',?,'edited',?)").run(id,now);
    }
    return {};
  });
}
function applyOwnerItem(input:{id?:string;kind:'profile'|'direction';title:string;summary:string;profileType?:string}) {
  const previous = input.id ? requireMemory(input.id) : undefined;
  if (previous && (previous.origin!=='owner' || previous.merged_into || previous.kind!==input.kind))
    throw new KnowledgeError(409,'Этот объект нельзя изменить вручную.');
  const now = Date.now();
  const id = previous?.id ?? randomUUID();
  const payload = JSON.stringify({title:input.title,summary:input.summary,profileType:input.profileType});
  const database = db();
  const latest = previous ? database.prepare('SELECT payload FROM vector_version WHERE item_id=? ORDER BY id DESC LIMIT 1').get(id) : undefined;
  if (latest?.payload===payload) return {id};
  if (previous) database.prepare('UPDATE vector_item SET title=?,updated_at=? WHERE id=?').run(input.title,now,id);
  else database.prepare("INSERT INTO vector_item(id,kind,origin,title,state,created_at,updated_at) VALUES(?,?,'owner',?,'focus',?,?)")
    .run(id,input.kind,input.title,now,now);
  database.prepare('INSERT INTO vector_version(item_id,at,payload) VALUES(?,?,?)').run(id,now,payload);
  return {id};
}
export const saveOwnerItem = (input:Parameters<typeof applyOwnerItem>[0]) => transaction(db(),() => applyOwnerItem(input));

export function reorganiseProfile(input:{source:string;target?:string;title?:string;transfer?:ObjectRef[]}) {
  return transaction(db(),() => {
    const original = requireMemory(input.source);
    if (original.kind!=='profile' || original.merged_into) throw new KnowledgeError(409,'Выберите действующий профиль.');
    const now = Date.now();
    const merged = Boolean(input.target);
    if (input.target===input.source) throw new KnowledgeError(422,'Выберите другой профиль.');
    const target = input.target ? requireMemory(input.target) : requireMemory(applyOwnerItem({
      kind:'profile',title:input.title ?? 'Новый профиль',summary:'',profileType:'other'
    }).id);
    if (target.kind!=='profile' || target.merged_into) throw new KnowledgeError(409,'Выберите действующий профиль.');
    const existing = connectionsFor({kind:'vector',id:original.id});
    for (const edge of existing) {
      if (edge.relation!=='semantic' || edge.id===target.id && edge.kind==='vector') continue;
      if (!merged && !input.transfer?.some((ref) => ref.kind===edge.kind && ref.id===edge.id)) continue;
      const ref = {kind:edge.kind,id:edge.id};
      changeConnection({kind:'vector',id:target.id},ref,'semantic',true);
      if (!merged) changeConnection({kind:'vector',id:original.id},ref,'semantic',false);
    }
    if (merged) db().prepare('UPDATE vector_item SET merged_into=?,updated_at=? WHERE id=?').run(target.id,now,original.id);
    db().prepare('INSERT INTO vector_feedback(item_id,at,action) VALUES(?,?,?)').run(original.id,now,merged?'merge':'split');
    db().prepare("INSERT INTO knowledge_event(object_kind,object_id,action,at,related_kind,related_id,relation) VALUES('vector',?,'edited',?,'vector',?,?)")
      .run(original.id,now,target.id,merged?'merge':'split');
    return {id:target.id};
  });
}

export function promoteMemory(id:string,destination:'entry'|'task'|'material'|'direction',origin:string) {
  return transaction(db(),() => {
    const detail = memoryDetail(id);
    if (detail.unavailable || detail.scrubbed || !detail.payload.summary)
      throw new KnowledgeError(409,'Содержимое для сохранения недоступно.');
    const title = detail.item.title.slice(0,180);
    const description = detail.payload.summary;
    const url = new URL('/vector/item/'+id,origin).href;
    if (destination==='direction') return savePromotedDirection(id,title,description);
    const createdId = (value: ReturnType<typeof applyLibraryCommand>) => {
      if (!('id' in value) || typeof value.id!=='string') throw new KnowledgeError(409,'Сохранить результат не удалось.');
      return value.id;
    };
    let result:string;
    if (destination==='entry') {
      const entry = createdId(applyLibraryCommand({action:'create',section:'notes'}));
      applyLibraryCommand({action:'save',id:entry,revision:0,title,finish:true,
        document:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:description}]}]}});
      result = entry;
    } else if (destination==='task') {
      result = createdId(applyLibraryCommand({action:'taskSave',title,description,day:null,time:null,timezone:'UTC',priority:0,recurrence:'none',reminder:null}));
    } else {
      result = createdId(applyLibraryCommand({action:'materialSave',title,description,url,category:'link',source:'INTRA · Вектор',authors:'',doi:'',published:''}));
    }
    changeConnection({kind:'vector',id},{kind:destination,id:result},'semantic',true);
    return {href:sourceHref({kind:destination,id:result})};
  });
}
function savePromotedDirection(id:string,title:string,summary:string) {
  const saved = applyOwnerItem({kind:'direction',title,summary});
  changeConnection({kind:'vector',id},{kind:'vector',id:saved.id},'semantic',true);
  return {href:'/vector/item/'+saved.id};
}

/** Read-only views. Never call the provider or expose checkpoint payloads. */
export function memoryIndex(page:number,query='',kind='all',jobId?:string) {
  query=query.trim().slice(0,180);
  const rows=db().prepare(`SELECT i.id,i.kind,i.state,i.publication,i.edition,v.id version_id,v.at,v.payload,v.scrubbed
    FROM vector_item i JOIN vector_version v ON v.item_id=i.id
    WHERE (? IS NULL OR v.job_id=?)
    AND (? IS NOT NULL OR (i.merged_into IS NULL AND v.id=(SELECT max(id) FROM vector_version WHERE item_id=i.id)))
    AND (?='all' OR (?='hypotheses' AND i.kind IN ('hypothesis','forecast')) OR i.kind=?)
    AND (?='' OR (v.scrubbed=0 AND (instr(intra_fold(v.payload),intra_fold(?))>0)))
    ORDER BY v.id DESC LIMIT 21 OFFSET ?`).all(jobId??null,jobId??null,jobId??null,kind,kind,kind,query,query,(page-1)*20);
  return {more:rows.length>20,items:rows.slice(0,20).flatMap(row=>{
    const version=Number(row.version_id);
    const content=contentOf({id:version,at:Number(row.at),payload:String(row.payload),scrubbed:Number(row.scrubbed)});
    if(query && (content.unavailable || content.scrubbed))return [];
    const counts=db().prepare("SELECT count(*) n,sum(role='against') against FROM vector_evidence WHERE result_version=?").get(version);
    return [{id:String(row.id),kind:row.kind as MemoryItem['kind'],version,at:Number(row.at),
      title:content.scrubbed||content.unavailable?'Источник недоступен':content.payload.title??'Без заголовка',
      summary:content.payload.summary??'',hypothesisStatus:content.payload.hypothesisStatus??'',
      truncated:Boolean(content.payload.truncated),unavailable:content.unavailable||content.scrubbed,
      changed:content.changed,publication:row.publication===1 && row.edition===1?'edition':row.publication===1?'history':'memory',
      evidence:content.scrubbed||content.unavailable?0:Number(counts?.n??0),
      against:content.scrubbed||content.unavailable?0:Number(counts?.against??0)}];
  })};
}
export function jobReadout(id:string,page=1) {
  const job=db().prepare('SELECT id,state,stage,created_at,updated_at,diagnostics FROM vector_job WHERE id=?').get(id);
  if(!job) return null;
  const usage=db().prepare(`SELECT role,count(*) calls,coalesce(sum(input_tokens),0) input,
    coalesce(sum(output_tokens),0) output,coalesce(sum(charged_micro),0) micro,
    sum(status!='accepted') uncertain FROM vector_usage WHERE job_id=? GROUP BY role ORDER BY role`).all(id);
  const results=memoryIndex(page,'','all',id);
  const diagnostics=JSON.parse(String(job.diagnostics??'[]')) as {stage:string;code:string;covered?:number;total?:number;packets?:number;completed?:number;reused?:number;privacyExcluded?:boolean;candidates?:number;submitted?:number}[];
  const extraction=diagnostics.find(row=>row.stage==='extract'&&row.code==='coverage');
  const synthesis=diagnostics.find(row=>row.stage==='analyse'&&row.code==='coverage');
  return {id:String(job.id),state:String(job.state),stage:String(job.stage),created:Number(job.created_at),updated:Number(job.updated_at),
    total:Number(db().prepare('SELECT count(*) n FROM vector_version WHERE job_id=?').get(id)?.n??0),
    extraction,synthesis,usage:usage.map(r=>({role:String(r.role),calls:Number(r.calls),input:Number(r.input),output:Number(r.output),rub:Number(r.micro)/1e6,uncertain:Number(r.uncertain)})),results};
}
