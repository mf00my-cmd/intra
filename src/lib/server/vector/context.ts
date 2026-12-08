import { textWindows } from './chunks';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db';
import { extractContext } from '../knowledge-context';
import { semanticMatches } from './semantic-rank';
import { contextLimits } from '../knowledge-limits';
import { KnowledgeError } from '../knowledge-objects';
import { getEntry, writeVersion } from '../library';
import { privacyModes, sourceKinds, type SourceRef, type PrivacyMode } from '../../library/vector';

export const revisitQuestion = 'Проверь, появились ли новые основания для пересмотра прежней ситуации.';
export const synthesisQuestion = 'Синтезируй накопленные знания по связанным ситуациям и сущностям.';
export const sourceRef = z.object({kind:z.enum(sourceKinds),id:z.string().min(1).max(64)});
export const analysisSpec = z.object({
  root:sourceRef, question:z.string().trim().max(400), scope:z.enum(['targeted','expanded']).optional(),
  selected:z.array(z.object({source:sourceRef,start:z.number().int().min(0).max(64000),length:z.number().int().min(1).max(1600)})).max(10).default([])
});
export type AnalysisSpec = z.infer<typeof analysisSpec>;
export const sourceKey = (ref:SourceRef) => ref.kind + ':' + ref.id;
export const hash = (value:string) => createHash('sha256').update(value).digest('hex');
export const settings = () => db().prepare('SELECT external,automatic,paused,autonomy_at,vector_push FROM vector_settings WHERE id=1').get() as
  {external:number;automatic:number;paused:number;autonomy_at:number|null;vector_push:number};
export const configuredPolicy = (ref:SourceRef) => db().prepare('SELECT mode FROM vector_policy WHERE kind=? AND object_id=?')
  .get(ref.kind,ref.id)?.mode as PrivacyMode|undefined;
export const setPolicy = (ref:SourceRef,mode:PrivacyMode|null) => {
  if (!db().prepare('SELECT 1 FROM knowledge_object WHERE kind=? AND object_id=?').get(ref.kind,ref.id))
    throw new KnowledgeError(404,'Источник не найден.');
  if (mode === null) db().prepare('DELETE FROM vector_policy WHERE kind=? AND object_id=?').run(ref.kind,ref.id);
  else db().prepare('INSERT INTO vector_policy VALUES(?,?,?) ON CONFLICT(kind,object_id) DO UPDATE SET mode=excluded.mode').run(ref.kind,ref.id,mode);
  if (settings().autonomy_at) {
    if (ref.kind==='section') db().prepare('UPDATE vector_scan SET baseline_cursor=0,baseline_done=0 WHERE id=1').run();
    else db().prepare(`INSERT INTO vector_study(kind,source_id,ready_at) VALUES(?,?,?) ON CONFLICT(kind,source_id) DO UPDATE SET ready_at=excluded.ready_at`)
      .run(ref.kind,ref.id,Date.now());
  }
};

export function policyFor(ref:SourceRef,section?:string|null,inheritedDefault:PrivacyMode='closed',includeHidden=false):PrivacyMode {
  const direct = configuredPolicy(ref);
  if (direct === 'closed') return 'closed';
  if (!section) return direct ?? inheritedDefault;
  const policies = db().prepare(`WITH RECURSIVE tree(id,depth) AS (
    SELECT ?,0 UNION ALL SELECT s.parent_id,t.depth+1 FROM section s JOIN tree t ON t.id=s.id
    WHERE s.parent_id IS NOT NULL AND t.depth<100
  ) SELECT s.visibility,p.mode,t.depth FROM tree t JOIN section s ON s.id=t.id
    LEFT JOIN vector_policy p ON p.kind='section' AND p.object_id=s.id ORDER BY depth`).all(section);
  if (!policies.length || policies.some((row) => (!includeHidden && row.visibility!=='visible') || row.mode === 'closed' || row.depth === 100)) return 'closed';
  const inherited = policies.filter((row) => row.mode);
  // A descendant can narrow an explicit ancestor's permission.
  const available = [...inherited.map((row) => row.mode as PrivacyMode), ...(direct ? [direct] : [])];
  return available.sort((a,b) => privacyModes.indexOf(a) - privacyModes.indexOf(b))[0] ?? inheritedDefault;
}

