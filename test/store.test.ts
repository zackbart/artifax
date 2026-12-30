import { env } from "cloudflare:workers";
import { Effect, Fiber, Layer, type Scope } from "effect";
import { TestClock } from "effect/testing";
import { expect, test } from "vitest";
import { ArtifactStore, type FileChange } from "../src/artifacts/store.ts";
import { sweepExpiredFiles } from "../src/artifacts/sweep.ts";

type Store = ArtifactStore["Service"];

const live = ArtifactStore.layer(env.DB, env.FILES);
const text = (value: string) => new TextEncoder().encode(value);

const run = <A, E>(use: (store: Store) => Effect.Effect<A, E>) =>
  Effect.runPromise(ArtifactStore.pipe(Effect.flatMap(use), Effect.provide(live)));

const runWithClock = <A, E>(use: (store: Store) => Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(
    ArtifactStore.pipe(Effect.flatMap(use), Effect.provide(Layer.merge(live, TestClock.layer())), Effect.scoped),
  );

const changes = (store: Store, files: Record<string, string>) =>
  Effect.forEach(Object.entries(files), ([path, body]) =>
    store.upload(text(body)).pipe(Effect.map((upload) => ({ path, upload: upload.key }))),
  );

const page = Effect.fnUntraced(function* (store: Store, files: Record<string, string> = {}) {
  return yield* store.create({
    title: "Launch plan",
    files: yield* changes(store, { "index.html": "<h1>Plan</h1>", ...files }),
    by: "alice@example.com",
  });
});

const read = (store: Store, id: string, path: string) =>
  store.open(id, path).pipe(Effect.flatMap(({ object }) => Effect.promise(() => object.text())));

const sweep = sweepExpiredFiles(env.DB, env.FILES);

const storedKeys = async () => (await env.FILES.list()).objects.map((object) => object.key).sort();

test("a save changes only the files it names", async () => {
  const result = await run((store) =>
    Effect.gen(function* () {
      const created = yield* page(store, { "css/site.css": "body{}", "old.txt": "old" });
      const saved = yield* store.save({
        id: created.id,
        basedOn: created.save,
        files: yield* changes(store, { "css/site.css": "body{color:red}" }),
        remove: ["old.txt"],
        by: "bob@example.com",
      });
      return {
        saved,
        current: yield* store.get(created.id),
        html: yield* read(store, created.id, "index.html"),
        css: yield* read(store, created.id, "css/site.css"),
        removed: yield* Effect.flip(store.open(created.id, "old.txt")),
      };
    }),
  );
  expect(result.saved).toMatchObject({ save: 2, title: "Launch plan", updatedBy: "bob@example.com" });
  expect(result.current.files).toEqual([
    { path: "css/site.css", size: 15, changedIn: 2 },
    { path: "index.html", size: 13, changedIn: 1 },
  ]);
  expect(result.html).toBe("<h1>Plan</h1>");
  expect(result.css).toBe("body{color:red}");
  expect(result.removed._tag).toBe("FileNotFound");
});

test("a save from an old copy is refused, names what changed and leaves the page alone", async () => {
  const result = await run((store) =>
    Effect.gen(function* () {
      const created = yield* page(store, { "a.txt": "a", "b.txt": "b" });
      yield* store.save({
        id: created.id,
        basedOn: 1,
        files: yield* changes(store, { "a.txt": "a2" }),
        remove: ["b.txt"],
        by: "bob@example.com",
      });
      const refusal = yield* Effect.flip(
        store.save({
          id: created.id,
          basedOn: 1,
          files: yield* changes(store, { "index.html": "stale" }),
          remove: [],
          by: "alice@example.com",
        }),
      );
      return { refusal, html: yield* read(store, created.id, "index.html"), current: yield* store.get(created.id) };
    }),
  );
  expect(result.refusal).toMatchObject({
    _tag: "SaveConflict",
    current: 2,
    changed: [
      { path: "a.txt", removed: false },
      { path: "b.txt", removed: true },
    ],
  });
  expect(result.html).toBe("<h1>Plan</h1>");
  expect(result.current.save).toBe(2);
});

test("only one of several simultaneous saves lands", async () => {
  const outcomes = await run((store) =>
    Effect.gen(function* () {
      const created = yield* page(store);
      const attempts = yield* Effect.forEach(
        ["one", "two", "three", "four"],
        (body) =>
          changes(store, { "index.html": body }).pipe(
            Effect.flatMap((files) =>
              store.save({ id: created.id, basedOn: 1, files, remove: [], by: "alice@example.com" }),
            ),
            Effect.as(body),
            Effect.catchTag("SaveConflict", () => Effect.succeed(null)),
          ),
        { concurrency: "unbounded" },
      );
      return { landed: attempts.filter((body) => body !== null), html: yield* read(store, created.id, "index.html") };
    }),
  );
  expect(outcomes.landed).toHaveLength(1);
  expect(outcomes.html).toBe(outcomes.landed[0]);
});

test("replaced, deleted and abandoned files leave storage, and files in use stay", async () => {
  await runWithClock((store) =>
    Effect.gen(function* () {
      yield* TestClock.adjust("1000 days");
      yield* sweep;
      const before = yield* Effect.promise(storedKeys);

      const kept = yield* page(store, { "keep.txt": "keep" });
      const inUse = yield* Effect.promise(storedKeys);
      const deleted = yield* page(store);
      yield* store.upload(text("abandoned"));
      yield* store.save({
        id: kept.id,
        basedOn: 1,
        files: yield* changes(store, { "index.html": "new" }),
        remove: [],
        by: "alice@example.com",
      });
      yield* store.remove(deleted.id);

      expect(yield* sweep).toBe(0);
      yield* TestClock.adjust("2 hours");
      expect(yield* sweep).toBe(3);

      const after = yield* Effect.promise(storedKeys);
      expect(inUse.length - before.length).toBe(2);
      expect(after.length - before.length).toBe(2);
      expect(yield* read(store, kept.id, "index.html")).toBe("new");
      expect(yield* read(store, kept.id, "keep.txt")).toBe("keep");
    }),
  );
});

test("an upload that expired can't be saved", async () => {
  const refusal = await runWithClock((store) =>
    Effect.gen(function* () {
      const created = yield* page(store);
      const files = yield* changes(store, { "index.html": "late" });
      yield* TestClock.adjust("2 hours");
      return yield* Effect.flip(store.save({ id: created.id, basedOn: 1, files, remove: [], by: "alice@example.com" }));
    }),
  );
  expect(refusal._tag).toBe("UploadExpired");
});

const pausedAtSave = () => {
  const reached = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const batch = async (statements: Array<D1PreparedStatement>) => {
    reached.resolve();
    await resume.promise;
    return env.DB.batch(statements);
  };
  const db = { prepare: env.DB.prepare.bind(env.DB), batch } as unknown as D1Database;
  return {
    layer: ArtifactStore.layer(db, env.FILES),
    reached: Effect.promise(() => reached.promise),
    resume: resume.resolve,
  };
};

const createSlowly = (paused: ReturnType<typeof pausedAtSave>, files: ReadonlyArray<FileChange>) =>
  ArtifactStore.pipe(
    Effect.flatMap((store) => store.create({ title: "Slow", files, by: "alice@example.com" })),
    Effect.flip,
    Effect.provide(paused.layer),
    Effect.forkScoped,
  );

test("a slow save can't take a file that another page has used and let go of", async () => {
  const refusal = await runWithClock((store) =>
    Effect.gen(function* () {
      const files = yield* changes(store, { "index.html": "once" });
      const paused = pausedAtSave();
      const slow = yield* createSlowly(paused, files);
      yield* paused.reached;
      const first = yield* store.create({ title: "First", files, by: "alice@example.com" });
      yield* TestClock.adjust("1 minute");
      yield* store.remove(first.id);
      paused.resume();
      return yield* Fiber.join(slow);
    }),
  );
  expect(refusal._tag).toBe("UploadExpired");
});

test("a slow save can't land on a file that clean-up is deleting", async () => {
  const refusal = await runWithClock((store) =>
    Effect.gen(function* () {
      const files = yield* changes(store, { "index.html": "late" });
      const paused = pausedAtSave();
      const slow = yield* createSlowly(paused, files);
      yield* paused.reached;
      yield* TestClock.adjust("2 hours");
      const landed = Promise.withResolvers<void>();
      const bucket = {
        delete: async (keys: Array<string>) => {
          paused.resume();
          await landed.promise;
          await env.FILES.delete(keys);
        },
      } as unknown as R2Bucket;
      const sweeping = yield* Effect.forkScoped(sweepExpiredFiles(env.DB, bucket));
      const answer = yield* Fiber.join(slow);
      landed.resolve();
      yield* Fiber.join(sweeping);
      return answer;
    }),
  );
  expect(refusal._tag).toBe("UploadExpired");
});

test("clean-up keeps going until everything old is gone, and tries again after a failure", async () => {
  await runWithClock(() =>
    Effect.gen(function* () {
      yield* TestClock.adjust("2 hours");
      yield* sweep;
      yield* Effect.promise(() =>
        env.DB.prepare(
          `WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i + 1 FROM n WHERE i < 1200)
           INSERT INTO blobs (key, size, expires_at) SELECT 'old-' || i, 1, 0 FROM n`,
        ).run(),
      );
      const broken = { delete: () => Promise.reject(new Error("Storage is down")) } as unknown as R2Bucket;
      yield* Effect.flip(sweepExpiredFiles(env.DB, broken));
      expect(yield* sweep).toBe(1200);
    }),
  );
});

test.each(["../x.html", "/x.html", "a//b.html", "a\\b.html", "x.html?y", "", "./x.html"])(
  "the path %j is refused",
  async (path) => {
    const refusal = await run((store) => page(store, { [path]: "x" }).pipe(Effect.flip));
    expect(refusal._tag).toBe("InvalidSave");
  },
);

test("the main page is required and can't be removed", async () => {
  const [missing, removed] = await run((store) =>
    Effect.gen(function* () {
      const files = yield* changes(store, { "other.html": "x" });
      const created = yield* page(store);
      return [
        yield* Effect.flip(store.create({ title: "No page", files, by: "alice@example.com" })),
        yield* Effect.flip(
          store.save({ id: created.id, basedOn: 1, files: [], remove: ["index.html"], by: "alice@example.com" }),
        ),
      ] as const;
    }),
  );
  expect(missing._tag).toBe("InvalidSave");
  expect(removed._tag).toBe("InvalidSave");
});

test("a page stays a page and slides stay slides", async () => {
  const by = "alice@example.com";
  const [both, turned, kept] = await run((store) =>
    Effect.gen(function* () {
      const files = yield* changes(store, { "index.html": "x", "deck.json": "{}" });
      const deck = yield* store.create({ title: "Deck", files: yield* changes(store, { "deck.json": "{}" }), by });
      const page = yield* changes(store, { "index.html": "x" });
      const again = yield* changes(store, { "deck.json": '{"slides":[]}' });
      return [
        yield* Effect.flip(store.create({ title: "Both", files, by })),
        yield* Effect.flip(store.save({ id: deck.id, basedOn: 1, files: page, remove: [], by })),
        yield* store.save({ id: deck.id, basedOn: 1, files: again, remove: [], by }),
      ] as const;
    }),
  );
  expect(both.message).toContain("exactly one main file");
  expect(turned.message).toContain("Make a new artifact");
  expect(kept.save).toBe(2);
});
