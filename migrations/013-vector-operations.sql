ALTER TABLE vector_study ADD COLUMN baseline INTEGER NOT NULL DEFAULT 1 CHECK(baseline IN (0,1));
ALTER TABLE vector_study ADD COLUMN next_offset INTEGER NOT NULL DEFAULT 0 CHECK(next_offset BETWEEN 0 AND 64000);
ALTER TABLE vector_job ADD COLUMN baseline INTEGER NOT NULL DEFAULT 0 CHECK(baseline IN (0,1));
UPDATE vector_job SET baseline=1 WHERE automatic=1 AND state IN ('queued','running','blocked');
ALTER TABLE vector_item ADD COLUMN published_at INTEGER;
CREATE INDEX vector_recent_publication ON vector_item(published_at) WHERE published_at IS NOT NULL;
CREATE TABLE vector_editorial_key (
  fingerprint TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES vector_item(id) ON DELETE CASCADE,
  PRIMARY KEY(fingerprint,item_id)
) STRICT;

CREATE TRIGGER vector_editorial_scrub AFTER UPDATE OF scrubbed ON vector_version
WHEN old.scrubbed=0 AND new.scrubbed=1 AND NOT EXISTS (
  SELECT 1 FROM vector_version WHERE item_id=new.item_id AND scrubbed=0
) BEGIN
  DELETE FROM vector_editorial_key WHERE item_id=new.item_id;
END;

-- Revisit sources omitted by the previous visibility filter.
UPDATE vector_scan SET baseline_cursor=0,baseline_done=0 WHERE id=1;