type SourceRow = SourceRef & {title:string; text:string; time:number|null; revision:number|null; section?:string|null; mode:PrivacyMode; stamp:string};
const reads:Record<SourceRef['kind'],string> = {
  entry:`SELECT title,substr(plain,1,65601) text,updated_at time,revision,section_id section
    FROM entry WHERE id=? AND draft=0 AND state IN ('active','archive') AND id IN (SELECT id FROM visible_entry)`,
  section:`SELECT name title,'' text,created_at time,NULL revision,id section FROM section
    WHERE id=? AND visibility!='trash' AND id IN (SELECT id FROM visible_section)`,
  task:`SELECT title,substr(description,1,65601) text,updated_at time,NULL revision FROM task WHERE id=? AND state IN ('active','archive')`,
  material:`SELECT title,substr(description,1,65601) text,updated_at time,NULL revision FROM material WHERE id=? AND state='active'`,
  vector:`SELECT i.title,substr(coalesce(json_extract(v.payload,'$.summary'),''),1,65601) text,i.updated_at time,NULL revision
    FROM vector_item i JOIN vector_version v ON v.id=(SELECT max(id) FROM vector_version WHERE item_id=i.id)
    WHERE i.id=? AND i.kind='direction' AND i.origin='owner' AND i.merged_into IS NULL`
};
export function readVectorSource(ref:SourceRef, autonomous=false) {
  const query = autonomous ? reads[ref.kind].replace('visible_entry','live_entry').replace('visible_section','live_section') : reads[ref.kind];
  const record = db().prepare(query).get(ref.id) as Omit<SourceRow,keyof SourceRef|'mode'|'stamp'>|undefined;
  if (!record) return undefined;
  if (!autonomous && (ref.kind==='entry' || ref.kind==='task') &&
      db().prepare('SELECT state FROM '+ref.kind+' WHERE id=?').get(ref.id)?.state==='archive') return undefined;
  const mode = policyFor(ref,record.section,settings().autonomy_at ? 'full' : 'closed',autonomous);
  const stamp = hash(JSON.stringify([ref.kind,ref.id,record.revision,record.time,record.section,record.title,record.text,mode]));
  return {...record,kind:ref.kind,id:ref.id,mode,stamp};
}
const hrefs = {entry:'/entry/',section:'/',task:'/tasks/',material:'/materials/item/',vector:'/vector/item/'};
export const sourceHref = (ref:SourceRef,version?:number|null) =>
  hrefs[ref.kind] + encodeURIComponent(ref.id) + (ref.kind === 'entry' && version ? '?history=1&version=' + version : '');

export type RankedSource = SourceRef & {title:string; when:number|null};
export interface SemanticRanker {
  rank(question:string, limit:number):Promise<readonly SourceRef[]>;
}
const tokens = (query:string) => query.match(/[\p{L}\p{M}\p{N}]+/gu)?.slice(0,12) ?? [];
const match = (words:string[], operator:string) => words.map((word) => '"' + word + '"*').join(operator);
export function findVectorSources(query:string,limit=20,autonomous=false,asOf=Number.MAX_SAFE_INTEGER):RankedSource[] {
  const words = tokens(query);
  const candidates:RankedSource[] = [];
  const entries = autonomous ? 'live_entry' : 'visible_entry';
  const sectionView = autonomous ? 'live_section' : 'visible_section';
  if (words.length) {
    for (const [kind,table] of [['entry','entry'],['task','task'],['material','material']] as const) {
      const rows = db().prepare(`SELECT t.id,t.title,t.updated_at `+' "when" '+`FROM ${table}_fts
        JOIN ${table} t ON t.rowid=${table}_fts.rowid WHERE ${table}_fts MATCH ? AND (t.state='active' OR (? AND t.state='archive')) AND t.updated_at<=?
        ${kind==='entry' ? `AND draft=0 AND id IN (SELECT id FROM ${entries})` : ''} ORDER BY rank,t.id LIMIT ?`)
        .all(match(words,' OR '),Number(autonomous && kind!=='material'),asOf,limit) as Omit<RankedSource,'kind'>[];
      candidates.push(...rows.map((row) => ({...row,kind})));
    }
  } else {
    const rows = db().prepare(`SELECT id,title,updated_at "when" FROM entry WHERE state='active' AND draft=0
      AND id IN (SELECT id FROM ${entries}) ORDER BY updated_at DESC LIMIT ?`).all(limit) as Omit<RankedSource,'kind'>[];
    candidates.push(...rows.map((row) => ({...row,kind:'entry' as const})));
  }
  const sections = db().prepare(`SELECT id,name title,created_at "when" FROM section WHERE visibility!='trash' AND id IN (SELECT id FROM ${sectionView})
    AND instr(intra_fold(name),intra_fold(?))>0 ORDER BY position,id LIMIT ?`).all(query,limit) as Omit<RankedSource,'kind'>[];
  const directions = db().prepare(`SELECT id,title,updated_at "when" FROM vector_item WHERE kind='direction'
    AND merged_into IS NULL AND updated_at<=? AND instr(intra_fold(title),intra_fold(?))>0 ORDER BY updated_at DESC LIMIT 3`)
    .all(asOf,query) as Omit<RankedSource,'kind'>[];
  return [...directions.map((row) => ({...row,kind:'vector' as const})),...candidates,
    ...sections.map((row) => ({...row,kind:'section' as const}))].slice(0,limit);
}

