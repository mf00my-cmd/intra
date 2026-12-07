import { db } from '../db';
import { extractContext } from '../knowledge-context';
import { KnowledgeError } from '../knowledge-objects';
import { readVectorSource } from './context';
import { researchVisible } from './research';
import { memoryDetail } from './memory';
import type { SourceRef } from '../../library/vector';

export type ExchangeRef={kind:SourceRef['kind']|'research';id:string};
export function exportContext(ref:ExchangeRef,redacted:boolean) {
  const research=ref.kind==='research' ? db().prepare("SELECT * FROM vector_research WHERE id=? AND state='done'").get(ref.id) : undefined;
  if (ref.kind==='research' && !research) throw new KnowledgeError(404,'Исследование не найдено.');
  if (research && !researchVisible(research.document_id,research.document_stamp,research.item_id,research.item_version)) throw new KnowledgeError(403,'Документ закрыт для экспорта.');
  const root = research ? (research.item_id ? {kind:'vector' as const,id:String(research.item_id)} : undefined) : ref as SourceRef;
  const item=root?.kind==='vector' ? memoryDetail(root.id) : undefined;
  if (item?.unavailable || item?.scrubbed) throw new KnowledgeError(409,'Первичные сведения недоступны.');
  const direct=root && root.kind!=='vector' ? readVectorSource(root,true) : undefined;
  if (root && !item && (!direct || direct.mode==='closed')) throw new KnowledgeError(403,'Источник закрыт для экспорта.');
  if (item && db().prepare("SELECT 1 FROM vector_policy WHERE kind='vector' AND object_id=? AND mode!='full'").get(item.item.id))
    throw new KnowledgeError(403,'Источник закрыт для экспорта.');
  if (item && db().prepare('SELECT source_kind kind,source_id id FROM vector_dependency WHERE result_version=?').all(item.selected)
    .some((source)=>readVectorSource(source as SourceRef,true)?.mode!=='full'))
    throw new KnowledgeError(403,'В анализе есть сведения, закрытые для экспорта.');
  const graph=root ? extractContext(root,{depth:2,limit:16,includeArchive:true}) : undefined;
  const refs=graph && 'objects' in graph ? graph.objects : [];
  const facts=refs.flatMap((node)=>{
    const kind=String(node.kind);
    if (!['entry','task','section','material','vector'].includes(kind)) return [];
    const source=readVectorSource({kind:kind as SourceRef['kind'],id:node.id},true);
    if (source?.mode!=='full') return [];
    return [{kind,title:redacted?'Источник':source.title,text:redacted?'':source.text.slice(0,900)}];
  });
  const findings=item ? item.profileItems.flatMap((edge)=>{
    const linked=memoryDetail(edge.id);
    if (linked.scrubbed || linked.unavailable || db().prepare('SELECT source_kind kind,source_id id FROM vector_dependency WHERE result_version=?').all(linked.selected)
      .some((source)=>readVectorSource(source as SourceRef,true)?.mode!=='full')) return [];
    return [{type:linked.item.kind,title:redacted?'':linked.item.title,summary:redacted?'':linked.payload.summary ?? ''}];
  }) : [];
  const lookup = research ? String(research.id) : undefined;
  const science=lookup ? db().prepare(`SELECT s.title,s.authors,s.year,s.doi,s.url,s.access FROM vector_science_source s
    JOIN vector_research_source l ON l.source_id=s.id WHERE l.research_id=? LIMIT 20`).all(lookup) : root?.kind==='vector' ?
    db().prepare(`SELECT DISTINCT s.title,s.authors,s.year,s.doi,s.url,s.access FROM vector_science_source s JOIN vector_research_source l ON l.source_id=s.id
      JOIN vector_research r ON r.id=l.research_id WHERE r.item_id=? AND r.state='done' LIMIT 20`).all(root.id) : [];
  return {schema:'intra-context/1',redacted,title:redacted?'Контекст INTRA':String(research?.query ?? item?.item.title ?? direct?.title ?? 'Исследование'),
    incomplete:!graph || !('objects' in graph) || Boolean(graph.truncated),facts,findings,
    analysis:redacted ? undefined : item?.payload,
    report:redacted || !research?.report ? undefined : JSON.parse(String(research.report)),
    evidence:item?.evidence.map(({role,quote})=>({role,quote:redacted?'':quote})) ?? [],
    chronology: redacted ? [] : graph && 'objects' in graph ? graph.objects.filter((object)=>readVectorSource(object as SourceRef,true)?.mode==='full')
      .flatMap((object)=>db().prepare('SELECT action,at FROM knowledge_event WHERE object_kind=? AND object_id=? ORDER BY at DESC LIMIT 4').all(object.kind,object.id)) : [],
    history:(item?.versions ?? []).map(({at,scrubbed})=>({at,scrubbed})),science,
    questions:item && !redacted ? db().prepare("SELECT prompt,reason FROM vector_question WHERE item_id=? AND state IN ('open','later') LIMIT 8").all(item.item.id) : []};
}
