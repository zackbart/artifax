CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL REFERENCES artifacts (id) ON DELETE CASCADE,
  anchor TEXT NOT NULL,
  resolved_at INTEGER,
  resolved_by TEXT
) STRICT;

CREATE INDEX threads_by_artifact ON threads (artifact_id);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL REFERENCES threads (id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  through_agent INTEGER NOT NULL
) STRICT;

CREATE INDEX comments_by_thread ON comments (thread_id, id);
