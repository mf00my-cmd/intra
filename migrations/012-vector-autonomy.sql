ALTER TABLE vector_settings ADD COLUMN autonomy_at INTEGER;
ALTER TABLE vector_settings ADD COLUMN vector_push INTEGER NOT NULL DEFAULT 0 CHECK(vector_push IN (0,1));
ALTER TABLE vector_item ADD COLUMN publication INTEGER NOT NULL DEFAULT 1 CHECK(publication IN (0,1));
CREATE INDEX vector_publications ON vector_item(publication,state,updated_at);
CREATE TABLE vector_scan (
 id INTEGER PRIMARY KEY CHECK(id=1),
 baseline_cursor INTEGER NOT NULL DEFAULT 0, event_cursor INTEGER NOT NULL DEFAULT 0, baseline_done INTEGER NOT NULL DEFAULT 0
) STRICT;
INSERT INTO vector_scan(id) VALUES(1);
CREATE TABLE vector_study (
 kind TEXT NOT NULL, source_id TEXT NOT NULL, ready_at INTEGER NOT NULL,
 PRIMARY KEY(kind,source_id),
 FOREIGN KEY(kind,source_id) REFERENCES knowledge_object(kind,object_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX vector_study_ready ON vector_study(ready_at,kind,source_id);

CREATE TABLE vector_question (
 id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES vector_item(id) ON DELETE CASCADE,
 version_id INTEGER NOT NULL REFERENCES vector_version(id) ON DELETE CASCADE,
 fingerprint TEXT NOT NULL UNIQUE, prompt TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL,
 state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','later','dismissed','answered','withdrawn')),
 due_at INTEGER, answer_id TEXT REFERENCES entry(id) ON DELETE SET NULL
) STRICT;
CREATE INDEX vector_question_due ON vector_question(state,due_at,created_at);

CREATE TABLE vector_forecast_review (
 id INTEGER PRIMARY KEY, version_id INTEGER NOT NULL REFERENCES vector_version(id) ON DELETE CASCADE,
 finding_version INTEGER NOT NULL REFERENCES vector_version(id) ON DELETE CASCADE,
 outcome TEXT NOT NULL CHECK(outcome IN ('supported','refuted','mixed')),
 at INTEGER NOT NULL, UNIQUE(version_id,finding_version)
) STRICT;
CREATE INDEX vector_forecast_findings ON vector_forecast_review(version_id,at);

CREATE TABLE vector_notification (
 item_id TEXT PRIMARY KEY REFERENCES vector_item(id) ON DELETE CASCADE, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE vector_push_attempt (
 endpoint TEXT NOT NULL REFERENCES push_subscription(endpoint) ON DELETE CASCADE,
 item_id TEXT NOT NULL REFERENCES vector_notification(item_id) ON DELETE CASCADE,
 PRIMARY KEY(endpoint,item_id)
) STRICT;
-- Withdraw prompts derived from a purged source along with their analytical version.
CREATE TRIGGER vector_scrub_initiative AFTER UPDATE OF scrubbed ON vector_version
WHEN old.scrubbed=0 AND new.scrubbed=1 BEGIN
 UPDATE vector_question SET prompt='',reason='',state='withdrawn',due_at=NULL WHERE version_id=new.id;
END;
