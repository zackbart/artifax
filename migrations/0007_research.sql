CREATE TABLE research_files (
  artifact_id TEXT NOT NULL REFERENCES artifacts (id),
  path TEXT NOT NULL,
  blob_key TEXT NOT NULL UNIQUE REFERENCES blobs (key),
  type TEXT NOT NULL,
  PRIMARY KEY (artifact_id, path)
) STRICT, WITHOUT ROWID;

CREATE TABLE databases_to_erase (artifact_id TEXT PRIMARY KEY) STRICT;
