CREATE TABLE vector_research_topic (
 id INTEGER PRIMARY KEY, query TEXT NOT NULL UNIQUE COLLATE NOCASE
) STRICT;
CREATE TABLE vector_research (
 id TEXT PRIMARY KEY, item_id TEXT REFERENCES vector_item(id) ON DELETE CASCADE,
 item_version INTEGER REFERENCES vector_version(id) ON DELETE CASCADE,
 document_id TEXT REFERENCES material(id) ON DELETE SET NULL,
 document_stamp TEXT,
 query TEXT NOT NULL, origin TEXT NOT NULL CHECK(origin IN ('owner','vector','import')),
 state TEXT NOT NULL CHECK(state IN ('queued','running','done','blocked','failed','cancelled')),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, lease INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
 fingerprint TEXT NOT NULL UNIQUE, report TEXT, error TEXT, provenance TEXT
) STRICT;
CREATE INDEX vector_research_queue ON vector_research(state,created_at);
CREATE INDEX vector_research_item ON vector_research(item_id,created_at);
CREATE TABLE vector_science_source (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, authors TEXT NOT NULL, year INTEGER, venue TEXT NOT NULL,
 kind TEXT NOT NULL, doi TEXT, isbn TEXT, url TEXT NOT NULL, registry TEXT NOT NULL,
 access TEXT NOT NULL CHECK(access IN ('metadata','abstract')),
 excerpt TEXT NOT NULL, material_id TEXT REFERENCES material(id) ON DELETE SET NULL,
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','saved','reading','read')),
 notes TEXT NOT NULL DEFAULT '', verified_at INTEGER NOT NULL
) STRICT;
CREATE TABLE vector_research_source (
 research_id TEXT REFERENCES vector_research(id) ON DELETE CASCADE,
 source_id TEXT REFERENCES vector_science_source(id) ON DELETE CASCADE,
 reason TEXT NOT NULL, evidence TEXT NOT NULL, limitations TEXT NOT NULL,
 PRIMARY KEY(research_id,source_id)
) STRICT;
CREATE TRIGGER vector_research_scrub AFTER UPDATE OF scrubbed ON vector_version
WHEN old.scrubbed=0 AND new.scrubbed=1 BEGIN
 UPDATE vector_research SET report=NULL,provenance=NULL,state='cancelled',error='source' WHERE item_version=new.id;
 DELETE FROM vector_research_source WHERE research_id IN (SELECT id FROM vector_research WHERE item_version=new.id);
END;
CREATE TRIGGER vector_research_document_erase BEFORE DELETE ON material
BEGIN
 UPDATE vector_research SET report=NULL,state='cancelled',error='source' WHERE document_id=old.id;
END;
CREATE TABLE vector_attention (
 id INTEGER PRIMARY KEY, item_id TEXT NOT NULL REFERENCES vector_item(id) ON DELETE CASCADE,
 version_id INTEGER NOT NULL UNIQUE REFERENCES vector_version(id) ON DELETE CASCADE,
 signal TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(item_id,signal)
) STRICT;
CREATE TABLE vector_attention_attempt (
 endpoint TEXT REFERENCES push_subscription(endpoint) ON DELETE CASCADE,
 attention_id INTEGER REFERENCES vector_attention(id) ON DELETE CASCADE,
 PRIMARY KEY(endpoint,attention_id)
) STRICT;
CREATE TABLE vector_revisit (
 item_id TEXT PRIMARY KEY REFERENCES vector_item(id) ON DELETE CASCADE,
 version_id INTEGER NOT NULL REFERENCES vector_version(id) ON DELETE CASCADE,
 source_kind TEXT NOT NULL, source_id TEXT NOT NULL, due INTEGER NOT NULL,
 FOREIGN KEY(source_kind,source_id) REFERENCES knowledge_object(kind,object_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX vector_revisit_due ON vector_revisit(due);
