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
-- Retain anonymous quota slots after a source is deleted; deletion must not replenish the daily quota.
ALTER TABLE vector_control_daily_source ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1));
CREATE TRIGGER vector_control_source_purge
BEFORE DELETE ON knowledge_object
WHEN OLD.kind='entry'
BEGIN
  UPDATE vector_control_daily_source SET source_id='deleted:'||lower(hex(randomblob(16))),deleted=1 WHERE source_id=OLD.object_id;
END;
