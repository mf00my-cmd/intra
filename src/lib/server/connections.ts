import { db } from './db';
import type { ConnectionRelation, KnowledgeEdge, KnowledgeItem, ObjectRef } from '../library/connections';

export class ConnectionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const sectionReach = `WITH RECURSIVE tree(id) AS (
  SELECT ?
  UNION SELECT s.id FROM section s JOIN tree t ON s.parent_id=t.id
  UNION SELECT c.target_id FROM knowledge_connection c JOIN tree t ON c.source_id=t.id
    WHERE c.source_kind='section' AND c.target_kind='section' AND c.relation='inclusion'
)`;

export function reachesSection(from: string, target: string) {
  return Boolean(db().prepare(`${sectionReach} SELECT 1 FROM tree WHERE id=?`).get(from, target));
}

function visibleObject(ref: ObjectRef) {
  return ref.kind === 'section'
    ? db().prepare('SELECT 1 FROM section WHERE id=?').get(ref.id)
    : db().prepare("SELECT 1 FROM entry WHERE id=? AND state!='trash'").get(ref.id);
}

export function changeConnection(source: ObjectRef, target: ObjectRef, relation: ConnectionRelation, linked: boolean) {
  if (source.kind === target.kind && source.id === target.id) throw new ConnectionError(422, 'Выберите другой объект.');
  if (relation === 'inclusion' && source.kind !== 'section') throw new ConnectionError(422, 'Включать объекты можно только в раздел.');
  if (!visibleObject(source) || !visibleObject(target)) throw new ConnectionError(404, 'Объект не найден.');
  if (relation === 'semantic' && (source.kind > target.kind || (source.kind === target.kind && source.id > target.id))) {
    [source, target] = [target, source];
  }
  const values = [source.kind, source.id, target.kind, target.id, relation] as const;
  if (!linked) {
    db().prepare('DELETE FROM knowledge_connection WHERE (source_kind,source_id,target_kind,target_id,relation)=(?,?,?,?,?)').run(...values);
    return;
  }
  if (relation === 'inclusion' && target.kind === 'section' && reachesSection(target.id, source.id)) {
    throw new ConnectionError(409, 'Такое включение замкнёт дерево разделов.');
  }
  if (relation === 'inclusion' && (target.kind === 'section'
    ? db().prepare('SELECT 1 FROM section WHERE id=? AND parent_id=?').get(target.id, source.id)
    : db().prepare('SELECT 1 FROM entry WHERE id=? AND section_id=?').get(target.id, source.id))) {
    throw new ConnectionError(409, 'Объект уже находится в этом разделе.');
  }
  db().prepare('INSERT INTO knowledge_connection VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING').run(...values);
}

const objectTitle = "CASE o.kind WHEN 'section' THEN s.name ELSE coalesce(nullif(trim(e.title),''),'Без заголовка') END";
const objectColumns = `o.kind, o.object_id id, ${objectTitle} title,
  CASE o.kind WHEN 'section' THEN '/' ELSE '/entry/' END || o.object_id href`;
const joinObjects = `LEFT JOIN section s ON o.kind='section' AND s.id=o.object_id
  LEFT JOIN entry e ON o.kind='entry' AND e.id=o.object_id`;
const visible = "(s.id IS NOT NULL OR (e.id IS NOT NULL AND e.state!='trash'))";

export function connectionsFor(ref: ObjectRef) {
  return db().prepare(`WITH edges(kind,id,relation,direction) AS (
    SELECT target_kind,target_id,relation,'out' FROM knowledge_connection WHERE source_kind=? AND source_id=?
    UNION ALL SELECT source_kind,source_id,relation,'in' FROM knowledge_connection WHERE target_kind=? AND target_id=?
  ) SELECT ${objectColumns}, edges.relation, edges.direction
    FROM edges JOIN knowledge_object o ON o.kind=edges.kind AND o.object_id=edges.id
    ${joinObjects} WHERE ${visible} ORDER BY edges.relation,intra_fold(title),o.kind,o.object_id`)
    .all(ref.kind, ref.id, ref.kind, ref.id) as KnowledgeEdge[];
}

export function searchConnectionObjects(ref: ObjectRef, query: string) {
  return db().prepare(`SELECT ${objectColumns} FROM knowledge_object o ${joinObjects}
    WHERE ${visible} AND NOT (o.kind=? AND o.object_id=?)
    AND (instr(intra_fold(${objectTitle}),intra_fold(?))>0 OR e.rowid IN (
      SELECT rowid FROM entry_fts WHERE entry_fts MATCH ?
    )) ORDER BY intra_fold(title),o.kind,o.object_id LIMIT 30`)
    .all(ref.kind, ref.id, query,
      query.match(/[\p{L}\p{N}\p{M}]+/gu)?.slice(0,12).map((token) => '"' + token + '"*').join(' AND ') || '""') as KnowledgeItem[];
}

export const includedSections = (id: string) => connectionsFor({ kind: 'section', id })
  .filter((edge) => edge.kind === 'section' && edge.relation === 'inclusion' && edge.direction === 'out');
