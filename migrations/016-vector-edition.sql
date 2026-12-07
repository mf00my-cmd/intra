ALTER TABLE vector_item ADD COLUMN edition INTEGER NOT NULL DEFAULT 0 CHECK(edition IN (0,1));
CREATE INDEX vector_edition_feed ON vector_item(edition,publication,state,updated_at);
CREATE TABLE vector_reader_comment (
 id INTEGER PRIMARY KEY, item_id TEXT NOT NULL REFERENCES vector_item(id) ON DELETE CASCADE,
 version_id INTEGER NOT NULL REFERENCES vector_version(id) ON DELETE CASCADE,
 body TEXT NOT NULL, at INTEGER NOT NULL
) STRICT;
CREATE INDEX vector_reader_comment_item ON vector_reader_comment(item_id,id DESC);
CREATE TRIGGER vector_reader_comment_scrub AFTER UPDATE OF scrubbed ON vector_version
WHEN new.scrubbed=1 AND old.scrubbed=0
BEGIN DELETE FROM vector_reader_comment WHERE version_id=new.id; END;
CREATE TABLE entry_voice (
 id TEXT PRIMARY KEY, entry_id TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
 audio BLOB, mime TEXT NOT NULL, keep INTEGER NOT NULL CHECK(keep IN (0,1)),
 state TEXT NOT NULL CHECK(state IN ('ready','running','submitted','transcribed','done','failed')),
 operation TEXT, transcript TEXT, corrected TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 error TEXT
) STRICT;
CREATE INDEX entry_voice_entry ON entry_voice(entry_id,created_at);
CREATE TABLE entry_ai_proposal (
 id TEXT PRIMARY KEY, entry_id TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, document TEXT NOT NULL, created_at INTEGER NOT NULL
) STRICT;
