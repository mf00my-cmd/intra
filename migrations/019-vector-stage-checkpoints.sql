CREATE TABLE vector_stage_checkpoint (
  job_id TEXT NOT NULL REFERENCES vector_job(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK(stage IN ('extract','analyse','critique')),
  packet_id TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  format_version INTEGER NOT NULL CHECK(format_version > 0),
  raw_payload TEXT NOT NULL CHECK(json_valid(raw_payload)),
  normalized_payload TEXT NOT NULL CHECK(json_valid(normalized_payload)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(job_id,stage,packet_id,input_hash,format_version)
) STRICT;

-- Conservative invalidation: until fine-grained dependency tracking is
-- integrated, invalidate all intermediate payloads on source changes.
CREATE TRIGGER vector_checkpoint_source_removed
AFTER DELETE ON vector_job_source
BEGIN
  DELETE FROM vector_stage_checkpoint;
END;

CREATE TRIGGER vector_checkpoint_source_changed
AFTER UPDATE ON vector_job_source
BEGIN
  DELETE FROM vector_stage_checkpoint;
END;

CREATE TRIGGER vector_checkpoint_version_scrubbed
AFTER UPDATE OF scrubbed ON vector_version
WHEN NEW.scrubbed <> OLD.scrubbed
BEGIN
  DELETE FROM vector_stage_checkpoint;
END;

CREATE TABLE vector_checkpoint_dependency (
  job_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  packet_id TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  format_version INTEGER NOT NULL,
  source_kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_stamp TEXT NOT NULL,
  PRIMARY KEY(job_id,stage,packet_id,input_hash,format_version,source_kind,source_id),
  FOREIGN KEY(job_id,stage,packet_id,input_hash,format_version)
    REFERENCES vector_stage_checkpoint(job_id,stage,packet_id,input_hash,format_version)
    ON DELETE CASCADE
) STRICT;
CREATE INDEX vector_checkpoint_dependency_source
  ON vector_checkpoint_dependency(source_kind,source_id);
