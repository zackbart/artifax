import { env } from "cloudflare:workers";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { ArtifactStore, type FileChange } from "../src/artifacts/store.ts";
import { sweepExpiredFiles } from "../src/artifacts/sweep.ts";
import { SearchStore } from "../src/search/store.ts";
import { Search } from "../src/server/search.ts";

interface Stored {
  readonly text: string;
  readonly key: string;
}

interface ExpectedArtifact {
  readonly id: string;
  readonly title: string;
  readonly save: number;
  readonly files: ReadonlyMap<string, Stored>;
}

const path = fc.constantFrom("a.css", "b.js", "img/c.png");
const WORDS = ["maple", "cedar", "birch"];
const TITLES = ["Oak", "Elm"];
const body = fc.oneof(fc.string({ maxLength: 12 }), fc.constantFrom(...WORDS));
const which = fc.nat({ max: 2 });
const pause = fc.constantFrom("0 millis", "4 minutes", "59 minutes", "61 minutes");
const bodies: fc.Arbitrary<Record<string, string>> = fc.dictionary(fc.oneof(path, fc.constant("index.html")), body, {
  maxKeys: 3,
  noNullPrototype: true,
});

const save = fc.record({
  do: fc.constant("save" as const),
  which,
  behind: fc.constantFrom(0, 0, 0, 1, 2),
  files: bodies,
  remove: fc.uniqueArray(path, { maxLength: 2 }),
  waitBeforeSaving: pause,
});

const rename = fc.record({ do: fc.constant("rename" as const), which, title: fc.constantFrom(...TITLES) });

const race = fc.record({
  do: fc.constant("race" as const),
  which,
  entries: fc.array(body, { minLength: 2, maxLength: 4 }),
});

const step = fc.oneof(
  { weight: 5, arbitrary: save },
  { weight: 2, arbitrary: race },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("reuse" as const), which }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("create" as const), files: bodies }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("abandon" as const), body }) },
  { weight: 3, arbitrary: fc.record({ do: fc.constant("copy" as const), which }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("delete" as const), which }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("wait" as const), time: pause }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("sweep" as const) }) },
  { weight: 2, arbitrary: rename },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("search" as const) }) },
);

type Step = typeof step extends fc.Arbitrary<infer A> ? A : never;

const by = "alice@example.com";
const HOUR_MS = 60 * 60 * 1000;
const WAITS = { "0 millis": 0, "4 minutes": 240_000, "59 minutes": 3_540_000, "61 minutes": 3_660_000 };
const sweep = sweepExpiredFiles(env.DB, env.FILES);
const storedCount = Effect.promise(async () => (await env.FILES.list()).objects.length);

const stored = (files: Record<string, string>, uploads: ReadonlyArray<FileChange>) =>
  new Map(uploads.map(({ path: filePath, upload: key }) => [filePath, { text: files[filePath]!, key }]));

