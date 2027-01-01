import { Clock, Context, Effect, Layer } from "effect";
import {
  type Artifact,
  type ArtifactFile,
  ArtifactNotFound,
  type ArtifactWithFiles,
  FileNotFound,
  ID_LENGTH,
  ID_LETTERS,
  InvalidSave,
  LONGEST_TITLE,
  SaveConflict,
  StorageFailure,
  UploadExpired,
} from "./model.ts";
import { BIGGEST_FILE } from "../limits.ts";
import { attempt } from "./attempt.ts";
import { checkChange, checkNew, checkTitle, mainFileStays } from "./checks.ts";
import { BRAND_PATH, ENTRY_PATH, isMainFile, KIND_NAMES, type MainFile, mayHold, RESEARCH_PATH } from "./main-file.ts";

const EVERY_ROW = -1;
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
  readonly id?: string | undefined;
  readonly title: string;
  readonly brandId?: string | null | undefined;
  readonly files: ReadonlyArray<FileChange>;
  readonly by: string;
}

export interface SaveInput {
  readonly id: string;
  readonly basedOn: number;
  readonly title?: string | undefined;
  readonly brandId?: string | null | undefined;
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
  readonly brandId: string | null;
  readonly object: R2ObjectBody;
}

export interface Snapshot {
  readonly artifact: ArtifactWithFiles;
  readonly files: ReadonlyMap<string, Uint8Array>;
}

const NO_COPY =
  "Research can't be copied yet, because its tables and stored files wouldn't come along. Nothing was made.";
const WAS_DELETED = "That one was deleted, so it wasn't made again. Start a new one.";
const NEEDS_A_PAGE = "Research needs its own page, index.html, before it can have a public link.";
const NO_BRAND_ON_BRAND = "A brand kit can't use another brand kit.";
const UNKNOWN_BRAND = "That brand kit doesn't exist. Pick a brand kit artifact.";

type Choose = (artifact: ArtifactWithFiles) => ReadonlyArray<string>;

type SaveFailure = InvalidSave | UploadExpired | StorageFailure;

export class ArtifactStore extends Context.Service<
  ArtifactStore,
  {
    upload(bytes: Uint8Array): Effect.Effect<Upload, InvalidSave | StorageFailure>;
    create(input: CreateInput): Effect.Effect<Artifact, SaveFailure>;
    save(input: SaveInput): Effect.Effect<Artifact, ArtifactNotFound | SaveConflict | SaveFailure>;
    copy(input: CopyInput): Effect.Effect<Artifact, ArtifactNotFound | InvalidSave | StorageFailure>;
    setPublic(id: string, isPublic: boolean): Effect.Effect<Artifact, ArtifactNotFound | InvalidSave | StorageFailure>;
    setPinned(id: string, isPinned: boolean): Effect.Effect<Artifact, ArtifactNotFound | StorageFailure>;
    setBrand(
      id: string,
      brandId: string | null,
      by: string,
    ): Effect.Effect<Artifact, ArtifactNotFound | InvalidSave | StorageFailure>;
    dataChanged(id: string, by?: string): Effect.Effect<void>;
    findPublic(key: string): Effect.Effect<string | undefined, StorageFailure>;
    get(id: string): Effect.Effect<ArtifactWithFiles, ArtifactNotFound | StorageFailure>;
    list(most?: number): Effect.Effect<ReadonlyArray<Artifact>, StorageFailure>;
    those(ids: ReadonlyArray<string>): Effect.Effect<ReadonlyArray<Artifact>, StorageFailure>;
    open(id: string, path: string): Effect.Effect<OpenFile, FileNotFound | StorageFailure>;
    read(id: string, choose: Choose): Effect.Effect<Snapshot, ArtifactNotFound | StorageFailure>;
    remove(id: string): Effect.Effect<void, ArtifactNotFound | StorageFailure>;
  }
