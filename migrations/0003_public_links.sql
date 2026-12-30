ALTER TABLE artifacts ADD COLUMN public_key TEXT;

CREATE UNIQUE INDEX artifacts_by_public_key ON artifacts (public_key) WHERE public_key IS NOT NULL;
