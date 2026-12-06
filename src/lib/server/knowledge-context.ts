import type { ObjectRef } from '../library/connections';
import { db } from './db';
import { objectState, KnowledgeError, type ObjectState } from './knowledge-objects';
import { readEvents } from './knowledge-events';

import { contextLimits } from './knowledge-limits';
const neighborLimit = 24;
const itemLimit = 6;
const excerptLength = 1400;

type Edge = { from: ObjectRef; to: ObjectRef; relation: 'parent' | 'semantic' | 'inclusion' | 'text' };
type Options = { depth: number; limit: number; includeArchive: boolean };
const keyOf = ({ kind, id }: ObjectRef) => kind + ':' + id;

function neighbors(object: ObjectRef, includeArchive: boolean, batch = neighborLimit, offset = 0) {
  const limit = batch + 1;
  const { id, kind } = object;
  const result: Edge[] = [];
  let truncated = false;
  function collect(
    rows: { id: string; kind: ObjectRef['kind'] }[],
    relation: Edge['relation'],
    incoming = false
  ) {
    if (rows.length === limit) truncated = true;
    for (const neighbor of rows.slice(0, batch)) {
      result.push({ from: incoming ? neighbor : object, to: incoming ? object : neighbor, relation });
    }
  }
  const database = db();
  const entryVisibility = includeArchive ? "state!='trash'" : "state='active'";
  if (kind === 'section') {
    if (!offset) collect(database.prepare("SELECT parent_id id,'section' kind FROM section WHERE id=? AND parent_id IN (SELECT id FROM live_section)")
      .all(id) as { id: string; kind: 'section' }[], 'parent', true);
    collect(database.prepare("SELECT id,'section' kind FROM section WHERE parent_id=? AND id IN (SELECT id FROM live_section) ORDER BY position,id LIMIT ? OFFSET ?")
      .all(id, limit, offset) as { id: string; kind: 'section' }[], 'parent');
    collect(database.prepare(`SELECT id,'entry' kind FROM entry WHERE section_id=? AND ${entryVisibility} AND id IN (SELECT id FROM live_entry)
      ORDER BY position,id LIMIT ? OFFSET ?`).all(id, limit, offset) as { id: string; kind: 'entry' }[], 'parent');
  } else if (kind === 'entry') {
    if (!offset) collect(database.prepare("SELECT section_id id,'section' kind FROM entry WHERE id=? AND section_id IN (SELECT id FROM live_section)").all(id) as { id: string; kind: 'section' }[], 'parent', true);
    for (const [own, other, incoming] of [['source','target',false],['target','source',true]] as const) {
      collect(database.prepare(`SELECT e.id,'entry' kind FROM entry_link l JOIN entry e ON e.id=l.${other}
        WHERE l.${own}=? AND e.${entryVisibility} AND e.id IN (SELECT id FROM live_entry) ORDER BY e.id LIMIT ? OFFSET ?`)
        .all(id, limit, offset) as { id: string; kind: 'entry' }[], 'text', incoming);
    }
  }

  if (kind === 'task') {
    if (!offset) collect(database.prepare(`SELECT p.id,'task' kind FROM task t JOIN task p ON p.id=t.parent_task
      WHERE t.id=? AND p.${entryVisibility}`).all(id) as { id:string; kind:'task' }[], 'parent', true);
    collect(database.prepare(`SELECT id,'task' kind FROM task WHERE parent_task=? AND ${entryVisibility}
      ORDER BY id LIMIT ? OFFSET ?`).all(id,limit,offset) as { id:string; kind:'task' }[], 'parent');
  }

  for (const [own, other, incoming] of [['source','target',false],['target','source',true]] as const) {
    const rows = database.prepare(`SELECT c.${other}_id id,c.${other}_kind kind,c.relation
      FROM knowledge_connection c
      WHERE c.${own}_kind=? AND c.${own}_id=?
      AND ((c.${other}_kind='section' AND c.${other}_id IN (SELECT id FROM live_section)) OR (c.${other}_kind='entry' AND EXISTS(
        SELECT 1 FROM entry WHERE id=c.${other}_id AND ${entryVisibility} AND id IN (SELECT id FROM live_entry)
      )) OR (c.${other}_kind='task' AND EXISTS(
        SELECT 1 FROM task WHERE id=c.${other}_id AND ${entryVisibility}
      )) OR (c.${other}_kind='material' AND EXISTS(SELECT 1 FROM material WHERE id=c.${other}_id AND state='active')) OR (c.${other}_kind='vector' AND EXISTS(SELECT 1 FROM vector_item WHERE id=c.${other}_id AND merged_into IS NULL))) ORDER BY c.${other}_kind,c.${other}_id,c.relation LIMIT ? OFFSET ?`)
      .all(kind, id, limit, offset) as { id: string; kind: ObjectRef['kind']; relation: 'semantic' | 'inclusion' }[];
    if (rows.length === limit) truncated = true;
    for (const { relation, ...neighbor } of rows.slice(0, batch)) {
      result.push({ from: incoming ? neighbor : object, to: incoming ? object : neighbor, relation });
    }
  }
  return { edges: result, truncated };
}

