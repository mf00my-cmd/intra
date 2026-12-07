import { emptyTrash, setVisibility } from './section-lifecycle';
import { materialCommands, mutateMaterial, emptyMaterialTrash } from './materials';
import { taskCommands, mutateTask } from './tasks';
import { randomUUID } from 'node:crypto';
import type { SQLInputValue } from 'node:sqlite';
import { z } from 'zod';
import { transaction } from '../../../scripts/database.mjs';
import { changeConnection, reachesSection, sectionReach } from './connections';
import { recordEntryEdit } from './knowledge-events';
import { objectKinds } from './knowledge-objects';
import { db } from './db';
import { sectionIcons } from '../library/model';
import type { EntryState, EntrySummary, Section } from '../library/model';
import { copyAttachmentLinks, retireUnlinked, syncAttachments } from './attachments';
import { prepareDocument } from './document';

const pageSize = 20;
const versionWindow = 5 * 60 * 1000;
const columns = "e.id,e.section_id,e.title,substr(e.plain,1,160) preview,e.state,e.draft,e.created_at,e.updated_at,e.version_at,EXISTS(SELECT 1 FROM entry_section_link l WHERE l.entry_id=e.id AND l.section_id!=e.section_id) linked,(SELECT json_group_array(scope) FROM entry_pin WHERE entry_id=e.id) pin_scopes";
const compactColumns = columns.replace('substr(e.plain,1,160) preview', "'' preview");

export type Entry = EntrySummary & {
  document: string; plain: string; revision: number; version_at: number;
  viewed_at: number | null; read_position: number; before_trash: 'active' | 'archive';
};
type Version = { id: number; title: string; document: string; plain: string; saved_at: number };

export class LibraryError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function required<T>(value: T | undefined, message: string): T {
  if (!value) throw new LibraryError(404, message);
  return value;
}

export const sectionsList = (visibleOnly = false) => db().prepare(`SELECT s.*, EXISTS(SELECT 1 FROM section_pin sp WHERE sp.section_id=s.id) pinned,
    (SELECT json_group_array(c.target_id) FROM knowledge_connection c
      WHERE c.source_kind='section' AND c.source_id=s.id AND c.target_kind='section' AND c.relation='inclusion') included_ids
    FROM section s ${visibleOnly ? "WHERE s.id IN (SELECT id FROM visible_section)" : ""} ORDER BY position,id`).all() as Section[];
export function childCounts(parent: string) {
  const rows = db().prepare(`WITH RECURSIVE tree(root,id) AS (
    SELECT id,id FROM section WHERE parent_id=?
    UNION ALL SELECT tree.root,s.id FROM tree JOIN section s ON s.parent_id=tree.id
  ) SELECT tree.root,count(e.id) n FROM tree LEFT JOIN entry e
    ON e.section_id=tree.id AND e.state='active' GROUP BY tree.root`).all(parent);
  return Object.fromEntries(rows.map((row) => [String(row.root), Number(row.n)]));
}

export const getSection = (id: string) => db().prepare('SELECT * FROM section WHERE id=?').get(id) as Section | undefined;
const requireSection = (id: string) => required(getSection(id), 'Раздел не найден.');
export const getEntry = (id: string) => db().prepare('SELECT *,substr(plain,1,160) preview FROM entry WHERE id=?').get(id) as Entry | undefined;
const requireEntry = (id: string) => required(getEntry(id), 'Запись не найдена.');
const entries = (sql: string, ...args: SQLInputValue[]) => db().prepare(sql).all(...args) as EntrySummary[];

export function pins(scope: string) {
  return entries(`SELECT ${compactColumns} FROM entry_pin p JOIN entry e ON e.id=p.entry_id
    WHERE p.scope=? AND e.state='active' AND e.id IN (SELECT id FROM visible_entry) ORDER BY p.position,p.entry_id`, scope);
}

export const pinScopes = (id: string) => db().prepare(
  'SELECT scope FROM entry_pin WHERE entry_id=? ORDER BY scope'
).all(id).map((row) => String(row.scope));

