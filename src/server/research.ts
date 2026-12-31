import { Context, Effect, Layer } from "effect";
import { attempt } from "../artifacts/attempt.ts";
import { ENTRY_PATH, KIND_NAMES, RESEARCH_PATH } from "../artifacts/main-file.ts";
import { type ArtifactNotFound, FileNotFound, type StorageFailure } from "../artifacts/model.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { textIn, textsIn } from "../artifacts/text.ts";
import { type Allowed, allowedIn, isQueryName, mayOpen, PUBLIC_PATH } from "../kinds/research/public.ts";
import type { ResearchDatabase } from "../research/database.ts";
import type { Outcome } from "../research/refusal.ts";
import {
  type Contents,
  type Page,
  ResearchRefused,
  type Rows,
  type Sharing,
  type StoredFile,
} from "../research/model.ts";
import { BIGGEST_VALUE, type Command, type Value } from "../research/sql.ts";
import { type FoundFile, type NewFile, ResearchFiles } from "../research/store.ts";
import type { Databases } from "../research/sweep.ts";

export type Reader = "team" | "anyone";

interface FromFile {
  readonly file: string;
}

export interface Change {
  readonly sql: string;
  readonly params?: ReadonlyArray<Value | FromFile>;
}

interface WantedRow {
  readonly table: string;
  readonly at: number;
  readonly print: string;
}

interface Removed {
  readonly deleted: number;
  readonly missing: ReadonlyArray<string>;
  readonly problems?: ReadonlyArray<string>;
}

type FoundFiles = ReadonlyMap<string, FoundFile>;

type Failure = ArtifactNotFound | ResearchRefused | StorageFailure;

export class Research extends Context.Service<
  Research,
  {
    check(id: string): Effect.Effect<void, Failure>;
    ask(id: string, reader: Reader, asked: Command): Effect.Effect<Rows, Failure>;
    mayOpen(id: string, reader: Reader, path: string): Effect.Effect<boolean, Failure>;
    query(id: string, command: Command): Effect.Effect<Rows, Failure>;
    change(id: string, changes: ReadonlyArray<Change>, by: string): Effect.Effect<number, Failure | FileNotFound>;
    add(id: string, added: ReadonlyArray<NewFile>, by?: string): Effect.Effect<ReadonlyArray<StoredFile>, Failure>;
    contents(id: string): Effect.Effect<Contents, Failure>;
    page(id: string, table: string, from: number): Effect.Effect<Page, Failure>;
    row(id: string, wanted: WantedRow): Effect.Effect<ReadonlyArray<Value> | null, Failure>;
    remove(id: string, paths: ReadonlyArray<string>, by: string): Effect.Effect<Removed, Failure>;
    sharing(id: string): Effect.Effect<Sharing, Failure>;
  }
>()("artifax/server/Research") {
  static readonly layer = (databases: Databases) => Layer.effect(Research, make(databases));
}

const isFromFile = (value: Value | FromFile): value is FromFile => typeof value === "object" && value !== null;

const MOST_BYTES_AT_ONCE = 25_000_000;
const UNKNOWN_QUERY = "There is no query by that name for this page.";
const DID_NOT_WORK = "That query didn't work.";

