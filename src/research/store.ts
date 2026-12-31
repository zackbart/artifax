import { Clock, Context, Effect, Layer } from "effect";
import { attempt } from "../artifacts/attempt.ts";
import { ArtifactNotFound, FileNotFound, type StorageFailure } from "../artifacts/model.ts";
import { type Folder, ResearchRefused, type StoredFile } from "./model.ts";
import { checkPath, isNamedBy } from "./path.ts";

const UPLOAD_LIFETIME_MS = 60 * 60 * 1000;
const UPLOADS_AT_ONCE = 6;
const FILES_ON_A_PAGE = 100;
const TOO_LATE = "Nothing was stored. It took more than an hour to arrive, so it was let go. Send them again.";

type Bucket = Pick<R2Bucket, "get" | "put">;

export interface NewFile {
  readonly path: string;
  readonly type: string;
  readonly size: number;
  readonly body: ReadableStream | Uint8Array;
}

interface Wanted {
  readonly folder?: string | undefined;
  readonly search?: string | undefined;
  readonly after?: string | undefined;
}

export interface FoundFile extends StoredFile {
  readonly key: string;
}

interface Range {
  readonly offset: number;
  readonly length: number;
}

interface Deleted {
  readonly deleted: number;
  readonly missing: ReadonlyArray<string>;
}

export class ResearchFiles extends Context.Service<
  ResearchFiles,
  {
    add(
      id: string,
      files: ReadonlyArray<NewFile>,
    ): Effect.Effect<ReadonlyArray<StoredFile>, ArtifactNotFound | ResearchRefused | StorageFailure>;
    list(id: string, wanted: Wanted): Effect.Effect<Folder, ResearchRefused | StorageFailure>;
    count(id: string, path?: string): Effect.Effect<number, StorageFailure>;
    find(
      id: string,
      paths: ReadonlyArray<string>,
    ): Effect.Effect<ReadonlyMap<string, FoundFile>, FileNotFound | StorageFailure>;
    findOne(id: string, path: string): Effect.Effect<FoundFile, FileNotFound | StorageFailure>;
    open(file: FoundFile, range?: Range): Effect.Effect<R2ObjectBody, ResearchRefused | StorageFailure>;
    remove(id: string, paths: ReadonlyArray<string>): Effect.Effect<Deleted, StorageFailure>;
  }
>()("artifax/research/ResearchFiles") {
  static readonly layer = (db: D1Database, bucket: Bucket) => Layer.sync(ResearchFiles, () => make(db, bucket));
}

const ALL_READY = `NOT EXISTS (
  SELECT 1 FROM json_each(?) AS added LEFT JOIN blobs ON blobs.key = added.value ->> 'key'
  WHERE blobs.taken = 1 OR blobs.expires_at IS NULL OR blobs.expires_at <= ?
)`;
const IS_THERE = "EXISTS (SELECT 1 FROM artifacts WHERE id = ?)";
const IS_WANTED = `(research_files.path = wanted.value
  OR (substr(wanted.value, -1) = '/' AND substr(research_files.path, 1, length(wanted.value)) = wanted.value))`;

const withoutSlash = (path: string) => path.replace(/\/+$/, "");

const start = Effect.fnUntraced(function* (folder: string) {
  if (withoutSlash(folder) === "") return "";
  const path = folder.replace(/\/$/, "");
  yield* checkPath(path);
  return `${path}/`;
});