export const recent = (viewed = false) => entries(
  `SELECT ${columns} FROM entry e WHERE e.state='active' AND e.id IN (SELECT id FROM visible_entry) AND ${viewed ? 'e.viewed_at IS NOT NULL' : 'e.draft=0'}
  ORDER BY ${viewed ? 'e.viewed_at' : 'e.updated_at'} DESC,e.id LIMIT 6`
);

export function related(id: string) {
  return entries(`SELECT ${columns} FROM entry e WHERE e.state!='trash' AND e.id IN (SELECT id FROM live_entry) AND (
    e.id IN (SELECT target FROM entry_link WHERE source=?) OR e.id IN (SELECT source FROM entry_link WHERE target=?) OR
    e.id IN (SELECT target FROM entry_manual_link WHERE source=?) OR
    e.id IN (SELECT source FROM entry_manual_link WHERE target=?))
    ORDER BY e.updated_at DESC LIMIT 50`, id, id, id, id);
}

export function manualNotes(id: string) {
  return entries(`SELECT ${compactColumns} FROM entry e JOIN entry_manual_link l
    ON (l.source=? AND l.target=e.id) OR (l.target=? AND l.source=e.id)
    WHERE e.state!='trash' AND e.id IN (SELECT id FROM live_entry) ORDER BY e.updated_at DESC,e.id`, id, id);
}

export function linkedTopics(id: string) {
  return db().prepare('SELECT s.* FROM entry_section_link l JOIN section s ON s.id=l.section_id WHERE l.entry_id=? ORDER BY s.position,s.id')
    .all(id) as Section[];
}

export function versions(id: string, page: number) {
  const offset = (page - 1) * pageSize;
  const items = db().prepare('SELECT id,title,saved_at FROM entry_version WHERE entry_id=? ORDER BY id DESC LIMIT ? OFFSET ?')
    .all(id, pageSize + 1, offset) as Omit<Version, 'document' | 'plain'>[];
  return { items: items.slice(0, pageSize), more: items.length > pageSize };
}

export const getVersion = (id: string, version: number) => db().prepare(
  'SELECT id,title,document,plain,saved_at FROM entry_version WHERE entry_id=? AND id=?'
).get(id, version) as Version | undefined;

export function pageNumber(value: string | null) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= 100000 ? number : 1;
}

export function calendarBounds(value: string) {
  if (!/^\d{4}(?:-\d{2}){0,2}$/.test(value)) return null;
  const [year, month = 1, day = 1] = value.split('-').map(Number);
  if (year < 1970 || year > 9998) return null;
  const start = Date.UTC(year, month - 1, day);
  if (!new Date(start).toISOString().startsWith(value)) return null;
  const end = value.length === 4 ? Date.UTC(year + 1, 0, 1)
    : value.length === 7 ? Date.UTC(year, month, 1) : Date.UTC(year, month - 1, day + 1);
  const moscow = 3 * 60 * 60 * 1000;
  return { start: start - moscow, end: end - moscow };
}

type Filter = {
  section?: string; nested?: boolean; state?: EntryState | 'searchable';
  date?: string; from?: string; to?: string; sort?: string; page: number;
  query?: string; skipPins?: boolean; pinFirst?: boolean; onlyPinned?: boolean; withAssets?: boolean; physicalOnly?: boolean;
};