>()("artifax/artifacts/ArtifactStore") {
  static readonly layer = (db: D1Database, bucket: FileBucket) => Layer.sync(ArtifactStore, () => make(db, bucket));
}

const ARTIFACT_COLUMNS = `id, title, main, save, created_at AS createdAt, created_by AS createdBy,
  updated_at AS updatedAt, updated_by AS updatedBy, public_key AS publicKey, pinned_at AS pinnedAt, brand_id AS brandId`;

const BRAND_EXISTS = `(? IS NULL OR EXISTS (SELECT 1 FROM artifacts WHERE id = ? AND main = '${BRAND_PATH}'))`;

const UPLOADS_READY = `(SELECT count(*) FROM json_each(?) AS wanted JOIN blobs ON blobs.key = wanted.value
  WHERE blobs.taken = 0 AND blobs.expires_at > ?) = ?`;

const NOT_IN_A_COPY = "NOT EXISTS (SELECT 1 FROM files WHERE blob_key = blobs.key AND artifact_id <> ?)";

const THIS_SAVE_LANDED = "EXISTS (SELECT 1 FROM artifacts WHERE id = ? AND save_token = ?)";

const HAS_A_PAGE = `EXISTS (
  SELECT 1 FROM files WHERE artifact_id = artifacts.id AND path = '${ENTRY_PATH}' AND blob_key IS NOT NULL
)`;

const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(ID_LENGTH)), (byte) => ID_LETTERS[byte % ID_LETTERS.length]).join(
    "",
  );