const make = (db: D1Database, bucket: Bucket): ResearchFiles["Service"] => {
  const keepFindable = Effect.fnUntraced(function* (uploads: string) {
    const now = yield* Clock.currentTimeMillis;
    yield* attempt(() =>
      db
        .prepare(
          `INSERT INTO blobs (key, size, expires_at)
           SELECT added.value ->> 'key', added.value ->> 'size', ? FROM json_each(?) AS added WHERE true
           ON CONFLICT (key) DO UPDATE SET expires_at = max(blobs.expires_at, excluded.expires_at)
           WHERE blobs.expires_at IS NOT NULL`,
        )
        .bind(now, uploads)
        .run(),
    );
  });

  const land = Effect.fnUntraced(function* (id: string, uploads: string) {
    const now = yield* Clock.currentTimeMillis;
    const [artifact, , landed] = yield* attempt(() =>
      db.batch([
        db.prepare("SELECT id FROM artifacts WHERE id = ?").bind(id),
        db
          .prepare(
            `UPDATE blobs SET expires_at = ?
             WHERE key IN (
               SELECT blob_key FROM research_files
               WHERE artifact_id = ? AND path IN (SELECT added.value ->> 'path' FROM json_each(?) AS added)
             ) AND ${ALL_READY}`,
          )
          .bind(now, id, uploads, uploads, now),
        db
          .prepare(
            `INSERT INTO research_files (artifact_id, path, blob_key, type)
             SELECT ?, added.value ->> 'path', added.value ->> 'key', added.value ->> 'type'
             FROM json_each(?) AS added WHERE ${IS_THERE} AND ${ALL_READY}
             ON CONFLICT (artifact_id, path) DO UPDATE SET blob_key = excluded.blob_key, type = excluded.type
             RETURNING path`,
          )
          .bind(id, uploads, id, uploads, now),
        db
          .prepare(
            `UPDATE blobs SET expires_at = NULL, taken = 1
             WHERE key IN (SELECT added.value ->> 'key' FROM json_each(?) AS added)
             AND EXISTS (SELECT 1 FROM research_files WHERE blob_key = blobs.key)`,
          )
          .bind(uploads),
      ]),
    );
    if (artifact?.results.length !== 1) return yield* new ArtifactNotFound({ id });
    if (landed?.results.length === 0) return yield* new ResearchRefused({ message: TOO_LATE });
  });

  const add = Effect.fn("ResearchFiles.add")(function* (id: string, files: ReadonlyArray<NewFile>) {
    if (files.length === 0) return [];
    const uploads = files.map((file) => ({ ...file, key: crypto.randomUUID() }));
    const recorded = JSON.stringify(uploads.map(({ key, path, type, size }) => ({ key, path, type, size })));
    const expires = (yield* Clock.currentTimeMillis) + UPLOAD_LIFETIME_MS;
    yield* attempt(() =>
      db
        .prepare(
          `INSERT INTO blobs (key, size, expires_at)
           SELECT added.value ->> 'key', added.value ->> 'size', ? FROM json_each(?) AS added`,
        )
        .bind(expires, recorded)
        .run(),
    );
    const store = Effect.forEach(uploads, ({ key, body }) => attempt(() => bucket.put(key, body)), {
      concurrency: UPLOADS_AT_ONCE,
      discard: true,
    });
    yield* store.pipe(
      Effect.andThen(land(id, recorded)),
      Effect.onError(() => Effect.ignore(keepFindable(recorded))),
    );
    return files.map(({ path, size, type }) => ({ path, size, type }));
  });

  const list = Effect.fn("ResearchFiles.list")(function* (
    id: string,
    { folder = "", search = "", after = "" }: Wanted,
  ) {
    const inside = yield* start(folder);
    const found = yield* attempt(() =>
      db
        .prepare(
          `WITH inside AS (
             SELECT path, type, blob_key, iif(?3 = '', instr(substr(path, length(?2) + 1), '/'), 0) AS slash
             FROM research_files
             WHERE artifact_id = ?1 AND substr(path, 1, length(?2)) = ?2 AND instr(lower(path), lower(?3)) > 0
           )
           SELECT iif(slash = 0, path, substr(path, 1, length(?2) + slash)) AS entry,
             max(slash) > 0 AS isFolder, count(*) AS files, max(type) AS type, max(size) AS size
           FROM inside JOIN blobs ON blobs.key = blob_key
           GROUP BY entry
           HAVING ?4 = '' OR (isFolder = (?4 LIKE '%/') AND entry > ?4) OR isFolder < (?4 LIKE '%/')
           ORDER BY isFolder DESC, entry LIMIT ?5`,
        )
        .bind(id, inside, search, after, FILES_ON_A_PAGE + 1)
        .all<{ entry: string; isFolder: number; files: number; type: string; size: number }>(),
    );
    const shown = found.results.slice(0, FILES_ON_A_PAGE);
    const last = found.results.length > FILES_ON_A_PAGE ? shown.at(-1)?.entry : undefined;
    return {
      folders: shown.filter(({ isFolder }) => isFolder === 1).map(({ entry, files }) => ({ path: entry, files })),
      files: shown
        .filter(({ isFolder }) => isFolder === 0)
        .map(({ entry, size, type }) => ({ path: entry, size, type })),
      ...(last !== undefined && { next: last }),
    };
  });

  const count = Effect.fn("ResearchFiles.count")(function* (id: string, path?: string) {
    const counted = yield* attempt(() =>
      db
        .prepare(
          `SELECT count(*) AS files FROM research_files JOIN (SELECT ? AS value) AS wanted
           WHERE artifact_id = ? AND (wanted.value IS NULL OR ${IS_WANTED})`,
        )
        .bind(path ?? null, id)
        .first<number>("files"),
    );
    return counted ?? 0;
  });

  const find = Effect.fn("ResearchFiles.find")(function* (id: string, paths: ReadonlyArray<string>) {
    const { results } = yield* attempt(() =>
      db
        .prepare(
          `SELECT research_files.path, research_files.type, blobs.key, blobs.size
           FROM research_files JOIN blobs ON blobs.key = blob_key
           WHERE artifact_id = ? AND research_files.path IN (SELECT value FROM json_each(?))`,
        )
        .bind(id, JSON.stringify(paths))
        .all<{ path: string; type: string; key: string; size: number }>(),
    );
    const found = new Map(results.map((file) => [file.path, file]));
    const missing = paths.find((path) => !found.has(path));
    return missing === undefined ? found : yield* new FileNotFound({ id, path: missing });
  });

  const findOne = Effect.fnUntraced(function* (id: string, path: string) {
    return (yield* find(id, [path])).get(path) ?? (yield* new FileNotFound({ id, path }));
  });

  const open = Effect.fn("ResearchFiles.open")(function* ({ key, path }: FoundFile, range?: Range) {
    const object = yield* attempt(() => bucket.get(key, range === undefined ? {} : { range }));
    if (object !== null) return object;
    yield* Effect.logWarning(`The stored bytes ${key} for ${path} are missing`);
    return yield* new ResearchRefused({
      message: `${path} was replaced or deleted while it was being read. Try again.`,
    });
  });

  const remove = Effect.fn("ResearchFiles.remove")(function* (id: string, paths: ReadonlyArray<string>) {
    const wanted = JSON.stringify(paths);
    const isWanted = `artifact_id = ? AND EXISTS (SELECT 1 FROM json_each(?) AS wanted WHERE ${IS_WANTED})`;
    const now = yield* Clock.currentTimeMillis;
    const [, gone] = yield* attempt(() =>
      db.batch<{ path: string }>([
        db
          .prepare(
            `UPDATE blobs SET expires_at = ? WHERE key IN (SELECT blob_key FROM research_files WHERE ${isWanted})`,
          )
          .bind(now, id, wanted),
        db.prepare(`DELETE FROM research_files WHERE ${isWanted} RETURNING path`).bind(id, wanted),
      ]),
    );
    const deleted = gone?.results.map(({ path }) => path) ?? [];
    return {
      deleted: deleted.length,
      missing: paths.filter((path) => !deleted.some((each) => isNamedBy(path, each))),
    };
  });

  return ResearchFiles.of({ add, list, count, find, findOne, open, remove });
};
