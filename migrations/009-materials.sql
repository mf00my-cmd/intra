ALTER TABLE section ADD COLUMN highlighted INTEGER NOT NULL DEFAULT 0 CHECK(highlighted IN (0,1));

CREATE TABLE material_folder (
 id TEXT PRIMARY KEY, parent_id TEXT REFERENCES material_folder(id), name TEXT NOT NULL, icon TEXT NOT NULL,
 category TEXT UNIQUE, position INTEGER NOT NULL, pinned INTEGER NOT NULL DEFAULT 0,
 state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','hidden','trash')),
 before_trash TEXT NOT NULL DEFAULT 'active'
) STRICT;
CREATE INDEX material_folder_parent ON material_folder(parent_id,state,position);
INSERT INTO material_folder(id,name,icon,category,position) VALUES
 ('photo','Фото','materials','photo',1),('video','Видео','film','video',2),('gif','GIF','loop','gif',3),
 ('book','Книги','book','book',4),('audio','Аудио','music','audio',5),('document','Документы','notes','document',6),
 ('link','Ссылки','link','link',7);

-- Keep the existing file IDs and references while allowing additional signature-checked formats.
ALTER TABLE entry_attachment RENAME TO old_entry_attachment;
ALTER TABLE version_attachment RENAME TO old_version_attachment;
ALTER TABLE attachment RENAME TO old_attachment;
CREATE TABLE attachment (
 id TEXT PRIMARY KEY, filename TEXT NOT NULL, mime TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('image','video','file')), size INTEGER NOT NULL CHECK(size>0), retired_at INTEGER
) STRICT;
INSERT INTO attachment SELECT * FROM old_attachment;
CREATE TABLE entry_attachment (
 entry_id TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
 attachment_id TEXT NOT NULL REFERENCES attachment(id) ON DELETE RESTRICT,
 PRIMARY KEY(entry_id,attachment_id)
) STRICT;
CREATE TABLE version_attachment (
 version_id INTEGER NOT NULL REFERENCES entry_version(id) ON DELETE CASCADE,
 attachment_id TEXT NOT NULL REFERENCES attachment(id) ON DELETE RESTRICT,
 PRIMARY KEY(version_id,attachment_id)
) STRICT;
INSERT INTO entry_attachment SELECT * FROM old_entry_attachment;
INSERT INTO version_attachment SELECT * FROM old_version_attachment;
DROP TABLE old_entry_attachment;
DROP TABLE old_version_attachment;
DROP TABLE old_attachment;
CREATE INDEX attachment_retired ON attachment(retired_at) WHERE retired_at IS NOT NULL;
CREATE INDEX entry_attachment_asset ON entry_attachment(attachment_id);
CREATE INDEX version_attachment_asset ON version_attachment(attachment_id);

CREATE TABLE material (
 id TEXT PRIMARY KEY, asset_id TEXT UNIQUE REFERENCES attachment(id), category TEXT NOT NULL REFERENCES material_folder(category),
 title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', url TEXT, source TEXT NOT NULL DEFAULT '',
 authors TEXT NOT NULL DEFAULT '', doi TEXT NOT NULL DEFAULT '', published TEXT NOT NULL DEFAULT '',
 state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','trash')),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 CHECK(asset_id IS NOT NULL OR url IS NOT NULL)
) STRICT;
CREATE INDEX material_category ON material(category,state,created_at);
CREATE TABLE material_placement (
 material_id TEXT NOT NULL REFERENCES material(id) ON DELETE CASCADE,
 folder_id TEXT NOT NULL REFERENCES material_folder(id) ON DELETE CASCADE,
 PRIMARY KEY(material_id,folder_id)
) STRICT;
CREATE INDEX material_placement_folder ON material_placement(folder_id,material_id);

CREATE VIRTUAL TABLE material_fts USING fts5(title,description,source,authors,doi,url,content='material',content_rowid='rowid',tokenize='unicode61');
CREATE TRIGGER material_insert AFTER INSERT ON material BEGIN
 INSERT INTO knowledge_object VALUES('material',new.id);
 INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES('material',new.id,'created',new.created_at);
 INSERT INTO material_fts(rowid,title,description,source,authors,doi,url)
 VALUES(new.rowid,new.title,new.description,new.source,new.authors,new.doi,new.url);
END;
CREATE TRIGGER material_update AFTER UPDATE ON material BEGIN
 INSERT INTO material_fts(material_fts,rowid,title,description,source,authors,doi,url)
 VALUES('delete',old.rowid,old.title,old.description,old.source,old.authors,old.doi,old.url);
 INSERT INTO material_fts(rowid,title,description,source,authors,doi,url)
 VALUES(new.rowid,new.title,new.description,new.source,new.authors,new.doi,new.url);
 INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES
 ('material',new.id,CASE WHEN old.state!=new.state THEN CASE new.state WHEN 'trash' THEN 'deleted' ELSE 'restored' END ELSE 'edited' END,new.updated_at);
END;
CREATE TRIGGER material_delete AFTER DELETE ON material BEGIN
 INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES('material',old.id,'erased',cast(unixepoch('subsec')*1000 AS INTEGER));
 DELETE FROM knowledge_object WHERE kind='material' AND object_id=old.id;
 INSERT INTO material_fts(material_fts,rowid,title,description,source,authors,doi,url)
 VALUES('delete',old.rowid,old.title,old.description,old.source,old.authors,old.doi,old.url);
END;

INSERT INTO material(id,asset_id,category,title,created_at,updated_at)
SELECT id,id,CASE WHEN mime='image/gif' THEN 'gif' WHEN kind='image' THEN 'photo' ELSE 'video' END,filename,
 cast(unixepoch('subsec')*1000 AS INTEGER),cast(unixepoch('subsec')*1000 AS INTEGER)
FROM attachment WHERE id IN (SELECT attachment_id FROM entry_attachment UNION SELECT attachment_id FROM version_attachment);
CREATE TRIGGER material_from_note AFTER INSERT ON entry_attachment BEGIN
 INSERT OR IGNORE INTO material(id,asset_id,category,title,created_at,updated_at)
 SELECT id,id,CASE WHEN mime='image/gif' THEN 'gif' WHEN kind='image' THEN 'photo' ELSE 'video' END,filename,
 cast(unixepoch('subsec')*1000 AS INTEGER),cast(unixepoch('subsec')*1000 AS INTEGER) FROM attachment WHERE id=new.attachment_id;
END;
