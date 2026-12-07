import { db } from '../../../../lib/server/db';
import { documentSource } from '../../../../lib/server/vector/document';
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
  const fragmentPage=pageNumber(url.searchParams.get('fragments'));
  const study=selected?.document_id && researchVisible(selected.document_id,selected.document_stamp,selected.item_id,selected.item_version)
    ? db().prepare(`SELECT cursor,complete,missing,(SELECT count(*) FROM vector_document_fragment f WHERE f.material_id=d.material_id) chunks
      FROM vector_document d WHERE material_id=?`).get(selected.document_id) : undefined;
  const fragmentQuery=url.searchParams.get('q')?.trim().slice(0,120) ?? '';
  const terms=fragmentQuery.match(/[\p{L}\p{N}]+/gu)?.slice(0,6).map((word)=>'"'+word+'"*').join(' AND ');
  const source=study && selected?.document_id ? documentSource(String(selected.document_id)) : undefined;
  const fragments=study ? (terms
    ? db().prepare(`SELECT f.unit,f.sub,f.locator,f.summary FROM vector_document_fts JOIN vector_document_fragment f
        ON f.rowid=vector_document_fts.rowid WHERE vector_document_fts MATCH ? AND f.material_id=? ORDER BY rank LIMIT 13 OFFSET ?`)
      .all(terms,selected?.document_id??null,(fragmentPage-1)*12)
    : db().prepare(`SELECT unit,sub,locator,summary FROM vector_document_fragment
        WHERE material_id=? ORDER BY unit,sub LIMIT 13 OFFSET ?`).all(selected?.document_id??null,(fragmentPage-1)*12)) : [];
  const mode=url.searchParams.get('view')==='library'?'library':'projects';
  const statuses=db().prepare("SELECT count(*) n,state FROM vector_research WHERE state IN ('queued','running','blocked') GROUP BY state").all();
  const rows=mode==='library' ? scienceLibrary(page) : researchList(page,subject?.id);
  const materials=db().prepare("SELECT id,title FROM material WHERE state='active' AND asset_id IS NOT NULL ORDER BY updated_at DESC LIMIT 40").all()
    .map(({id,title})=>({id:String(id),title:String(title)}));
  return {page,compose:url.searchParams.get('compose'),item:subject?.id ?? null,itemTitle:subject?.title ?? '',mode,statuses,study,fragmentPage,fragmentQuery,pdfAsset:source?.mime==='application/pdf'?source.asset_id:null,documentId:selected?.document_id ? String(selected.document_id) : null,fragments:fragments.slice(0,12),moreFragments:fragments.length>12,topics:researchTopics(),materials,rows:rows.slice(0,20),more:rows.length>20,
    selected:selected ? {id:String(selected.id),query:String(selected.query),origin:String(selected.origin),state:String(selected.state),
      provenance:String(selected.provenance ?? ''),report:selected.report && researchVisible(selected.document_id,selected.document_stamp,selected.item_id,selected.item_version) ? JSON.parse(String(selected.report)) as {summary:string;limits:string;incomplete?:boolean} : null,
      sources:researchVisible(selected.document_id,selected.document_stamp,selected.item_id,selected.item_version) ? researchSources(String(selected.id)) : []} : null};
};
