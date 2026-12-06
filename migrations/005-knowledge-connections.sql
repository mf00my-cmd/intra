CREATE TABLE knowledge_object (
  kind TEXT NOT NULL,
  object_id TEXT NOT NULL,
  PRIMARY KEY (kind, object_id)
) STRICT;

CREATE TABLE knowledge_connection (
  source_kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  relation TEXT NOT NULL CHECK (relation IN ('semantic', 'inclusion')),
  PRIMARY KEY (source_kind, source_id, target_kind, target_id, relation),
  FOREIGN KEY (source_kind, source_id) REFERENCES knowledge_object(kind, object_id) ON DELETE CASCADE,
  FOREIGN KEY (target_kind, target_id) REFERENCES knowledge_object(kind, object_id) ON DELETE CASCADE,
  CHECK (source_kind != target_kind OR source_id != target_id),
  CHECK (relation != 'semantic' OR (source_kind, source_id) < (target_kind, target_id))
) STRICT;

CREATE INDEX knowledge_connection_target ON knowledge_connection(target_kind, target_id, relation);

INSERT INTO knowledge_object SELECT 'section', id FROM section;
INSERT INTO knowledge_object SELECT 'entry', id FROM entry;

CREATE TRIGGER knowledge_section_insert AFTER INSERT ON section BEGIN
  INSERT INTO knowledge_object VALUES ('section', new.id);
END;
CREATE TRIGGER knowledge_section_delete AFTER DELETE ON section BEGIN
  DELETE FROM knowledge_object WHERE kind='section' AND object_id=old.id;
END;
CREATE TRIGGER knowledge_entry_insert AFTER INSERT ON entry BEGIN
  INSERT INTO knowledge_object VALUES ('entry', new.id);
END;
CREATE TRIGGER knowledge_entry_delete AFTER DELETE ON entry BEGIN
  DELETE FROM knowledge_object WHERE kind='entry' AND object_id=old.id;
END;

INSERT INTO knowledge_connection
  SELECT 'section', section_id, 'entry', entry_id, 'inclusion' FROM entry_section_link;
INSERT INTO knowledge_connection
  SELECT 'entry', source, 'entry', target, 'semantic' FROM entry_manual_link;

DROP TABLE entry_section_link;
DROP TABLE entry_manual_link;

CREATE VIEW entry_section_link AS
  SELECT source_id AS section_id, target_id AS entry_id FROM knowledge_connection
  WHERE source_kind='section' AND target_kind='entry' AND relation='inclusion';

CREATE VIEW entry_manual_link AS
  SELECT source_id AS source, target_id AS target FROM knowledge_connection
  WHERE source_kind='entry' AND target_kind='entry' AND relation='semantic';
