CREATE TABLE push_key (
 id INTEGER PRIMARY KEY CHECK(id=1), public_key TEXT NOT NULL, private_key TEXT NOT NULL
) STRICT;
CREATE TABLE push_subscription (
 endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
 lead_minutes INTEGER NOT NULL CHECK(lead_minutes BETWEEN 0 AND 10080),
 added_at INTEGER NOT NULL
) STRICT;
CREATE TABLE push_attempt (
 endpoint TEXT NOT NULL REFERENCES push_subscription(endpoint) ON DELETE CASCADE,
 task_id TEXT NOT NULL REFERENCES task(id) ON DELETE CASCADE, due_key TEXT NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('claimed','accepted','failed')),
 PRIMARY KEY(endpoint,task_id,due_key)
) STRICT;
