-- Keep section IDs, custom names and all stored references intact.
UPDATE section SET name = 'Темы' WHERE id = 'notes' AND name = 'Записи';

INSERT OR IGNORE INTO section VALUES
  ('notes', NULL, 'Темы', 'notes', 1),
  ('tasks', NULL, 'Задачи', 'tasks', 2),
  ('materials', NULL, 'Материалы', 'materials', 3);

CREATE TABLE section_pin (
  section_id TEXT PRIMARY KEY REFERENCES section(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE entry_section_link (
  entry_id TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  section_id TEXT NOT NULL REFERENCES section(id) ON DELETE RESTRICT,
  PRIMARY KEY(entry_id, section_id)
) STRICT;
CREATE INDEX entry_section_link_by_section ON entry_section_link(section_id, entry_id);

CREATE TABLE entry_manual_link (
  source TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  target TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  PRIMARY KEY(source, target),
  CHECK(source < target)
) STRICT;
CREATE INDEX entry_manual_link_by_target ON entry_manual_link(target, source);