function conditions(filter: Filter) {
  const args: SQLInputValue[] = [];
  let prefix = '';
  if (filter.section && filter.nested) {
    prefix = sectionReach;
    args.push(filter.section);
  }
  const predicates: string[] = [];
  if (filter.state !== 'trash') predicates.push('e.id IN (SELECT id FROM visible_entry)');
  if (filter.state === 'searchable') predicates.push("e.state!='trash'");
  else {
    predicates.push('e.state=?');
    args.push(filter.state ?? 'active');
  }
  if (filter.section) {
    if (filter.nested) predicates.push('(e.section_id IN (SELECT id FROM tree INTERSECT SELECT id FROM visible_section) OR EXISTS(SELECT 1 FROM entry_section_link l WHERE l.entry_id=e.id AND l.section_id IN (SELECT id FROM tree INTERSECT SELECT id FROM visible_section)))');
    else if (filter.physicalOnly) {
      predicates.push('e.section_id=?');
      args.push(filter.section);
    } else {
      const pinnedHere = filter.pinFirst ? ' OR EXISTS(SELECT 1 FROM entry_pin ep WHERE ep.entry_id=e.id AND ep.scope=?)' : '';
      predicates.push('(e.section_id=? OR EXISTS(SELECT 1 FROM entry_section_link l WHERE l.entry_id=e.id AND l.section_id=?)' + pinnedHere + ')');
      args.push(filter.section, filter.section);
      if (filter.pinFirst) args.push(filter.section);
    }
    if (filter.skipPins) {
      predicates.push('NOT EXISTS(SELECT 1 FROM entry_pin p WHERE p.entry_id=e.id AND p.scope=?)');
      args.push(filter.section);
    }
  }
  if (filter.onlyPinned) predicates.push('EXISTS(SELECT 1 FROM entry_pin ep WHERE ep.entry_id=e.id)');
  if (filter.withAssets) predicates.push('EXISTS(SELECT 1 FROM entry_attachment ea WHERE ea.entry_id=e.id)');
  for (const [value, lower] of [[filter.date || filter.from, true], [filter.date || filter.to, false]] as const) {
    const bounds = value && calendarBounds(value);
    if (bounds) {
      predicates.push(lower ? 'e.created_at>=?' : 'e.created_at<?');
      args.push(lower ? bounds.start : bounds.end);
    }
  }
  return { prefix, args, predicates };
}

export function catalog(filter: Filter) {
  const { prefix, args, predicates } = conditions(filter);
  const terms = filter.query?.normalize('NFC').match(/[\p{L}\p{N}\p{M}]+/gu)?.slice(0, 12);
  if (filter.query && !terms?.length) return { items: [], more: false };
  if (terms?.length) {
    predicates.push('entry_fts MATCH ?');
    args.push(terms.map((term) => '"' + term + '"*').join(' AND '));
  }
  const sorting = filter.sort === 'old' ? 'e.created_at ASC' :
    filter.sort === 'title' ? 'intra_fold(e.title) ASC' :
    filter.sort === 'manual' ? 'e.position ASC' :
    filter.sort === 'updated' ? 'e.updated_at DESC' :
    filter.sort === 'relevance' && terms?.length ? 'bm25(entry_fts,5,1)' : 'e.created_at DESC';
  const pinOrder = filter.pinFirst && filter.section
    ? 'COALESCE((SELECT position FROM entry_pin WHERE scope=? AND entry_id=e.id), 9223372036854775807),'
    : '';
  if (pinOrder && filter.section) args.push(filter.section);
  const items = entries(`${prefix} SELECT ${columns} FROM entry e
    ${terms?.length ? 'JOIN entry_fts ON entry_fts.rowid=e.rowid' : ''}
    WHERE ${predicates.join(' AND ')} ORDER BY ${pinOrder}${sorting},e.id LIMIT ? OFFSET ?`,
  ...args, pageSize + 1, (filter.page - 1) * pageSize);
  return { items: items.slice(0, pageSize), more: items.length > pageSize };
}

export function calendar(filter: Filter) {
  const { prefix, args, predicates } = conditions(filter);
  const length = filter.date?.length;
  const pattern = length === 4 ? '%Y-%m' : length === 7 ? '%Y-%m-%d' : '%Y';
  const items = db().prepare(`${prefix} SELECT strftime('${pattern}', e.created_at/1000, 'unixepoch','+3 hours') as period,
    count(*) as count FROM entry e WHERE ${predicates.join(' AND ')}
    GROUP BY period ORDER BY period DESC`).all(...args) as { period: string; count: number }[];
  return items;
}

