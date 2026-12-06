ALTER TABLE section ADD COLUMN visibility TEXT NOT NULL DEFAULT 'visible' CHECK(visibility IN ('visible','hidden','trash'));
ALTER TABLE section ADD COLUMN before_trash_visibility TEXT NOT NULL DEFAULT 'visible' CHECK(before_trash_visibility IN ('visible','hidden'));
CREATE INDEX section_visibility ON section(visibility,parent_id);
CREATE VIEW visible_section AS
WITH RECURSIVE visible(id) AS (
  SELECT id FROM section WHERE parent_id IS NULL AND visibility='visible'
  UNION SELECT s.id FROM section s JOIN visible p ON s.parent_id=p.id WHERE s.visibility='visible'
  UNION SELECT k.target_id FROM knowledge_connection k JOIN visible p ON k.source_id=p.id
    WHERE k.source_kind='section' AND k.target_kind='section' AND k.relation='inclusion'
) SELECT id FROM visible;
CREATE VIEW visible_entry AS
SELECT e.id FROM entry e JOIN visible_section v ON v.id=e.section_id
UNION SELECT c.target_id FROM knowledge_connection c JOIN visible_section v ON v.id=c.source_id
 WHERE c.source_kind='section' AND c.target_kind='entry' AND c.relation='inclusion';

CREATE VIEW live_section AS
WITH RECURSIVE live(id) AS (
  SELECT id FROM section WHERE parent_id IS NULL AND visibility!='trash'
  UNION SELECT s.id FROM section s JOIN live p ON s.parent_id=p.id WHERE s.visibility!='trash'
  UNION SELECT k.target_id FROM knowledge_connection k JOIN live p ON k.source_id=p.id
    WHERE k.source_kind='section' AND k.target_kind='section' AND k.relation='inclusion'
) SELECT id FROM live;
CREATE VIEW live_entry AS
SELECT e.id FROM entry e JOIN live_section v ON v.id=e.section_id
UNION SELECT c.target_id FROM knowledge_connection c JOIN live_section v ON v.id=c.source_id
 WHERE c.source_kind='section' AND c.target_kind='entry' AND c.relation='inclusion';

CREATE TRIGGER section_visibility_event AFTER UPDATE OF visibility ON section
WHEN old.visibility!=new.visibility AND (old.visibility='trash' OR new.visibility='trash') BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES
  ('section',new.id,CASE new.visibility WHEN 'trash' THEN 'deleted' ELSE 'restored' END,cast(unixepoch('subsec')*1000 AS INTEGER));
END;

CREATE TABLE task (
 id TEXT PRIMARY KEY,
 title TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 due_at INTEGER,
 due_day TEXT,
 timezone TEXT NOT NULL,
 priority INTEGER NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 3),
 status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','doing','done')),
 state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','archive','trash')),
 before_trash TEXT NOT NULL DEFAULT 'active' CHECK(before_trash IN ('active','archive')),
 pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 completed_at INTEGER,
 parent_task TEXT REFERENCES task(id) ON DELETE SET NULL,
 recurrence TEXT NOT NULL DEFAULT 'none' CHECK(recurrence IN ('none','daily','weekly','monthly')),
 occurrence_of TEXT REFERENCES task(id) ON DELETE SET NULL,
 reminder_minutes INTEGER CHECK(reminder_minutes BETWEEN 0 AND 10080),
 CHECK(due_at IS NULL OR due_day IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX task_occurrence ON task(occurrence_of) WHERE occurrence_of IS NOT NULL;
CREATE INDEX task_children ON task(parent_task);
CREATE INDEX task_calendar ON task(state,due_day,due_at);
CREATE INDEX task_deadline ON task(state,status,due_at);
CREATE INDEX task_pins ON task(state,pinned);
CREATE VIRTUAL TABLE task_fts USING fts5(title,description,content='task',content_rowid='rowid',tokenize='unicode61');
CREATE TRIGGER task_insert AFTER INSERT ON task BEGIN
 INSERT INTO knowledge_object VALUES('task',new.id);
 INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES('task',new.id,'created',new.created_at);
 INSERT INTO task_fts(rowid,title,description) VALUES(new.rowid,new.title,new.description);
END;
CREATE TRIGGER task_edit AFTER UPDATE OF title,description,due_at,due_day,priority,status,timezone,parent_task,recurrence,reminder_minutes ON task
WHEN old.title IS NOT new.title OR old.description IS NOT new.description OR old.due_at IS NOT new.due_at
  OR old.parent_task IS NOT new.parent_task OR old.recurrence!=new.recurrence OR old.reminder_minutes IS NOT new.reminder_minutes
  OR old.due_day IS NOT new.due_day OR old.priority!=new.priority OR old.status!=new.status OR old.timezone!=new.timezone BEGIN
 INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES('task',new.id,'edited',new.updated_at);
END;
CREATE TRIGGER task_fts_update AFTER UPDATE OF title,description ON task BEGIN
 INSERT INTO task_fts(task_fts,rowid,title,description) VALUES('delete',old.rowid,old.title,old.description);
 INSERT INTO task_fts(rowid,title,description) VALUES(new.rowid,new.title,new.description);
END;
CREATE TRIGGER task_move AFTER UPDATE OF parent_task ON task WHEN old.parent_task IS NOT new.parent_task BEGIN
 INSERT INTO knowledge_event(object_kind,object_id,action,at,related_kind,related_id,relation)
 VALUES('task',new.id,'moved',new.updated_at,CASE WHEN new.parent_task IS NOT NULL THEN 'task' END,new.parent_task,'parent');
END;
CREATE TRIGGER task_state AFTER UPDATE OF state ON task WHEN old.state!=new.state BEGIN
 INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES('task',new.id,
   CASE WHEN old.state='trash' THEN 'restored' WHEN new.state='trash' THEN 'deleted' WHEN new.state='archive' THEN 'archived' ELSE 'restored' END,new.updated_at);
END;
CREATE TRIGGER task_delete AFTER DELETE ON task BEGIN
 INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES('task',old.id,'erased',cast(unixepoch('subsec')*1000 AS INTEGER));
 DELETE FROM knowledge_object WHERE kind='task' AND object_id=old.id;
 INSERT INTO task_fts(task_fts,rowid,title,description) VALUES('delete',old.rowid,old.title,old.description);
END;
