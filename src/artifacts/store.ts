import { Clock, Context, Effect, Layer, Schema } from "effect";
import {
  type Artifact,
  type ArtifactFile,
  ArtifactNotFound,
  type ArtifactWithFiles,
  FileNotFound,
  FilePath,
  InvalidSave,
  LONGEST_TITLE,
  MAX_FILE_BYTES,
  MAX_FILES_PER_SAVE,
  SaveConflict,
  StorageFailure,
  Title,
  UploadExpired,
} from "./model.ts";
import { attempt } from "./attempt.ts";
import { isMainFile, KIND_NAMES, MAIN_FILES, type MainFile } from "./main-file.ts";

const UPLOAD_LIFETIME_MS = 60 * 60 * 1000;

export type FileBucket = Pick<R2Bucket, "get" | "put">;

export interface Upload {
  readonly key: string;
  readonly size: number;
}

export interface FileChange {
  readonly path: string;
  readonly upload: string;
}

export interface CreateInput {
  readonly title: string;
  readonly files: ReadonlyArray<FileChange>;
  readonly by: string;
}

export interface SaveInput {
  readonly id: string;
  readonly basedOn: number;
  readonly title?: string | undefined;
  readonly files: ReadonlyArray<FileChange>;
  readonly remove: ReadonlyArray<string>;
  readonly by: string;
}

export interface CopyInput {
  readonly id: string;
  readonly title?: string | undefined;
  readonly by: string;
}

export interface OpenFile {
  readonly path: string;
  readonly save: number;
  readonly main: MainFile;
  readonly object: R2ObjectBody;
}

type SaveFailure = InvalidSave | UploadExpired | StorageFailure;

export class ArtifactStore extends Context.Service<
  ArtifactStore,
  {
    upload(bytes: Uint8Array): Effect.Effect<Upload, InvalidSave | StorageFailure>;
    create(input: CreateInput): Effect.Effect<Artifact, SaveFailure>;
    save(input: SaveInput): Effect.Effect<Artifact, ArtifactNotFound | SaveConflict | SaveFailure>;
    copy(input: CopyInput): Effect.Effect<Artifact, ArtifactNotFound | InvalidSave | StorageFailure>;
    setPublic(id: string, isPublic: boolean): Effect.Effect<Artifact, ArtifactNotFound | StorageFailure>;
    findPublic(key: string): Effect.Effect<string | undefined, StorageFailure>;
    get(id: string): Effect.Effect<ArtifactWithFiles, ArtifactNotFound | StorageFailure>;
    list(): Effect.Effect<ReadonlyArray<Artifact>, StorageFailure>;
    open(id: string, path: string): Effect.Effect<OpenFile, FileNotFound | StorageFailure>;
    texts(id: string, paths: ReadonlyArray<string>): Effect.Effect<ReadonlyMap<string, string>, StorageFailure>;
    remove(id: string): Effect.Effect<void, ArtifactNotFound | StorageFailure>;
  }
>()("artifax/artifacts/ArtifactStore") {
  static readonly layer = (db: D1Database, bucket: FileBucket) => Layer.sync(ArtifactStore, () => make(db, bucket));
}

const ARTIFACT_COLUMNS = `id, title, main, save, created_at AS createdAt, created_by AS createdBy,
  updated_at AS updatedAt, updated_by AS updatedBy, public_key AS publicKey`;

const UPLOADS_READY = `(SELECT count(*) FROM json_each(?) AS wanted JOIN blobs ON blobs.key = wanted.value
  WHERE blobs.expires_at > ?) = ?`;

const NOT_IN_A_COPY = "NOT EXISTS (SELECT 1 FROM files WHERE blob_key = blobs.key AND artifact_id <> ?)";

const THIS_SAVE_LANDED = "EXISTS (SELECT 1 FROM artifacts WHERE id = ? AND save_token = ?)";

const ID_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => ID_ALPHABET[byte % ID_ALPHABET.length]).join("");

const checked = <A>(schema: Schema.Codec<A>, value: A) =>
  Schema.decodeEffect(schema)(value).pipe(Effect.mapError((issue) => new InvalidSave({ message: issue.message })));