const make = Effect.fnUntraced(function* (databases: Databases) {
  const store = yield* ArtifactStore;
  const files = yield* ResearchFiles;

  const inDatabase = <A>(id: string, run: (database: DurableObjectStub<ResearchDatabase>) => Promise<unknown>) =>
    attempt(() => run(databases.getByName(id)) as Promise<Outcome<A>>).pipe(
      Effect.flatMap((outcome) =>
        outcome.ok ? Effect.succeed(outcome.value) : new ResearchRefused({ message: outcome.message }),
      ),
    );

  const open = Effect.fnUntraced(function* (id: string) {
    const { artifact, files: read } = yield* store.read(id, ({ main, files: all }) =>
      main === RESEARCH_PATH && all.some(({ path }) => path === PUBLIC_PATH) ? [PUBLIC_PATH] : [],
    );
    if (artifact.main !== RESEARCH_PATH) {
      return yield* new ResearchRefused({
        message: `${artifact.title} is a ${KIND_NAMES[artifact.main]}, so it has no tables or stored files. Only an artifact made with ${RESEARCH_PATH} has them.`,
      });
    }
    return { artifact, allowed: allowedIn(textsIn(read).get(PUBLIC_PATH)) };
  });

  const check = (id: string) => open(id).pipe(Effect.asVoid);

  const query = Effect.fn("Research.query")(function* (id: string, command: Command) {
    yield* check(id);
    return yield* inDatabase<Rows>(id, (database) => database.query(command));
  });

  const named = Effect.fnUntraced(function* ({ queries, problem }: Allowed, name: string) {
    const sql = queries.get(name);
    if (sql !== undefined) return sql;
    const known = [...queries.keys()].join(", ");
    return yield* new ResearchRefused({
      message: problem ?? `${PUBLIC_PATH} has no query called ${name}. It has: ${known === "" ? "none" : known}.`,
    });
  });

  const ask = Effect.fn("Research.ask")(function* (id: string, reader: Reader, { sql, params }: Command) {
    const { allowed } = yield* open(id);
    if (reader === "anyone") {
      const chosen = allowed.queries.get(sql);
      if (chosen === undefined) return yield* new ResearchRefused({ message: UNKNOWN_QUERY });
      return yield* inDatabase<Rows>(id, (database) => database.query({ sql: chosen, params })).pipe(
        Effect.catchTag("ResearchRefused", () => new ResearchRefused({ message: DID_NOT_WORK })),
      );
    }
    const wanted = isQueryName(sql) ? yield* named(allowed, sql) : sql;
    return yield* inDatabase<Rows>(id, (database) => database.query({ sql: wanted, params }));
  });

  const mayOpenFile = Effect.fnUntraced(function* (id: string, reader: Reader, path: string) {
    const { allowed } = yield* open(id);
    return reader === "team" || mayOpen(allowed, path);
  });

  const valueIn = Effect.fnUntraced(function* (id: string, path: string, found: FoundFiles) {
    const file = found.get(path) ?? (yield* new FileNotFound({ id, path }));
    const { size } = file;
    if (size > BIGGEST_VALUE) {
      return yield* new ResearchRefused({
        message: `Nothing was changed. ${path} is ${size} bytes, and one value can be at most ${BIGGEST_VALUE}. Split it into smaller files.`,
      });
    }
    const object = yield* files
      .open(file)
      .pipe(
        Effect.catchTag(
          "ResearchRefused",
          ({ message }) => new ResearchRefused({ message: `Nothing was changed. ${message}` }),
        ),
      );
    const read = textIn(yield* attempt(() => object.bytes()));
    return read?.text ?? (yield* new ResearchRefused({ message: `Nothing was changed. ${path} isn't text.` }));
  });

  const change = Effect.fn("Research.change")(function* (id: string, changes: ReadonlyArray<Change>, by: string) {
    yield* check(id);
    const values = changes.flatMap(({ params = [] }) => params);
    const found = yield* files.find(
      id,
      values.filter(isFromFile).map(({ file }) => file),
    );
    let room = MOST_BYTES_AT_ONCE;
    const take = Effect.fnUntraced(function* (value: Value | FromFile) {
      const taken = isFromFile(value) ? yield* valueIn(id, value.file, found) : value;
      room -= typeof taken === "string" ? taken.length : 0;
      if (room >= 0) return taken;
      return yield* new ResearchRefused({
        message: `Nothing was changed. One call can carry about ${MOST_BYTES_AT_ONCE / 1_000_000} MB, so split this into more calls.`,
      });
    });
    const commands = yield* Effect.forEach(changes, ({ sql, params = [] }) =>
      Effect.forEach(params, take).pipe(Effect.map((values) => ({ sql, params: values }))),
    );
    const rowsChanged = yield* inDatabase<number>(id, (database) => database.change(commands));
    yield* store.dataChanged(id, by);
    return rowsChanged;
  });

  const add = Effect.fn("Research.add")(function* (id: string, added: ReadonlyArray<NewFile>, by?: string) {
    yield* check(id);
    const landed = yield* files.add(id, added);
    yield* store.dataChanged(id, by);
    return landed;
  });

  const contents = Effect.fn("Research.contents")(function* (id: string) {
    yield* check(id);
    const [tables, stored] = yield* Effect.all(
      [inDatabase<Contents["tables"]>(id, (database) => database.tables()), files.count(id)],
      { concurrency: 2 },
    );
    return { tables, files: stored };
  });

  const page = Effect.fn("Research.page")(function* (id: string, table: string, from: number) {
    yield* check(id);
    return yield* inDatabase<Page>(id, (database) => database.page(table, from));
  });

  const row = Effect.fn("Research.row")(function* (id: string, { table, at, print }: WantedRow) {
    yield* check(id);
    return yield* inDatabase<ReadonlyArray<Value> | null>(id, (database) => database.row(table, at, print));
  });

  const foldersIn = (id: string, paths: ReadonlyArray<string>) =>
    Effect.filter(
      paths.filter((path) => !path.endsWith("/")),
      (path) => files.count(id, `${path}/`).pipe(Effect.map((count) => count > 0)),
      { concurrency: 6 },
    );

  const remove = Effect.fn("Research.remove")(function* (id: string, paths: ReadonlyArray<string>, by: string) {
    yield* check(id);
    const removed = yield* files.remove(id, paths);
    if (removed.deleted > 0) yield* store.dataChanged(id, by);
    const folders = yield* foldersIn(id, removed.missing);
    const problems = folders.map(
      (path) => `${path} is a folder, so nothing in it was deleted. To delete everything in it, send ${path}/.`,
    );
    return { ...removed, ...(problems.length > 0 && { problems }) };
  });

  const sharing = Effect.fn("Research.sharing")(function* (id: string) {
    const { artifact, allowed } = yield* open(id);
    const queries = yield* Effect.forEach(allowed.queries, ([name, sql]) =>
      inDatabase<ReadonlyArray<string>>(id, (database) => database.columnsOf(sql)).pipe(
        Effect.map((columns) => ({ name, columns, problem: undefined })),
        Effect.catchTag("ResearchRefused", ({ message }) =>
          Effect.succeed({ name, columns: [], problem: `${PUBLIC_PATH}: ${name} doesn't work. ${message}` }),
        ),
      ),
    );
    const shared = yield* Effect.forEach(allowed.files, (path) =>
      files.count(id, path).pipe(Effect.map((count) => ({ path, files: count }))),
    );
    const folders = yield* foldersIn(
      id,
      shared.filter(({ files: count }) => count === 0).map(({ path }) => path),
    );
    const problems = [
      allowed.problem,
      ...queries.map(({ problem }) => problem),
      ...folders.map(
        (path) =>
          `${PUBLIC_PATH}: ${path} is a folder, so naming it without a slash shares nothing. To share everything in it, write ${path}/.`,
      ),
    ].filter((each) => each !== undefined);
    return {
      hasPage: artifact.files.some(({ path }) => path === ENTRY_PATH),
      problems,
      queries: queries.filter(({ problem }) => problem === undefined).map(({ name, columns }) => ({ name, columns })),
      files: shared.filter(({ path }) => !folders.includes(path)),
    };
  });

  return Research.of({ check, ask, mayOpen: mayOpenFile, query, change, add, contents, page, row, remove, sharing });
});
