import type { ObjectRef } from '../library/connections';
import { db } from './db';
import { objectState, KnowledgeError, type ObjectState } from './knowledge-objects';
import { readEvents } from './knowledge-events';

export const CONTEXT_MAX_BYTES = 64 * 1024;
const neighborLimit = 24;
const itemLimit = 6;
const excerptLength = 1400;

type Edge = { from: ObjectRef; to: ObjectRef; relation: 'parent' | 'semantic' | 'inclusion' | 'text' };
type Options = { depth: number; limit: number; includeArchive: boolean };
const keyOf = ({ kind, id }: ObjectRef) => kind + ':' + id;

function neighbors(object: ObjectRef, includeArchive: boolean) {
  const limit = neighborLimit + 1;
  const { id, kind } = object;
  const result: Edge[] = [];
  let truncated = false;
  function collect(
    rows: { id: string; kind: ObjectRef['kind'] }[],
    relation: Edge['relation'],
    incoming = false
  ) {
    if (rows.length === limit) truncated = true;
    for (const neighbor of rows.slice(0, neighborLimit)) {
      result.push({ from: incoming ? neighbor : object, to: incoming ? object : neighbor, relation });
    }
  }
  const database = db();
  const entryVisibility = includeArchive ? "state!='trash'" : "state='active'";
  if (kind === 'section') {
    collect(database.prepare("SELECT parent_id id,'section' kind FROM section WHERE id=? AND parent_id IS NOT NULL")
      .all(id) as { id: string; kind: 'section' }[], 'parent', true);
    collect(database.prepare("SELECT id,'section' kind FROM section WHERE parent_id=? ORDER BY position,id LIMIT ?")
      .all(id, limit) as { id: string; kind: 'section' }[], 'parent');
    collect(database.prepare(`SELECT id,'entry' kind FROM entry WHERE section_id=? AND ${entryVisibility}
      ORDER BY position,id LIMIT ?`).all(id, limit) as { id: string; kind: 'entry' }[], 'parent');
  } else {
    collect(database.prepare("SELECT section_id id,'section' kind FROM entry WHERE id=?").all(id) as { id: string; kind: 'section' }[], 'parent', true);
    for (const [own, other, incoming] of [['source','target',false],['target','source',true]] as const) {
      collect(database.prepare(`SELECT e.id,'entry' kind FROM entry_link l JOIN entry e ON e.id=l.${other}
        WHERE l.${own}=? AND e.${entryVisibility} ORDER BY e.id LIMIT ?`)
        .all(id, limit) as { id: string; kind: 'entry' }[], 'text', incoming);
    }
  }

  for (const [own, other, incoming] of [['source','target',false],['target','source',true]] as const) {
    const rows = database.prepare(`SELECT c.${other}_id id,c.${other}_kind kind,c.relation
      FROM knowledge_connection c
      WHERE c.${own}_kind=? AND c.${own}_id=?
      AND (c.${other}_kind='section' OR (c.${other}_kind='entry' AND EXISTS(
        SELECT 1 FROM entry WHERE id=c.${other}_id AND ${entryVisibility}
      ))) ORDER BY c.${other}_kind,c.${other}_id,c.relation LIMIT ?`)
      .all(kind, id, limit) as { id: string; kind: ObjectRef['kind']; relation: 'semantic' | 'inclusion' }[];
    if (rows.length === limit) truncated = true;
    for (const { relation, ...neighbor } of rows.slice(0, neighborLimit)) {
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
  const versions = kind === 'entry' ? database.prepare(`SELECT id,title,saved_at,substr(plain,1,?) content,
      length(plain)>? excerpt FROM entry_version WHERE entry_id=? ORDER BY id DESC LIMIT ?`)
    .all(excerptLength, excerptLength, id, itemLimit + 1) : [];
  const sources = database.prepare(`SELECT id,version_id,title,url,citation,created_at FROM knowledge_source
    WHERE object_kind=? AND object_id=? ORDER BY created_at DESC,id LIMIT ?`).all(kind, id, itemLimit + 1);
  const chronology = readEvents(object, includeArchive, itemLimit);
  const attachments = kind === 'entry' ? database.prepare(`SELECT a.id,a.filename,a.mime,a.size
      FROM entry_attachment l JOIN attachment a ON a.id=l.attachment_id
      WHERE l.entry_id=? ORDER BY a.id LIMIT ?`).all(id, itemLimit + 1) : [];
  return { ...object, state, depth, ...(section ?? entry),
    versions: versions.slice(0, itemLimit), sources: sources.slice(0, itemLimit),
    events: chronology.items, attachments: attachments.slice(0, itemLimit),
    truncated: chronology.next !== null || [versions, sources, attachments].some((list) => list.length > itemLimit) };
}

export function extractContext(root: ObjectRef, options: Options) {
  const database = db();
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
  const rootState = objectState(root);
  if (!rootState || rootState === 'trash' || (rootState === 'archive' && !includeArchive)) {
    throw new KnowledgeError(404, 'Объект не найден.');
  }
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
    if (bytes + size > CONTEXT_MAX_BYTES - 256) { result.truncated = true; return false; }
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