const emptyStorage = Effect.promise(async () => {
  await env.DB.batch(["files", "artifacts", "blobs"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
  const { objects } = await env.FILES.list();
  if (objects.length > 0) await env.FILES.delete(objects.map((object) => object.key));
});

const play = (steps: ReadonlyArray<Step>) =>
  Effect.gen(function* () {
    yield* emptyStorage;
    const store = yield* ArtifactStore;
    const expected = new Map<string, ExpectedArtifact>();
    const search = yield* Search;
    const usedUploads: Array<FileChange> = [];

    const checkSearch = Effect.gen(function* () {
      for (const word of [...WORDS, ...TITLES]) {
        const { found } = yield* search.find(word, 100);
        const says = (text: string) =>
          text
            .toLowerCase()
            .split(/[^\p{L}\p{N}]+/u)
            .some((each) => each.startsWith(word.toLowerCase()));
        const wanted = [...expected.values()].filter(
          ({ title, files }) => says(title) || says(files.get("index.html")!.text),
        );
        expect(found.map(({ artifact }) => artifact.id).toSorted()).toEqual(wanted.map(({ id }) => id).toSorted());
      }
    });

    const pick = (index: number) => [...expected.values()][index % Math.max(expected.size, 1)];

    const upload = (files: Record<string, string>) =>
      Effect.forEach(Object.entries(files), ([filePath, text]) =>
        store
          .upload(new TextEncoder().encode(text))
          .pipe(Effect.map(({ key }): FileChange => ({ path: filePath, upload: key }))),
      );

    const take = Effect.fnUntraced(function* (next: Step) {
      if (next.do === "search") return yield* checkSearch;
      if (next.do === "sweep") return void (yield* sweep);
      if (next.do === "wait") return yield* TestClock.adjust(WAITS[next.time]);
      if (next.do === "abandon") return void (yield* upload({ "index.html": next.body }));
      if (next.do === "create") {
        const files = { "index.html": "start", ...next.files };
        const uploads = yield* upload(files);
        const { id, save } = yield* store.create({ title: "Page", files: uploads, by });
        expected.set(id, { id, title: "Page", save, files: stored(files, uploads) });
        return;
      }

      const target = pick(next.which);
      if (target === undefined) return;

      if (next.do === "copy") {
        const { id, save } = yield* store.copy({ id: target.id, by });
        expected.set(id, { id, title: `Copy of ${target.title}`, save, files: target.files });
        return;
      }

      if (next.do === "rename") {
        const { title } = next;
        const { save } = yield* store.save({ id: target.id, basedOn: target.save, title, files: [], remove: [], by });
        expected.set(target.id, { ...target, title, save });
        return;
      }

      if (next.do === "delete") {
        yield* store.remove(target.id);
        expected.delete(target.id);
        return;
      }

      if (next.do === "reuse") {
        const used = usedUploads.at(-1);
        if (used === undefined) return;
        const refusal = yield* Effect.flip(
          store.save({ id: target.id, basedOn: target.save, files: [used], remove: [], by }),
        );
        expect(refusal._tag).toBe("UploadExpired");
        return;
      }

      if (next.do === "race") {
        const landed = yield* Effect.forEach(
          next.entries,
          (entry) =>
            upload({ "index.html": entry }).pipe(
              Effect.flatMap((files) =>
                store
                  .save({ id: target.id, basedOn: target.save, files, remove: [], by })
                  .pipe(Effect.as([{ text: entry, key: files[0]!.upload }])),
              ),
              Effect.catchTag("SaveConflict", () => Effect.succeed([])),
              Effect.tap(sweep),
            ),
          { concurrency: "unbounded" },
        );
        expect(landed.flat()).toHaveLength(1);
        const files = new Map(target.files).set("index.html", landed.flat()[0]!);
        expected.set(target.id, { ...target, save: target.save + 1, files });
        return;
      }

      const remove = next.remove.filter((removed) => !(removed in next.files));
      const files = yield* upload(next.files);
      yield* TestClock.adjust(WAITS[next.waitBeforeSaving]);
      const basedOn = target.save - next.behind;
      const outcome = yield* store.save({ id: target.id, basedOn, files, remove, by }).pipe(
        Effect.map(() => "saved" as const),
        Effect.catch((refusal) => Effect.succeed(refusal._tag)),
      );
      const nothingToSave = files.length + remove.length === 0;
      const expired = files.length > 0 && WAITS[next.waitBeforeSaving] >= HOUR_MS;
      expect(outcome).toBe(
        nothingToSave ? "InvalidSave" : next.behind > 0 ? "SaveConflict" : expired ? "UploadExpired" : "saved",
      );
      if (outcome !== "saved") return;
      usedUploads.push(...files);
      const after = new Map(target.files);
      for (const removed of remove) after.delete(removed);
      for (const [filePath, file] of stored(next.files, files)) after.set(filePath, file);
      expected.set(target.id, { ...target, save: target.save + 1, files: after });
    });

    const checkEveryPage = Effect.gen(function* () {
      const listed = yield* store.list();
      expect(new Set(listed.map(({ id }) => id))).toEqual(new Set(expected.keys()));
      for (const artifact of expected.values()) {
        const actual = yield* store.get(artifact.id);
        expect(actual.save).toBe(artifact.save);
        expect(actual.files.map((file) => file.path)).toEqual([...artifact.files.keys()].sort());
        for (const [filePath, { text }] of artifact.files) {
          const { object } = yield* store.open(artifact.id, filePath);
          expect(yield* Effect.promise(() => object.text())).toBe(text);
        }
      }
    });

    yield* take({ do: "create", files: {} });
    for (const next of steps) yield* take(next);
    yield* checkEveryPage;
    yield* checkSearch;
    const kept = yield* Effect.promise(() => env.DB.prepare("SELECT count(*) AS n FROM artifact_words").first("n"));
    expect(kept).toBe(expected.size);

    yield* TestClock.adjust("2 hours");
    yield* sweep;
    yield* checkEveryPage;
    const live = new Set([...expected.values()].flatMap(({ files }) => [...files.values()].map(({ key }) => key)));
    expect(yield* storedCount).toBe(live.size);
  });

test("any sequence of saves, races, renames, copies, deletes and sweeps keeps the right files, and search agrees", async () => {
  const stores = Layer.merge(ArtifactStore.layer(env.DB, env.FILES), SearchStore.layer(env.DB));
  const layer = Search.layer.pipe(Layer.provideMerge(stores), Layer.provideMerge(TestClock.layer()));
  await fc.assert(
    fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 14, size: "max" }), (steps) =>
      Effect.runPromise(play(steps).pipe(Effect.provide(layer), Effect.scoped)),
    ),
    { numRuns: 80 },
  );
}, 60_000);