function objectDetails(object: ObjectRef, state: ObjectState, depth: number, includeArchive: boolean) {
  const database = db();
  const { id, kind } = object;
  const section = kind === 'section'
    ? database.prepare('SELECT name title,created_at FROM section WHERE id=?').get(id) : undefined;
  const entry = kind === 'entry'
    ? database.prepare(`SELECT title,created_at,updated_at,revision,substr(plain,1,?) content,
        length(plain)>? excerpt FROM entry WHERE id=?`).get(excerptLength, excerptLength, id) : undefined;
  const task = kind === 'task' ? database.prepare(`SELECT title,created_at,updated_at,due_day,due_at,status,priority,
    substr(description,1,?) content,length(description)>? excerpt FROM task WHERE id=?`).get(excerptLength,excerptLength,id) : undefined;
  const material = kind === 'material' ? database.prepare(`SELECT title,created_at,updated_at,category,url,source,authors,doi,published,
     substr(description,1,?) content,length(description)>? excerpt FROM material WHERE id=?`).get(excerptLength,excerptLength,id) : undefined;
  const vector = kind === 'vector' ? database.prepare('SELECT title,kind vector_type,created_at,updated_at,review FROM vector_item WHERE id=?').get(id) : undefined;
  const versions = kind === 'entry' ? database.prepare(`SELECT id,title,saved_at,substr(plain,1,?) content,
      length(plain)>? excerpt FROM entry_version WHERE entry_id=? ORDER BY id DESC LIMIT ?`)
    .all(excerptLength, excerptLength, id, itemLimit + 1) : [];
  const sources = database.prepare(`SELECT id,version_id,title,url,citation,created_at FROM knowledge_source
    WHERE object_kind=? AND object_id=? ORDER BY created_at DESC,id LIMIT ?`).all(kind, id, itemLimit + 1);
  const chronology = readEvents(object, includeArchive, itemLimit);
  const attachments = kind === 'entry' ? database.prepare(`SELECT a.id,a.filename,a.mime,a.size
      FROM entry_attachment l JOIN attachment a ON a.id=l.attachment_id
      WHERE l.entry_id=? ORDER BY a.id LIMIT ?`).all(id, itemLimit + 1) : kind === 'material' ? database.prepare(`SELECT a.id,a.filename,a.mime,a.size
      FROM material m JOIN attachment a ON a.id=m.asset_id WHERE m.id=?`).all(id) : [];
  return { ...object, state, depth, ...(section ?? entry ?? task ?? material ?? vector),
    versions: versions.slice(0, itemLimit), sources: sources.slice(0, itemLimit),
    events: chronology.items, attachments: attachments.slice(0, itemLimit),
    truncated: Boolean((entry ?? task ?? material)?.excerpt) || versions.some((version) => Boolean(version.excerpt)) || chronology.next !== null || [versions, sources, attachments].some((list) => list.length > itemLimit) };
}