function sectionOrder(id: string, direction: 'up' | 'down') {
  const section = requireSection(id);
  const siblings = sectionsList().filter((item) => item.parent_id === section.parent_id && item.visibility !== 'trash');
  const pin = Boolean(siblings.find((item) => item.id === id)?.pinned);
  // Normalize imported or promoted siblings that may share a position.
  const update = db().prepare('UPDATE section SET position=? WHERE id=?');
  siblings.forEach((item, index) => {
    if (item.position !== index + 1) update.run(index + 1, item.id);
    item.position = index + 1;
  });
  const order = siblings.filter((item) => item.visibility !== 'hidden' && Boolean(item.pinned) === pin);
  reorder(order, id, direction, (item, position) => db().prepare('UPDATE section SET position=? WHERE id=?').run(position, item));
}

type Ordered = { id: string; position: number };

function reorder(items: Ordered[], id: string, direction: 'up' | 'down', update: (id: string, position: number) => void) {
  const index = items.findIndex((item) => item.id === id);
  const adjacent = index + (direction === 'up' ? -1 : 1);
  if (index < 0 || adjacent < 0 || adjacent >= items.length) return;
  const before = items[index];
  const after = items[adjacent];
  update(before.id, after.position);
  update(after.id, before.position);
}

function nextSection(parent: string | null) {
  return Number(db().prepare('SELECT coalesce(max(position),0)+1 pos FROM section WHERE parent_id IS ?').get(parent)?.pos);
}

function nextEntry(section: string) {
  return Number(db().prepare('SELECT coalesce(max(position),0)+1 pos FROM entry WHERE section_id=?').get(section)?.pos);
}

export function writeVersion(entry: Entry, now: number) {
  const version = db().prepare('INSERT INTO entry_version(entry_id,title,document,plain,saved_at) VALUES(?,?,?,?,?)')
    .run(entry.id, entry.title, entry.document, entry.plain, now);
  copyAttachmentLinks(entry.id, version.lastInsertRowid);
  return Number(version.lastInsertRowid);
}

function applyDocument(entry: Entry, title: string, raw: unknown, restore = false, finish = false) {
  if (entry.state === 'trash') throw new LibraryError(409, 'Сначала восстановите запись из корзины.');
  let prepared: ReturnType<typeof prepareDocument>;
  try { prepared = prepareDocument(raw); } catch { throw new LibraryError(422, 'Не удалось сохранить структуру записи.'); }
  const { document, plain, links, attachments } = prepared;
  const changed = entry.title !== title || entry.document !== document;
  if (finish && !title.trim() && !plain.trim() && !attachments.size) throw new LibraryError(422, 'Добавьте заголовок или текст.');
  if (!changed && (!finish || !entry.draft)) return { revision: entry.revision, edited: entry.version_at > 0 };
  const now = Date.now();
  const snapshot = changed && (restore || (!entry.draft && now - entry.version_at >= versionWindow));
  if (snapshot) writeVersion(entry, now);
  db().prepare(`UPDATE entry SET title=?,document=?,plain=?,revision=revision+1,updated_at=?,
    version_at=?,draft=? WHERE id=?`).run(title, document, plain, changed ? now : entry.updated_at,
      snapshot ? now : entry.version_at, finish ? 0 : entry.draft, entry.id);
  if (changed) recordEntryEdit(entry.id, now, restore);
  const unlink = db().prepare('DELETE FROM entry_link WHERE source=? AND target=?');
  for (const { target } of db().prepare('SELECT target FROM entry_link WHERE source=?').all(entry.id)) {
    if (!links.has(String(target))) unlink.run(entry.id, target);
  }
  const link = db().prepare('INSERT OR IGNORE INTO entry_link SELECT ?,id FROM entry WHERE id=? AND id!=?');
  for (const target of links) link.run(entry.id, target, entry.id);
  syncAttachments(entry.id, attachments);
  return { revision: entry.revision + 1, edited: snapshot || entry.version_at > 0 };
}