const make = (db: D1Database, bucket: FileBucket): ArtifactStore["Service"] => {
  const upload = Effect.fn("ArtifactStore.upload")(function* (bytes: Uint8Array) {
    if (bytes.byteLength > BIGGEST_FILE) {
      return yield* new InvalidSave({ message: `A file can be at most ${BIGGEST_FILE} bytes` });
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
          `UPDATE blobs SET expires_at = NULL, taken = 1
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

  const findBrandKit = (id: string) =>
    attempt(() =>
      db.prepare(`SELECT id FROM artifacts WHERE id = ? AND main = '${BRAND_PATH}'`).bind(id).first<string>("id"),
    );

  const create = Effect.fn("ArtifactStore.create")(function* (input: CreateInput) {
    const { title, main } = yield* checkNew(input);
    const brandId = input.brandId ?? null;
    if (brandId !== null && main === BRAND_PATH) return yield* new InvalidSave({ message: NO_BRAND_ON_BRAND });
    const keys = yield* uploadKeys(input.files);
    const now = yield* Clock.currentTimeMillis;
    const { id = newId() } = input;
    const token = crypto.randomUUID();
    const [created, deleted] = yield* attempt(() =>
      db.batch<Artifact>([
        db
          .prepare(
            `INSERT INTO artifacts (id, title, main, save, save_token, created_at, created_by, updated_at, updated_by, brand_id)
             SELECT ?, ?, ?, 1, ?, ?, ?, ?, ?, ?
             WHERE ${UPLOADS_READY} AND ${BRAND_EXISTS} AND NOT EXISTS (SELECT 1 FROM deleted_artifacts WHERE id = ?)
             ON CONFLICT (id) DO NOTHING
             RETURNING ${ARTIFACT_COLUMNS}`,
          )
          .bind(
            id,
            title,
            main,
            token,
            now,
            input.by,
            now,
            input.by,
            brandId,
            keys,
            now,
            input.files.length,
            brandId,
            brandId,
            id,
          ),
        db.prepare("SELECT id FROM deleted_artifacts WHERE id = ?").bind(id),
        ...landFiles(id, token, input.files, [], now),
      ]),
    );
    if (deleted?.results.length === 1) return yield* new InvalidSave({ message: WAS_DELETED });
    const landed = created?.results[0] ?? (yield* findArtifact(id));
    if (landed !== null) return landed;
    if (brandId !== null && (yield* findBrandKit(brandId)) === null) {
      return yield* new InvalidSave({ message: UNKNOWN_BRAND });
    }
    return yield* new UploadExpired();
  });

  const explainRefusal = Effect.fnUntraced(function* (input: SaveInput) {
    const current = yield* findArtifact(input.id);
    if (current === null) return yield* new ArtifactNotFound({ id: input.id });
    if (current.save === input.basedOn) {
      if (input.brandId !== undefined && input.brandId !== null) {
        if (current.main === BRAND_PATH) return yield* new InvalidSave({ message: NO_BRAND_ON_BRAND });
        if ((yield* findBrandKit(input.brandId)) === null) return yield* new InvalidSave({ message: UNKNOWN_BRAND });
      }
      return yield* new UploadExpired();
    }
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

  const keepMainFile = Effect.fnUntraced(function* ({ id, files, remove }: SaveInput) {
    const sent = files.map(({ path }) => path).filter(isMainFile);
    if (sent.length === 0 && !remove.includes(ENTRY_PATH)) return;
    const main = (yield* findArtifact(id))?.main;
    if (main === undefined) return;
    if (remove.includes(main)) return yield* mainFileStays(main);
    const other = sent.find((path) => !mayHold(main, path));
    if (other === undefined) return;
    return yield* new InvalidSave({
      message: `Nothing was saved. This artifact's main file is ${main}, so it stays ${KIND_NAMES[main]} and ${other} would never be seen. Make a new artifact for ${KIND_NAMES[other]}.`,
    });
  });

  const save = Effect.fn("ArtifactStore.save")(function* (input: SaveInput) {
    const { title = null } = yield* checkChange(input);
    yield* keepMainFile(input);
    const keys = yield* uploadKeys(input.files);
    const now = yield* Clock.currentTimeMillis;
    const token = crypto.randomUUID();
    const hasBrand = input.brandId !== undefined ? 1 : 0;
    const nextBrand = input.brandId ?? null;
    const [saved] = yield* attempt(() =>
      db.batch<Artifact>([
        db
          .prepare(
            `UPDATE artifacts
             SET save = save + 1, save_token = ?, title = coalesce(?, title), updated_at = ?, updated_by = ?,
                 brand_id = iif(?, ?, brand_id)
             WHERE id = ? AND save = ? AND ${UPLOADS_READY}
               AND (? = 0 OR ${BRAND_EXISTS})
               AND (? = 0 OR ? IS NULL OR main <> '${BRAND_PATH}')
             RETURNING ${ARTIFACT_COLUMNS}`,
          )
          .bind(
            token,
            title,
            now,
            input.by,
            hasBrand,
            nextBrand,
            input.id,
            input.basedOn,
            keys,
            now,
            input.files.length,
            hasBrand,
            nextBrand,
            nextBrand,
            hasBrand,
            nextBrand,
          ),
        ...landFiles(input.id, token, input.files, input.remove, now),
      ]),
    );
    return saved?.results[0] ?? (yield* explainRefusal(input));
  });

  const copy = Effect.fn("ArtifactStore.copy")(function* (input: CopyInput) {
    const title = input.title === undefined ? null : yield* checkTitle(input.title);
    if ((yield* findArtifact(input.id))?.main === RESEARCH_PATH) return yield* new InvalidSave({ message: NO_COPY });
    const now = yield* Clock.currentTimeMillis;
    const id = newId();
    const [copied] = yield* attempt(() =>
      db.batch<Artifact>([
        db
          .prepare(
            `INSERT INTO artifacts (id, title, main, save, save_token, created_at, created_by, updated_at, updated_by, brand_id)
             SELECT ?, coalesce(?, substr('Copy of ' || title, 1, ${LONGEST_TITLE})), main, 1, ?, ?, ?, ?, ?, brand_id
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
           WHERE id = ? AND (? = 0 OR main <> '${RESEARCH_PATH}' OR ${HAS_A_PAGE}) RETURNING ${ARTIFACT_COLUMNS}`,
        )
        .bind(isPublic ? 1 : 0, newId(), id, isPublic ? 1 : 0)
        .first<Artifact>(),
    );
    if (changed !== null) return changed;
    yield* get(id);
    return yield* new InvalidSave({ message: NEEDS_A_PAGE });
  });

  const setPinned = Effect.fn("ArtifactStore.setPinned")(function* (id: string, isPinned: boolean) {
    const now = yield* Clock.currentTimeMillis;
    const changed = yield* attempt(() =>
      db
        .prepare(
          `UPDATE artifacts SET pinned_at = iif(?, coalesce(pinned_at, ?), NULL)
           WHERE id = ? RETURNING ${ARTIFACT_COLUMNS}`,
        )
        .bind(isPinned ? 1 : 0, now, id)
        .first<Artifact>(),
    );
    return changed ?? (yield* new ArtifactNotFound({ id }));
  });

  const setBrand = Effect.fn("ArtifactStore.setBrand")(function* (id: string, brandId: string | null, by: string) {
    const now = yield* Clock.currentTimeMillis;
    const changed = yield* attempt(() =>
      db
        .prepare(
          `UPDATE artifacts
           SET brand_id = ?, save = save + 1, save_token = ?, updated_at = ?, updated_by = ?
           WHERE id = ? AND (? IS NULL OR (main <> '${BRAND_PATH}' AND EXISTS (SELECT 1 FROM artifacts WHERE id = ? AND main = '${BRAND_PATH}')))
           RETURNING ${ARTIFACT_COLUMNS}`,
        )
        .bind(brandId, crypto.randomUUID(), now, by, id, brandId, brandId)
        .first<Artifact>(),
    );
    if (changed !== null) return changed;
    const existing = yield* get(id);
    return yield* new InvalidSave({ message: existing.main === BRAND_PATH ? NO_BRAND_ON_BRAND : UNKNOWN_BRAND });
  });

  const dataChanged = Effect.fn("ArtifactStore.dataChanged")(function* (id: string, by?: string) {
    const now = yield* Clock.currentTimeMillis;
    yield* attempt(() =>
      db
        .prepare("UPDATE artifacts SET updated_at = ?, updated_by = coalesce(?, updated_by) WHERE id = ?")
        .bind(now, by ?? null, id)
        .run(),
    ).pipe(Effect.catchTag("StorageFailure", Effect.logError));
  });

  const findPublic = Effect.fn("ArtifactStore.findPublic")(function* (key: string) {
    const id = yield* attempt(() =>
      db.prepare("SELECT id FROM artifacts WHERE public_key = ?").bind(key).first<string>("id"),
    );
    return id ?? undefined;
  });

  const bytesAt = Effect.fnUntraced(function* (key: string, name: string) {
    const object = yield* attempt(() => bucket.get(key));
    return object ?? (yield* new StorageFailure({ cause: new Error(`The stored bytes for ${name} are missing`) }));
  });

  const findWithFiles = Effect.fnUntraced(function* (id: string) {
    const [artifacts, files] = yield* attempt(() =>
      db.batch([
        db.prepare(`SELECT ${ARTIFACT_COLUMNS} FROM artifacts WHERE id = ?`).bind(id),
        db
          .prepare(
            `SELECT files.path, blobs.size, files.changed_in AS changedIn, blobs.key
             FROM files JOIN blobs ON blobs.key = files.blob_key
             WHERE files.artifact_id = ? ORDER BY files.path`,
          )
          .bind(id),
      ]),
    );
    const artifact = artifacts?.results[0] as Artifact | undefined;
    if (artifact === undefined) return yield* new ArtifactNotFound({ id });
    const found = (files?.results ?? []) as Array<ArtifactFile & { readonly key: string }>;
    return {
      artifact: { ...artifact, files: found.map(({ path, size, changedIn }) => ({ path, size, changedIn })) },
      keys: new Map(found.map(({ path, key }) => [path, key])),
    };
  });

  const get = Effect.fn("ArtifactStore.get")(function* (id: string) {
    return (yield* findWithFiles(id)).artifact;
  });

  const read = Effect.fn("ArtifactStore.read")(function* (id: string, choose: Choose) {
    const { artifact, keys } = yield* findWithFiles(id);
    const files = yield* Effect.forEach(
      new Set(choose(artifact)),
      Effect.fnUntraced(function* (path) {
        const key = keys.get(path);
        if (key === undefined) return [];
        const object = yield* bytesAt(key, `${id}/${path}`);
        return [[path, yield* attempt(() => object.bytes())] as const];
      }),
      { concurrency: 6 },
    );
    return { artifact, files: new Map(files.flat()) };
  });

  const list = Effect.fn("ArtifactStore.list")(function* (most = EVERY_ROW) {
    const artifacts = yield* attempt(() =>
      db
        .prepare(`SELECT ${ARTIFACT_COLUMNS} FROM artifacts ORDER BY updated_at DESC, id LIMIT ?`)
        .bind(most)
        .all<Artifact>(),
    );
    return artifacts.results;
  });

  const those = Effect.fn("ArtifactStore.those")(function* (ids: ReadonlyArray<string>) {
    const artifacts = yield* attempt(() =>
      db
        .prepare(`SELECT ${ARTIFACT_COLUMNS} FROM artifacts WHERE id IN (SELECT value FROM json_each(?))`)
        .bind(JSON.stringify(ids))
        .all<Artifact>(),
    );
    const found = new Map(artifacts.results.map((artifact) => [artifact.id, artifact]));
    return [...new Set(ids)].flatMap((id) => found.get(id) ?? []);
  });

  const open = Effect.fn("ArtifactStore.open")(function* (id: string, path: string) {
    const file = yield* attempt(() =>
      db
        .prepare(
          `SELECT files.blob_key AS key, artifacts.save, artifacts.main, artifacts.brand_id AS brandId
           FROM files JOIN artifacts ON artifacts.id = files.artifact_id
           WHERE files.artifact_id = ? AND files.path = ? AND files.blob_key IS NOT NULL`,
        )
        .bind(id, path)
        .first<{ key: string; save: number; main: MainFile; brandId: string | null }>(),
    );
    if (file === null) return yield* new FileNotFound({ id, path });
    return {
      path,
      save: file.save,
      main: file.main,
      brandId: file.brandId,
      object: yield* bytesAt(file.key, `${id}/${path}`),
    };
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
        db
          .prepare(
            "UPDATE blobs SET expires_at = ? WHERE key IN (SELECT blob_key FROM research_files WHERE artifact_id = ?)",
          )
          .bind(now, id),
        db
          .prepare(
            `INSERT OR IGNORE INTO databases_to_erase SELECT id FROM artifacts WHERE id = ? AND main = '${RESEARCH_PATH}'`,
          )
          .bind(id),
        db.prepare("UPDATE artifacts SET brand_id = NULL WHERE brand_id = ?").bind(id),
        db.prepare("DELETE FROM research_files WHERE artifact_id = ?").bind(id),
        db.prepare("DELETE FROM files WHERE artifact_id = ?").bind(id),
        db.prepare("INSERT OR IGNORE INTO deleted_artifacts SELECT id FROM artifacts WHERE id = ?").bind(id),
        db.prepare("DELETE FROM artifacts WHERE id = ? RETURNING id").bind(id),
      ]),
    );
    if (results.at(-1)?.results.length !== 1) return yield* new ArtifactNotFound({ id });
  });

  return ArtifactStore.of({
    upload,
    create,
    save,
    copy,
    setPublic,
    setPinned,
    setBrand,
    dataChanged,
    findPublic,
    get,
    list,
    those,
    open,
    read,
    remove,
  });
};
