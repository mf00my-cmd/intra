import type { ObjectRef } from '../library/connections';
import { canReadObject, KnowledgeError } from './knowledge-objects';
import { db } from './db';

const editWindow = 5 * 60 * 1000;

export function recordEntryEdit(id: string, at: number, versionRestored: boolean) {
  const last = db().prepare(`SELECT id,action,at FROM knowledge_event
    WHERE object_kind='entry' AND object_id=? ORDER BY id DESC LIMIT 1`).get(id);
  const related = db().prepare(`SELECT id FROM knowledge_event
    WHERE related_kind='entry' AND related_id=? ORDER BY id DESC LIMIT 1`).get(id);
  if (!versionRestored && last?.action === 'edited' && at - Number(last.at) < editWindow &&
      (!related || Number(related.id) < Number(last.id))) {
    db().prepare('UPDATE knowledge_event SET at=? WHERE id=?').run(at, last.id as number);
    return;
  }
  db().prepare(`INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES ('entry',?,?,?)`)
    .run(id, versionRestored ? 'version_restored' : 'edited', at);
}

export function readEvents(object: ObjectRef, includeArchive: boolean, limit: number, before = Number.MAX_SAFE_INTEGER) {
  if (!canReadObject(object, includeArchive)) throw new KnowledgeError(404, 'Объект не найден.');
  const { kind, id } = object;
  const rows = db().prepare(`SELECT * FROM (
    SELECT * FROM (SELECT * FROM knowledge_event WHERE object_kind=? AND object_id=? AND id<? ORDER BY id DESC LIMIT ?)
    UNION SELECT * FROM (SELECT * FROM knowledge_event WHERE related_kind=? AND related_id=? AND id<? ORDER BY id DESC LIMIT ?)
  ) ORDER BY id DESC LIMIT ?`).all(kind, id, before, limit + 1, kind, id, before, limit + 1, limit + 1);
  const items = rows.slice(0, limit).map((event) => {
    const isOwner = event.object_kind === kind && event.object_id === id;
    const otherKind = isOwner ? event.related_kind : event.object_kind;
    const otherId = isOwner ? event.related_id : event.object_id;
    const other = otherKind === 'section' || otherKind === 'entry' || otherKind === 'task' || otherKind === 'material' || otherKind === 'vector' ? { kind: otherKind, id: String(otherId) } as ObjectRef : null;
    return { id: Number(event.id), action: event.action, at: event.at, relation: event.relation,
      direction: isOwner ? 'out' : 'in', related: other && canReadObject(other, includeArchive) ? other : null };
  });
  return { items, next: rows.length > limit ? items.at(-1)?.id ?? null : null };
}
