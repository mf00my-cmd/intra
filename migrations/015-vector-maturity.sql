CREATE TABLE vector_embedding_progress (
 kind TEXT NOT NULL, object_id TEXT NOT NULL, namespace TEXT NOT NULL, stamp TEXT NOT NULL,
 offset INTEGER NOT NULL DEFAULT 0, complete INTEGER NOT NULL DEFAULT 0 CHECK(complete IN (0,1)),
 PRIMARY KEY(kind,object_id), FOREIGN KEY(kind,object_id) REFERENCES knowledge_object(kind,object_id) ON DELETE CASCADE
) STRICT;
CREATE TABLE vector_embedding (
 kind TEXT NOT NULL, object_id TEXT NOT NULL, offset INTEGER NOT NULL, embedding BLOB NOT NULL,
 PRIMARY KEY(kind,object_id,offset),
 FOREIGN KEY(kind,object_id) REFERENCES vector_embedding_progress(kind,object_id) ON DELETE CASCADE
) STRICT;
CREATE TRIGGER vector_embedding_entry_change AFTER UPDATE OF plain,title,section_id,state,draft ON entry
WHEN old.plain IS NOT new.plain OR old.title IS NOT new.title OR old.section_id IS NOT new.section_id OR old.state IS NOT new.state OR old.draft IS NOT new.draft
BEGIN DELETE FROM vector_embedding_progress WHERE kind='entry' AND object_id=new.id; END;
CREATE TRIGGER vector_embedding_task_change AFTER UPDATE OF description,title,state ON task
WHEN old.description IS NOT new.description OR old.title IS NOT new.title OR old.state IS NOT new.state
BEGIN DELETE FROM vector_embedding_progress WHERE kind='task' AND object_id=new.id; END;
CREATE TRIGGER vector_embedding_material_change AFTER UPDATE OF description,title,state ON material
WHEN old.description IS NOT new.description OR old.title IS NOT new.title OR old.state IS NOT new.state
BEGIN DELETE FROM vector_embedding_progress WHERE kind='material' AND object_id=new.id; END;
CREATE TRIGGER vector_embedding_section_change AFTER UPDATE OF name,parent_id,visibility ON section
WHEN old.name IS NOT new.name OR old.parent_id IS NOT new.parent_id OR old.visibility IS NOT new.visibility
BEGIN DELETE FROM vector_embedding_progress; END;
CREATE TRIGGER vector_embedding_policy_insert AFTER INSERT ON vector_policy BEGIN DELETE FROM vector_embedding_progress; END;
CREATE TRIGGER vector_embedding_policy_update AFTER UPDATE ON vector_policy WHEN old.mode<>new.mode BEGIN DELETE FROM vector_embedding_progress; END;
CREATE TRIGGER vector_embedding_policy_delete AFTER DELETE ON vector_policy BEGIN DELETE FROM vector_embedding_progress; END;
CREATE TRIGGER vector_embedding_revoke AFTER UPDATE OF autonomy_at,external ON vector_settings
WHEN new.autonomy_at IS NULL OR new.external=0 BEGIN DELETE FROM vector_embedding_progress; END;
CREATE TABLE vector_quality_feedback (
 id INTEGER PRIMARY KEY, item_id TEXT NOT NULL REFERENCES vector_item(id) ON DELETE CASCADE,
 version_id INTEGER NOT NULL REFERENCES vector_version(id) ON DELETE CASCADE,
 verdict TEXT NOT NULL CHECK(verdict IN ('useful','obvious','incorrect','timely','late','missed','insightful')),
 at INTEGER NOT NULL, UNIQUE(version_id,verdict)
) STRICT;
CREATE TABLE vector_document (
 material_id TEXT PRIMARY KEY REFERENCES material(id) ON DELETE CASCADE,
 stamp TEXT NOT NULL, cursor INTEGER NOT NULL DEFAULT 0, sub INTEGER NOT NULL DEFAULT 0,
 complete INTEGER NOT NULL DEFAULT 0 CHECK(complete IN (0,1)),
 synth TEXT NOT NULL DEFAULT '', missing INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE vector_document_fragment (
 material_id TEXT NOT NULL REFERENCES vector_document(material_id) ON DELETE CASCADE,
 unit INTEGER NOT NULL, sub INTEGER NOT NULL, locator TEXT NOT NULL, content TEXT NOT NULL, summary TEXT NOT NULL,
 PRIMARY KEY(material_id,unit,sub)
) STRICT;
CREATE TRIGGER vector_document_material_change AFTER UPDATE OF asset_id,state ON material
WHEN old.asset_id IS NOT new.asset_id OR old.state IS NOT new.state
BEGIN DELETE FROM vector_document WHERE material_id=new.id; END;
CREATE TRIGGER vector_document_revoke AFTER UPDATE OF external ON vector_settings WHEN new.external=0
BEGIN
 DELETE FROM vector_document;
 UPDATE vector_research SET report=NULL,state='cancelled',lease=NULL,error='context' WHERE document_id IS NOT NULL;
END;
CREATE TRIGGER vector_document_policy_close AFTER UPDATE OF mode ON vector_policy WHEN new.kind='material' AND new.mode!='full'
BEGIN
 DELETE FROM vector_document WHERE material_id=new.object_id;
 UPDATE vector_research SET report=NULL,state='cancelled',lease=NULL,error='context' WHERE document_id=new.object_id;
END;
CREATE TRIGGER vector_document_policy_insert AFTER INSERT ON vector_policy WHEN new.kind='material' AND new.mode!='full'
BEGIN
 DELETE FROM vector_document WHERE material_id=new.object_id;
 UPDATE vector_research SET report=NULL,state='cancelled',lease=NULL,error='context' WHERE document_id=new.object_id;
END;
CREATE VIRTUAL TABLE vector_document_fts USING fts5(content,summary,content='vector_document_fragment',content_rowid='rowid',tokenize='unicode61');
CREATE TRIGGER vector_document_fragment_index AFTER INSERT ON vector_document_fragment BEGIN
 INSERT INTO vector_document_fts(rowid,content,summary) VALUES(new.rowid,new.content,new.summary);
END;
CREATE TRIGGER vector_document_fragment_unindex AFTER DELETE ON vector_document_fragment BEGIN
 INSERT INTO vector_document_fts(vector_document_fts,rowid,content,summary) VALUES('delete',old.rowid,old.content,old.summary);
END;
