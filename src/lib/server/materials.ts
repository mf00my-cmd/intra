import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from './db';
import { KnowledgeError } from './knowledge-objects';
import { sectionIcons } from '../library/model';

const categoryNames = ['photo','video','gif','book','audio','document','link'] as const;
type Category = typeof categoryNames[number];
const id = z.string().min(1).max(64);
const short = z.string().trim().max(180).default('');
const link = z.url({ protocol: /^https?$/ });
export const materialCommands = [
  z.object({action:z.literal('folderSave'),id:id.optional(),parent:id.nullable(),name:z.string().trim().min(1).max(80),
    icon:z.enum(sectionIcons.map(([name]) => name))}),
  z.object({action:z.literal('folderState'),id,state:z.enum(['active','hidden','trash'])}),
  z.object({action:z.literal('folderOrder'),id,direction:z.enum(['up','down'])}),
  z.object({action:z.literal('folderPin'),id,pinned:z.boolean()}),
  z.object({action:z.literal('materialSave'),id:id.optional(),asset:id.optional(),folder:id.optional(),
    category:z.enum(categoryNames).optional(), title:z.string().trim().min(1).max(180),url:link.optional(),
    description:z.string().trim().max(8000).default(''),source:short,authors:short,doi:short,published:short}),
  z.object({action:z.literal('materialPlace'),id,folder:id,placed:z.boolean()}),
  z.object({action:z.literal('materialState'),id,state:z.enum(['active','trash'])}),
  z.object({action:z.literal('materialErase'),id,confirm:z.literal(true)})
] as const;
const schema = z.discriminatedUnion('action',materialCommands);
export type MaterialCommand = z.infer<typeof schema>;

export type Material = {id:string;asset_id:string|null;category:Category;title:string;description:string;url:string|null;
 source:string;authors:string;doi:string;published:string;state:'active'|'trash';mime:string|null;size:number|null;filename:string|null};
export type Folder = {id:string;parent_id:string|null;name:string;icon:string;category:Category|null;position:number;
 pinned:number;state:'active'|'hidden'|'trash';count:number};

const visible = `WITH RECURSIVE visible(id) AS (
 SELECT id FROM material_folder WHERE parent_id IS NULL AND state='active'
 UNION SELECT f.id FROM material_folder f JOIN visible p ON p.id=f.parent_id WHERE f.state='active'
)`;
export const materialProjection = 'm.*,a.mime,a.size,a.filename';
export const materialJoin = 'FROM material m LEFT JOIN attachment a ON a.id=m.asset_id';
export const getMaterial = (id:string) => db().prepare(`SELECT ${materialProjection} ${materialJoin} WHERE m.id=?`).get(id) as Material|undefined;
export const getFolder = (id:string) => db().prepare('SELECT * FROM material_folder WHERE id=?').get(id) as Folder|undefined;
export function libraryFolders() {
  return db().prepare(`${visible} SELECT f.*, (SELECT count(*) FROM material m WHERE m.state='active'
    AND (m.category=f.category OR EXISTS(SELECT 1 FROM material_placement p WHERE p.material_id=m.id AND p.folder_id=f.id))) count
    FROM material_folder f WHERE f.id IN (SELECT id FROM visible) ORDER BY pinned DESC,position,id`).all() as Folder[];
}
export function inactiveFolders() {
  return db().prepare("SELECT * FROM material_folder WHERE state!='active' ORDER BY name,id").all() as Folder[];
}
export function folderMaterials(folder:Folder,page:number) {
  const rows = db().prepare(`SELECT ${materialProjection} ${materialJoin} WHERE m.state='active' AND
    (m.category=? OR EXISTS(SELECT 1 FROM material_placement p WHERE p.material_id=m.id AND p.folder_id=?))
    ORDER BY m.created_at DESC,m.id LIMIT 25 OFFSET ?`).all(folder.category,folder.id,(page-1)*24) as Material[];
  return {items:rows.slice(0,24),more:rows.length>24};
}
export function searchMaterials(query:string,page:number) {
  const terms = query.match(/[\p{L}\p{N}]+/gu)?.slice(0,15);
  if (!terms?.length) return {items:[],more:false};
  const rows = db().prepare(`SELECT ${materialProjection} ${materialJoin} WHERE m.state='active'
    AND m.rowid IN (SELECT rowid FROM material_fts WHERE material_fts MATCH ?) ORDER BY m.created_at DESC,m.id LIMIT 25 OFFSET ?`)
    .all(terms.map((term) => '"' + term + '"*').join(' AND '),(page-1)*24) as Material[];
  return {items:rows.slice(0,24),more:rows.length>24};
}
export function trashMaterials(page:number) {
  const rows = db().prepare(`SELECT ${materialProjection} ${materialJoin} WHERE m.state='trash'
   ORDER BY m.updated_at DESC,m.id LIMIT 25 OFFSET ?`).all((page-1)*24) as Material[];
  return {items:rows.slice(0,24),more:rows.length>24};
}
export const placements = (id:string) => db().prepare('SELECT folder_id FROM material_placement WHERE material_id=?')
  .all(id).map((row) => String(row.folder_id));
