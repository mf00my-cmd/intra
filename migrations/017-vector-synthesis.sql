CREATE TABLE vector_synthesis (
  seed_version INTEGER PRIMARY KEY REFERENCES vector_version(id) ON DELETE CASCADE,
  job_id TEXT UNIQUE REFERENCES vector_job(id) ON DELETE SET NULL
) STRICT;
CREATE INDEX vector_dependency_source_version ON vector_dependency(source_kind,source_id,result_version);
ALTER TABLE vector_science_source ADD COLUMN full_text_excerpt TEXT NOT NULL DEFAULT '';
