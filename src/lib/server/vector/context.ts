import { createHash } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db';
import { extractContext } from '../knowledge-context';
import { contextLimits } from '../knowledge-limits';
import { KnowledgeError } from '../knowledge-objects';
import { getEntry, writeVersion } from '../library';
import { privacyModes, sourceKinds, type SourceRef, type PrivacyMode } from '../../library/vector';

export const sourceRef = z.object({kind:z.enum(sourceKinds),id:z.string().min(1).max(64)});
export const analysisSpec = z.object({
  root:sourceRef, question:z.string().trim().max(400),
  selected:z.array(z.object({source:sourceRef,start:z.number().int().min(0).max(64000),length:z.number().int().min(1).max(1600)})).max(10).default([])
});
export type AnalysisSpec = z.infer<typeof analysisSpec>;
export const sourceKey = (ref:SourceRef) => ref.kind + ':' + ref.id;
export const hash = (value:string) => createHash('sha256').update(value).digest('hex');
export const settings = () => db().prepare('SELECT external,automatic,paused FROM vector_settings WHERE id=1').get() as
  {external:number;automatic:number;paused:number};
export const configuredPolicy = (ref:SourceRef) => db().prepare('SELECT mode FROM vector_policy WHERE kind=? AND object_id=?')
  .get(ref.kind,ref.id)?.mode as PrivacyMode|undefined;
export const setPolicy = (ref:SourceRef,mode:PrivacyMode|null) => {
  if (!db().prepare('SELECT 1 FROM knowledge_object WHERE kind=? AND object_id=?').get(ref.kind,ref.id))
    throw new KnowledgeError(404,'Источник не найден.');
  if (mode === null) db().prepare('DELETE FROM vector_policy WHERE kind=? AND object_id=?').run(ref.kind,ref.id);
  else db().prepare('INSERT INTO vector_policy VALUES(?,?,?) ON CONFLICT(kind,object_id) DO UPDATE SET mode=excluded.mode').run(ref.kind,ref.id,mode);
};

export function policyFor(ref:SourceRef,section?:string|null):PrivacyMode {
  const direct = configuredPolicy(ref);
  if (direct === 'closed') return 'closed';
  if (!section) return direct ?? 'closed';
  const policies = db().prepare(`WITH RECURSIVE tree(id,depth) AS (
    SELECT ?,0 UNION ALL SELECT s.parent_id,t.depth+1 FROM section s JOIN tree t ON t.id=s.id
    WHERE s.parent_id IS NOT NULL AND t.depth<100
  ) SELECT s.visibility,p.mode,t.depth FROM tree t JOIN section s ON s.id=t.id
    LEFT JOIN vector_policy p ON p.kind='section' AND p.object_id=s.id ORDER BY depth`).all(section);
  if (!policies.length || policies.some((row) => row.visibility !== 'visible' || row.mode === 'closed' || row.depth === 100)) return 'closed';
  const inherited = policies.filter((row) => row.mode);
  // A descendant can narrow an explicit ancestor's permission.
  const available = [...inherited.map((row) => row.mode as PrivacyMode), ...(direct ? [direct] : [])];
  return available.sort((a,b) => privacyModes.indexOf(a) - privacyModes.indexOf(b))[0] ?? 'closed';
}

type SourceRow = SourceRef & {title:string; text:string; time:number|null; revision:number|null; section?:string|null; mode:PrivacyMode; stamp:string};
const reads:Record<SourceRef['kind'],string> = {
  entry:`SELECT title,substr(plain,1,65601) text,updated_at time,revision,section_id section
    FROM entry WHERE id=? AND draft=0 AND state='active' AND id IN (SELECT id FROM visible_entry)`,
  section:`SELECT name title,'' text,created_at time,NULL revision,id section FROM section
    WHERE id=? AND id IN (SELECT id FROM visible_section)`,
  task:`SELECT title,description text,updated_at time,NULL revision FROM task WHERE id=? AND state='active'`,
  material:`SELECT title,description text,updated_at time,NULL revision FROM material WHERE id=? AND state='active'`
};
export function readVectorSource(ref:SourceRef) {
  const record = db().prepare(reads[ref.kind]).get(ref.id) as Omit<SourceRow,keyof SourceRef|'mode'|'stamp'>|undefined;
  if (!record) return undefined;
  const mode = policyFor(ref,record.section);
  const stamp = hash(JSON.stringify([ref.kind,ref.id,record.revision,record.time,record.section,record.title,record.text,mode]));
  return {...record,kind:ref.kind,id:ref.id,mode,stamp};
}
const hrefs = {entry:'/entry/',section:'/',task:'/tasks/',material:'/materials/item/'};
export const sourceHref = (ref:SourceRef,version?:number|null) =>
  hrefs[ref.kind] + encodeURIComponent(ref.id) + (ref.kind === 'entry' && version ? '?history=1&version=' + version : '');

