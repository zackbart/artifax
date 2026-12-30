CREATE TABLE artifacts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  save INTEGER NOT NULL,
  save_token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL
) STRICT;

CREATE INDEX artifacts_by_updated ON artifacts (updated_at DESC, id);

CREATE TABLE blobs (
  key TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  expires_at INTEGER
) STRICT;

CREATE INDEX blobs_by_expiry ON blobs (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE files (
  artifact_id TEXT NOT NULL REFERENCES artifacts (id),
  path TEXT NOT NULL,
  blob_key TEXT REFERENCES blobs (key),
  changed_in INTEGER NOT NULL,
  PRIMARY KEY (artifact_id, path)
) STRICT, WITHOUT ROWID;

CREATE INDEX files_by_blob ON files (blob_key) WHERE blob_key IS NOT NULL;
