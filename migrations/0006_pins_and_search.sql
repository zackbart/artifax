ALTER TABLE artifacts ADD COLUMN pinned_at INTEGER;

CREATE TABLE indexed_artifacts (
  number INTEGER PRIMARY KEY,
  artifact_id TEXT NOT NULL UNIQUE REFERENCES artifacts (id) ON DELETE CASCADE,
  save INTEGER NOT NULL
) STRICT;

CREATE VIRTUAL TABLE artifact_words USING fts5 (title, words, tokenize = 'unicode61 remove_diacritics 2');

CREATE TRIGGER forget_words AFTER DELETE ON indexed_artifacts
BEGIN
  DELETE FROM artifact_words WHERE rowid = old.number;
END;

INSERT INTO indexed_artifacts (artifact_id, save) SELECT id, 0 FROM artifacts;

INSERT INTO artifact_words (rowid, title, words)
SELECT indexed_artifacts.number, artifacts.title, ''
FROM indexed_artifacts JOIN artifacts ON artifacts.id = indexed_artifacts.artifact_id;