export type RankedSource = SourceRef & {title:string; when:number|null};
export interface SemanticRanker {
  rank(question:string, limit:number):Promise<readonly SourceRef[]>;
}
const tokens = (query:string) => query.match(/[\p{L}\p{M}\p{N}]+/gu)?.slice(0,12) ?? [];
const match = (words:string[], operator:string) => words.map((word) => '"' + word + '"*').join(operator);
export function findVectorSources(query:string,limit=20):RankedSource[] {
  const words = tokens(query);
  const candidates:RankedSource[] = [];
  if (words.length) {
    for (const [kind,table] of [['entry','entry'],['task','task'],['material','material']] as const) {
      const rows = db().prepare(`SELECT t.id,t.title,t.updated_at `+' "when" '+`FROM ${table}_fts
        JOIN ${table} t ON t.rowid=${table}_fts.rowid WHERE ${table}_fts MATCH ? AND t.state='active'
        ${kind==='entry' ? 'AND draft=0 AND id IN (SELECT id FROM visible_entry)' : ''} ORDER BY rank,t.id LIMIT ?`)
        .all(match(words,' OR '),limit) as Omit<RankedSource,'kind'>[];
      candidates.push(...rows.map((row) => ({...row,kind})));
    }
  } else {
    const rows = db().prepare(`SELECT id,title,updated_at "when" FROM entry WHERE state='active' AND draft=0
      AND id IN (SELECT id FROM visible_entry) ORDER BY updated_at DESC LIMIT ?`).all(limit) as Omit<RankedSource,'kind'>[];
    candidates.push(...rows.map((row) => ({...row,kind:'entry' as const})));
  }
  const sections = db().prepare(`SELECT id,name title,created_at "when" FROM section WHERE id IN (SELECT id FROM visible_section)
    AND instr(intra_fold(name),intra_fold(?))>0 ORDER BY position,id LIMIT ?`).all(query,limit) as Omit<RankedSource,'kind'>[];
  return [...candidates,...sections.map((row) => ({...row,kind:'section' as const}))].slice(0,limit);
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
  mode:PrivacyMode; offset:number; when:number|null; events:string[]; revision:number|null; clipped:boolean;
};
export function contextPreview(input:AnalysisSpec,byteLimit:number,automatic=false) {
  const spec = analysisSpec.parse(input);
  const root = readVectorSource(spec.root);
  if (!root || root.mode === 'closed') throw new KnowledgeError(409,'Откройте доступ к выбранному источнику в настройках Вектора.');
  const initial = automatic ? [] : extractContext(spec.root,{depth:Math.min(2,contextLimits.depth),limit:Math.min(16,contextLimits.objects),includeArchive:false});
  const localMatches = automatic ? [] : findVectorSources(spec.question || root.title,12);
  const references = [spec.root,...spec.selected.map((s) => s.source),...(automatic ? [] : priorEvidence(spec.root)),...('objects' in initial ? initial.objects : []),...localMatches]
    .filter((ref):ref is SourceRef => sourceKinds.includes(ref.kind as SourceRef['kind']));
  const unique = new Map(references.map((ref) => [sourceKey(ref),ref]));
  const fragments:VectorFragment[] = [];
  let truncated = ('truncated' in initial && initial.truncated) || unique.size > 10;
  for (const ref of unique.values()) {
    const row = readVectorSource(ref);
    if (!row || row.mode === 'closed' || (automatic && row.mode !== 'full')) { truncated = true; continue; }
    const picked = spec.selected.find((choice) => sourceKey(choice.source) === sourceKey(ref));
    if (row.mode === 'selected' && !picked) { truncated = true; continue; }
    if (fragments.length >= 10) { truncated = true; break; }
    const offset = picked?.start ?? 0;
    const length = picked?.length ?? 1600;
    const masked = row.mode === 'masked';
    const title = masked ? 'Источник ' + (fragments.length + 1) : row.mode === 'selected' ? 'Выбранный фрагмент' : row.title.slice(0,180);
    const content = masked ? '' : row.text.slice(offset,offset+length);
    if (row.mode === 'selected' && !content) { truncated = true; continue; }
    const events = masked || row.mode === 'selected' ? [] : db().prepare(`SELECT action,at FROM knowledge_event
      WHERE object_kind=? AND object_id=? ORDER BY id DESC LIMIT 4`).all(ref.kind,ref.id).map((event) => event.action + ' ' + new Date(Number(event.at)).toISOString());
    fragments.push({key:'S' + (fragments.length+1),source:{kind:ref.kind,id:ref.id},stamp:row.stamp,title,
      displayTitle:row.title,content,mode:row.mode,offset,when:masked || row.mode === 'selected' ? null : row.time,
      events,revision:row.revision,clipped:masked || offset>0 || offset+length<row.text.length});
    if (Buffer.byteLength(JSON.stringify(providerSources(fragments))) > byteLimit) { fragments.pop(); truncated = true; break; }
  }
  if (!fragments.some((fragment) => sourceKey(fragment.source)===sourceKey(spec.root)) || !fragments.some((fragment) => fragment.content.trim() || (fragment.mode==='full' && fragment.title.trim()))) {
    throw new KnowledgeError(409,'Для анализа нужен хотя бы один явно разрешённый текстовый источник.');
  }
  truncated ||= fragments.some((fragment) => fragment.clipped);
  return {fragments,truncated,digest:hash(JSON.stringify([spec,providerSources(fragments),fragments.map(({source,stamp}) => [source,stamp]),truncated]))};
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
