CREATE TABLE knowledge_event (
  id INTEGER PRIMARY KEY,
  object_kind TEXT NOT NULL,
  object_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('created','edited','moved','linked','unlinked','archived','deleted','restored','erased','version_restored')),
  at INTEGER NOT NULL,
  related_kind TEXT,
  related_id TEXT,
  relation TEXT,
  CHECK ((related_kind IS NULL) = (related_id IS NULL))
) STRICT;
CREATE INDEX knowledge_event_object ON knowledge_event(object_kind,object_id,id DESC);
CREATE INDEX knowledge_event_related ON knowledge_event(related_kind,related_id,id DESC);

CREATE UNIQUE INDEX entry_version_owner ON entry_version(entry_id,id);
CREATE TABLE knowledge_source (
  id TEXT PRIMARY KEY,
  object_kind TEXT NOT NULL,
  object_id TEXT NOT NULL,
  version_id INTEGER,
  title TEXT NOT NULL,
  url TEXT,
  citation TEXT,
  created_at INTEGER NOT NULL,
  CHECK (version_id IS NULL OR object_kind='entry'),
  CHECK (url IS NOT NULL OR citation IS NOT NULL),
  FOREIGN KEY (object_kind,object_id) REFERENCES knowledge_object(kind,object_id) ON DELETE CASCADE,
  FOREIGN KEY (object_id,version_id) REFERENCES entry_version(entry_id,id) ON DELETE CASCADE
) STRICT;
CREATE INDEX knowledge_source_object ON knowledge_source(object_kind,object_id,version_id,created_at DESC,id);

-- Backfill only events whose timestamp is stored in the previous schema.
INSERT INTO knowledge_event(object_kind,object_id,action,at)
SELECT 'entry',id,'created',created_at FROM entry
UNION ALL SELECT 'section',id,'created',created_at FROM section WHERE created_at IS NOT NULL;

CREATE TRIGGER knowledge_event_entry_create AFTER INSERT ON entry BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES ('entry',new.id,'created',new.created_at);
END;
CREATE TRIGGER knowledge_event_section_create AFTER INSERT ON section BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at)
  VALUES ('section',new.id,'created',coalesce(new.created_at,cast(unixepoch('subsec')*1000 AS INTEGER)));
END;
CREATE TRIGGER knowledge_event_entry_move AFTER UPDATE OF section_id ON entry WHEN old.section_id!=new.section_id BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at,related_kind,related_id,relation)
  VALUES ('entry',new.id,'moved',cast(unixepoch('subsec')*1000 AS INTEGER),'section',new.section_id,'parent');
END;
CREATE TRIGGER knowledge_event_section_move AFTER UPDATE OF parent_id ON section WHEN old.parent_id IS NOT new.parent_id BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at,related_kind,related_id,relation)
  VALUES ('section',new.id,'moved',cast(unixepoch('subsec')*1000 AS INTEGER),
          CASE WHEN new.parent_id IS NOT NULL THEN 'section' END,new.parent_id,'parent');
END;
CREATE TRIGGER knowledge_event_section_edit AFTER UPDATE OF name,icon ON section WHEN old.name!=new.name OR old.icon!=new.icon BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES ('section',new.id,'edited',cast(unixepoch('subsec')*1000 AS INTEGER));
END;
CREATE TRIGGER knowledge_event_entry_state AFTER UPDATE OF state ON entry WHEN old.state!=new.state BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at)
  VALUES ('entry',new.id,CASE WHEN old.state='trash' THEN 'restored' WHEN new.state='trash' THEN 'deleted'
      WHEN new.state='archive' THEN 'archived' ELSE 'restored' END,cast(unixepoch('subsec')*1000 AS INTEGER));
END;
CREATE TRIGGER knowledge_event_entry_erase AFTER DELETE ON entry BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES ('entry',old.id,'erased',cast(unixepoch('subsec')*1000 AS INTEGER));
END;
CREATE TRIGGER knowledge_event_section_erase AFTER DELETE ON section BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES ('section',old.id,'erased',cast(unixepoch('subsec')*1000 AS INTEGER));
END;
CREATE TRIGGER knowledge_event_connection_add AFTER INSERT ON knowledge_connection BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at,related_kind,related_id,relation)
  VALUES (new.source_kind,new.source_id,'linked',cast(unixepoch('subsec')*1000 AS INTEGER),new.target_kind,new.target_id,new.relation);
END;
CREATE TRIGGER knowledge_event_connection_remove AFTER DELETE ON knowledge_connection BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at,related_kind,related_id,relation)
  VALUES (old.source_kind,old.source_id,'unlinked',cast(unixepoch('subsec')*1000 AS INTEGER),old.target_kind,old.target_id,old.relation);
END;
CREATE TRIGGER knowledge_event_text_link_add AFTER INSERT ON entry_link BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at,related_kind,related_id,relation)
  VALUES ('entry',new.source,'linked',cast(unixepoch('subsec')*1000 AS INTEGER),'entry',new.target,'text');
END;
CREATE TRIGGER knowledge_event_text_link_remove AFTER DELETE ON entry_link BEGIN
  INSERT INTO knowledge_event(object_kind,object_id,action,at,related_kind,related_id,relation)
  VALUES ('entry',old.source,'unlinked',cast(unixepoch('subsec')*1000 AS INTEGER),'entry',old.target,'text');
END;
