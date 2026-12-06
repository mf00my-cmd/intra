CREATE TABLE attachment (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image','video')),
  size INTEGER NOT NULL CHECK (size > 0),
  retired_at INTEGER
) STRICT;
CREATE INDEX attachment_retired ON attachment(retired_at) WHERE retired_at IS NOT NULL;

CREATE TABLE entry_attachment (
  entry_id TEXT NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  attachment_id TEXT NOT NULL REFERENCES attachment(id) ON DELETE RESTRICT,
  PRIMARY KEY(entry_id,attachment_id)
) STRICT;
CREATE INDEX entry_attachment_asset ON entry_attachment(attachment_id);

CREATE TABLE version_attachment (
  version_id INTEGER NOT NULL REFERENCES entry_version(id) ON DELETE CASCADE,
  attachment_id TEXT NOT NULL REFERENCES attachment(id) ON DELETE RESTRICT,
  PRIMARY KEY(version_id,attachment_id)
) STRICT;
CREATE INDEX version_attachment_asset ON version_attachment(attachment_id);
