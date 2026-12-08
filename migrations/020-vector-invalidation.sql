-- Replace migration 019 global invalidation with tested packet-scoped invalidation.
DROP TRIGGER vector_checkpoint_source_removed;
DROP TRIGGER vector_checkpoint_source_changed;
DROP TRIGGER vector_checkpoint_version_scrubbed;

CREATE TRIGGER vector_checkpoint_source_removed
AFTER DELETE ON vector_job_source
BEGIN
  DELETE FROM vector_stage_checkpoint
  WHERE (job_id, stage, packet_id, input_hash, format_version) IN (
    SELECT job_id, stage, packet_id, input_hash, format_version FROM vector_checkpoint_dependency
    WHERE source_kind = OLD.kind AND source_id = OLD.source_id
  );
END;

CREATE TRIGGER vector_checkpoint_source_changed
AFTER UPDATE ON vector_job_source
WHEN OLD.kind IS NOT NEW.kind OR OLD.source_id IS NOT NEW.source_id
  OR OLD.source_stamp IS NOT NEW.source_stamp
BEGIN
  DELETE FROM vector_stage_checkpoint
  WHERE (job_id, stage, packet_id, input_hash, format_version) IN (
    SELECT job_id, stage, packet_id, input_hash, format_version FROM vector_checkpoint_dependency
    WHERE source_kind = OLD.kind AND source_id = OLD.source_id
  );
END;

CREATE TRIGGER vector_checkpoint_version_scrubbed
AFTER UPDATE OF scrubbed ON vector_version
WHEN NEW.scrubbed = 1 AND OLD.scrubbed = 0
BEGIN
  DELETE FROM vector_stage_checkpoint
  WHERE stage IN ('analyse','critique')
    AND (job_id, stage, packet_id, input_hash, format_version) IN (
      SELECT c.job_id,c.stage,c.packet_id,c.input_hash,c.format_version
      FROM vector_checkpoint_dependency c
      JOIN vector_dependency d ON d.source_kind=c.source_kind AND d.source_id=c.source_id
      WHERE d.result_version=OLD.id
    );
END;

-- Invalidate directly. A source_stamp is a SHA-256, not a revision counter.
-- Reversible trash keeps checkpoints; authorization prevents their reuse.
CREATE TRIGGER vector_checkpoint_entry_revision
AFTER UPDATE OF revision ON entry
WHEN OLD.revision IS NOT NEW.revision
BEGIN
  DELETE FROM vector_stage_checkpoint
  WHERE (job_id, stage, packet_id, input_hash, format_version) IN (
    SELECT job_id, stage, packet_id, input_hash, format_version FROM vector_checkpoint_dependency
    WHERE source_kind = 'entry' AND source_id = OLD.id
  );
END;

-- Covers indirect registered dependencies even without a vector_job_source row.
CREATE TRIGGER vector_checkpoint_object_purge
BEFORE DELETE ON knowledge_object
BEGIN
  DELETE FROM vector_stage_checkpoint
  WHERE (job_id, stage, packet_id, input_hash, format_version) IN (
    SELECT job_id, stage, packet_id, input_hash, format_version FROM vector_checkpoint_dependency
    WHERE source_kind = OLD.kind AND source_id = OLD.object_id
  );
END;