export function commitPolishedEntry(id:string,revision:number,document:unknown) {
  return transaction(db(),()=>{
    const entry=requireEntry(id);
    if(entry.revision!==revision) throw new LibraryError(409,'Запись изменилась. Результат не применён.');
    const prepared=prepareDocument(document);
    if(prepared.document===entry.document) return {revision,edited:entry.version_at>0,undo:null,document:JSON.parse(entry.document)};
    const result=applyDocument(entry,entry.title,document,true);
    const undo=Number(db().prepare('SELECT max(id) id FROM entry_version WHERE entry_id=?').get(id)?.id);
    return {...result,undo,document};
  });
}

const id = z.string().regex(/^[a-z0-9-]{1,48}$/);
export const objectRef = z.object({ kind: z.enum(objectKinds), id });
const ids = z.array(id).min(1).max(100);
const direction = z.enum(['up', 'down']);
const icon = z.enum(sectionIcons.map(([name]) => name));
const revision = z.number().int().nonnegative();
export const commandSchema = z.discriminatedUnion('action', [
  ...taskCommands,
  ...materialCommands,
  z.object({ action: z.literal('sectionHighlight'), id, highlighted: z.boolean() }),
  z.object({ action: z.literal('sectionVisibility'), id, visibility: z.enum(['visible','hidden','trash']) }),
  z.object({ action: z.literal('emptyTrash'), confirm: z.literal(true) }),
  z.object({ action: z.literal('section'), id: id.optional(), parent: id.nullable(), name: z.string().trim().min(1).max(80), icon }),
  z.object({ action: z.literal('sectionPin'), id, pinned: z.boolean() }),
  z.object({ action: z.literal('link'), id, target: id, kind: z.enum(['note', 'topic']), linked: z.boolean() }),
  z.object({ action: z.literal('connection'), source: objectRef, target: objectRef,
    relation: z.enum(['semantic', 'inclusion']), linked: z.boolean() }),
  z.object({ action: z.literal('sectionOrder'), id, direction }),
  z.object({ action: z.literal('sectionDelete'), id }),
  z.object({ action: z.literal('create'), section: id.optional(),
    copy: z.object({ title: z.string().max(180), document: z.unknown() }).optional() }),
  z.object({ action: z.literal('save'), id, revision, title: z.string().max(180), document: z.unknown(), finish: z.boolean().optional() }),
  z.object({ action: z.literal('version'), id, revision, version: z.number().int().positive() }),
  z.object({ action: z.literal('view'), id, position: z.number().int().min(0).max(10000000) }),
  z.object({ action: z.literal('move'), ids, section: id }),
  z.object({ action: z.literal('entryOrder'), id, direction }),
  z.object({ action: z.literal('pin'), id, scope: z.union([id, z.literal('')]), pinned: z.boolean() }),
  z.object({ action: z.literal('pinSet'), id, changes: z.array(z.object({ scope: z.union([id, z.literal('')]), pinned: z.boolean() })).min(1).max(10) }),
  z.object({ action: z.literal('pinOrder'), id, scope: z.union([id, z.literal('')]), direction }),
  z.object({ action: z.literal('state'), ids, state: z.enum(['active', 'archive', 'trash']), section: id.optional() }),
  z.object({ action: z.literal('erase'), id, confirm: z.literal(true) })
]);

export function mutate(command: z.infer<typeof commandSchema>) {
  return transaction(db(), () => applyLibraryCommand(command));
}

export function applyLibraryCommand(command: z.infer<typeof commandSchema>) {
  return libraryOperation(command)();
}

