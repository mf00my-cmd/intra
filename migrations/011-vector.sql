CREATE TABLE vector_settings (
 id INTEGER PRIMARY KEY CHECK(id=1), external INTEGER NOT NULL DEFAULT 0 CHECK(external IN (0,1)),
 automatic INTEGER NOT NULL DEFAULT 0 CHECK(automatic IN (0,1)),
 paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)), probe_status TEXT, probe_at INTEGER
) STRICT;
INSERT INTO vector_settings(id) VALUES(1);

CREATE TABLE vector_policy (
 kind TEXT NOT NULL, object_id TEXT NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('closed','full','selected','masked')),
 PRIMARY KEY(kind,object_id), FOREIGN KEY(kind,object_id) REFERENCES knowledge_object(kind,object_id) ON DELETE CASCADE
) STRICT;

CREATE TABLE vector_job (
 id TEXT PRIMARY KEY, root_kind TEXT NOT NULL, root_id TEXT NOT NULL, question TEXT NOT NULL,
 specification TEXT NOT NULL, digest TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','running','done','failed','blocked','cancelled')),
 stage TEXT NOT NULL DEFAULT 'queued', error TEXT, automatic INTEGER NOT NULL CHECK(automatic IN (0,1)),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, lease_until INTEGER,
 attempts INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX vector_jobs_state ON vector_job(state,created_at);
CREATE UNIQUE INDEX vector_job_digest ON vector_job(digest) WHERE state IN ('queued','running','blocked','done');
CREATE TABLE vector_job_source (
 job_id TEXT NOT NULL REFERENCES vector_job(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, source_id TEXT NOT NULL, source_stamp TEXT NOT NULL,
 PRIMARY KEY(job_id,kind,source_id), FOREIGN KEY(kind,source_id) REFERENCES knowledge_object(kind,object_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX vector_pending_source ON vector_job_source(kind,source_id);
CREATE TABLE vector_usage (
 id INTEGER PRIMARY KEY, at INTEGER NOT NULL, job_id TEXT REFERENCES vector_job(id) ON DELETE SET NULL,
 role TEXT NOT NULL, model TEXT NOT NULL, status TEXT NOT NULL,
 input_tokens INTEGER, output_tokens INTEGER, charged_micro INTEGER NOT NULL
) STRICT;
CREATE INDEX vector_usage_month ON vector_usage(at);

CREATE TABLE vector_item (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('profile','direction','observation','claim','hypothesis','contradiction',
  'conclusion','forecast','pattern','change','risk','opportunity','connection','event')),
 origin TEXT NOT NULL CHECK(origin IN ('owner','ai')),
 title TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('new','focus','working','later','accounted','irrelevant','disagree')),
 fingerprint TEXT UNIQUE, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 due_at INTEGER, review INTEGER NOT NULL DEFAULT 0 CHECK(review IN (0,1)), merged_into TEXT REFERENCES vector_item(id)
) STRICT;
CREATE INDEX vector_feed ON vector_item(state,updated_at);
CREATE TABLE vector_version (
 id INTEGER PRIMARY KEY, item_id TEXT NOT NULL REFERENCES vector_item(id) ON DELETE CASCADE,
 at INTEGER NOT NULL, payload TEXT NOT NULL, job_id TEXT REFERENCES vector_job(id) ON DELETE SET NULL,
 scrubbed INTEGER NOT NULL DEFAULT 0 CHECK(scrubbed IN (0,1))
) STRICT;
CREATE INDEX vector_item_versions ON vector_version(item_id,id DESC);
CREATE TABLE vector_revision (
 entry_id TEXT NOT NULL, revision INTEGER NOT NULL, version_id INTEGER NOT NULL,
 PRIMARY KEY(entry_id,revision), FOREIGN KEY(entry_id,version_id) REFERENCES entry_version(entry_id,id) ON DELETE CASCADE
) STRICT;
CREATE TABLE vector_dependency (
 result_version INTEGER NOT NULL REFERENCES vector_version(id) ON DELETE CASCADE,
 source_kind TEXT NOT NULL, source_id TEXT NOT NULL, stamp TEXT NOT NULL,
 PRIMARY KEY(result_version,source_kind,source_id),
 FOREIGN KEY(source_kind,source_id) REFERENCES knowledge_object(kind,object_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX vector_source_dependents ON vector_dependency(source_kind,source_id,result_version);
CREATE TABLE vector_evidence (
 id TEXT PRIMARY KEY, result_version INTEGER NOT NULL REFERENCES vector_version(id) ON DELETE CASCADE,
 source_kind TEXT NOT NULL, source_id TEXT NOT NULL, entry_version_id INTEGER,
 fragment_start INTEGER NOT NULL, fragment_end INTEGER NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('basis','support','against')),
 FOREIGN KEY(source_kind,source_id) REFERENCES knowledge_object(kind,object_id) ON DELETE CASCADE,
 FOREIGN KEY(source_id,entry_version_id) REFERENCES entry_version(entry_id,id) ON DELETE CASCADE,
 CHECK(entry_version_id IS NULL OR source_kind='entry')
) STRICT;
CREATE INDEX vector_version_evidence ON vector_evidence(result_version);
CREATE TABLE vector_feedback (
 id INTEGER PRIMARY KEY, item_id TEXT NOT NULL REFERENCES vector_item(id) ON DELETE CASCADE,
 at INTEGER NOT NULL, action TEXT NOT NULL
) STRICT;
CREATE INDEX vector_feedback_item ON vector_feedback(item_id,id DESC);

CREATE TRIGGER vector_item_register AFTER INSERT ON vector_item BEGIN
 INSERT INTO knowledge_object VALUES('vector',new.id);
 INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES('vector',new.id,'created',new.created_at);
END;
CREATE TRIGGER vector_item_unregister AFTER DELETE ON vector_item BEGIN
 DELETE FROM knowledge_object WHERE kind='vector' AND object_id=old.id;
END;
CREATE TRIGGER vector_version_edited AFTER INSERT ON vector_version
WHEN EXISTS(SELECT 1 FROM vector_version WHERE item_id=new.item_id AND id!=new.id) BEGIN
 INSERT INTO knowledge_event(object_kind,object_id,action,at) VALUES('vector',new.item_id,'edited',new.at);
END;

-- Any supplied source may have influenced an output, including sources omitted from its citations.
CREATE TRIGGER vector_source_purge BEFORE DELETE ON knowledge_object
WHEN old.kind IN ('entry','task','material','section') BEGIN
 UPDATE vector_item SET title='Источник окончательно удалён',review=1
 WHERE id IN (SELECT item_id FROM vector_version
   WHERE id IN (SELECT result_version FROM vector_dependency WHERE source_kind=old.kind AND source_id=old.object_id)
   AND id=(SELECT max(v.id) FROM vector_version v WHERE v.item_id=vector_version.item_id));
 UPDATE vector_version SET payload='{}',scrubbed=1
 WHERE id IN (SELECT result_version FROM vector_dependency WHERE source_kind=old.kind AND source_id=old.object_id);
 DELETE FROM vector_evidence WHERE result_version IN
   (SELECT result_version FROM vector_dependency WHERE source_kind=old.kind AND source_id=old.object_id);
 UPDATE vector_job SET question='',specification='{}',state=CASE WHEN state IN ('queued','running','blocked') THEN 'cancelled' ELSE state END,
   error=NULL WHERE id IN (SELECT job_id FROM vector_job_source WHERE kind=old.kind AND source_id=old.object_id);
END;

CREATE TRIGGER vector_entry_changed AFTER UPDATE OF revision,state,section_id ON entry
WHEN old.revision!=new.revision OR old.state!=new.state OR old.section_id IS NOT new.section_id BEGIN
 UPDATE vector_item SET review=1 WHERE id IN (
  SELECT v.item_id FROM vector_dependency d JOIN vector_version v ON v.id=d.result_version
  WHERE d.source_kind='entry' AND d.source_id=new.id AND v.id=(SELECT max(id) FROM vector_version WHERE item_id=v.item_id));
END;
CREATE TRIGGER vector_task_changed AFTER UPDATE OF updated_at,state ON task
WHEN old.updated_at!=new.updated_at OR old.state!=new.state BEGIN
 UPDATE vector_item SET review=1 WHERE id IN (
  SELECT v.item_id FROM vector_dependency d JOIN vector_version v ON v.id=d.result_version
  WHERE d.source_kind='task' AND d.source_id=new.id AND v.id=(SELECT max(id) FROM vector_version WHERE item_id=v.item_id));
END;
CREATE TRIGGER vector_material_changed AFTER UPDATE OF updated_at,state ON material
WHEN old.updated_at!=new.updated_at OR old.state!=new.state BEGIN
 UPDATE vector_item SET review=1 WHERE id IN (
  SELECT v.item_id FROM vector_dependency d JOIN vector_version v ON v.id=d.result_version
  WHERE d.source_kind='material' AND d.source_id=new.id AND v.id=(SELECT max(id) FROM vector_version WHERE item_id=v.item_id));
END;