function requireFolder(key:string) {
  const folder = getFolder(key);
  if (!folder) throw new KnowledgeError(404,'Папка не найдена.');
  return folder;
}
function requireMaterial(key:string) {
  const item = getMaterial(key);
  if (!item) throw new KnowledgeError(404,'Материал не найден.');
  return item;
}
export function categoryOf(mime:string):Category {
  if (mime === 'image/gif') return 'gif';
  if (mime.startsWith('image/')) return 'photo';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/epub+zip') return 'book';
  return 'document';
}
export function eraseMaterial(id:string) {
  db().prepare("DELETE FROM material WHERE id=? AND state='trash'").run(id);
  db().prepare(`UPDATE attachment SET retired_at=? WHERE id NOT IN (SELECT asset_id FROM material WHERE asset_id IS NOT NULL)
   AND retired_at IS NULL AND id NOT IN (SELECT attachment_id FROM entry_attachment UNION SELECT attachment_id FROM version_attachment)`).run(Date.now());
}
export function emptyMaterialTrash() {
  const database = db();
  database.prepare("DELETE FROM material WHERE state='trash'").run();
  database.prepare(`UPDATE attachment SET retired_at=? WHERE retired_at IS NULL
    AND id NOT IN (SELECT asset_id FROM material WHERE asset_id IS NOT NULL)
    AND id NOT IN (SELECT attachment_id FROM entry_attachment UNION SELECT attachment_id FROM version_attachment)`).run(Date.now());
  const erase = database.prepare(`WITH RECURSIVE branch(id) AS (
    SELECT id FROM material_folder WHERE state='trash'
    UNION SELECT f.id FROM material_folder f JOIN branch p ON f.parent_id=p.id
  ) DELETE FROM material_folder WHERE id IN (SELECT id FROM branch) AND NOT EXISTS
    (SELECT 1 FROM material_folder child WHERE child.parent_id=material_folder.id)`);
  while (erase.run().changes) { /* Foreign keys require removing leaves first. */ }
}