function priorEvidence(root:SourceRef):SourceRef[] {
  return db().prepare(`SELECT e.source_kind kind,e.source_id id
    FROM vector_dependency d JOIN vector_version v ON v.id=d.result_version AND v.scrubbed=0
    JOIN vector_item i ON i.id=v.item_id JOIN vector_evidence e ON e.result_version=v.id
    WHERE d.source_kind=? AND d.source_id=? AND i.review=0
      AND v.id=(SELECT max(id) FROM vector_version WHERE item_id=i.id)
    GROUP BY e.source_kind,e.source_id
    ORDER BY max(e.role='against') DESC,max(i.kind='observation') DESC,max(v.at) DESC,e.source_kind,e.source_id LIMIT 10`)
    .all(root.kind,root.id) as SourceRef[];
}

export type VectorFragment = {
  key:string; source:SourceRef; stamp:string; title:string; displayTitle:string; content:string;
  mode:PrivacyMode; offset:number; when:number|null; events:string[]; revision:number|null; clipped:boolean; reason?:string; totalLength?:number;
};
export function contextPreview(input:AnalysisSpec,byteLimit:number,automatic=false,asOf=Number.MAX_SAFE_INTEGER,rootOnly=false) {
  const spec = analysisSpec.parse(input);
  const autonomous = automatic && Boolean(settings().autonomy_at);
  const targeted = !automatic && (spec.scope==='targeted' || (spec.scope===undefined && process.env.INTRA_VECTOR_CONTROLLED==='1'));
  rootOnly ||= targeted;
  // New packet mode only for manually approved, full-text targeted entry jobs.
  const chunked=targeted && spec.root.kind==='entry' && process.env.INTRA_VECTOR_CONTROLLED==='1' && !spec.selected.length && spec.question!==revisitQuestion;
  const futureChange = asOf===Number.MAX_SAFE_INTEGER ? null : db().prepare(`SELECT 1 FROM knowledge_event
    WHERE object_kind=? AND object_id=? AND at>? AND action IN ('created','edited','moved','restored','version_restored') LIMIT 1`);
  const readAtCutoff = (ref:SourceRef) => {
    const row = readVectorSource(ref,autonomous);
    return row && (row.time ?? 0)<=asOf && !futureChange?.get(ref.kind,ref.id,asOf) ? row : undefined;
  };
  const root = readAtCutoff(spec.root);
  if (!root || root.mode === 'closed') throw new KnowledgeError(409,'Откройте доступ к выбранному источнику в настройках Вектора.');
  const initial = rootOnly || (automatic && !autonomous) || asOf!==Number.MAX_SAFE_INTEGER ? [] : extractContext(spec.root,{depth:Math.min(2,contextLimits.depth),limit:Math.min(16,contextLimits.objects),includeArchive:autonomous});
  const synthesis = autonomous && spec.question===synthesisQuestion;
  const localMatches = (rootOnly || automatic && !autonomous) ? [] : findVectorSources((synthesis || spec.question===revisitQuestion ? '' : spec.question) || root.title || root.text.slice(0,180),12,autonomous,asOf);
  const directions = autonomous && !rootOnly ? db().prepare(`SELECT id,'vector' kind FROM vector_item WHERE kind='direction'
    AND origin='owner' AND merged_into IS NULL AND updated_at<=? ORDER BY updated_at DESC,id LIMIT 2`).all(asOf) as SourceRef[] : [];
  const linked = 'objects' in initial ? initial.objects.filter((item)=>sourceKey(item)!==sourceKey(spec.root)) : [];
  const semantic=autonomous && !rootOnly && asOf===Number.MAX_SAFE_INTEGER && process.env.INTRA_EMBEDDING_ENDPOINT
    ? semanticMatches(spec.root,spec.selected.find((item)=>sourceKey(item.source)===sourceKey(spec.root))?.start ?? 0) : [];
  const semanticOffsets=new Map(semantic.map((item)=>[sourceKey(item),item.offset]));
  const previous = !rootOnly && (!automatic || autonomous) && asOf===Number.MAX_SAFE_INTEGER ? priorEvidence(spec.root) : [];
  // Synthesis needs connected primary evidence before unrelated recent entries.
  const related = synthesis
    ? [...linked,...previous,...semantic,...directions,...localMatches]
    : [...localMatches.slice(0,2),...linked.slice(0,2),...semantic,...directions,...previous,...localMatches.slice(2),...linked.slice(2)];
  const topicEntries = targeted && spec.root.kind==='section' ? db().prepare(`WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT s.id FROM section s JOIN tree t ON s.parent_id=t.id WHERE s.visibility!='trash') SELECT 'entry' kind,e.id FROM entry e JOIN tree t ON t.id=e.section_id WHERE e.draft=0 AND e.state='active' AND e.id IN (SELECT id FROM visible_entry) ORDER BY e.updated_at DESC,e.id LIMIT 11`).all(spec.root.id) as SourceRef[] : [];
  const allowed = new Set([sourceKey(spec.root),...topicEntries.map(sourceKey)]);
  const selected = spec.selected.map(s=>s.source).filter(ref=>!targeted || allowed.has(sourceKey(ref)));
  const references = [spec.root,...selected,...topicEntries,...related]
    .filter((ref):ref is SourceRef => sourceKinds.includes(ref.kind as SourceRef['kind']));
  const unique = new Map(references.map((ref) => [sourceKey(ref),ref]));
  const has=(refs:SourceRef[],ref:SourceRef)=>refs.some(other=>sourceKey(other)===sourceKey(ref));
  const reason=(ref:SourceRef)=>sourceKey(ref)===sourceKey(spec.root)?'Выбранный источник':has(selected,ref)?'Явно выбранный фрагмент':has(topicEntries,ref)?'Запись внутри выбранной темы':has(linked,ref)?'Связь в базе знаний':has(previous,ref)?'Предыдущие свидетельства':has(semantic,ref)?'Смысловое сходство':has(directions,ref)?'Ориентир владельца':'Совпадение по текстовому поиску';
  const fragments:VectorFragment[] = [];
  let truncated = ('truncated' in initial && initial.truncated) || unique.size > 10;
  let privacyExcluded=false;
  for (const ref of unique.values()) {
    const row = readAtCutoff(ref);
    if (!row || row.mode === 'closed' || (automatic && row.mode !== 'full')) { privacyExcluded=true; truncated = true; continue; }
    const picked = spec.selected.find((choice) => sourceKey(choice.source) === sourceKey(ref));
    if (row.mode === 'selected' && !picked) { privacyExcluded=true; truncated = true; continue; }
    if (targeted && spec.root.kind==='section' && ref.kind==='entry' && process.env.INTRA_VECTOR_CONTROLLED==='1' && fragments.filter(f=>f.source.kind==='entry').length>=3) { truncated=true; break; }
    if (fragments.length >= 10) { truncated = true; break; }
    const offset = picked?.start ?? semanticOffsets.get(sourceKey(ref)) ?? 0;
    const length = picked?.length ?? (synthesis || spec.question===revisitQuestion ? 290 : 1600);
    const masked = row.mode === 'masked';
    const title = masked ? 'Источник ' + (fragments.length + 1) : row.mode === 'selected' ? 'Выбранный фрагмент' : row.title.slice(0,180);
    const content = masked ? '' : row.text.slice(offset,offset+length);
    if (row.mode === 'selected' && !content) { truncated = true; continue; }
    const events = masked || row.mode === 'selected' ? [] : db().prepare(`SELECT action,at FROM knowledge_event
      WHERE object_kind=? AND object_id=? AND at<=? ORDER BY id DESC LIMIT 4`).all(ref.kind,ref.id,asOf).map((event) => event.action + ' ' + new Date(Number(event.at)).toISOString());
    if(chunked && row.mode==='full' && row.text.length>1600){
      const windowSize=Math.min(1600,Math.max(64,Math.floor((byteLimit-1000)/3)));
      const windows=textWindows(row.text,windowSize,Math.min(160,Math.floor(windowSize/4)));
      // A hard bounded plan; any unread tail is explicit, never considered covered.
      for(const window of windows.slice(0,90)){
        const fragment:VectorFragment={key:'S'+(fragments.length+1),source:{kind:ref.kind,id:ref.id},stamp:row.stamp,title,displayTitle:row.title,content:row.text.slice(window.start,window.end),mode:row.mode,offset:window.start,reason:reason(ref),when:row.time,events,revision:row.revision,clipped:false,totalLength:row.text.length};
        if(Buffer.byteLength(JSON.stringify(providerSources([fragment])))>byteLimit){truncated=true;break;}
        fragments.push(fragment);
      }
      if(!fragments.length || fragments[fragments.length-1].offset+fragments[fragments.length-1].content.length<row.text.length || row.text.length>=65601)truncated=true;
      continue;
    }
    if(masked)privacyExcluded=true;
    fragments.push({key:'S' + (fragments.length+1),source:{kind:ref.kind,id:ref.id},stamp:row.stamp,title,
      displayTitle:row.title,content,mode:row.mode,offset,reason:reason(ref),when:masked || row.mode === 'selected' ? null : row.time,
      events,revision:row.revision,clipped:masked || offset>0 || offset+length<row.text.length});
    if (Buffer.byteLength(JSON.stringify(providerSources(fragments))) > byteLimit) { fragments.pop(); truncated = true; break; }
  }
  if (targeted && spec.root.kind==='section' && !fragments.some(f=>f.source.kind==='entry' && f.content.trim())) throw new KnowledgeError(409,'В выбранной теме нет доступных текстовых записей.');
  if (!fragments.some((fragment) => sourceKey(fragment.source)===sourceKey(spec.root)) || !fragments.some((fragment) => fragment.content.trim() || (fragment.mode==='full' && fragment.title.trim()))) {
    throw new KnowledgeError(409,'Для анализа нужен хотя бы один явно разрешённый текстовый источник.');
  }
  truncated ||= fragments.some((fragment) => fragment.clipped);
  const packetized=fragments.some(f=>f.totalLength!==undefined);
  return {fragments,truncated,privacyExcluded,packetized,digest:hash(JSON.stringify([spec,providerSources(fragments),fragments.map(({source,stamp}) => [source,stamp]),truncated,...(packetized?['chunks-v1']:[])]))};
}

export const providerSources = (fragments:VectorFragment[]) => fragments.map(({key,source,title,content,when,events}) =>
  ({key,kind:source.kind,title,content,recordedAt:when,events}));

export function pinVersion(source:VectorFragment) {
  if (source.source.kind !== 'entry' || source.revision === null) return null;
  const entry = getEntry(source.source.id);
  if (!entry || entry.revision !== source.revision) throw new KnowledgeError(409,'Источник изменился. Подтвердите новый контекст.');
  const pinned = db().prepare('SELECT version_id FROM vector_revision WHERE entry_id=? AND revision=?')
    .get(entry.id,entry.revision)?.version_id;
  if (typeof pinned === 'number') return pinned;
  const existing = db().prepare('SELECT id FROM entry_version WHERE entry_id=? AND title=? AND document=? ORDER BY id DESC LIMIT 1')
    .get(entry.id,entry.title,entry.document)?.id;
  const version = typeof existing === 'number' ? existing : writeVersion(entry,Date.now());
  db().prepare('INSERT INTO vector_revision VALUES(?,?,?)').run(entry.id,entry.revision,version);
  return version;
}

export const validMode = z.enum(privacyModes);