export function extractContext(root: ObjectRef, options: Options) {
  if (!Number.isInteger(options.depth) || options.depth < 0 || options.depth > contextLimits.depth ||
      !Number.isInteger(options.limit) || options.limit < 1 || options.limit > contextLimits.objects) {
    throw new KnowledgeError(422, 'Превышен допустимый предел контекста.');
  }
  const database = db();
  if (database.isTransaction) return readContext(root,options);
  database.exec('BEGIN');
  try {
    const result = readContext(root, options);
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function readContext(root: ObjectRef, { depth, limit, includeArchive }: Options) {
  requireReadable(root, includeArchive);
  const result = { root, objects: [] as ReturnType<typeof objectDetails>[], edges: [] as Edge[], truncated: false };
  const pending = [{ object: root, distance: 0 }];
  const seen = new Set([keyOf(root)]);
  const accepted = new Set<string>();
  const edges = new Map<string, Edge>();
  const detailsByObject: Array<{ object: ReturnType<typeof objectDetails>; details: ReturnType<typeof objectDetails> }> = [];
  let bytes = 0;
  // Object and edge payloads use the same byte budget. The envelope gets a fixed allowance.
  const fits = (value: object) => {
    const size = Buffer.byteLength(JSON.stringify(value)) + 1;
    if (bytes + size > contextLimits.bytes - 256) { result.truncated = true; return false; }
    bytes += size;
    return true;
  };

  for (const { object, distance } of pending) {
    const state = objectState(object);
    if (!state || state === 'trash' || (state === 'archive' && !includeArchive)) continue;
    const details = objectDetails(object, state, distance, includeArchive);
    const base = { ...details, versions: [], sources: [], events: [], attachments: [] };
    if (!fits(base)) break;
    result.objects.push(base);
    detailsByObject.push({ object: base, details });
    accepted.add(keyOf(object));
    const links = neighbors(object, includeArchive);
    result.truncated ||= details.truncated || links.truncated;
    for (const edge of links.edges) {
      const from = keyOf(edge.from);
      const to = keyOf(edge.to);
      const neighbor = from === keyOf(object) ? edge.to : edge.from;
      const key = keyOf(neighbor);
      edges.set([from, to, edge.relation].join('/'), edge);
      if (seen.has(key)) continue;
      if (distance >= depth || pending.length >= limit) { result.truncated = true; continue; }
      seen.add(key);
      pending.push({ object: neighbor, distance: distance + 1 });
    }
  }
  for (const edge of edges.values()) {
    if (!accepted.has(keyOf(edge.from)) || !accepted.has(keyOf(edge.to))) continue;
    if (!fits(edge)) break;
    result.edges.push(edge);
  }
  // Reserve space for objects and their edges before spending the budget on auxiliary excerpts.
  for (const { object, details } of detailsByObject) {
    for (const group of ['sources', 'versions', 'events', 'attachments'] as const) {
      const current: object[] = object[group];
      for (const item of details[group]) {
        if (fits(item)) current.push(item);
        else object.truncated = true;
      }
    }
  }
  return result;
}

export function readNeighborPage(root: ObjectRef, includeArchive: boolean, page: number) {
  requireReadable(root, includeArchive);
  const batch = 8;
  const result = neighbors(root, includeArchive, batch, (page - 1) * batch);
  return { root, ...result, truncated: page > 1 || result.truncated, nextPage: result.truncated && page < 10_000 ? page + 1 : null };
}

export function readContentPage(root: ObjectRef, includeArchive: boolean, page: number, version?: number) {
  requireReadable(root, includeArchive);
  if (root.kind !== 'entry') throw new KnowledgeError(404, 'Запись не найдена.');
  const database = db();
  const offset = (page - 1) * excerptLength;
  const query = version === undefined
    ? database.prepare('SELECT revision,substr(plain,?,?) content,length(plain)>? more FROM entry WHERE id=?')
      .get(offset + 1, excerptLength, offset + excerptLength, root.id)
    : database.prepare('SELECT id version,substr(plain,?,?) content,length(plain)>? more FROM entry_version WHERE entry_id=? AND id=?')
      .get(offset + 1, excerptLength, offset + excerptLength, root.id, version);
  if (!query) throw new KnowledgeError(404, 'Версия не найдена.');
  const { more, ...details } = query;
  return { root, ...details, truncated: page > 1 || Boolean(more), nextPage: more && page < 10_000 ? page + 1 : null };
}

export function readVersionPage(root: ObjectRef, includeArchive: boolean, before = Number.MAX_SAFE_INTEGER) {
  requireReadable(root, includeArchive);
  if (root.kind !== 'entry') throw new KnowledgeError(404, 'Запись не найдена.');
  const rows = db().prepare(`SELECT id,title,saved_at FROM entry_version
    WHERE entry_id=? AND id<? ORDER BY id DESC LIMIT 21`).all(root.id, before);
  const items = rows.slice(0, 20);
  return { items, next: rows.length > 20 ? items.at(-1)?.id ?? null : null };
}

function requireReadable(root: ObjectRef, includeArchive: boolean) {
  const state = objectState(root);
  if (!state || state === 'trash' || (state === 'archive' && !includeArchive)) {
    throw new KnowledgeError(404, 'Объект не найден.');
  }
}
