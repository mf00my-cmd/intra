-- Opt-in controlled operation; no trial starts during migration.
CREATE TABLE vector_control_trial (
  id INTEGER PRIMARY KEY CHECK(id=1),
  started_at INTEGER NOT NULL
) STRICT;
CREATE TABLE vector_control_daily_source (
  day INTEGER NOT NULL,
  source_id TEXT NOT NULL,
  PRIMARY KEY(day,source_id)
) STRICT;
CREATE TRIGGER vector_control_source_purge
BEFORE DELETE ON knowledge_object
WHEN OLD.kind='entry'
BEGIN
  DELETE FROM vector_control_daily_source WHERE source_id=OLD.object_id;
END;