export function mutateMaterial(command:MaterialCommand) {
  const database = db();
  switch (command.action) {
    case 'folderSave': {
      const current = command.id ? requireFolder(command.id) : undefined;
      const parent = command.parent ? requireFolder(command.parent) : undefined;
      if (current?.category) throw new KnowledgeError(409,'Стандартную категорию можно скрыть.');
      for (let ancestor = parent; ancestor; ancestor = ancestor.parent_id ? requireFolder(ancestor.parent_id) : undefined) {
        if (ancestor.id === current?.id) throw new KnowledgeError(409,'Папку нельзя переместить в её ветку.');
      }
      const key = command.id ?? randomUUID();
      const position = current && current.parent_id === command.parent ? current.position :
        Number(database.prepare('SELECT coalesce(max(position),0)+1 n FROM material_folder WHERE parent_id IS ?').get(command.parent)?.n);
      database.prepare(`INSERT INTO material_folder(id,parent_id,name,icon,position) VALUES(?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET parent_id=excluded.parent_id,name=excluded.name,icon=excluded.icon,position=excluded.position`)
        .run(key,command.parent,command.name,command.icon,position);
      return {id:key};
    }
    case 'folderState': {
      const folder = requireFolder(command.id);
      if (folder.category && command.state === 'trash') throw new KnowledgeError(409,'Стандартную категорию можно скрыть.');
      database.prepare(`UPDATE material_folder SET state=CASE WHEN state='trash' AND ?='active' THEN before_trash ELSE ? END,
        before_trash=CASE WHEN ?='trash' AND state!='trash' THEN state ELSE before_trash END WHERE id=?`)
        .run(command.state,command.state,command.state,command.id);
      break;
    }
    case 'folderOrder': {
      const folder = requireFolder(command.id);
      const siblings = database.prepare(`SELECT id FROM material_folder WHERE parent_id IS ? AND pinned=?
        ORDER BY position,id`).all(folder.parent_id,folder.pinned);
      const from = siblings.findIndex(({id}) => id === folder.id);
      const to = from + (command.direction === 'up' ? -1 : 1);
      if (to < 0 || to >= siblings.length) break;
      [siblings[from],siblings[to]] = [siblings[to],siblings[from]];
      const update = database.prepare('UPDATE material_folder SET position=? WHERE id=?');
      siblings.forEach(({id},index) => update.run(index+1,id));
      break;
    }
    case 'folderPin':
      requireFolder(command.id);
      database.prepare('UPDATE material_folder SET pinned=? WHERE id=?').run(Number(command.pinned),command.id);
      break;
    case 'materialSave': {
      const item = command.id ? requireMaterial(command.id) : undefined;
      if (command.folder) requireFolder(command.folder);
      const asset = command.asset ? database.prepare('SELECT mime FROM attachment WHERE id=?').get(command.asset) : undefined;
      if (command.asset && !asset) throw new KnowledgeError(404,'Файл не найден.');
      const key = item?.id ?? command.asset ?? randomUUID();
      const category = item?.category ?? (asset ? categoryOf(String(asset.mime)) : 'link');
      if (command.category === 'book' && category !== 'document' && category !== 'book') {
        throw new KnowledgeError(422,'Для книги загрузите EPUB или PDF.');
      }
      const url = command.url ?? item?.url ?? null;
      if (category === 'link' && !url) throw new KnowledgeError(422,'Укажите адрес ссылки.');
      const now = Date.now();
      database.prepare(`INSERT INTO material(id,asset_id,category,title,description,url,source,authors,doi,published,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,
        url=excluded.url,source=excluded.source,authors=excluded.authors,doi=excluded.doi,published=excluded.published,updated_at=excluded.updated_at`)
        .run(key,item?.asset_id ?? command.asset ?? null,command.category === 'book' ? 'book' : category,command.title,
          command.description,url,command.source,command.authors,command.doi,command.published,now,now);
      if (command.folder) database.prepare('INSERT OR IGNORE INTO material_placement VALUES(?,?)').run(key,command.folder);
      if (command.asset) database.prepare('UPDATE attachment SET retired_at=NULL WHERE id=?').run(command.asset);
      return {id:key};
    }
    case 'materialPlace': {
      requireMaterial(command.id);
      requireFolder(command.folder);
      const sql = command.placed ? 'INSERT OR IGNORE INTO material_placement VALUES(?,?)'
        : 'DELETE FROM material_placement WHERE material_id=? AND folder_id=?';
      if (database.prepare(sql).run(command.id,command.folder).changes) {
        database.prepare("INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES('material',?,?,?)")
          .run(command.id,command.placed ? 'linked' : 'unlinked',Date.now());
      }
      break;
    }
    case 'materialState':
      requireMaterial(command.id);
      database.prepare('UPDATE material SET state=?,updated_at=? WHERE id=? AND state!=?')
        .run(command.state,Date.now(),command.id,command.state);
      break;
    case 'materialErase':
      if (requireMaterial(command.id).state !== 'trash') throw new KnowledgeError(409,'Сначала отправьте материал в корзину.');
      eraseMaterial(command.id);
  }
  return {};
}