const make = (db: D1Database, bucket: FileBucket): ArtifactStore["Service"] => {
  const upload = Effect.fn("ArtifactStore.upload")(function* (bytes: Uint8Array) {
    if (bytes.byteLength > MAX_FILE_BYTES) {
      return yield* new InvalidSave({ message: `A file can be at most ${MAX_FILE_BYTES} bytes` });
    }
    const now = yield* Clock.currentTimeMillis;
    const key = crypto.randomUUID();
    yield* attempt(() =>
      db
        .prepare("INSERT INTO blobs (key, size, expires_at) VALUES (?, ?, ?)")
        .bind(key, bytes.byteLength, now + UPLOAD_LIFETIME_MS)
        .run(),
    );
    yield* attempt(() => bucket.put(key, bytes));
    return { key, size: bytes.byteLength };
  });

  const checkChanges = Effect.fnUntraced(function* (files: ReadonlyArray<FileChange>, remove: ReadonlyArray<string>) {
    const paths = [...files.map((file) => file.path), ...remove];
    if (paths.length > MAX_FILES_PER_SAVE) {
      return yield* new InvalidSave({ message: `A save can change at most ${MAX_FILES_PER_SAVE} files` });
    }
    yield* Effect.forEach(paths, (path) => checked(FilePath, path), { discard: true });
    const repeated = paths.find((path, index) => paths.indexOf(path) !== index);
    if (repeated !== undefined) {
      return yield* new InvalidSave({ message: `${repeated} is listed twice` });
    }
    const main = remove.find(isMainFile);
    if (main !== undefined) {
      return yield* new InvalidSave({ message: `${main} is the main file and can't be removed` });
    }
  });

  const landFiles = (
    id: string,
    token: string,
    files: ReadonlyArray<FileChange>,
    remove: ReadonlyArray<string>,
    now: number,
  ) => {
    const changes = JSON.stringify([
      ...files.map((file) => ({ path: file.path, key: file.upload })),
      ...remove.map((path) => ({ path, key: null })),
    ]);
    const paths = JSON.stringify([...files.map((file) => file.path), ...remove]);
    const keys = JSON.stringify(files.map((file) => file.upload));
    return [
      db
        .prepare(
          `UPDATE blobs SET expires_at = ?
           WHERE key IN (
             SELECT blob_key FROM files WHERE artifact_id = ? AND path IN (SELECT value FROM json_each(?))
           ) AND ${NOT_IN_A_COPY} AND ${THIS_SAVE_LANDED}`,
        )
        .bind(now, id, paths, id, id, token),
      db
        .prepare(
          `INSERT INTO files (artifact_id, path, blob_key, changed_in)
           SELECT artifacts.id, change.value ->> 'path', change.value ->> 'key', artifacts.save
           FROM json_each(?) AS change JOIN artifacts ON artifacts.id = ? AND artifacts.save_token = ?
           WHERE true
           ON CONFLICT (artifact_id, path) DO UPDATE
           SET blob_key = excluded.blob_key, changed_in = excluded.changed_in`,
        )
        .bind(changes, id, token),
      db
        .prepare(
          `UPDATE blobs SET expires_at = NULL
           WHERE key IN (SELECT value FROM json_each(?)) AND ${THIS_SAVE_LANDED}`,
        )
        .bind(keys, id, token),
    ];
  };

  const uploadKeys = Effect.fnUntraced(function* (files: ReadonlyArray<FileChange>) {
    const keys = files.map((file) => file.upload);
    if (new Set(keys).size !== keys.length) {
      return yield* new InvalidSave({ message: "Each file needs its own upload" });
    }
    return JSON.stringify(keys);
  });

  const findArtifact = (id: string) =>
    attempt(() => db.prepare(`SELECT ${ARTIFACT_COLUMNS} FROM artifacts WHERE id = ?`).bind(id).first<Artifact>());

  const create = Effect.fn("ArtifactStore.create")(function* (input: CreateInput) {
    const title = yield* checked(Title, input.title);
    yield* checkChanges(input.files, []);
    const [main, another] = input.files.map(({ path }) => path).filter(isMainFile);
    if (main === undefined || another !== undefined) {
      return yield* new InvalidSave({
        message: `Include exactly one main file: ${MAIN_FILES.map((path) => `${path} for ${KIND_NAMES[path]}`).join(", or ")}`,
      });
    }
    const keys = yield* uploadKeys(input.files);
    const now = yield* Clock.currentTimeMillis;
    const id = newId();
    const token = crypto.randomUUID();
    const [created] = yield* attempt(() =>
      db.batch<Artifact>([
        db
          .prepare(
            `INSERT INTO artifacts (id, title, main, save, save_token, created_at, created_by, updated_at, updated_by)
             SELECT ?, ?, ?, 1, ?, ?, ?, ?, ? WHERE ${UPLOADS_READY}
             RETURNING ${ARTIFACT_COLUMNS}`,
          )
          .bind(id, title, main, token, now, input.by, now, input.by, keys, now, input.files.length),
        ...landFiles(id, token, input.files, [], now),
      ]),
    );
    return created?.results[0] ?? (yield* new UploadExpired());
  });

  const explainRefusal = Effect.fnUntraced(function* (input: SaveInput) {
    const current = yield* findArtifact(input.id);
    if (current === null) return yield* new ArtifactNotFound({ id: input.id });
    if (current.save === input.basedOn) return yield* new UploadExpired();
    const changed = yield* attempt(() =>
      db
        .prepare(
          `SELECT path, blob_key IS NULL AS removed FROM files
           WHERE artifact_id = ? AND changed_in > ? ORDER BY path`,
        )
        .bind(input.id, input.basedOn)
        .all<{ path: string; removed: number }>(),
    );
    return yield* new SaveConflict({
      id: input.id,
      basedOn: input.basedOn,
      current: current.save,
      changed: changed.results.map((file) => ({ path: file.path, removed: file.removed === 1 })),
    });
  });

  const keepMainFile = Effect.fnUntraced(function* ({ id, files }: SaveInput) {
    const sent = files.map(({ path }) => path).filter(isMainFile);
    if (sent.length === 0) return;
    const main = (yield* findArtifact(id))?.main;
    const other = sent.find((path) => main !== undefined && path !== main);
    if (main === undefined || other === undefined) return;
    return yield* new InvalidSave({
      message: `Nothing was saved. This artifact's main file is ${main}, so it stays ${KIND_NAMES[main]} and ${other} would never be seen. Make a new artifact for ${KIND_NAMES[other]}.`,
    });
  });

  const save = Effect.fn("ArtifactStore.save")(function* (input: SaveInput) {
    const title = input.title === undefined ? null : yield* checked(Title, input.title);
    yield* checkChanges(input.files, input.remove);
    yield* keepMainFile(input);
    if (title === null && input.files.length + input.remove.length === 0) {
      return yield* new InvalidSave({ message: "Nothing to save" });
    }
    const keys = yield* uploadKeys(input.files);
    const now = yield* Clock.currentTimeMillis;
    const token = crypto.randomUUID();
    const [saved] = yield* attempt(() =>
      db.batch<Artifact>([
        db
          .prepare(
            `UPDATE artifacts
             SET save = save + 1, save_token = ?, title = coalesce(?, title), updated_at = ?, updated_by = ?
             WHERE id = ? AND save = ? AND ${UPLOADS_READY}
             RETURNING ${ARTIFACT_COLUMNS}`,
          )
          .bind(token, title, now, input.by, input.id, input.basedOn, keys, now, input.files.length),
        ...landFiles(input.id, token, input.files, input.remove, now),
      ]),
    );
    return saved?.results[0] ?? (yield* explainRefusal(input));
  });

  const copy = Effect.fn("ArtifactStore.copy")(function* (input: CopyInput) {
    const title = input.title === undefined ? null : yield* checked(Title, input.title);
    const now = yield* Clock.currentTimeMillis;
    const id = newId();
    const [copied] = yield* attempt(() =>
      db.batch<Artifact>([
        db
          .prepare(
            `INSERT INTO artifacts (id, title, main, save, save_token, created_at, created_by, updated_at, updated_by)
             SELECT ?, coalesce(?, substr('Copy of ' || title, 1, ${LONGEST_TITLE})), main, 1, ?, ?, ?, ?, ?
             FROM artifacts WHERE id = ?
             RETURNING ${ARTIFACT_COLUMNS}`,
          )
          .bind(id, title, crypto.randomUUID(), now, input.by, now, input.by, input.id),
        db
          .prepare(
            `INSERT INTO files (artifact_id, path, blob_key, changed_in)
             SELECT ?, path, blob_key, 1 FROM files WHERE artifact_id = ? AND blob_key IS NOT NULL`,
          )
          .bind(id, input.id),
      ]),
    );
    return copied?.results[0] ?? (yield* new ArtifactNotFound({ id: input.id }));
  });

  const setPublic = Effect.fn("ArtifactStore.setPublic")(function* (id: string, isPublic: boolean) {
    const changed = yield* attempt(() =>
      db
        .prepare(
          `UPDATE artifacts SET public_key = iif(?, coalesce(public_key, ?), NULL)
           WHERE id = ? RETURNING ${ARTIFACT_COLUMNS}`,
        )
        .bind(isPublic ? 1 : 0, newId(), id)
        .first<Artifact>(),
    );
    return changed ?? (yield* new ArtifactNotFound({ id }));
  });

  const findPublic = Effect.fn("ArtifactStore.findPublic")(function* (key: string) {
    const id = yield* attempt(() =>
      db.prepare("SELECT id FROM artifacts WHERE public_key = ?").bind(key).first<string>("id"),
    );
    return id ?? undefined;
  });

  const get = Effect.fn("ArtifactStore.get")(function* (id: string) {
    const [artifacts, files] = yield* attempt(() =>
      db.batch([
        db.prepare(`SELECT ${ARTIFACT_COLUMNS} FROM artifacts WHERE id = ?`).bind(id),
        db
          .prepare(
            `SELECT files.path, blobs.size FROM files JOIN blobs ON blobs.key = files.blob_key
             WHERE files.artifact_id = ? ORDER BY files.path`,
          )
          .bind(id),
      ]),
    );
    const artifact = artifacts?.results[0] as Artifact | undefined;
    if (artifact === undefined) return yield* new ArtifactNotFound({ id });
    return { ...artifact, files: (files?.results ?? []) as Array<ArtifactFile> };
  });

  const list = Effect.fn("ArtifactStore.list")(function* () {
    const artifacts = yield* attempt(() =>
      db.prepare(`SELECT ${ARTIFACT_COLUMNS} FROM artifacts ORDER BY updated_at DESC, id`).all<Artifact>(),
    );
    return artifacts.results;
  });

  const open = Effect.fn("ArtifactStore.open")(function* (id: string, path: string) {
    const file = yield* attempt(() =>
      db
        .prepare(
          `SELECT files.blob_key AS key, artifacts.save, artifacts.main FROM files JOIN artifacts ON artifacts.id = files.artifact_id
           WHERE files.artifact_id = ? AND files.path = ? AND files.blob_key IS NOT NULL`,
        )
        .bind(id, path)
        .first<{ key: string; save: number; main: MainFile }>(),
    );
    if (file === null) return yield* new FileNotFound({ id, path });
    const object = yield* attempt(() => bucket.get(file.key));
    if (object === null) {
      return yield* new StorageFailure({ cause: new Error(`The stored bytes for ${id}/${path} are missing`) });
    }
    return { path, save: file.save, main: file.main, object };
  });

  const texts = Effect.fn("ArtifactStore.texts")(function* (id: string, paths: ReadonlyArray<string>) {
    const files = yield* attempt(() =>
      db
        .prepare(
          `SELECT path, blob_key AS key FROM files
           WHERE artifact_id = ? AND blob_key IS NOT NULL AND path IN (SELECT value FROM json_each(?))`,
        )
        .bind(id, JSON.stringify(paths))
        .all<{ path: string; key: string }>(),
    );
    const found = yield* Effect.forEach(
      files.results,
      ({ path, key }) => attempt(async () => [path, (await (await bucket.get(key))?.text()) ?? ""] as const),
      { concurrency: 6 },
    );
    return new Map(found);
  });

  const remove = Effect.fn("ArtifactStore.remove")(function* (id: string) {
    const now = yield* Clock.currentTimeMillis;
    const results = yield* attempt(() =>
      db.batch([
        db
          .prepare(
            `UPDATE blobs SET expires_at = ?
             WHERE key IN (SELECT blob_key FROM files WHERE artifact_id = ?) AND ${NOT_IN_A_COPY}`,
          )
          .bind(now, id, id),
        db.prepare("DELETE FROM files WHERE artifact_id = ?").bind(id),
        db.prepare("DELETE FROM artifacts WHERE id = ? RETURNING id").bind(id),
      ]),
    );
    if (results[2]?.results.length !== 1) return yield* new ArtifactNotFound({ id });
  });

  return ArtifactStore.of({ upload, create, save, copy, setPublic, findPublic, get, list, open, texts, remove });
};
