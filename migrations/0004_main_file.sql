ALTER TABLE artifacts ADD COLUMN main TEXT NOT NULL DEFAULT 'index.html';

UPDATE artifacts SET main = 'deck.json'
WHERE EXISTS (SELECT 1 FROM files WHERE files.artifact_id = artifacts.id AND files.path = 'deck.json');
