CREATE TABLE section (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES section(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  icon TEXT NOT NULL,
  position INTEGER NOT NULL
) STRICT;

CREATE INDEX section_order ON section(parent_id, position, id);

INSERT INTO section VALUES
  ('notes', NULL, 'Записи', 'notes', 1),
  ('tasks', NULL, 'Задачи', 'tasks', 2),
  ('materials', NULL, 'Материалы', 'materials', 3),
  ('other', NULL, 'Прочее', 'other', 4);

CREATE TABLE entry (
  id TEXT PRIMARY KEY,
  section_id TEXT NOT NULL REFERENCES section(id) ON DELETE RESTRICT,
  title TEXT NOT NULL DEFAULT '',
  document TEXT NOT NULL DEFAULT '{"type":"doc","content":[{"type":"paragraph"}]}',
  plain TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'archive', 'trash')),
  before_trash TEXT NOT NULL DEFAULT 'active' CHECK (before_trash IN ('active', 'archive')),
  draft INTEGER NOT NULL DEFAULT 1 CHECK (draft IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 0,
  version_at INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  viewed_at INTEGER,
  read_position INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE INDEX entry_section ON entry(section_id, state, position, id);
CREATE INDEX entry_catalog ON entry(state, created_at DESC, id);
CREATE INDEX entry_updated ON entry(state, updated_at DESC, id);
CREATE INDEX entry_viewed ON entry(state, viewed_at DESC);

CREATE TABLE entry_version (
  id INTEGER PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  document TEXT NOT NULL,
  plain TEXT NOT NULL,
  saved_at INTEGER NOT NULL
) STRICT;

CREATE INDEX entry_version_order ON entry_version(entry_id, id DESC);

CREATE TABLE entry_pin (
  scope TEXT NOT NULL,
  entry_id TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY(scope, entry_id)
) STRICT;

CREATE INDEX pin_order ON entry_pin(scope, position, entry_id);

CREATE TABLE entry_link (
  source TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  target TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  PRIMARY KEY(source, target)
) STRICT;
CREATE INDEX link_target ON entry_link(target, source);

CREATE VIRTUAL TABLE entry_fts USING fts5(title, plain, content='entry', content_rowid='rowid', tokenize='unicode61');

CREATE TRIGGER entry_fts_insert AFTER INSERT ON entry BEGIN
  INSERT INTO entry_fts(rowid, title, plain) VALUES(new.rowid, new.title, new.plain);
END;

CREATE TRIGGER entry_fts_update AFTER UPDATE OF title, plain ON entry BEGIN
  INSERT INTO entry_fts(entry_fts, rowid, title, plain) VALUES('delete', old.rowid, old.title, old.plain);
  INSERT INTO entry_fts(rowid, title, plain) VALUES(new.rowid, new.title, new.plain);
END;

CREATE TRIGGER entry_fts_delete AFTER DELETE ON entry BEGIN
  INSERT INTO entry_fts(entry_fts, rowid, title, plain) VALUES('delete', old.rowid, old.title, old.plain);
END;
