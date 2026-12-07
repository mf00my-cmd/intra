import { db } from '../../../../lib/server/db';
import { getMemory } from '../../../../lib/server/vector/memory';
import { researchList,researchSources,researchTopics,researchVisible,scienceLibrary } from '../../../../lib/server/vector/research';
import { pageNumber } from '../../../../lib/server/library';
import type { PageServerLoad } from './$types';

export const load:PageServerLoad=({url})=>{
  const page=pageNumber(url.searchParams.get('p'));
  const item=url.searchParams.get('item') ?? undefined;
  const subject=item ? getMemory(item) : undefined;
  const id=url.searchParams.get('id');
  const selected=id ? db().prepare('SELECT * FROM vector_research WHERE id=?').get(id) : undefined;
  const mode=url.searchParams.get('view')==='library'?'library':'projects';
  const statuses=db().prepare("SELECT count(*) n,state FROM vector_research WHERE state IN ('queued','running','blocked') GROUP BY state").all();
  const rows=mode==='library' ? scienceLibrary(page) : researchList(page,subject?.id);
  const materials=db().prepare("SELECT id,title FROM material WHERE state='active' AND asset_id IS NOT NULL ORDER BY updated_at DESC LIMIT 40").all()
    .map(({id,title})=>({id:String(id),title:String(title)}));
  return {page,item:subject?.id ?? null,itemTitle:subject?.title ?? '',mode,statuses,topics:researchTopics(),materials,rows:rows.slice(0,20),more:rows.length>20,
    selected:selected ? {id:String(selected.id),query:String(selected.query),origin:String(selected.origin),state:String(selected.state),
      provenance:String(selected.provenance ?? ''),report:selected.report && researchVisible(selected.document_id,selected.document_stamp,selected.item_id,selected.item_version) ? JSON.parse(String(selected.report)) as {summary:string;limits:string;incomplete?:boolean} : null,
      sources:researchVisible(selected.document_id,selected.document_stamp,selected.item_id,selected.item_version) ? researchSources(String(selected.id)) : []} : null};
};
