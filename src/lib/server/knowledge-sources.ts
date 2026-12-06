import { randomUUID } from 'node:crypto';
import { transaction } from '../../../scripts/database.mjs';
import type { ObjectRef } from '../library/connections';
import { db } from './db';
import { canReadObject, KnowledgeError } from './knowledge-objects';

export function changeSource(object: ObjectRef, command: {
  version?: number;
  title?: string;
  url?: string;
  citation?: string;
  remove?: string;
}) {
  return transaction(db(), () => {
    if (!canReadObject(object, true)) throw new KnowledgeError(404, 'Объект не найден.');
    if (command.remove) {
      const result = db().prepare('DELETE FROM knowledge_source WHERE id=? AND object_kind=? AND object_id=?')
        .run(command.remove, object.kind, object.id);
      if (!result.changes) throw new KnowledgeError(404, 'Источник не найден.');
      return {};
    }
    if (command.version !== undefined && (object.kind !== 'entry' ||
      !db().prepare('SELECT 1 FROM entry_version WHERE id=? AND entry_id=?').get(command.version, object.id))) {
      throw new KnowledgeError(404, 'Версия не найдена.');
    }
    const id = randomUUID();
    db().prepare('INSERT INTO knowledge_source VALUES (?,?,?,?,?,?,?,?)')
      .run(id, object.kind, object.id, command.version ?? null, command.title ?? '',
        command.url ?? null, command.citation ?? null, Date.now());
    return { id };
  });
}

export function listSources(object: ObjectRef, page: number, includeArchive: boolean) {
  if (!canReadObject(object, includeArchive)) throw new KnowledgeError(404, 'Объект не найден.');
  const rows = db().prepare(`SELECT id,version_id,title,url,citation,created_at FROM knowledge_source
    WHERE object_kind=? AND object_id=? ORDER BY version_id,created_at DESC,id LIMIT 21 OFFSET ?`)
    .all(object.kind, object.id, (page - 1) * 20);
  return { items: rows.slice(0, 20), more: rows.length > 20 };
}