function libraryOperation(command: z.infer<typeof commandSchema>) {
  return () => {
    switch (command.action) {
      case 'sectionVisibility': setVisibility(command.id, command.visibility); break;
      case 'emptyTrash': emptyTrash(); emptyMaterialTrash(); break;
      case 'sectionHighlight':
        requireSection(command.id);
        db().prepare('UPDATE section SET highlighted=? WHERE id=?').run(Number(command.highlighted),command.id);
        break;
      case 'folderSave': case 'folderState': case 'folderOrder': case 'folderPin':
      case 'materialSave': case 'materialPlace': case 'materialState': case 'materialErase':
        return mutateMaterial(command);
      case 'taskSave': case 'taskStatus': case 'taskState': case 'taskPin': case 'taskErase':
        return mutateTask(command);
      case 'section': {
        const { id, parent, name, icon } = command;
        if (parent) requireSection(parent);
        if (id) {
          const section = requireSection(id);
          if (parent && section.parent_id !== parent && ['notes', 'tasks', 'materials'].includes(id)) {
            throw new LibraryError(409, 'Основной раздел остаётся на главной.');
          }
          if (parent && section.parent_id !== parent && reachesSection(id, parent)) {
            throw new LibraryError(409, 'Раздел нельзя переместить внутрь него самого или его подраздела.');
          }
          const position = section.parent_id === parent ? section.position : nextSection(parent);
          db().prepare('UPDATE section SET parent_id=?,name=?,icon=?,position=? WHERE id=?').run(parent, name, icon, position, id);
          return { id };
        }
        const key = randomUUID();
        db().prepare('INSERT INTO section(id,parent_id,name,icon,position,created_at) VALUES(?,?,?,?,?,?)').run(key, parent, name, icon, nextSection(parent), Date.now());
        return { id: key };
      }
      case 'sectionPin':
        requireSection(command.id);
        if (command.pinned) db().prepare('INSERT OR IGNORE INTO section_pin VALUES(?)').run(command.id);
        else db().prepare('DELETE FROM section_pin WHERE section_id=?').run(command.id);
        break;
      case 'link': {
        const { id, target, kind, linked } = command;
        if (kind === 'topic') changeConnection({ kind: 'section', id: target }, { kind: 'entry', id }, 'inclusion', linked);
        else changeConnection({ kind: 'entry', id }, { kind: 'entry', id: target }, 'semantic', linked);
        break;
      }
      case 'connection':
        changeConnection(command.source, command.target, command.relation, command.linked);
        break;
      case 'sectionOrder':
        sectionOrder(command.id, command.direction);
        break;
      case 'sectionDelete': {
        requireSection(command.id);
        if (['notes', 'tasks', 'materials'].includes(command.id)) {
          throw new LibraryError(409, 'Основной раздел нельзя удалить.');
        }
        if (db().prepare('SELECT 1 FROM section WHERE parent_id=?').get(command.id) ||
            db().prepare('SELECT 1 FROM entry WHERE section_id=?').get(command.id) ||
            db().prepare(`SELECT 1 FROM knowledge_connection WHERE source_kind='section' AND source_id=?
              AND relation='inclusion'`).get(command.id)) {
          throw new LibraryError(409, 'Сначала переместите подразделы и записи, включая архив и корзину.');
        }
        db().prepare('DELETE FROM entry_pin WHERE scope=?').run(command.id);
        db().prepare('DELETE FROM section WHERE id=?').run(command.id);
        break;
      }
      case 'create': {
        const section = command.section ? requireSection(command.section) : getSection('notes') ?? sectionsList()[0];
        if (!section) throw new LibraryError(409, 'Сначала создайте раздел.');
        const id = randomUUID();
        const now = Date.now();
        db().prepare('INSERT INTO entry(id,section_id,position,created_at,updated_at) VALUES(?,?,?,?,?)')
          .run(id, section.id, nextEntry(section.id), now, now);
        if (command.copy) applyDocument(requireEntry(id), command.copy.title, command.copy.document);
        return { id };
      }
      case 'save':
      case 'version': {
        const entry = requireEntry(command.id);
        if (entry.revision !== command.revision) {
          throw new LibraryError(409, 'Эта запись изменилась в другом окне. Ваш черновик сохранён в этом окне.');
        }
        if (command.action === 'save') return applyDocument(entry, command.title, command.document, false, command.finish);
        const version = required(getVersion(entry.id, command.version), 'Версия не найдена.');
        return applyDocument(entry, version.title, JSON.parse(version.document), true);
      }
      case 'view':
        requireEntry(command.id);
        db().prepare('UPDATE entry SET viewed_at=?,read_position=? WHERE id=? AND state!=\'trash\'')
          .run(Date.now(), command.position, command.id);
        break;
      case 'move':
        requireSection(command.section);
        for (const id of new Set(command.ids)) {
          const entry = requireEntry(id);
          if (entry.section_id !== command.section) {
            db().prepare('UPDATE entry SET section_id=?,position=? WHERE id=?').run(command.section, nextEntry(command.section), id);
          }
        }
        break;
      case 'entryOrder': {
        const entry = requireEntry(command.id);
        const order = db().prepare('SELECT id,position FROM entry WHERE section_id=? AND state=? ORDER BY position,id')
          .all(entry.section_id, entry.state) as Ordered[];
        reorder(order, command.id, command.direction, (id, position) => db().prepare('UPDATE entry SET position=? WHERE id=?').run(position, id));
        break;
      }
      case 'pinSet': {
        if (requireEntry(command.id).state !== 'active') throw new LibraryError(409, 'Сначала восстановите запись.');
        for (const { scope, pinned } of command.changes) {
          if (scope) requireSection(scope);
          if (pinned) db().prepare('INSERT OR IGNORE INTO entry_pin SELECT ?,?,coalesce(max(position),0)+1 FROM entry_pin WHERE scope=?')
            .run(scope, command.id, scope);
          else db().prepare('DELETE FROM entry_pin WHERE scope=? AND entry_id=?').run(scope, command.id);
        }
        break;
      }
      case 'pin':
      case 'pinOrder': {
        const { scope, id } = command;
        const entry = requireEntry(id);
        if (scope) requireSection(scope);
        if (entry.state !== 'active') throw new LibraryError(409, 'Сначала восстановите запись в активный каталог.');
        if (command.action === 'pinOrder') {
          const order = db().prepare(`SELECT p.entry_id id,p.position FROM entry_pin p JOIN entry e ON e.id=p.entry_id
            WHERE p.scope=? AND e.state='active' ORDER BY p.position,p.entry_id`).all(scope) as Ordered[];
          reorder(order, id, command.direction, (item, position) => db().prepare('UPDATE entry_pin SET position=? WHERE scope=? AND entry_id=?').run(position, scope, item));
        } else if (command.pinned) {
          db().prepare(`INSERT OR IGNORE INTO entry_pin SELECT ?,?,coalesce(max(position),0)+1 FROM entry_pin WHERE scope=?`).run(scope,id,scope);
        } else db().prepare('DELETE FROM entry_pin WHERE scope=? AND entry_id=?').run(scope,id);
        break;
      }
      case 'state':
        if (command.section) requireSection(command.section);
        for (const id of new Set(command.ids)) {
          const entry = requireEntry(id);
          if (entry.state === command.state) continue;
          const state = command.state === 'active' && entry.state === 'trash' && !command.section
            ? entry.before_trash : command.state;
          if (entry.state === 'trash' && command.state !== 'active') {
            throw new LibraryError(409, 'Сначала восстановите запись из корзины.');
          }
          const section = command.section ?? entry.section_id;
          const position = section === entry.section_id ? null : nextEntry(section);
          db().prepare(`UPDATE entry SET state=?,section_id=?,position=coalesce(?,position),
             before_trash=CASE WHEN ?='trash' THEN state ELSE before_trash END WHERE id=?`)
            .run(state, section, position, state, id);
        }
        break;
      case 'erase':
        if (requireEntry(command.id).state !== 'trash') throw new LibraryError(409, 'Сначала переместите запись в корзину.');
        db().prepare('DELETE FROM entry WHERE id=?').run(command.id);
        retireUnlinked();
        break;
    }
    return {};
  };
}
